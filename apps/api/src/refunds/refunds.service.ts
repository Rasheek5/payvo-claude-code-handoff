import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type Payment, type Refund } from '@payvo/db';
import {
  formatMoney,
  type AdminRefundPage,
  type AdminRefundQuery,
  type AdminRefundView,
  type Currency,
  type RefundList,
  type RefundListQuery,
  type RefundView,
  type VendorAdapterId,
  createRefundSchema,
  adminRefundSchema,
} from '@payvo/schemas';
import type { z } from 'zod';
import type { Actor } from '../audit/audit.service.js';
import { AuditService } from '../audit/audit.service.js';
import { idempotencyKeyOf, ownedBy, type AccountScope } from '../common/account-scope.js';
import { canonicalJson } from '../common/canonical-json.js';
import { Clock } from '../common/clock.js';
import { addDays } from '../common/dates.js';
import { apiError, notFound } from '../common/errors.js';
import { publicId } from '../common/ids.js';
import type { RequestMeta } from '../common/request-meta.js';
import { CryptoService } from '../crypto/crypto.service.js';
import type { MerchantCaller } from '../merchants/merchant-api-keys.service.js';
import { OutboxService } from '../webhooks/outbox.service.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { AdapterRegistry } from '../vendors/adapters/adapter-registry.js';
import { VendorSecrets } from '../vendors/vendor-secrets.service.js';
import { RefundTransitions } from './refund-transitions.js';
import { ADMIN_REFUND_INCLUDE, toAdminRefundView, toRefundView, type AdminRefundRow } from './refund-views.js';
import { PlatformSettings } from '../settings/platform-settings.service.js';

type CreateInput = z.output<typeof createRefundSchema>;
type AdminInput = z.output<typeof adminRefundSchema>;

/** Vendor calls that fail temporarily are retried after these delays (minutes), then the refund fails. */
const RETRY_MINUTES = [1, 5, 30, 120];
/** A vendor that accepted a refund as pending is asked again after this long. */
const SYNC_MINUTES = 15;
/** A worker holds a refund this long while it talks to the vendor, so two never call at once. */
const LEASE_MINUTES = 5;
const DUE_BATCH = 50;

/** Who asks for the refund: the payment's own account (API key or admin). */
interface Requester extends AccountScope {
  keyId?: string;
  adminId?: string;
  idempotencyKey?: string;
  requestHash?: string;
}

/**
 * Refunds (owner decision 2026-12-13: API and admin, no approval; sent to the vendor at once).
 * The payment row is locked while the refundable amount is checked and reserved, so concurrent
 * refunds can never add up to more than the payment. The vendor call happens after commit;
 * temporary failures are retried by RefundJobs.
 */
@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly platform: PlatformSettings,
    private readonly prisma: PrismaService,
    private readonly adapters: AdapterRegistry,
    private readonly secrets: VendorSecrets,
    private readonly transitions: RefundTransitions,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
  ) {}

  // ── merchant API ──

  /** POST /v1/refunds. Idempotent per (account, mode, Idempotency-Key), like payments. */
  async create(caller: MerchantCaller, input: CreateInput, idempotencyKey: string): Promise<{ refund: RefundView; replayed: boolean }> {
    await this.platform.assertProcessing(); // Admin → Settings → Maintenance mode
    const requestHash = this.crypto.sha256(canonicalJson(input));
    const existing = await this.findByKey(caller, idempotencyKey);
    if (existing) return { refund: this.replay(existing, requestHash), replayed: true };

    let refund: Refund;
    try {
      refund = await this.reserve(input.paymentId, input, { ...caller, idempotencyKey, requestHash }, input.metadata ?? {});
    } catch (e) {
      // A concurrent request with the same key won.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        return { refund: this.replay((await this.findByKey(caller, idempotencyKey))!, requestHash), replayed: true };
      }
      throw e;
    }
    return { refund: toRefundView(await this.execute(refund.id)), replayed: false };
  }

  async get(caller: AccountScope, id: string): Promise<RefundView> {
    const r = await this.prisma.refund.findFirst({ where: { id, ...ownedBy(caller) } });
    if (!r) throw notFound('Refund');
    return toRefundView(r);
  }

  async list(caller: AccountScope, q: RefundListQuery): Promise<RefundList> {
    const where = { ...ownedBy(caller), ...(q.paymentId ? { paymentId: q.paymentId } : {}) };
    let cursor = {};
    if (q.startingAfter) {
      const owned = await this.prisma.refund.findFirst({ where: { id: q.startingAfter, ...ownedBy(caller) }, select: { id: true } });
      if (!owned) throw apiError(400, 'VALIDATION_FAILED', 'Unknown startingAfter refund');
      cursor = { cursor: { id: q.startingAfter }, skip: 1 };
    }
    const rows = await this.prisma.refund.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.limit + 1, ...cursor });
    return { object: 'list', data: rows.slice(0, q.limit).map(toRefundView), hasMore: rows.length > q.limit };
  }

  // ── admin ──

  /** Admin → payment → Refund. Same rules as the API; audited. */
  async createForAdmin(paymentId: string, input: AdminInput, actor: Actor, meta: RequestMeta): Promise<AdminRefundView> {
    await this.platform.assertProcessing(); // Admin → Settings → Maintenance mode
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, select: { merchantId: true, accountId: true, mode: true } });
    if (!payment) throw notFound('Payment');
    const refund = await this.reserve(paymentId, input, { ...payment, adminId: actor.id ?? undefined }, {}, async (tx, r) =>
      this.audit.record(
        { actor, merchantId: payment.merchantId, action: 'refund.created', entityType: 'Refund', entityId: r.id, after: { paymentId, amount: Number(r.amount), currency: r.currency, reason: r.reason }, meta },
        tx,
      ),
    );
    await this.execute(refund.id);
    return this.adminGet(refund.id);
  }

  /**
   * Refunds for a panel: all merchants, or one (`q.merchantId`). The merchant panel passes
   * `staffNames: false` so refunds made by Payvo staff read "Payvo support".
   */
  async adminList(q: AdminRefundQuery, { staffNames = true }: { staffNames?: boolean } = {}): Promise<AdminRefundPage> {
    const since = addDays(this.clock.now(), -30);
    const merchant = q.merchantId ? { merchantId: q.merchantId } : {};
    const [rows, pending, succeeded30d, failed30d] = await Promise.all([
      this.prisma.refund.findMany({
        where: { ...(q.status ? { status: q.status } : {}), ...merchant, ...(q.paymentId ? { paymentId: q.paymentId } : {}) },
        include: ADMIN_REFUND_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: q.limit + 1,
        ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      }),
      this.prisma.refund.count({ where: { ...merchant, status: 'pending' } }),
      this.prisma.refund.count({ where: { ...merchant, status: 'succeeded', createdAt: { gte: since } } }),
      this.prisma.refund.count({ where: { ...merchant, status: 'failed', createdAt: { gte: since } } }),
    ]);
    const page = rows.slice(0, q.limit);
    const data = await this.adminViews(page, staffNames);
    return { stats: { pending, succeeded30d, failed30d }, data, nextCursor: rows.length > q.limit ? page.at(-1)!.id : null };
  }

  async adminGet(id: string): Promise<AdminRefundView> {
    const r = await this.prisma.refund.findUnique({ where: { id }, include: ADMIN_REFUND_INCLUDE });
    if (!r) throw notFound('Refund');
    return (await this.adminViews([r]))[0]!;
  }

  /** Who asked for each refund: staff names and API key labels. */
  async adminViews(rows: AdminRefundRow[], staffNames = true): Promise<AdminRefundView[]> {
    const adminIds = staffNames ? [...new Set(rows.flatMap((r) => (r.createdByAdminId ? [r.createdByAdminId] : [])))] : [];
    const keyIds = [...new Set(rows.flatMap((r) => (r.createdByKeyId ? [r.createdByKeyId] : [])))];
    const [admins, keys] = await Promise.all([
      adminIds.length ? this.prisma.adminUser.findMany({ where: { id: { in: adminIds } }, select: { id: true, fullName: true, email: true } }) : [],
      keyIds.length ? this.prisma.merchantApiKey.findMany({ where: { id: { in: keyIds } }, select: { id: true, label: true } }) : [],
    ]);
    const names = new Map<string, string>([...admins.map((a) => [a.id, a.fullName ?? a.email] as const), ...keys.map((k) => [k.id, `API key “${k.label}”`] as const)]);
    return rows.map((r) => toAdminRefundView(r, names));
  }

  // ── vendor side (also used by RefundJobs) ──

  /**
   * Refunds whose vendor call is due: new ones not sent yet, temporary failures, pending ones to
   * re-check. Returns true when a full batch ran (there may be more).
   */
  async runDue(): Promise<boolean> {
    const due = await this.prisma.refund.findMany({
      where: { status: 'pending', nextAttemptAt: { lte: this.clock.now() } },
      orderBy: { nextAttemptAt: 'asc' },
      take: DUE_BATCH,
      select: { id: true },
    });
    for (const { id } of due) await this.execute(id);
    return due.length === DUE_BATCH;
  }

  /**
   * Sends a pending refund to the vendor, or asks for its status if the vendor already has it.
   * Claims the refund first (moves nextAttemptAt forward) so only one caller talks to the vendor.
   */
  async execute(refundId: string): Promise<Refund> {
    const now = this.clock.now();
    const row = await this.prisma.refund.findUniqueOrThrow({ where: { id: refundId } });
    if (row.status !== 'pending' || !row.nextAttemptAt || row.nextAttemptAt > now) return row;
    const { count } = await this.prisma.refund.updateMany({
      where: { id: refundId, status: 'pending', nextAttemptAt: row.nextAttemptAt },
      data: { nextAttemptAt: addMinutes(now, LEASE_MINUTES) },
    });
    if (count === 0) return this.prisma.refund.findUniqueOrThrow({ where: { id: refundId } });

    try {
      if (row.vendorReference) await this.sync(row);
      else await this.send(row);
    } catch (e) {
      // Unexpected (e.g. database) errors: the lease expires and the job tries again.
      this.logger.error(`Refund ${refundId} vendor step failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    return this.prisma.refund.findUniqueOrThrow({ where: { id: refundId } });
  }

  private async send(refund: Refund) {
    const payment = await this.prisma.payment.findUniqueOrThrow({ where: { id: refund.paymentId } });
    const vendor = payment.vendorId ? await this.prisma.vendor.findUnique({ where: { id: payment.vendorId }, select: { adapter: true } }) : null;
    const cred = payment.vendorCredentialId ? await this.secrets.credentialById(payment.vendorCredentialId) : null;
    if (!vendor || !cred || !payment.vendorReference) return this.retryLater(refund, 'The credential that took this payment is no longer usable');

    const result = await this.adapters.get(vendor.adapter as VendorAdapterId).refund(cred, {
      refundId: refund.id,
      paymentReference: payment.vendorReference,
      amount: Number(refund.amount),
      currency: refund.currency as Currency,
      reason: refund.reason as CreateInput['reason'],
    });
    if (result.kind === 'retryable_error') return this.retryLater(refund, result.error);
    if (result.kind === 'rejected') {
      await this.prisma.$transaction((tx) => this.transitions.finish(tx, refund.id, 'failed', { failureCode: 'processor_declined', failureMessage: result.error }));
      return;
    }
    if (result.status === 'succeeded') {
      await this.prisma.$transaction((tx) => this.transitions.finish(tx, refund.id, 'succeeded', { vendorReference: result.vendorReference }));
    } else {
      await this.prisma.refund.update({ where: { id: refund.id }, data: { vendorReference: result.vendorReference, nextAttemptAt: addMinutes(this.clock.now(), SYNC_MINUTES) } });
    }
  }

  private async sync(refund: Refund) {
    const payment = await this.prisma.payment.findUniqueOrThrow({ where: { id: refund.paymentId }, select: { vendorId: true, vendorCredentialId: true } });
    const vendor = payment.vendorId ? await this.prisma.vendor.findUnique({ where: { id: payment.vendorId }, select: { adapter: true } }) : null;
    const cred = payment.vendorCredentialId ? await this.secrets.credentialById(payment.vendorCredentialId) : null;
    const result = vendor && cred ? await this.adapters.get(vendor.adapter as VendorAdapterId).getRefundStatus(cred, refund.vendorReference!) : null;
    if (result?.ok && (result.status === 'succeeded' || result.status === 'failed')) {
      const failure = result.status === 'failed' ? { failureCode: result.failure?.code ?? 'refund_failed', failureMessage: result.failure?.message ?? 'The refund failed' } : {};
      await this.prisma.$transaction((tx) => this.transitions.finish(tx, refund.id, result.status as 'succeeded' | 'failed', failure));
      return;
    }
    // Still pending at the vendor (webhooks usually arrive first): look again later.
    await this.prisma.refund.update({ where: { id: refund.id }, data: { nextAttemptAt: addMinutes(this.clock.now(), SYNC_MINUTES) } });
  }

  private async retryLater(refund: Refund, error: string) {
    const attempts = refund.attempts + 1;
    if (attempts > RETRY_MINUTES.length) {
      await this.prisma.$transaction((tx) =>
        this.transitions.finish(tx, refund.id, 'failed', { failureCode: 'processor_unavailable', failureMessage: `The processor could not be reached: ${error}` }),
      );
      return;
    }
    await this.prisma.refund.update({
      where: { id: refund.id },
      data: { attempts, failureMessage: error, nextAttemptAt: addMinutes(this.clock.now(), RETRY_MINUTES[attempts - 1]!) },
    });
  }

  // ── internals ──

  /**
   * Checks the payment can take this refund and reserves the amount, under a row lock on the
   * payment, then stores the refund (due for its vendor call now) and the refund.created event.
   */
  private async reserve(
    paymentId: string,
    input: Pick<CreateInput, 'amount' | 'reason' | 'note'>,
    by: Requester,
    metadata: Record<string, string>,
    after?: (tx: Db, refund: Refund) => Promise<void>,
  ): Promise<Refund> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Payment" WHERE "id" = ${paymentId} FOR UPDATE`;
      const payment = await tx.payment.findFirst({ where: { id: paymentId, ...ownedBy(by) } });
      if (!payment) throw notFound('Payment');
      const amount = this.refundableAmount(payment, input.amount);
      const now = this.clock.now();
      const refund = await tx.refund.create({
        data: {
          id: publicId('re'),
          ...ownedBy(payment),
          paymentId,
          amount,
          currency: payment.currency,
          reason: input.reason,
          note: input.note ?? null,
          metadata,
          vendorId: payment.vendorId,
          vendorCredentialId: payment.vendorCredentialId,
          idempotencyKey: by.idempotencyKey ?? null,
          requestHash: by.requestHash ?? null,
          createdByKeyId: by.keyId ?? null,
          createdByAdminId: by.adminId ?? null,
          nextAttemptAt: now,
          createdAt: now,
        },
      });
      await tx.payment.update({ where: { id: paymentId }, data: { amountRefunded: { increment: amount } } });
      await this.outbox.emit(tx, { merchantId: refund.merchantId, mode: refund.mode, type: 'refund.created', data: toRefundView(refund) });
      await after?.(tx, refund);
      return refund;
    });
  }

  /** The amount to refund: as asked, or everything not yet refunded. */
  private refundableAmount(payment: Payment, requested: number | undefined): bigint {
    if (payment.status !== 'succeeded') throw apiError(409, 'REFUND_NOT_ALLOWED', 'Only succeeded payments can be refunded');
    if (!payment.vendorReference) throw apiError(409, 'REFUND_NOT_ALLOWED', 'This payment has no processor reference to refund');
    const left = payment.amount - payment.amountRefunded;
    if (left <= 0n) throw apiError(409, 'REFUND_NOT_ALLOWED', 'This payment is already fully refunded');
    const amount = requested === undefined ? left : BigInt(requested);
    if (amount > left) {
      throw apiError(422, 'REFUND_TOO_LARGE', `At most ${formatMoney(Number(left), payment.currency as Currency)} can still be refunded`, {
        issues: [{ path: 'amount', message: 'More than is left to refund' }],
      });
    }
    return amount;
  }

  private findByKey(caller: AccountScope, idempotencyKey: string) {
    return this.prisma.refund.findUnique({ where: idempotencyKeyOf(caller, idempotencyKey) });
  }

  private replay(existing: Refund, requestHash: string): RefundView {
    if (existing.requestHash !== requestHash) throw apiError(422, 'IDEMPOTENCY_MISMATCH', 'This Idempotency-Key was already used with a different request body');
    return toRefundView(existing);
  }
}

const addMinutes = (at: Date, minutes: number) => new Date(at.getTime() + minutes * 60_000);
