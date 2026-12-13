import { Injectable } from '@nestjs/common';
import type { MerchantStatus, Prisma } from '@payvo/db';
import {
  COUNTRY_CURRENCY,
  CUSTOM_PLAN_CHOICE,
  WEBSITE_CHECK_COOLDOWN_SECONDS,
  countrySchema,
  applicationReference,
  businessSchema,
  type Country,
  type KycDocumentType,
  type KycFileView,
  type OnboardingView,
  type PlanOffer,
  type SavedStep,
  type StepState,
  type WebsiteVerification,
} from '@payvo/schemas';
import { AuditService } from '../audit/audit.service.js';
import { actorFor, merchantOf } from '../auth/auth.service.js';
import { PlansService } from '../billing/plans.service.js';
import { Clock } from '../common/clock.js';
import { apiError } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { EmailService } from '../email/email.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from '../users/users.service.js';
import { KycFilesService } from './kyc-files.service.js';
import { OnboardingData, toKycFileView, websiteOf } from './onboarding-data.js';
import { WebsiteChecker } from './website-checker.js';

/** Statuses in which the merchant may change the application. */
const EDITABLE: readonly MerchantStatus[] = ['INVITED', 'EMAIL_OPENED', 'IN_PROGRESS', 'REJECTED'];

/**
 * The merchant's side of onboarding (docs/05): autosaved steps, KYC uploads, website checks and
 * submission for review. Nothing here takes payment details (billing starts after approval).
 */
@Injectable()
export class OnboardingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly data: OnboardingData,
    private readonly files: KycFilesService,
    private readonly websites: WebsiteChecker,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly plans: PlansService,
    private readonly clock: Clock,
  ) {}

  async view(user: AuthUser): Promise<OnboardingView> {
    const merchantId = merchantOf(user);
    const [merchant, row, files, review] = await Promise.all([
      this.prisma.merchant.findUniqueOrThrow({ where: { id: merchantId } }),
      this.prisma.merchantOnboarding.findUnique({ where: { merchantId } }),
      this.files.active(merchantId),
      this.prisma.merchantReview.findFirst({ where: { merchantId }, orderBy: { createdAt: 'desc' } }),
    ]);
    const drafts = this.data.drafts(row);
    const website = websiteOf(row);
    // Plans are priced in the currency of the country being entered in Business Details.
    const country = countrySchema.safeParse(drafts.business?.country).data ?? (merchant.country as Country);
    const plans = await this.plans.offersFor(COUNTRY_CURRENCY[country]);
    return {
      merchant: { id: merchant.id, legalName: merchant.legalName, country: merchant.country as Country, status: merchant.status },
      plans,
      editable: EDITABLE.includes(merchant.status),
      drafts,
      steps: {
        business: this.data.stepState('business', drafts.business),
        directors: this.data.stepState('directors', drafts.directors),
        documents: this.data.documentsState(files),
        bank: this.data.stepState('bank', drafts.bank),
        plan: planState(this.data.stepState('plan', drafts.plan), drafts.plan, plans),
        website: this.data.websiteState(website),
        payments: this.data.stepState('payments', drafts.payments),
      },
      files: files.map(toKycFileView),
      website,
      submittedAt: row?.submittedAt?.toISOString() ?? null,
      reference: applicationReference(merchant.id, merchant.createdAt),
      review: review && { decision: review.decision, reason: review.reason, decidedAt: review.createdAt.toISOString() },
    };
  }

  /** Autosave: stores the draft as given; completeness is reported, not enforced. */
  async saveStep(user: AuthUser, step: SavedStep, draft: Record<string, unknown>): Promise<OnboardingView> {
    const merchantId = await this.editableMerchant(user);
    const data = this.data.dataFor(merchantId, step, draft);
    await this.prisma.$transaction([
      this.prisma.merchantOnboarding.upsert({ where: { merchantId }, create: { merchantId, ...data }, update: data }),
      // First save starts the application.
      this.prisma.merchant.updateMany({ where: { id: merchantId, status: { in: ['INVITED', 'EMAIL_OPENED'] } }, data: { status: 'IN_PROGRESS' } }),
    ]);
    return this.view(user);
  }

  async upload(user: AuthUser, documentType: KycDocumentType, fileName: string, contentType: string, bytes: Buffer, meta: RequestMeta): Promise<KycFileView> {
    const merchantId = await this.editableMerchant(user);
    const file = await this.files.store({ merchantId, documentType, fileName, contentType, bytes, uploadedBy: user.id });
    await this.audit.record({
      actor: actorFor(user),
      action: 'merchant.kyc_file.uploaded',
      entityType: 'Merchant',
      entityId: merchantId,
      after: { fileId: file.id, documentType, size: file.size, sha256: file.sha256 },
      meta,
    });
    return toKycFileView(file);
  }

  async removeFile(user: AuthUser, fileId: string, meta: RequestMeta): Promise<void> {
    const merchantId = await this.editableMerchant(user);
    const file = await this.files.remove(merchantId, fileId);
    await this.audit.record({ actor: actorFor(user), action: 'merchant.kyc_file.removed', entityType: 'Merchant', entityId: merchantId, before: { fileId, documentType: file.documentType }, meta });
  }

  async checkWebsite(user: AuthUser, url: string): Promise<WebsiteVerification> {
    const merchantId = await this.editableMerchant(user);
    const row = await this.prisma.merchantOnboarding.findUnique({ where: { merchantId } });
    const last = websiteOf(row);
    if (last) {
      const wait = WEBSITE_CHECK_COOLDOWN_SECONDS - Math.floor((this.clock.now().getTime() - Date.parse(last.checkedAt)) / 1000);
      if (wait > 0) throw apiError(429, 'VALIDATION_FAILED', `Please wait ${wait}s before running the checks again`, { retryAfterSeconds: wait });
    }
    const result = await this.websites.check(url);
    const website = result as unknown as Prisma.InputJsonValue;
    await this.prisma.merchantOnboarding.upsert({ where: { merchantId }, create: { merchantId, website }, update: { website } });
    return result;
  }

  /** Every step must be complete. Moves the merchant to PENDING_REVIEW (Confirmations → Applications). */
  async submit(user: AuthUser, meta: RequestMeta): Promise<OnboardingView> {
    const merchantId = await this.editableMerchant(user);
    const view = await this.view(user);
    const incomplete = Object.entries(view.steps).filter(([, s]) => !s.complete);
    if (incomplete.length) {
      throw apiError(422, 'VALIDATION_FAILED', 'Complete every step before submitting', {
        issues: incomplete.map(([step, s]) => ({ path: step, message: s.issues[0]?.message ?? 'Incomplete' })),
      });
    }
    const business = businessSchema.parse(view.drafts.business);
    const now = this.clock.now();
    const submitted = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.merchant.updateMany({
        where: { id: merchantId, status: { in: [...EDITABLE] } },
        data: { status: 'PENDING_REVIEW', legalName: business.legalName, country: business.country },
      });
      if (count === 0) return false;
      await tx.merchantOnboarding.update({ where: { merchantId }, data: { submittedAt: now } });
      await this.audit.record(
        { actor: actorFor(user), action: 'merchant.application.submitted', entityType: 'Merchant', entityId: merchantId, after: { status: 'PENDING_REVIEW' }, meta },
        tx,
      );
      return true;
    });
    if (!submitted) throw apiError(409, 'INVALID_STATE', 'This application was already submitted');
    // The decision is committed; a failed email is logged, not reported as a failed submit.
    await this.email.sendApplicationReceived(user.email, business.legalName, view.reference).catch(() => undefined);
    return this.view(user);
  }

  private async editableMerchant(user: AuthUser): Promise<string> {
    const merchantId = merchantOf(user);
    const m = await this.prisma.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { status: true } });
    if (!EDITABLE.includes(m.status)) {
      throw apiError(409, 'INVALID_STATE', m.status === 'APPROVED' ? 'Your account is already approved' : 'Your application is under review and can no longer be changed');
    }
    return merchantId;
  }
}

/** A complete plan step must also name a plan offered to this merchant (or a custom request). */
function planState(state: StepState, draft: Record<string, unknown> | undefined, offers: PlanOffer[]): StepState {
  const planId = draft?.planId;
  if (!state.complete || planId === CUSTOM_PLAN_CHOICE || offers.some((p) => p.id === planId)) return state;
  return { complete: false, issues: [{ path: 'planId', message: 'This plan is not available. Choose another.' }] };
}
