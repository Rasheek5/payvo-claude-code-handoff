import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type ProfileChange } from '@payvo/db';
import {
  CONTACT_FIELDS,
  LOGO_CONTENT_TYPES,
  LOGO_MAX_BYTES,
  PROFILE_SECTION_LABELS,
  reviewedBusinessSchema,
  type AdminProfileChange,
  type BankAccount,
  type ContactDetails,
  type Country,
  type Director,
  type MerchantProfile,
  type ProfileChangeData,
  type ProfileChangeDecision,
  type ProfileChangeInput,
  type ProfileChangeList,
  type ProfileChangeListStatus,
  type ProfileChangeView,
  type ProfileSection,
} from '@payvo/schemas';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import { publicId } from '../common/ids.js';
import type { RequestMeta } from '../common/request-meta.js';
import { EmailService } from '../email/email.service.js';
import { LOGO_MAGIC, logoUrlOf } from './logo.js';
import { OnboardingData, type Drafts } from '../onboarding/onboarding-data.js';
import type { Db } from '../prisma/prisma.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SecretBox } from '../secrets/secret-box.service.js';
import { SecurityAlerts } from '../security/security-alerts.service.js';

const PAYVO = 'Payvo support';
export const profileChangeContext = (id: string) => `ProfileChange:${id}`;
const pick = <T extends object>(o: T, keys: readonly string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => keys.includes(k)));
const mask = (v: string | undefined) => (v ? `•••• ${v.slice(-4)}` : v);
const pendingTaken = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
const alreadyPending = () => apiError(409, 'INVALID_STATE', 'A change to this section is already waiting for review. Withdraw it first to send a new one.');

/**
 * Merchant panel → Business Profile, and its review in admin → Confirmations → Profile changes.
 * The profile lives in the onboarding record (business JSON, sealed directors and bank
 * accounts), so an approved change is what settlements and the admin merchant view read next.
 */
@Injectable()
export class ProfileService {
  private readonly log = new Logger(ProfileService.name);

  constructor(
    private readonly email: EmailService,
    private readonly prisma: PrismaService,
    private readonly data: OnboardingData,
    private readonly box: SecretBox,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly alerts: SecurityAlerts,
  ) {}

  async get(merchantId: string, { masked }: { masked: boolean }): Promise<MerchantProfile> {
    const [merchant, row, changes] = await Promise.all([
      this.prisma.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { id: true, legalName: true, country: true, logoUpdatedAt: true } }),
      this.prisma.merchantOnboarding.findUnique({ where: { merchantId } }),
      this.prisma.profileChange.findMany({ where: { merchantId }, orderBy: { createdAt: 'desc' }, take: 20 }),
    ]);
    const drafts = this.data.drafts(row);
    const names = await this.submitters(changes);
    const directors = this.data.directors(drafts);
    const accounts = this.data.bankAccounts(drafts);
    return {
      merchant: { id: merchant.id, legalName: merchant.legalName, country: merchant.country as Country, logoUrl: logoUrlOf(merchant) },
      business: drafts.business ?? {},
      directors: masked ? directors.map((d) => ({ ...d, idNumber: mask(d.idNumber)! })) : directors,
      accounts: masked ? accounts.map((a) => ({ ...a, accountNumber: mask(a.accountNumber)!, iban: mask(a.iban) })) : accounts,
      masked,
      changes: changes.map((c) => toView(c, names, PAYVO)),
    };
  }

  /** Contact details apply at once (owner decision): they don't change who gets paid. */
  async updateContact(merchantId: string, input: ContactDetails, actor: Actor, meta: RequestMeta): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.merchantOnboarding.findUnique({ where: { merchantId } });
      const business = (row?.business ?? {}) as Record<string, unknown>;
      // Optional fields left blank are removed, not kept from before.
      const next = { ...Object.fromEntries(Object.entries(business).filter(([k]) => !CONTACT_FIELDS.includes(k as never))), ...input };
      await tx.merchantOnboarding.upsert({ where: { merchantId }, create: { merchantId, business: next }, update: { business: next } });
      await this.audit.record(
        { actor, merchantId, action: 'merchant.profile.updated', entityType: 'Merchant', entityId: merchantId, before: pick(business, CONTACT_FIELDS), after: input, meta },
        tx,
      );
    });
  }

  /** The logo applies at once, like contact details. The bytes must really be a PNG or JPEG. */
  async setLogo(merchantId: string, contentType: string, bytes: Buffer, actor: Actor, meta: RequestMeta): Promise<{ logoUrl: string }> {
    const type = LOGO_CONTENT_TYPES.find((t) => t === contentType);
    if (!type) throw apiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Upload a PNG or JPG image');
    if (bytes.length > LOGO_MAX_BYTES) throw apiError(400, 'VALIDATION_FAILED', 'The logo must be 200 KB or smaller');
    if (!LOGO_MAGIC[type].every((b, i) => bytes[i] === b)) throw apiError(400, 'VALIDATION_FAILED', "The file's contents don't match its type. Upload a real PNG or JPG.");
    const merchant = await this.prisma.$transaction(async (tx) => {
      const m = await tx.merchant.update({ where: { id: merchantId }, data: { logo: new Uint8Array(bytes), logoContentType: type, logoUpdatedAt: this.clock.now() }, select: { id: true, logoUpdatedAt: true } });
      await this.audit.record({ actor, merchantId, action: 'merchant.profile.logo_updated', entityType: 'Merchant', entityId: merchantId, after: { contentType: type, size: bytes.length }, meta }, tx);
      return m;
    });
    return { logoUrl: logoUrlOf(merchant)! };
  }

  async removeLogo(merchantId: string, actor: Actor, meta: RequestMeta): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.merchant.update({ where: { id: merchantId }, data: { logo: null, logoContentType: null, logoUpdatedAt: null } });
      await this.audit.record({ actor, merchantId, action: 'merchant.profile.logo_removed', entityType: 'Merchant', entityId: merchantId, meta }, tx);
    });
  }

  /** Public: the hosted checkout shows it to customers. */
  async logo(merchantId: string): Promise<{ bytes: Buffer; contentType: string } | null> {
    const m = await this.prisma.merchant.findUnique({ where: { id: merchantId }, select: { logo: true, logoContentType: true } });
    return m?.logo && m.logoContentType ? { bytes: Buffer.from(m.logo), contentType: m.logoContentType } : null;
  }

  async requestChange(merchantId: string, input: ProfileChangeInput, actor: Actor, meta: RequestMeta): Promise<ProfileChangeView> {
    const id = publicId('pc');
    try {
      const change = await this.prisma.$transaction(async (tx) => {
        const created = await tx.profileChange.create({
          data: { id, merchantId, section: input.section, dataSealed: this.box.seal(JSON.stringify(input.data), profileChangeContext(id)), submittedById: actor.id! },
        });
        await this.audit.record({ actor, merchantId, action: 'merchant.profile_change.requested', entityType: 'ProfileChange', entityId: id, after: { section: input.section }, meta }, tx);
        return created;
      });
      return toView(change, await this.submitters([change]), PAYVO);
    } catch (e) {
      if (pendingTaken(e)) throw alreadyPending();
      throw e;
    }
  }

  async withdraw(merchantId: string, id: string, actor: Actor, meta: RequestMeta): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.profileChange.updateMany({ where: { id, merchantId, status: 'pending' }, data: { status: 'withdrawn' } });
      if (!count) throw notFound('Pending change');
      await this.audit.record({ actor, merchantId, action: 'merchant.profile_change.withdrawn', entityType: 'ProfileChange', entityId: id, meta }, tx);
    });
  }

  async list(status: ProfileChangeListStatus): Promise<ProfileChangeList> {
    const [pending, changes] = await Promise.all([
      this.prisma.profileChange.count({ where: { status: 'pending' } }),
      this.prisma.profileChange.findMany({
        where: { status },
        // Oldest waiting first; decided ones newest first.
        orderBy: { createdAt: status === 'pending' ? 'asc' : 'desc' },
        take: 100,
        include: { merchant: { select: { legalName: true, onboarding: true } } },
      }),
    ]);
    const names = await this.submitters(changes, true);
    const data = changes.map((c): AdminProfileChange => {
      const view = { ...toView(c, names, null), merchantId: c.merchantId, merchantName: c.merchant.legalName };
      const proposed = this.proposed(c);
      const now = this.data.drafts(c.merchant.onboarding);
      return { ...view, ...withBefore(proposed, now, this.data) } as AdminProfileChange;
    });
    return { stats: { pending }, data };
  }

  /**
   * Approving applies the change in the same transaction that closes it. The team member who
   * sent it then hears by email (a failed email never undoes the decision).
   */
  async decide(id: string, body: ProfileChangeDecision, actor: Actor, meta: RequestMeta): Promise<void> {
    const change = await this.prisma.$transaction(async (tx) => {
      const change = await tx.profileChange.findUnique({ where: { id } });
      if (!change) throw notFound('Profile change');
      const status = body.decision === 'approve' ? 'approved' : 'rejected';
      const { count } = await tx.profileChange.updateMany({
        where: { id, status: 'pending' },
        data: { status, reviewedById: actor.id!, reviewedAt: this.clock.now(), note: body.note ?? null },
      });
      if (!count) throw apiError(409, 'INVALID_STATE', 'This change was already decided or withdrawn.');
      if (status === 'approved') await this.apply(tx, change.merchantId, this.proposed(change));
      await this.audit.record(
        { actor, merchantId: change.merchantId, action: `merchant.profile_change.${status}`, entityType: 'ProfileChange', entityId: id, after: { section: change.section, note: body.note ?? null }, meta },
        tx,
      );
      return change;
    });
    if (body.decision === 'approve' && change.section === 'bank') {
      await this.alerts.raise('bank_account_changed', { subject: id, merchantId: change.merchantId, entityType: 'ProfileChange', entityId: id, facts: { approvedBy: actor.id ?? null } });
    }
    await this.notify(change, body).catch((e: unknown) => this.log.warn(`Profile change ${id}: decision email failed: ${String(e)}`));
  }

  private async notify(change: ProfileChange, body: ProfileChangeDecision): Promise<void> {
    const [submitter, merchant] = await Promise.all([
      this.prisma.merchantUser.findFirst({ where: { id: change.submittedById, merchantId: change.merchantId, status: 'ACTIVE' }, select: { email: true } }),
      this.prisma.merchant.findUniqueOrThrow({ where: { id: change.merchantId }, select: { legalName: true } }),
    ]);
    if (!submitter) return;
    const section = PROFILE_SECTION_LABELS[change.section as ProfileSection];
    await this.email.sendProfileChangeDecided(submitter.email, merchant.legalName, section, body.decision === 'approve', body.note ?? null);
  }

  private async apply(tx: Db, merchantId: string, change: ProfileChangeData): Promise<void> {
    if (change.section === 'business') {
      const row = await tx.merchantOnboarding.findUnique({ where: { merchantId } });
      const business = { ...((row?.business ?? {}) as object), ...change.data };
      await tx.merchantOnboarding.upsert({ where: { merchantId }, create: { merchantId, business }, update: { business } });
      await tx.merchant.update({ where: { id: merchantId }, data: { legalName: change.data.legalName } });
    } else {
      const data = this.data.dataFor(merchantId, change.section, change.data);
      await tx.merchantOnboarding.upsert({ where: { merchantId }, create: { merchantId, ...data }, update: data });
    }
  }

  private proposed(c: ProfileChange): ProfileChangeData {
    return { section: c.section as ProfileSection, data: JSON.parse(this.box.open(c.dataSealed, profileChangeContext(c.id))) } as ProfileChangeData;
  }

  /** Submitters' names; with `staff`, reviewers' too (admin view only). */
  private async submitters(changes: ProfileChange[], staff = false): Promise<Map<string, string>> {
    const [users, admins] = await Promise.all([
      this.prisma.merchantUser.findMany({ where: { id: { in: changes.map((c) => c.submittedById) } }, select: { id: true, fullName: true, email: true } }),
      staff ? this.prisma.adminUser.findMany({ where: { id: { in: changes.flatMap((c) => c.reviewedById ?? []) } }, select: { id: true, fullName: true, email: true } }) : [],
    ]);
    return new Map([...users, ...admins].map((u) => [u.id, u.fullName ?? u.email]));
  }
}

/** `reviewer`: what to show for a decision (merchants see "Payvo support"); null shows the staff name. */
function toView(c: ProfileChange, names: Map<string, string>, reviewer: string | null): ProfileChangeView {
  return {
    id: c.id,
    section: c.section as ProfileSection,
    status: c.status,
    submittedBy: names.get(c.submittedById) ?? 'Former team member',
    submittedAt: c.createdAt.toISOString(),
    reviewedBy: c.reviewedById ? (reviewer ?? names.get(c.reviewedById) ?? 'Former staff member') : null,
    reviewedAt: c.reviewedAt?.toISOString() ?? null,
    note: c.note,
  };
}

function withBefore(change: ProfileChangeData, now: Drafts, data: OnboardingData) {
  switch (change.section) {
    case 'business':
      return { section: 'business', after: change.data, before: pick(now.business ?? {}, Object.keys(reviewedBusinessSchema.shape)) };
    case 'directors':
      return { section: 'directors', after: change.data.directors, before: data.directors(now) satisfies Director[] };
    case 'bank':
      return { section: 'bank', after: change.data.accounts, before: data.bankAccounts(now) satisfies BankAccount[] };
  }
}
