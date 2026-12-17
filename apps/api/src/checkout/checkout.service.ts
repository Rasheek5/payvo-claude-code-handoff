import { Inject, Injectable } from '@nestjs/common';
import { Prisma, type CheckoutSession, type Payment } from '@payvo/db';
import {
  CHECKOUT_BANKS,
  CHECKOUT_METHODS,
  CHECKOUT_SESSION_ID_PATTERN,
  COUNTRY_METHODS,
  isBankMethod,
  type CheckoutAction,
  type CheckoutMethod,
  type CheckoutSdkResult,
  type CheckoutSessionView,
  type Country,
  type Currency,
  type PaymentStatus,
  type PublicCheckoutView,
  type SimulateOutcome,
  type StartCheckoutPayment,
  type StartCheckoutPaymentResult,
  type VendorAdapterId,
  type createCheckoutSessionSchema,
} from '@payvo/schemas';
import type { z } from 'zod';
import { idempotencyKeyOf, ownedBy, type AccountScope } from '../common/account-scope.js';
import { canonicalJson } from '../common/canonical-json.js';
import { Clock } from '../common/clock.js';
import { apiError, notFound } from '../common/errors.js';
import { publicId } from '../common/ids.js';
import { ENV, type Env } from '../config/env.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { clientSecretContext } from '../payments/payment-processor.js';
import { PaymentTransitions } from '../payments/payment-transitions.js';
import { PaymentsService, type PaymentOwner } from '../payments/payments.service.js';
import { logoUrlOf } from '../merchant-profile/logo.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RoutingService } from '../routing/routing.service.js';
import { SecretBox } from '../secrets/secret-box.service.js';
import { AdapterRegistry } from '../vendors/adapters/adapter-registry.js';
import { VendorSecrets } from '../vendors/vendor-secrets.service.js';
import { OutboxService } from '../webhooks/outbox.service.js';
import { checkoutUrl, toCheckoutSessionView } from './checkout-views.js';
import { PlatformSettings } from '../settings/platform-settings.service.js';

/** Payments the customer has started that may still succeed without them. */
const UNDERWAY = ['pending', 'processing', 'in_review'] satisfies PaymentStatus[];

type CreateInput = z.output<typeof createCheckoutSessionSchema>;

/** Public session ids: `cs_` + 20 base64url chars (publicId). Junk is rejected before any query. */
/** Payment attempts one session may make; stops a leaked session id being used to spam processors. */
export const MAX_ATTEMPTS_PER_SESSION = 20;
/** Minimum time between vendor status calls for one payment, however often the page asks. */
const SYNC_INTERVAL_MS = 5_000;

const SIMULATED_FAILURES: Record<NonNullable<SimulateOutcome['failureCode']>, string> = {
  card_declined: 'Your bank declined the transaction. Try a different card or payment method.',
  insufficient_funds: 'The account has insufficient funds.',
  upi_declined: 'The payment was declined in your UPI app.',
  bank_declined: 'Your bank declined the payment.',
};

/**
 * Hosted checkout. Merchants create a session (POST /v1/checkout/sessions) and send the customer
 * to its URL; the page then reads the session, starts payments and follows them to the end
 * through the public routes here.
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly platform: PlatformSettings,
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly transitions: PaymentTransitions,
    private readonly routing: RoutingService,
    private readonly adapters: AdapterRegistry,
    private readonly secrets: VendorSecrets,
    private readonly box: SecretBox,
    private readonly outbox: OutboxService,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  // ── Merchant API ──

  /**
   * Idempotent per (account, mode, Idempotency-Key), like POST /v1/payments. `invoiceId` is
   * internal: set when Payvo collects one of its own invoices (never from the merchant API).
   */
  async create(caller: PaymentOwner, input: CreateInput, idempotencyKey: string, invoiceId?: string): Promise<{ session: CheckoutSessionView; replayed: boolean }> {
    await this.platform.assertProcessing(); // Admin → Settings → Maintenance mode
    const requestHash = this.crypto.sha256(canonicalJson(input));
    const key = idempotencyKeyOf(caller, idempotencyKey);
    const replay = (s: CheckoutSession) => {
      if (s.requestHash !== requestHash) throw apiError(422, 'IDEMPOTENCY_MISMATCH', 'This Idempotency-Key was already used with a different request body');
      return { session: this.view(s), replayed: true };
    };
    const existing = await this.prisma.checkoutSession.findUnique({ where: key });
    if (existing) return replay(existing);

    const now = this.clock.now();
    try {
      const session = await this.prisma.checkoutSession.create({
        data: {
          id: publicId('cs'),
          ...ownedBy(caller),
          amount: BigInt(input.amount),
          currency: input.currency,
          country: input.country,
          reference: input.reference,
          description: input.description ?? null,
          customerEmail: input.customerEmail ?? null,
          methods: input.methods ?? [],
          successUrl: input.successUrl,
          cancelUrl: input.cancelUrl,
          metadata: input.metadata ?? {},
          idempotencyKey,
          requestHash,
          invoiceId: invoiceId ?? null,
          expiresAt: new Date(now.getTime() + input.expiresInMinutes * 60_000),
          createdAt: now,
        },
      });
      return { session: this.view(session), replayed: false };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return replay((await this.prisma.checkoutSession.findUnique({ where: key }))!);
      throw e;
    }
  }

  async getForMerchant(caller: AccountScope, id: string): Promise<CheckoutSessionView> {
    const s = await this.prisma.checkoutSession.findFirst({ where: { id, ...ownedBy(caller) } });
    if (!s) throw notFound('Checkout session');
    return this.view(await this.expireIfDue(s));
  }

  // ── Hosted page (public; the session id is the credential) ──

  /**
   * `paymentId` focuses the view on that payment (the one just started, synced or simulated);
   * otherwise it shows the payment that completed the session, else the latest attempt.
   */
  async publicView(id: string, paymentId?: string): Promise<PublicCheckoutView> {
    const session = await this.expireIfDue(await this.findSession(id));
    const focus = session.paymentId ?? paymentId;
    const [merchant, latest, methods] = await Promise.all([
      this.prisma.merchant.findUniqueOrThrow({ where: { id: session.merchantId }, select: { id: true, legalName: true, logoUpdatedAt: true } }),
      focus
        ? this.prisma.payment.findFirst({ where: { id: focus, checkoutSessionId: id } })
        : this.prisma.payment.findFirst({ where: { checkoutSessionId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      session.status === 'open' ? this.availableMethods(session) : Promise.resolve([]),
    ]);
    return {
      id: session.id,
      mode: session.mode,
      status: session.status,
      merchant: { name: merchant.legalName, website: hostOf(session.successUrl), logoUrl: logoUrlOf(merchant) },
      amount: Number(session.amount),
      currency: session.currency as Currency,
      country: session.country as Country,
      reference: session.reference,
      description: session.description,
      methods,
      expiresAt: session.expiresAt.toISOString(),
      successUrl: session.successUrl,
      cancelUrl: session.cancelUrl,
      payment: latest && {
        id: latest.id,
        method: latest.method as CheckoutMethod,
        status: latest.status,
        failure: latest.failureCode ? { code: latest.failureCode, message: latest.failureMessage ?? '' } : null,
        createdAt: latest.createdAt.toISOString(),
      },
    };
  }

  /**
   * Starts (or, for a repeated attemptKey, resumes) a payment with the chosen method and returns
   * what the page must do to complete it with the processor that accepted it.
   */
  async startPayment(id: string, body: StartCheckoutPayment): Promise<StartCheckoutPaymentResult> {
    const session = await this.openSessionOrThrow(id);
    if (!(await this.availableMethods(session)).includes(body.method)) {
      throw apiError(422, 'METHOD_UNAVAILABLE', 'This payment method is not available for this checkout');
    }
    const bank = isBankMethod(body.method) ? body.bank : undefined;
    if (isBankMethod(body.method) && !CHECKOUT_BANKS[body.method].some((b) => b.id === bank)) {
      throw apiError(400, 'VALIDATION_FAILED', 'Choose your bank', { issues: [{ path: 'bank', message: 'Choose your bank' }] });
    }

    const owner: PaymentOwner = { merchantId: session.merchantId, accountId: session.accountId, mode: session.mode };
    const idempotencyKey = `checkout:${id}:${body.attemptKey}`;
    if ((await this.prisma.payment.count({ where: { checkoutSessionId: id } })) >= MAX_ATTEMPTS_PER_SESSION) {
      const repeat = await this.prisma.payment.findFirst({ where: { checkoutSessionId: id, idempotencyKey }, select: { id: true } });
      if (!repeat) throw apiError(429, 'TOO_MANY_ATTEMPTS', 'Too many payment attempts for this checkout. Please start a new checkout.');
    }
    const { payment: view } = await this.payments.start(
      owner,
      {
        amount: Number(session.amount),
        currency: session.currency as Currency,
        country: session.country as Country,
        method: body.method,
        reference: session.reference,
        description: session.description ?? undefined,
        customerEmail: session.customerEmail ?? undefined,
        metadata: session.metadata as Record<string, string>,
      },
      idempotencyKey,
      id,
    );
    const payment = await this.prisma.payment.findUniqueOrThrow({ where: { id: view.id } });
    const action = await this.actionFor(id, payment, body.method, bank ?? null);
    return { session: await this.publicView(id, payment.id), action };
  }

  /** Refreshes a payment from its vendor (after Stripe/Razorpay returns, or while waiting on a QR). */
  async sync(id: string, paymentId: string): Promise<PublicCheckoutView> {
    const payment = await this.sessionPayment(id, paymentId);
    const now = this.clock.now();
    const due = !payment.vendorSyncedAt || now.getTime() - payment.vendorSyncedAt.getTime() >= SYNC_INTERVAL_MS;
    if (due && payment.vendorId && payment.vendorCredentialId && payment.vendorReference && (payment.status === 'pending' || payment.status === 'processing')) {
      await this.prisma.payment.update({ where: { id: payment.id }, data: { vendorSyncedAt: now } });
      const [vendor, cred] = await Promise.all([
        this.prisma.vendor.findUniqueOrThrow({ where: { id: payment.vendorId }, select: { adapter: true } }),
        this.secrets.credentialById(payment.vendorCredentialId),
      ]);
      const result = cred ? await this.adapters.get(vendor.adapter as VendorAdapterId).getStatus(cred, payment.vendorReference) : null;
      if (result?.ok) {
        await this.prisma.$transaction(async (tx) => {
          if (result.status && result.status !== payment.status) {
            const failure = result.status === 'failed' && result.failure ? { failureCode: result.failure.code, failureMessage: result.failure.message } : {};
            await this.transitions.apply(tx, payment, result.status, failure);
          } else if (result.failure && payment.status === 'pending') {
            await tx.payment.update({ where: { id: payment.id }, data: { failureCode: result.failure.code, failureMessage: result.failure.message } });
          }
        });
      }
    }
    return this.publicView(id, paymentId);
  }

  /** Test processor only: the page reports what the simulated customer did. */
  async simulate(id: string, paymentId: string, body: SimulateOutcome): Promise<PublicCheckoutView> {
    const payment = await this.sessionPayment(id, paymentId);
    const vendor = payment.vendorId ? await this.prisma.vendor.findUnique({ where: { id: payment.vendorId }, select: { adapter: true } }) : null;
    if (payment.mode !== 'test' || vendor?.adapter !== 'simulator') throw apiError(409, 'INVALID_STATE', 'Only test-processor payments can be simulated');
    if (payment.status !== 'pending') throw apiError(409, 'INVALID_STATE', 'This payment is no longer waiting for the customer');

    await this.prisma.$transaction(async (tx) => {
      if (body.outcome === 'succeed') await this.transitions.apply(tx, payment, 'succeeded');
      else {
        const code = body.failureCode ?? 'card_declined';
        await this.transitions.apply(tx, payment, 'failed', { failureCode: code, failureMessage: SIMULATED_FAILURES[code] });
      }
    });
    return this.publicView(id, paymentId);
  }

  /** Marks open sessions past their expiry as expired and tells the merchant. Returns how many. */
  async expireDue(): Promise<number> {
    const due = await this.prisma.checkoutSession.findMany({ where: { status: 'open', expiresAt: { lte: this.clock.now() } }, select: { id: true }, take: 100 });
    let expired = 0;
    for (const { id } of due) if (await this.expire(id)) expired++;
    return expired;
  }

  /** Allowed by the merchant, offered in the country, payable in checkout and routable right now. */
  async availableMethods(s: Pick<CheckoutSession, 'methods' | 'country' | 'currency' | 'mode'>): Promise<CheckoutMethod[]> {
    const allowed = (s.methods.length ? s.methods : COUNTRY_METHODS[s.country as Country]).filter((m): m is CheckoutMethod =>
      (CHECKOUT_METHODS as readonly string[]).includes(m),
    );
    const routable = await Promise.all(
      allowed.map(async (method) => {
        const r = await this.routing.resolve({ country: s.country as Country, method, currency: s.currency as Currency, mode: s.mode });
        return r.candidates.length > 0;
      }),
    );
    return allowed.filter((_, i) => routable[i]);
  }

  // ── internals ──

  private view(s: CheckoutSession): CheckoutSessionView {
    return toCheckoutSessionView(s, this.env.CHECKOUT_APP_URL);
  }

  private async actionFor(sessionId: string, payment: Payment, method: CheckoutMethod, bank: string | null): Promise<CheckoutAction | null> {
    if (payment.status !== 'pending' && payment.status !== 'processing') return null;
    if (!payment.vendorId || !payment.vendorCredentialId || !payment.vendorReference) return null;
    const [vendor, cred] = await Promise.all([
      this.prisma.vendor.findUniqueOrThrow({ where: { id: payment.vendorId }, select: { adapter: true } }),
      this.secrets.credentialById(payment.vendorCredentialId),
    ]);
    if (!cred) throw apiError(503, 'PROCESSOR_UNAVAILABLE', 'The payment processor is unavailable. Please try again.');

    const result = await this.adapters.get(vendor.adapter as VendorAdapterId).checkoutAction(cred, {
      vendorReference: payment.vendorReference,
      clientSecret: payment.encryptedClientSecret ? this.box.open(payment.encryptedClientSecret, clientSecretContext(payment.id)) : null,
      method,
      bank,
      returnUrl: `${checkoutUrl(this.env.CHECKOUT_APP_URL, sessionId)}?payment=${payment.id}`,
    });
    if (result.ok) return result.action;
    if (result.rejected) {
      await this.prisma.$transaction((tx) =>
        this.transitions.apply(tx, payment, 'failed', { failureCode: 'processor_declined', failureMessage: result.error }),
      );
      return null;
    }
    throw apiError(503, 'PROCESSOR_UNAVAILABLE', "We couldn't reach the payment processor. Please try again.");
  }

  /**
   * What a client SDK reports when the customer is done (packages/schemas/src/checkout-sdk.ts).
   * A payment that is still underway counts as `processing`, never `open`: a customer who paid by
   * QR or bank transfer and closed the app before it confirmed must not look like a cancel.
   */
  async sdkResult(id: string): Promise<CheckoutSdkResult> {
    const session = await this.expireIfDue(await this.findSession(id));
    const result = (status: CheckoutSdkResult['status'], paymentId: string | null): CheckoutSdkResult => ({ object: 'checkout_result', sessionId: id, status, paymentId });
    if (session.status === 'complete') return result('completed', session.paymentId);
    if (session.status === 'expired') return result('expired', null);
    const underway = await this.prisma.payment.findFirst({
      where: { checkoutSessionId: id, status: { in: UNDERWAY } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    return underway ? result('processing', underway.id) : result('open', null);
  }

  private async findSession(id: string): Promise<CheckoutSession> {
    const s = CHECKOUT_SESSION_ID_PATTERN.test(id) ? await this.prisma.checkoutSession.findUnique({ where: { id } }) : null;
    if (!s) throw notFound('Checkout session');
    return s;
  }

  private async openSessionOrThrow(id: string): Promise<CheckoutSession> {
    const s = await this.expireIfDue(await this.findSession(id));
    if (s.status !== 'open') throw apiError(409, 'CHECKOUT_CLOSED', s.status === 'expired' ? 'This checkout has expired' : 'This checkout is already paid');
    return s;
  }

  private async sessionPayment(id: string, paymentId: string): Promise<Payment> {
    await this.findSession(id);
    const p = await this.prisma.payment.findFirst({ where: { id: paymentId, checkoutSessionId: id } });
    if (!p) throw notFound('Payment');
    return p;
  }

  private async expireIfDue(s: CheckoutSession): Promise<CheckoutSession> {
    if (s.status !== 'open' || s.expiresAt > this.clock.now()) return s;
    await this.expire(s.id);
    return this.prisma.checkoutSession.findUniqueOrThrow({ where: { id: s.id } });
  }

  /** Compare-and-set open -> expired, with the merchant event in the same transaction. */
  private expire(id: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.checkoutSession.updateMany({ where: { id, status: 'open' }, data: { status: 'expired' } });
      if (count === 0) return false;
      const s = await tx.checkoutSession.findUniqueOrThrow({ where: { id } });
      await this.outbox.emit(tx, { merchantId: s.merchantId, mode: s.mode, type: 'checkout.session.expired', data: this.view(s) });
      return true;
    });
  }
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}
