import { Injectable } from '@nestjs/common';
import { Prisma, type Mandate, type Payment } from '@payvo/db';
import { formatMoney, type Currency, type RouteResolution } from '@payvo/schemas';
import type {
  AdminPaymentDetail,
  AdminPaymentPage,
  AdminPaymentQuery,
  PaymentList,
  PaymentListQuery,
  PaymentView,
  PaymentWithAction,
  SimulateOutcome,
  createPaymentSchema,
} from '@payvo/schemas';
import type { z } from 'zod';
import { idempotencyKeyOf, ownedBy, type AccountScope } from '../common/account-scope.js';
import { canonicalJson } from '../common/canonical-json.js';
import { startOfUtcDay } from '../common/dates.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import { publicId } from '../common/ids.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RoutingService } from '../routing/routing.service.js';
import type { MerchantCaller } from '../merchants/merchant-api-keys.service.js';
import { RiskEngine } from '../risk/risk-engine.js';
import { PaymentActions } from './payment-actions.js';
import { PaymentProcessor } from './payment-processor.js';
import { PaymentTransitions } from './payment-transitions.js';
import { ADMIN_INCLUDE, toAdminPaymentDetail, toAdminPaymentView, toPaymentView } from './payment-views.js';
import { PlatformSettings } from '../settings/platform-settings.service.js';

type CreateInput = z.output<typeof createPaymentSchema>;
type Candidates = RouteResolution['candidates'];
const PUBLIC_INCLUDE = { vendor: { select: { adapter: true } } } as const;

/** Whose payment it is: the account and mode of the key (or checkout session, or mandate). */
export type PaymentOwner = AccountScope;

export interface CreateResult<View = PaymentView> {
  payment: View;
  /** True when this Idempotency-Key was seen before and the stored payment is returned. */
  replayed: boolean;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly platform: PlatformSettings,
    private readonly prisma: PrismaService,
    private readonly routing: RoutingService,
    private readonly processor: PaymentProcessor,
    private readonly actions: PaymentActions,
    private readonly transitions: PaymentTransitions,
    private readonly risk: RiskEngine,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
  ) {}

  /**
   * POST /v1/payments. Idempotent per (merchant, mode, Idempotency-Key): a repeat with the same
   * body returns the stored payment without contacting a vendor again; a different body is a 422.
   */
  async create(caller: MerchantCaller, input: CreateInput, idempotencyKey: string): Promise<CreateResult<PaymentWithAction>> {
    const { payment, replayed } = await this.start(caller, input, idempotencyKey);
    return { payment: await this.withNextAction(caller, payment), replayed };
  }

  /** GET /v1/payments/:id: the payment and, while it waits for the customer, their next step. */
  async retrieve(caller: MerchantCaller, id: string): Promise<PaymentWithAction> {
    return this.withNextAction(caller, await this.get(caller, id));
  }

  /** POST /v1/payments/:id/simulate (test mode): what the customer did at the test processor. */
  async simulate(caller: MerchantCaller, id: string, body: SimulateOutcome): Promise<PaymentView> {
    const payment = await this.prisma.payment.findFirst({ where: { id, ...ownedBy(caller), checkoutSessionId: null } });
    if (!payment) throw notFound('Payment');
    await this.actions.simulate(payment, body);
    return this.get(caller, id);
  }

  /**
   * Stores a payment, applies the risk rules, and (unless a rule blocks or holds it) sends it to
   * its vendors in routing order. Shared by the merchant API and hosted checkout (which passes
   * its session id and a per-attempt key).
   */
  async start(owner: PaymentOwner, input: CreateInput, idempotencyKey: string, checkoutSessionId?: string): Promise<CreateResult> {
    await this.platform.assertProcessing(); // Admin → Settings → Maintenance mode
    const requestHash = this.crypto.sha256(canonicalJson(input));
    const existing = await this.findByKey(owner, idempotencyKey);
    if (existing) return this.replay(existing, requestHash);

    // Checked up front so an unroutable payment is a 422 rather than a stored failure.
    const mandate = input.mandateId ? await this.usableMandate(owner, input, input.mandateId) : null;
    const candidates = mandate ? null : await this.candidates(owner, input);
    if (candidates && !candidates.length) {
      throw apiError(422, 'ROUTE_UNAVAILABLE', `${input.method} payments in ${input.currency} are not available in ${input.country} right now`);
    }
    const customerEmail = input.customerEmail ?? mandate?.customerEmail ?? null;
    const risk = await this.risk.evaluate(this.prisma, {
      merchantId: owner.merchantId,
      mode: owner.mode,
      amount: BigInt(input.amount),
      currency: input.currency,
      country: input.country,
      method: input.method,
      customerEmail,
    });

    let payment: Payment;
    try {
      payment = await this.prisma.payment.create({
        data: {
          id: publicId('pay'),
          ...ownedBy(owner),
          amount: BigInt(input.amount),
          currency: input.currency,
          country: input.country,
          method: input.method,
          reference: input.reference,
          description: input.description ?? null,
          customerEmail,
          mandateId: mandate?.id ?? null,
          ...risk,
          returnUrl: input.returnUrl ?? null,
          bank: input.bank ?? null,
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

    if (risk?.riskAction === 'block') {
      await this.prisma.$transaction((tx) =>
        this.transitions.apply(tx, payment, 'failed', { failureCode: 'risk_blocked', failureMessage: 'This payment was declined.' }),
      );
    } else if (risk?.riskAction === 'review' && risk.reviewStatus !== 'approved') {
      await this.prisma.$transaction((tx) => this.transitions.apply(tx, payment, 'in_review', { reviewStatus: 'pending' }));
    } else {
      await this.dispatch(payment, candidates ?? undefined);
    }
    return { payment: await this.get(owner, payment.id), replayed: false };
  }

  /**
   * Sends a stored payment to a processor: the mandate's for an eGIRO / NACH charge, otherwise
   * the route (resolved now unless given). Also used when staff approve a held payment.
   */
  async dispatch(payment: Payment, candidates?: Candidates): Promise<void> {
    if (payment.mandateId) {
      const mandate = await this.prisma.mandate.findUniqueOrThrow({ where: { id: payment.mandateId } });
      if (mandate.status !== 'active' || !mandate.vendorId || !mandate.vendorReference) {
        await this.prisma.$transaction((tx) =>
          this.transitions.apply(tx, payment, 'failed', { failureCode: 'mandate_inactive', failureMessage: 'The mandate is no longer active.' }),
        );
        return;
      }
      return this.processor.process(payment, [{ vendorId: mandate.vendorId, name: '', as: 'primary' }], mandate.vendorReference);
    }
    // No candidates left (e.g. a vendor disabled while the payment was held) fails it as unavailable.
    await this.processor.process(payment, candidates ?? (await this.candidates(payment, payment)));
  }

  async get(caller: PaymentOwner, id: string): Promise<PaymentView> {
    const p = await this.prisma.payment.findFirst({ where: { id, ...ownedBy(caller) }, include: PUBLIC_INCLUDE });
    if (!p) throw notFound('Payment');
    return toPaymentView(p);
  }

  /** Newest first; page with `startingAfter=<last id>`. */
  async list(caller: MerchantCaller, q: PaymentListQuery): Promise<PaymentList> {
    const rows = await this.prisma.payment.findMany({
      where: { ...ownedBy(caller), ...(q.status ? { status: q.status } : {}) },
      include: PUBLIC_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.startingAfter ? await this.cursorFor(caller, q.startingAfter) : {}),
    });
    return { object: 'list', data: rows.slice(0, q.limit).map(toPaymentView), hasMore: rows.length > q.limit };
  }

  async adminList(q: AdminPaymentQuery): Promise<AdminPaymentPage> {
    const rows = await this.prisma.payment.findMany({
      where: { ...(q.merchantId ? { merchantId: q.merchantId } : {}), ...(q.accountId ? { accountId: q.accountId } : {}), ...(q.mode ? { mode: q.mode } : {}), ...(q.status ? { status: q.status } : {}) },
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

  /**
   * Adds the customer's next step to an API payment that is waiting for them. Hosted checkout's
   * payments are completed on the checkout page, and mandate charges need no customer, so neither
   * has one. A vendor that can't be reached leaves it null: retrieving the payment again retries.
   */
  private async withNextAction(caller: PaymentOwner, view: PaymentView): Promise<PaymentWithAction> {
    if (view.status !== 'pending' || view.checkoutSessionId || view.mandateId) return { ...view, nextAction: null };
    const payment = await this.prisma.payment.findUniqueOrThrow({ where: { id: view.id } });
    const step = await this.actions.next(payment, payment.returnUrl);
    if (step.kind === 'action') return { ...view, nextAction: step.action };
    // `none` may mean the vendor just refused it (now failed): return the current state.
    return { ...(step.kind === 'none' ? await this.get(caller, view.id) : view), nextAction: null };
  }

  private async candidates(owner: PaymentOwner, p: Pick<CreateInput, 'country' | 'method' | 'currency'> | Payment): Promise<Candidates> {
    const route = await this.routing.resolve({ country: p.country as CreateInput['country'], method: p.method as CreateInput['method'], currency: p.currency as Currency, mode: owner.mode });
    return route.candidates;
  }

  /** The mandate must belong to the caller, be active and in date, and cover this charge. */
  private async usableMandate(owner: PaymentOwner, input: CreateInput, mandateId: string): Promise<Mandate> {
    const mandate = await this.prisma.mandate.findFirst({ where: { id: mandateId, ...ownedBy(owner) } });
    const unusable = (message: string) => apiError(422, 'MANDATE_UNUSABLE', message);
    if (!mandate) throw notFound('Mandate');
    if (mandate.status !== 'active') throw unusable(`This mandate is ${mandate.status}, not active`);
    if (mandate.validUntil && mandate.validUntil.getTime() < startOfUtcDay(this.clock.now()).getTime()) throw unusable('This mandate has passed its end date');
    if (mandate.method !== input.method) throw unusable(`This mandate is for ${mandate.method}, not ${input.method}`);
    if (mandate.currency !== input.currency) throw unusable(`This mandate is in ${mandate.currency}`);
    if (BigInt(input.amount) > mandate.maxAmount) {
      throw unusable(`The amount is above the mandate's maximum of ${formatMoney(Number(mandate.maxAmount), mandate.currency as Currency)}`);
    }
    return mandate;
  }

  private findByKey(caller: PaymentOwner, idempotencyKey: string) {
    return this.prisma.payment.findUnique({
      where: idempotencyKeyOf(caller, idempotencyKey),
      include: PUBLIC_INCLUDE,
    });
  }

  private replay(existing: NonNullable<Awaited<ReturnType<PaymentsService['findByKey']>>>, requestHash: string): CreateResult {
    if (existing.requestHash !== requestHash) {
      throw apiError(422, 'IDEMPOTENCY_MISMATCH', 'This Idempotency-Key was already used with a different request body');
    }
    return { payment: toPaymentView(existing), replayed: true };
  }

  /** Cursor must belong to the caller, or it would leak another account's payment existence. */
  private async cursorFor(caller: MerchantCaller, id: string) {
    const owned = await this.prisma.payment.findFirst({ where: { id, ...ownedBy(caller) }, select: { id: true } });
    if (!owned) throw apiError(400, 'VALIDATION_FAILED', 'Unknown startingAfter payment');
    return { cursor: { id }, skip: 1 };
  }
}
