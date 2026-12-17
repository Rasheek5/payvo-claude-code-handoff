import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, type MandateStatus } from '@payvo/db';
import {
  MANDATE_AUTHORISATION_DAYS,
  MANDATE_BANKS,
  MANDATE_COUNTRY,
  MANDATE_MAX_YEARS,
  createMandateSchema,
  type AdminMandateList,
  type AdminMandateQuery,
  type AuthoriseMandateResult,
  type Currency,
  type MandateList,
  type MandateListQuery,
  type MandateMethod,
  type MandateView,
  type PublicMandateView,
  type VendorAdapterId,
  type WebhookEventType,
} from '@payvo/schemas';
import type { z } from 'zod';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { idempotencyKeyOf, ownedBy, type AccountScope } from '../common/account-scope.js';
import { canonicalJson } from '../common/canonical-json.js';
import { Clock } from '../common/clock.js';
import { addDays, isoDay, startOfUtcDay, startOfUtcMonth, utcDay } from '../common/dates.js';
import { apiError, notFound } from '../common/errors.js';
import { publicId } from '../common/ids.js';
import type { RequestMeta } from '../common/request-meta.js';
import { ENV, type Env } from '../config/env.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { RoutingService } from '../routing/routing.service.js';
import { AdapterRegistry } from '../vendors/adapters/adapter-registry.js';
import { VendorSecrets } from '../vendors/vendor-secrets.service.js';
import { OutboxService } from '../webhooks/outbox.service.js';
import { MANDATE_INCLUDE, mandateUrl, toAdminMandateView, toMandateView, toPublicMandateView, type MandateCharges, type MandateRow } from './mandate-views.js';
import { PlatformSettings } from '../settings/platform-settings.service.js';

type CreateInput = z.output<typeof createMandateSchema>;
type Owner = AccountScope;

/** Statuses a mandate can move to from each status. */
const NEXT: Record<MandateStatus, readonly MandateStatus[]> = {
  pending: ['active', 'failed', 'canceled'],
  active: ['canceled', 'expired'],
  failed: [],
  canceled: [],
  expired: [],
};
const EVENT_FOR: Partial<Record<MandateStatus, WebhookEventType>> = {
  active: 'mandate.active',
  failed: 'mandate.failed',
  canceled: 'mandate.canceled',
  expired: 'mandate.expired',
};
const ADMIN_LIST_LIMIT = 200;
const EXPIRY_BATCH = 100;
/** Mandates waiting at the bank are re-checked at most this often, a batch at a time. */
const SYNC_INTERVAL_MS = 10 * 60_000;
const SYNC_BATCH = 25;

/**
 * eGIRO / NACH direct debit mandates (Phase 8). Created through the merchant API with a
 * processor chosen by routing; the customer authorises it with their bank on the hosted page;
 * PaymentsService charges active ones on the same processor. Owner decision 2026-12-13: only
 * the test processor implements mandates for now.
 */
@Injectable()
export class MandatesService {
  private readonly logger = new Logger(MandatesService.name);

  constructor(
    private readonly platform: PlatformSettings,
    private readonly prisma: PrismaService,
    private readonly routing: RoutingService,
    private readonly adapters: AdapterRegistry,
    private readonly secrets: VendorSecrets,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  // ── merchant API ──

  /** POST /v1/mandates. Idempotent per (account, mode, Idempotency-Key). */
  async create(caller: Owner, input: CreateInput, idempotencyKey: string): Promise<{ mandate: MandateView; replayed: boolean }> {
    await this.platform.assertProcessing(); // Admin → Settings → Maintenance mode
    const requestHash = this.crypto.sha256(canonicalJson(input));
    const existing = await this.findByKey(caller, idempotencyKey);
    if (existing) return { mandate: this.replay(existing, requestHash), replayed: true };

    const now = this.clock.now();
    const validUntil = input.validUntil ? utcDay(input.validUntil) : null;
    if (validUntil && (validUntil < startOfUtcDay(now) || validUntil > addDays(now, 366 * MANDATE_MAX_YEARS))) {
      throw apiError(400, 'VALIDATION_FAILED', `validUntil must be between today and ${MANDATE_MAX_YEARS} years from now`, {
        issues: [{ path: 'validUntil', message: 'Out of range' }],
      });
    }
    const country = MANDATE_COUNTRY[input.method];
    const route = await this.routing.resolve({ country, method: input.method, currency: input.currency, mode: caller.mode });
    if (!route.candidates.length) throw apiError(422, 'ROUTE_UNAVAILABLE', `${input.method} mandates are not available in ${country} right now`);

    let id: string;
    try {
      ({ id } = await this.prisma.mandate.create({
        data: {
          id: publicId('mdt'),
          ...ownedBy(caller),
          method: input.method,
          currency: input.currency,
          maxAmount: BigInt(input.maxAmount),
          frequency: input.frequency,
          reference: input.reference,
          description: input.description ?? null,
          customerEmail: input.customerEmail,
          customerName: input.customerName ?? null,
          validUntil,
          returnUrl: input.returnUrl ?? null,
          metadata: input.metadata ?? {},
          idempotencyKey,
          requestHash,
          authoriseBy: addDays(now, MANDATE_AUTHORISATION_DAYS),
          createdAt: now,
        },
        select: { id: true },
      }));
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        return { mandate: this.replay((await this.findByKey(caller, idempotencyKey))!, requestHash), replayed: true };
      }
      throw e;
    }
    await this.register(id, route.candidates);
    return { mandate: toMandateView(await this.find(id), this.env.CHECKOUT_APP_URL), replayed: false };
  }

  async get(caller: Owner, id: string): Promise<MandateView> {
    return toMandateView(await this.findOwned(caller, id), this.env.CHECKOUT_APP_URL);
  }

  async list(caller: Owner, q: MandateListQuery): Promise<MandateList> {
    let cursor = {};
    if (q.startingAfter) {
      await this.findOwned(caller, q.startingAfter).catch(() => {
        throw apiError(400, 'VALIDATION_FAILED', 'Unknown startingAfter mandate');
      });
      cursor = { cursor: { id: q.startingAfter }, skip: 1 };
    }
    const rows = await this.prisma.mandate.findMany({
      where: { ...ownedBy(caller), ...(q.status ? { status: q.status } : {}) },
      include: MANDATE_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...cursor,
    });
    return { object: 'list', data: rows.slice(0, q.limit).map((m) => toMandateView(m, this.env.CHECKOUT_APP_URL)), hasMore: rows.length > q.limit };
  }

  async cancelForMerchant(caller: Owner, id: string): Promise<MandateView> {
    const m = await this.findOwned(caller, id);
    await this.cancel(m, 'Canceled by the merchant');
    return this.get(caller, id);
  }

  // ── admin ──

  async adminList(q: AdminMandateQuery): Promise<AdminMandateList> {
    const month = startOfUtcMonth(this.clock.now());
    const where: Prisma.MandateWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.method ? { method: q.method } : {}),
      ...(q.merchantId ? { merchantId: q.merchantId } : {}),
      ...(q.mode ? { mode: q.mode } : {}),
    };
    const charged = { mandateId: { not: null }, createdAt: { gte: month }, ...(q.merchantId ? { merchantId: q.merchantId } : {}) } as const;
    const [rows, active, pending, chargesThisMonth, failedThisMonth] = await Promise.all([
      this.prisma.mandate.findMany({ where, include: MANDATE_INCLUDE, orderBy: [{ createdAt: 'desc' }], take: ADMIN_LIST_LIMIT }),
      this.prisma.mandate.count({ where: { ...where, status: 'active' } }),
      this.prisma.mandate.count({ where: { ...where, status: 'pending' } }),
      this.prisma.payment.count({ where: { ...charged, status: 'succeeded', ...(q.mode ? { mode: q.mode } : {}) } }),
      this.prisma.payment.count({ where: { ...charged, status: 'failed', ...(q.mode ? { mode: q.mode } : {}) } }),
    ]);
    const charges = await this.charges(rows.map((r) => r.id));
    return {
      stats: { active, pending, chargesThisMonth, failedThisMonth },
      data: rows.map((m) => toAdminMandateView(m, this.env.CHECKOUT_APP_URL, charges.get(m.id) ?? { count: 0, succeededAmount: 0, lastChargedAt: null })),
    };
  }

  /**
   * Cancel from a panel: Payvo staff (any mandate) or a merchant user (`merchantId`: only
   * their own). Audited either way.
   */
  async cancelFromPanel(id: string, reason: string | undefined, actor: Actor, meta: RequestMeta, merchantId?: string) {
    const m = await this.find(id, merchantId);
    await this.cancel(m, reason || (merchantId ? 'Canceled by the merchant' : 'Canceled by Payvo'), async (tx) =>
      this.audit.record({ actor, merchantId: m.merchantId, action: 'mandate.canceled', entityType: 'Mandate', entityId: id, before: { status: m.status }, after: { status: 'canceled', reason: reason ?? null }, meta }, tx),
    );
    const row = await this.find(id);
    return toAdminMandateView(row, this.env.CHECKOUT_APP_URL, (await this.charges([id])).get(id) ?? { count: 0, succeededAmount: 0, lastChargedAt: null });
  }

  // ── hosted authorisation page (public; the unguessable mandate id is the credential) ──

  async publicView(id: string): Promise<PublicMandateView> {
    return toPublicMandateView(await this.expireIfDue(await this.find(id)));
  }

  /** The customer picked their bank: returns where to go next (the bank, or the test buttons). */
  async authorise(id: string, bank: string): Promise<AuthoriseMandateResult> {
    await this.platform.assertProcessing(); // Admin → Settings → Maintenance mode
    const m = await this.expireIfDue(await this.find(id));
    if (m.status !== 'pending') throw apiError(409, 'INVALID_STATE', `This mandate is already ${m.status}`);
    if (!MANDATE_BANKS[m.method as MandateMethod].some((b) => b.id === bank)) {
      throw apiError(400, 'VALIDATION_FAILED', 'Choose your bank', { issues: [{ path: 'bank', message: 'Choose your bank' }] });
    }
    const vendor = await this.vendorFor(m);
    if (!vendor) throw apiError(503, 'PROCESSOR_UNAVAILABLE', 'The mandate processor is unavailable. Please try again later.');
    const result = await vendor.adapter.mandateAction(vendor.cred, { vendorReference: m.vendorReference!, bank, returnUrl: mandateUrl(this.env.CHECKOUT_APP_URL, id) });
    if (!result.ok) {
      if (!result.rejected) throw apiError(503, 'PROCESSOR_UNAVAILABLE', "We couldn't reach your bank's mandate service. Please try again.");
      await this.prisma.$transaction((tx) => this.move(tx, m, 'failed', { failureCode: 'processor_declined', failureMessage: result.error }));
      return { mandate: await this.publicView(id), action: null };
    }
    await this.prisma.mandate.update({ where: { id }, data: { bank } });
    return { mandate: await this.publicView(id), action: result.action };
  }

  /** Test processor only: the hosted page reports what the simulated customer did at their bank. */
  async simulate(id: string, outcome: 'approve' | 'decline'): Promise<PublicMandateView> {
    const m = await this.find(id);
    if (m.mode !== 'test' || m.vendor?.adapter !== 'simulator') throw apiError(409, 'INVALID_STATE', 'Only test-processor mandates can be simulated');
    if (m.status !== 'pending' || !m.bank) throw apiError(409, 'INVALID_STATE', 'This mandate is not waiting for the bank');
    await this.prisma.$transaction((tx) =>
      outcome === 'approve'
        ? this.move(tx, m, 'active', { activatedAt: this.clock.now() })
        : this.move(tx, m, 'failed', { failureCode: 'authorisation_declined', failureMessage: 'The bank declined the mandate.' }),
    );
    return this.publicView(id);
  }

  /** Back from the bank: ask the processor whether the customer authorised. */
  async sync(id: string): Promise<PublicMandateView> {
    await this.syncWithProcessor(await this.find(id));
    return this.publicView(id);
  }

  // ── jobs ──

  /** Pending mandates past their authorisation window fail; active ones past validUntil expire. Returns true if a batch was full. */
  async expireDue(): Promise<boolean> {
    const now = this.clock.now();
    const due = await this.prisma.mandate.findMany({
      where: { OR: [{ status: 'pending', authoriseBy: { lte: now } }, { status: 'active', validUntil: { lt: startOfUtcDay(now) } }] },
      include: MANDATE_INCLUDE,
      take: EXPIRY_BATCH,
    });
    for (const m of due) await this.expireIfDue(m);
    return due.length === EXPIRY_BATCH;
  }

  /**
   * Bank approval of a real e-mandate (NACH) can take days and the customer may never come back
   * to the hosted page, so mandates the customer sent to their bank are re-checked in the
   * background. Returns true if a batch was full.
   */
  async syncPending(): Promise<boolean> {
    const now = this.clock.now();
    const due = await this.prisma.mandate.findMany({
      where: {
        status: 'pending',
        bank: { not: null },
        vendor: { adapter: { not: 'simulator' } },
        OR: [{ bankCheckedAt: null }, { bankCheckedAt: { lt: new Date(now.getTime() - SYNC_INTERVAL_MS) } }],
      },
      include: MANDATE_INCLUDE,
      orderBy: { bankCheckedAt: { sort: 'asc', nulls: 'first' } },
      take: SYNC_BATCH,
    });
    for (const m of due) {
      await this.prisma.mandate.update({ where: { id: m.id }, data: { bankCheckedAt: now } });
      await this.syncWithProcessor(m);
    }
    return due.length === SYNC_BATCH;
  }

  // ── internals ──

  /** Applies the processor's view of a pending mandate the customer took to their bank. */
  private async syncWithProcessor(m: MandateRow): Promise<void> {
    if (m.status !== 'pending' || !m.bank) return;
    const vendor = await this.vendorFor(m);
    const r = vendor ? await vendor.adapter.getMandateStatus(vendor.cred, m.vendorReference!) : null;
    if (!r?.ok || !r.status || r.status === 'pending') return;
    const failure = r.status === 'failed' ? { failureCode: r.failure?.code ?? 'authorisation_failed', failureMessage: r.failure?.message ?? 'The mandate was not authorised.' } : {};
    await this.prisma.$transaction((tx) => this.move(tx, m, r.status as MandateStatus, r.status === 'active' ? { activatedAt: this.clock.now() } : failure));
  }

  /** Registers the mandate with the first processor (routing order) that accepts it, or fails it. */
  private async register(id: string, candidates: { vendorId: string }[]) {
    const m = await this.find(id);
    // Erasure skips pending and active mandates, so a mandate being set up still has its customer.
    if (!m.customerEmail) throw new Error(`Mandate ${id} has no customer email`);
    const customerEmail = m.customerEmail;
    for (const { vendorId } of candidates) {
      const [vendor, cred] = await Promise.all([
        this.prisma.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { adapter: true } }),
        this.secrets.credentialFor(vendorId, m.mode),
      ]);
      if (!cred) continue;
      const result = await this.adapters.get(vendor.adapter as VendorAdapterId).createMandate(cred.credential, {
        mandateId: m.id,
        method: m.method as MandateMethod,
        currency: m.currency as Currency,
        maxAmount: Number(m.maxAmount),
        frequency: m.frequency,
        reference: m.reference,
        customerEmail,
        customerName: m.customerName,
        validUntil: m.validUntil ? isoDay(m.validUntil) : null,
      });
      if (result.kind === 'created') {
        await this.prisma.mandate.update({ where: { id }, data: { vendorId, vendorCredentialId: cred.id, vendorReference: result.vendorReference } });
        return;
      }
      if (result.kind === 'rejected') {
        await this.prisma.$transaction((tx) => this.move(tx, m, 'failed', { vendorId, failureCode: 'processor_declined', failureMessage: result.error }));
        return;
      }
    }
    await this.prisma.$transaction((tx) =>
      this.move(tx, m, 'failed', { failureCode: 'processor_unavailable', failureMessage: 'No mandate processor could accept this mandate. Try again later.' }),
    );
  }

  /** Cancels at the processor (best effort: Payvo stops charging regardless) and records it. */
  private async cancel(m: MandateRow, reason: string, after?: (tx: Db) => Promise<void>) {
    if (!NEXT[m.status].includes('canceled')) throw apiError(409, 'INVALID_STATE', `This mandate is already ${m.status}`);
    const vendor = m.vendorReference ? await this.vendorFor(m) : null;
    if (vendor) {
      const r = await vendor.adapter.cancelMandate(vendor.cred, m.vendorReference!);
      if (!r.ok) this.logger.warn(`Mandate ${m.id}: processor cancel failed (${r.error}); canceled in Payvo`);
    }
    const moved = await this.prisma.$transaction(async (tx) => {
      const ok = await this.move(tx, m, 'canceled', { canceledAt: this.clock.now(), cancelReason: reason });
      if (ok) await after?.(tx);
      return ok;
    });
    if (!moved) throw apiError(409, 'INVALID_STATE', 'This mandate changed status; reload and try again');
  }

  private async expireIfDue(m: MandateRow): Promise<MandateRow> {
    const now = this.clock.now();
    let moved = false;
    if (m.status === 'pending' && m.authoriseBy <= now) {
      moved = await this.prisma.$transaction((tx) =>
        this.move(tx, m, 'failed', { failureCode: 'authorisation_expired', failureMessage: `The customer did not authorise the mandate within ${MANDATE_AUTHORISATION_DAYS} days.` }),
      );
    } else if (m.status === 'active' && m.validUntil && m.validUntil < startOfUtcDay(now)) {
      moved = await this.prisma.$transaction((tx) => this.move(tx, m, 'expired'));
    }
    return moved ? this.find(m.id) : m;
  }

  /** Compare-and-set status change plus the merchant event, in the caller's transaction. */
  private async move(tx: Db, m: { id: string; status: MandateStatus }, to: MandateStatus, data: Prisma.MandateUncheckedUpdateManyInput = {}): Promise<boolean> {
    if (!NEXT[m.status].includes(to)) return false;
    const { count } = await tx.mandate.updateMany({ where: { id: m.id, status: m.status }, data: { ...data, status: to } });
    if (count === 0) return false;
    const type = EVENT_FOR[to];
    if (type) {
      const row = await tx.mandate.findUniqueOrThrow({ where: { id: m.id }, include: MANDATE_INCLUDE });
      await this.outbox.emit(tx, { merchantId: row.merchantId, mode: row.mode, type, data: toMandateView(row, this.env.CHECKOUT_APP_URL) });
    }
    return true;
  }

  private async vendorFor(m: MandateRow) {
    if (!m.vendor || !m.vendorCredentialId || !m.vendorReference) return null;
    const cred = await this.secrets.credentialById(m.vendorCredentialId);
    return cred ? { adapter: this.adapters.get(m.vendor.adapter as VendorAdapterId), cred } : null;
  }

  /** Charges per mandate: how many, how much succeeded, when last. */
  private async charges(ids: string[]): Promise<Map<string, MandateCharges>> {
    if (!ids.length) return new Map();
    const [all, succeeded] = await Promise.all([
      this.prisma.payment.groupBy({ by: ['mandateId'], where: { mandateId: { in: ids } }, _count: { _all: true }, _max: { createdAt: true } }),
      this.prisma.payment.groupBy({ by: ['mandateId'], where: { mandateId: { in: ids }, status: 'succeeded' }, _sum: { amount: true } }),
    ]);
    const sums = new Map(succeeded.map((s) => [s.mandateId, Number(s._sum.amount ?? 0n)]));
    return new Map(
      all.map((a) => [a.mandateId!, { count: a._count._all, succeededAmount: sums.get(a.mandateId) ?? 0, lastChargedAt: a._max.createdAt?.toISOString() ?? null }]),
    );
  }

  private async find(id: string, merchantId?: string): Promise<MandateRow> {
    const m = await this.prisma.mandate.findFirst({ where: { id, ...(merchantId ? { merchantId } : {}) }, include: MANDATE_INCLUDE });
    if (!m) throw notFound('Mandate');
    return m;
  }

  private async findOwned(caller: Owner, id: string): Promise<MandateRow> {
    const m = await this.prisma.mandate.findFirst({ where: { id, ...ownedBy(caller) }, include: MANDATE_INCLUDE });
    if (!m) throw notFound('Mandate');
    return m;
  }

  private findByKey(caller: Owner, idempotencyKey: string) {
    return this.prisma.mandate.findUnique({ where: idempotencyKeyOf(caller, idempotencyKey), include: MANDATE_INCLUDE });
  }

  private replay(existing: MandateRow, requestHash: string): MandateView {
    if (existing.requestHash !== requestHash) throw apiError(422, 'IDEMPOTENCY_MISMATCH', 'This Idempotency-Key was already used with a different request body');
    return toMandateView(existing, this.env.CHECKOUT_APP_URL);
  }
}
