import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  createCheckoutSessionSchema,
  type SandboxCheckout,
  type SandboxCheckoutInput,
  type SandboxWebhookInput,
  type SandboxWebhookResult,
  type WebhookEventType,
} from '@payvo/schemas';
import { CheckoutService } from '../checkout/checkout.service.js';
import { apiError, notFound } from '../common/errors.js';
import { ENV, type Env } from '../config/env.js';
import { MANDATE_INCLUDE, toMandateView } from '../mandates/mandate-views.js';
import { toPaymentView } from '../payments/payment-views.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toRefundView } from '../refunds/refund-views.js';
import { SETTLEMENT_INCLUDE, merchantSettlementView } from '../settlements/settlement-views.js';
import { OutboxService } from '../webhooks/outbox.service.js';

const TEST = 'test' as const;
const latest = { orderBy: { createdAt: 'desc' as const } };

/**
 * Dev Sandbox: test checkouts and test webhook events, for the merchant panel and for staff
 * acting for a merchant. Test mode only.
 */
@Injectable()
export class SandboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly checkout: CheckoutService,
    private readonly outbox: OutboxService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * The same path as the merchant API with a test key, so routing and risk rules all apply.
   * `returnTo`: the sandbox page the checkout's success and cancel links come back to.
   */
  async createCheckout(merchantId: string, input: SandboxCheckoutInput, returnTo = `${this.env.MERCHANT_APP_URL}/sandbox`): Promise<SandboxCheckout> {
    const [account, merchant] = await Promise.all([
      this.prisma.merchantAccount.findFirst({ where: { id: input.accountId, merchantId }, select: { id: true } }),
      this.prisma.merchant.findUnique({ where: { id: merchantId }, select: { country: true } }),
    ]);
    if (!account) throw notFound('Account');
    if (!merchant) throw notFound('Merchant');
    const back = new URL(returnTo);
    const to = (outcome: string) => {
      back.searchParams.set('checkout', outcome);
      return back.toString();
    };
    const body = {
      amount: input.amount,
      currency: input.currency,
      country: merchant.country as SandboxCheckout['request']['body']['country'],
      reference: input.reference,
      ...(input.description ? { description: input.description } : {}),
      ...(input.customerEmail ? { customerEmail: input.customerEmail } : {}),
      successUrl: to('success'),
      cancelUrl: to('canceled'),
    };
    const { session } = await this.checkout.create({ merchantId, accountId: account.id, mode: TEST }, createCheckoutSessionSchema.parse(body), `sandbox-${randomUUID()}`);
    return { session, request: { method: 'POST', url: `${this.env.API_PUBLIC_URL}/v1/checkout/sessions`, body } };
  }

  async sendWebhook(merchantId: string, input: SandboxWebhookInput): Promise<SandboxWebhookResult> {
    const endpoint = await this.prisma.webhookEndpoint.findFirst({ where: { id: input.endpointId, merchantId }, select: { id: true, url: true, mode: true } });
    if (!endpoint) throw notFound('Webhook endpoint');
    if (endpoint.mode !== TEST) throw apiError(400, 'VALIDATION_FAILED', 'The sandbox sends to test-mode endpoints only.');
    const data = await this.sample(merchantId, input.type);
    if (!data) throw apiError(409, 'INVALID_STATE', `There is no test ${input.type.split('.')[0]!.replace('_', ' ')} yet to build this event from. Create one first.`);
    const eventId = await this.prisma.$transaction((tx) => this.outbox.emit(tx, { merchantId, mode: TEST, type: input.type, data, endpointId: endpoint.id }));
    const event = await this.prisma.outboxEvent.findUniqueOrThrow({ where: { id: eventId }, select: { payload: true } });
    return { eventId, type: input.type, endpointUrl: endpoint.url, payload: event.payload };
  }

  /** The merchant's latest test object of the event's kind, as real events of that type carry it. */
  private async sample(merchantId: string, type: WebhookEventType): Promise<object | null> {
    const where = { merchantId, mode: TEST };
    switch (type.split('.')[0]) {
      case 'payment': {
        const p = await this.prisma.payment.findFirst({ where, ...latest, include: { vendor: { select: { adapter: true } } } });
        return p && toPaymentView(p);
      }
      case 'checkout': {
        const s = await this.prisma.checkoutSession.findFirst({ where, ...latest });
        return s && this.checkout.getForMerchant({ merchantId, accountId: s.accountId, mode: TEST }, s.id);
      }
      case 'refund': {
        const r = await this.prisma.refund.findFirst({ where, ...latest });
        return r && toRefundView(r);
      }
      case 'mandate': {
        const m = await this.prisma.mandate.findFirst({ where, ...latest, include: MANDATE_INCLUDE });
        return m && toMandateView(m, this.env.CHECKOUT_APP_URL);
      }
      default: {
        const s = await this.prisma.settlement.findFirst({ where, ...latest, include: SETTLEMENT_INCLUDE });
        return s && merchantSettlementView(s);
      }
    }
  }
}
