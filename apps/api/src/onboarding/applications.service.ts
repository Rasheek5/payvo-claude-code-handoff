import { Injectable } from '@nestjs/common';
import type { MerchantStatus } from '@payvo/db';
import {
  CUSTOM_PLAN_CHOICE,
  WEBSITE_CHECKS,
  applicationReference,
  type ApplicationDecision,
  type ApplicationDetail,
  type ApplicationList,
  type ApplicationListQuery,
  type BusinessDetails,
  type Country,
  type PaymentConfig,
  type PlanChoice,
} from '@payvo/schemas';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PlansService } from '../billing/plans.service.js';
import { SubscriptionsService } from '../billing/subscriptions.service.js';
import { EmailService } from '../email/email.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { KycFilesService } from './kyc-files.service.js';
import { OnboardingData, toKycFileView, websiteOf } from './onboarding-data.js';
import { OWNERS } from '../merchants/merchant-roles.js';

const DAY_MS = 86_400_000;
const LIST_LIMIT = 200;

/**
 * Admin review of merchant applications (Confirmations → Applications, owner decision
 * 2026-12-13). Reading an application or a KYC file is audited: they hold personal data.
 */
@Injectable()
export class ApplicationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly data: OnboardingData,
    private readonly files: KycFilesService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly plans: PlansService,
    private readonly subscriptions: SubscriptionsService,
    private readonly clock: Clock,
  ) {}

  async list(q: ApplicationListQuery): Promise<ApplicationList> {
    const since = new Date(this.clock.now().getTime() - 30 * DAY_MS);
    const [merchants, pending, approved, rejected, planNames] = await Promise.all([
      this.prisma.merchant.findMany({
        where: { status: q.status, isPlatform: false },
        include: {
          onboarding: { select: { business: true, plan: true, website: true, submittedAt: true } },
          reviews: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
          _count: { select: { kycFiles: { where: { deletedAt: null } } } },
        },
        // Oldest submission first: a queue.
        orderBy: q.status === 'PENDING_REVIEW' ? { onboarding: { submittedAt: 'asc' } } : { updatedAt: 'desc' },
        take: LIST_LIMIT,
      }),
      this.prisma.merchant.count({ where: { status: 'PENDING_REVIEW' } }),
      this.prisma.merchantReview.count({ where: { decision: 'APPROVED', createdAt: { gte: since } } }),
      this.prisma.merchantReview.count({ where: { decision: 'REJECTED', createdAt: { gte: since } } }),
      this.plans.names(),
    ]);
    return {
      stats: { pending, approvedLast30Days: approved, rejectedLast30Days: rejected },
      data: merchants.map((m) => {
        const business = (m.onboarding?.business ?? {}) as Partial<BusinessDetails>;
        const plan = (m.onboarding?.plan ?? {}) as Partial<PlanChoice>;
        const website = websiteOf(m.onboarding);
        return {
          merchantId: m.id,
          reference: applicationReference(m.id, m.createdAt),
          legalName: m.legalName,
          country: m.country as Country,
          industry: business.industry ?? null,
          planId: plan.planId ?? null,
          planName: planLabel(plan, planNames),
          status: q.status,
          documents: m._count.kycFiles,
          websiteIssues: website ? website.results.filter((r) => r.status === 'fail').length : WEBSITE_CHECKS.length,
          submittedAt: m.onboarding?.submittedAt?.toISOString() ?? null,
          decidedAt: m.reviews[0]?.createdAt.toISOString() ?? null,
        };
      }),
    };
  }

  async get(merchantId: string, actor: Actor, meta: RequestMeta): Promise<ApplicationDetail> {
    const merchant = await this.prisma.merchant.findUnique({
      where: { id: merchantId },
      include: {
        onboarding: true,
        users: { where: OWNERS, orderBy: { createdAt: 'asc' }, take: 1 },
        reviews: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!merchant?.onboarding || merchant.isPlatform) throw notFound('Application');
    const [files, reviewers, planNames] = await Promise.all([
      this.files.active(merchantId),
      this.prisma.adminUser.findMany({ where: { id: { in: merchant.reviews.map((r) => r.reviewerId) } }, select: { id: true, fullName: true, email: true } }),
      this.plans.names(),
    ]);
    await this.audit.record({ actor, action: 'merchant.application.viewed', entityType: 'Merchant', entityId: merchantId, meta });

    const drafts = this.data.drafts(merchant.onboarding);
    const plan = (drafts.plan ?? {}) as Partial<PlanChoice>;
    const owner = merchant.users[0];
    return {
      merchantId,
      reference: applicationReference(merchant.id, merchant.createdAt),
      status: merchant.status,
      submittedAt: merchant.onboarding.submittedAt?.toISOString() ?? null,
      owner: owner ? { name: owner.fullName, email: owner.email } : null,
      business: (drafts.business ?? {}) as Partial<BusinessDetails>,
      directors: this.data.directors(drafts),
      bankAccounts: this.data.bankAccounts(drafts),
      plan,
      planName: planLabel(plan, planNames),
      paymentConfig: (drafts.payments ?? {}) as Partial<PaymentConfig>,
      files: files.map(toKycFileView),
      website: websiteOf(merchant.onboarding),
      history: merchant.reviews.map((r) => {
        const who = reviewers.find((a) => a.id === r.reviewerId);
        return { decision: r.decision, reason: r.reason, reviewer: who?.fullName ?? who?.email ?? 'Former admin', decidedAt: r.createdAt.toISOString() };
      }),
    };
  }

  async file(merchantId: string, fileId: string, actor: Actor, meta: RequestMeta) {
    const result = await this.files.read(merchantId, fileId);
    await this.audit.record({ actor, action: 'merchant.kyc_file.downloaded', entityType: 'Merchant', entityId: merchantId, after: { fileId }, meta });
    return result;
  }

  /** Approve or reject a submitted application (compare-and-set on PENDING_REVIEW), then email the owner. */
  async decide(merchantId: string, body: ApplicationDecision, actor: Actor, meta: RequestMeta) {
    const status: MerchantStatus = body.decision;
    const reason = body.decision === 'REJECTED' ? body.reason : null;
    const decided = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.merchant.updateMany({ where: { id: merchantId, status: 'PENDING_REVIEW' }, data: { status } });
      if (count === 0) return false;
      await tx.merchantReview.create({ data: { merchantId, decision: body.decision, reason, reviewerId: actor.id!, createdAt: this.clock.now() } });
      await this.audit.record(
        { actor, merchantId, action: `merchant.application.${body.decision === 'APPROVED' ? 'approved' : 'rejected'}`, entityType: 'Merchant', entityId: merchantId, before: { status: 'PENDING_REVIEW' }, after: { status, reason }, meta },
        tx,
      );
      return true;
    });
    if (!decided) {
      const exists = await this.prisma.merchant.count({ where: { id: merchantId } });
      if (!exists) throw notFound('Merchant');
      throw apiError(409, 'INVALID_STATE', 'Only applications pending review can be decided');
    }

    // Billing starts on approval with the plan chosen in onboarding (custom requests: an admin adds it).
    if (status === 'APPROVED') await this.subscriptions.startFromApplication(merchantId, actor);

    const merchant = await this.prisma.merchant.findUniqueOrThrow({ where: { id: merchantId }, include: { users: { where: { ...OWNERS, status: 'ACTIVE' } } } });
    // Committed; a failed email is logged by EmailService, not reported as a failed decision.
    await Promise.all(
      merchant.users.map((u) =>
        (reason === null ? this.email.sendApplicationApproved(u.email, merchant.legalName) : this.email.sendApplicationRejected(u.email, merchant.legalName, reason)).catch(() => undefined),
      ),
    );
    return { merchantId, status };
  }
}

/** "Growth", "Custom" for a custom request, null when no plan was chosen. */
function planLabel(plan: Partial<PlanChoice>, names: Map<string, string>): string | null {
  if (!plan.planId) return null;
  return plan.planId === CUSTOM_PLAN_CHOICE ? 'Custom' : (names.get(plan.planId) ?? plan.planId);
}
