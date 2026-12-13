import { Injectable } from '@nestjs/common';
import { Prisma } from '@payvo/db';
import type {
  AdminPaymentDetail,
  AdminPaymentPage,
  AdminPaymentQuery,
  PaymentList,
  PaymentListQuery,
  PaymentView,
  createPaymentSchema,
} from '@payvo/schemas';
import type { z } from 'zod';
import { canonicalJson } from '../common/canonical-json.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import { publicId } from '../common/ids.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RoutingService } from '../routing/routing.service.js';
import type { MerchantCaller } from '../merchants/merchant-api-keys.service.js';
import { PaymentProcessor } from './payment-processor.js';
import { ADMIN_INCLUDE, toAdminPaymentDetail, toAdminPaymentView, toPaymentView } from './payment-views.js';

type CreateInput = z.output<typeof createPaymentSchema>;
const PUBLIC_INCLUDE = { vendor: { select: { adapter: true } } } as const;

/** Whose payment it is: the merchant and the mode of the key (or checkout session). */
export type PaymentOwner = Pick<MerchantCaller, 'merchantId' | 'mode'>;

export interface CreateResult {
  payment: PaymentView;
  /** True when this Idempotency-Key was seen before and the stored payment is returned. */
  replayed: boolean;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly routing: RoutingService,
    private readonly processor: PaymentProcessor,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
  ) {}

  /**
   * POST /v1/payments. Idempotent per (merchant, mode, Idempotency-Key): a repeat with the same
   * body returns the stored payment without contacting a vendor again; a different body is a 422.
   */
  create(caller: MerchantCaller, input: CreateInput, idempotencyKey: string): Promise<CreateResult> {
    return this.start(caller, input, idempotencyKey);
  }

  /**
   * Stores a payment and sends it to its vendors in routing order. Shared by the merchant API and
   * hosted checkout (which passes its session id and a per-attempt key).
   */
  async start(owner: PaymentOwner, input: CreateInput, idempotencyKey: string, checkoutSessionId?: string): Promise<CreateResult> {
    const requestHash = this.crypto.sha256(canonicalJson(input));
    const existing = await this.findByKey(owner, idempotencyKey);
    if (existing) return this.replay(existing, requestHash);

    const route = await this.routing.resolve({ country: input.country, method: input.method, currency: input.currency, mode: owner.mode });
    if (!route.candidates.length) {
      throw apiError(422, 'ROUTE_UNAVAILABLE', `${input.method} payments in ${input.currency} are not available in ${input.country} right now`);
    }

    let payment;
    try {
      payment = await this.prisma.payment.create({
        data: {
          id: publicId('pay'),
          merchantId: owner.merchantId,
          mode: owner.mode,
          amount: BigInt(input.amount),
          currency: input.currency,
          country: input.country,
          method: input.method,
          reference: input.reference,
          description: input.description ?? null,
          customerEmail: input.customerEmail ?? null,
          returnUrl: input.returnUrl ?? null,
          metadata: input.metadata ?? {},
          idempotencyKey,
          requestHash,
          checkoutSessionId: checkoutSessionId ?? null,
          createdAt: this.clock.now(),
        },
      });
    } catch (e) {
      // A concurrent request with the same key won the insert.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        return this.replay((await this.findByKey(owner, idempotencyKey))!, requestHash);
      }
      throw e;
    }

    await this.processor.process(payment, route.candidates);
    return { payment: await this.get(owner, payment.id), replayed: false };
  }

  async get(caller: PaymentOwner, id: string): Promise<PaymentView> {
    const p = await this.prisma.payment.findFirst({ where: { id, merchantId: caller.merchantId, mode: caller.mode }, include: PUBLIC_INCLUDE });
    if (!p) throw notFound('Payment');
    return toPaymentView(p);
  }

  /** Newest first; page with `startingAfter=<last id>`. */
  async list(caller: MerchantCaller, q: PaymentListQuery): Promise<PaymentList> {
    const rows = await this.prisma.payment.findMany({
      where: { merchantId: caller.merchantId, mode: caller.mode, ...(q.status ? { status: q.status } : {}) },
      include: PUBLIC_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.startingAfter ? await this.cursorFor(caller, q.startingAfter) : {}),
    });
    return { object: 'list', data: rows.slice(0, q.limit).map(toPaymentView), hasMore: rows.length > q.limit };
  }

  async adminList(q: AdminPaymentQuery): Promise<AdminPaymentPage> {
    const rows = await this.prisma.payment.findMany({
      where: { ...(q.merchantId ? { merchantId: q.merchantId } : {}), ...(q.mode ? { mode: q.mode } : {}), ...(q.status ? { status: q.status } : {}) },
      include: ADMIN_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, q.limit);
    return { data: page.map(toAdminPaymentView), nextCursor: rows.length > q.limit ? page.at(-1)!.id : null };
  }

  async adminGet(id: string): Promise<AdminPaymentDetail> {
    const p = await this.prisma.payment.findUnique({ where: { id }, include: { ...ADMIN_INCLUDE, attempts: { orderBy: { createdAt: 'asc' } } } });
    if (!p) throw notFound('Payment');
    const vendors = await this.prisma.vendor.findMany({ where: { id: { in: p.attempts.map((a) => a.vendorId) } }, select: { id: true, name: true } });
    return toAdminPaymentDetail(p, p.attempts, new Map(vendors.map((v) => [v.id, v.name])));
  }

  private findByKey(caller: PaymentOwner, idempotencyKey: string) {
    return this.prisma.payment.findUnique({
      where: { merchantId_mode_idempotencyKey: { merchantId: caller.merchantId, mode: caller.mode, idempotencyKey } },
      include: PUBLIC_INCLUDE,
    });
  }

  private replay(existing: NonNullable<Awaited<ReturnType<PaymentsService['findByKey']>>>, requestHash: string): CreateResult {
    if (existing.requestHash !== requestHash) {
      throw apiError(422, 'IDEMPOTENCY_MISMATCH', 'This Idempotency-Key was already used with a different request body');
    }
    return { payment: toPaymentView(existing), replayed: true };
  }

  /** Cursor must belong to the caller, or it would leak another merchant's payment existence. */
  private async cursorFor(caller: MerchantCaller, id: string) {
    const owned = await this.prisma.payment.findFirst({ where: { id, merchantId: caller.merchantId, mode: caller.mode }, select: { id: true } });
    if (!owned) throw apiError(400, 'VALIDATION_FAILED', 'Unknown startingAfter payment');
    return { cursor: { id }, skip: 1 };
  }
}
