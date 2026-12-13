import { Injectable } from '@nestjs/common';
import { VENDOR_ADAPTER_INFO, type PaymentMethod, type PaymentStatus } from '@payvo/schemas';
import { createPaymentCall, parseJson, str, timedCheck } from './check.js';
import { hmacSha256Hex, safeEqualHex } from '../../common/hmac.js';
import type { AdapterCredential, VendorAdapter, VendorEvent, VendorPaymentRequest, WebhookSignatureInput } from './vendor-adapter.js';
import { VendorHttp } from './vendor-http.js';

/** Stripe signs webhooks with a timestamp; reject events older than this (Stripe's default tolerance). */
const WEBHOOK_TOLERANCE_SECONDS = 300;

/** Payvo method -> Stripe payment_method_types. */
const STRIPE_METHOD: Partial<Record<PaymentMethod, string>> = { cards: 'card', paynow: 'paynow', fpx: 'fpx' };

/** PaymentIntent status -> Payvo status. */
function intentStatus(s: string | undefined): PaymentStatus | null {
  switch (s) {
    case 'requires_payment_method':
    case 'requires_confirmation':
    case 'requires_action':
      return 'pending';
    case 'processing':
    case 'requires_capture':
      return 'processing';
    case 'succeeded':
      return 'succeeded';
    case 'canceled':
      return 'canceled';
    default:
      return null;
  }
}

/** Stripe API wants application/x-www-form-urlencoded with bracketed keys. */
function form(fields: Record<string, string | number | null | undefined>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null) params.append(k, String(v));
  return params.toString();
}

@Injectable()
export class StripeAdapter implements VendorAdapter {
  readonly id = 'stripe' as const;
  private readonly base = VENDOR_ADAPTER_INFO.stripe.baseUrl;

  constructor(private readonly http: VendorHttp) {}

  validateFormat({ type, keyId, secret }: Pick<AdapterCredential, 'type' | 'keyId' | 'secret'>): string | null {
    const mode = type === 'live' ? 'live' : 'test';
    if (!keyId.startsWith(`pk_${mode}_`)) return `Publishable key should start with pk_${mode}_ for a ${type} credential`;
    if (!new RegExp(`^(sk|rk)_${mode}_`).test(secret)) {
      return `Secret key should start with sk_${mode}_ or rk_${mode}_ for a ${type} credential`;
    }
    return null;
  }

  checkCredentials(cred: AdapterCredential) {
    // The balance endpoint is read-only and available to every account.
    return timedCheck(() => this.http.request({ method: 'GET', url: `${this.base}/v1/balance`, headers: { authorization: `Bearer ${cred.secret}` } }));
  }

  async createPayment(cred: AdapterCredential, p: VendorPaymentRequest) {
    const type = STRIPE_METHOD[p.method];
    if (!type) return { kind: 'retryable_error' as const, error: `Stripe does not support ${p.method}`, httpStatus: null, latencyMs: null };
    const body = form({
      amount: p.amount,
      currency: p.currency.toLowerCase(),
      'payment_method_types[]': type,
      description: p.description,
      receipt_email: p.customerEmail,
      'metadata[payvo_payment_id]': p.paymentId,
      'metadata[payvo_reference]': p.reference,
    });
    return createPaymentCall(
      () =>
        this.http.request({
          method: 'POST',
          url: `${this.base}/v1/payment_intents`,
          headers: {
            authorization: `Bearer ${cred.secret}`,
            'content-type': 'application/x-www-form-urlencoded',
            // Retrying the same Payvo payment never creates a second intent.
            'idempotency-key': p.paymentId,
          },
          body,
        }),
      (json) => {
        const id = str(json, 'id');
        const status = intentStatus(str(json, 'status'));
        if (!id || (status !== 'pending' && status !== 'processing' && status !== 'succeeded')) throw new Error('bad body');
        return { kind: 'created', vendorReference: id, clientSecret: str(json, 'client_secret') ?? null, status };
      },
      (json) => str(json, 'error', 'message'),
    );
  }

  /** `Stripe-Signature: t=<unix>,v1=<hex hmac of "t.body">[,v1=…]`. */
  verifyWebhookSignature({ rawBody, headers, secret, now }: WebhookSignatureInput): boolean {
    const header = headers['stripe-signature'];
    if (!header) return false;
    const parts = header.split(',').map((p) => p.split('=') as [string, string | undefined]);
    const t = Number(parts.find(([k]) => k === 't')?.[1]);
    const signatures = parts.filter(([k, v]) => k === 'v1' && v).map(([, v]) => v!);
    if (!Number.isFinite(t) || !signatures.length) return false;
    if (Math.abs(now.getTime() / 1000 - t) > WEBHOOK_TOLERANCE_SECONDS) return false;
    const expected = hmacSha256Hex(secret, `${t}.${rawBody}`);
    return signatures.some((s) => safeEqualHex(s, expected));
  }

  /** payment_intent.* events. A failed attempt leaves the intent open for another try, so it's not final. */
  parseWebhook(rawBody: string): VendorEvent | null {
    const event = parseJson(rawBody);
    const eventId = str(event, 'id');
    const type = str(event, 'type');
    const intentId = str(event, 'data', 'object', 'id');
    if (!eventId || !type?.startsWith('payment_intent.') || !intentId) return null;
    const failure =
      type === 'payment_intent.payment_failed'
        ? {
            code: str(event, 'data', 'object', 'last_payment_error', 'code') ?? 'payment_failed',
            message: str(event, 'data', 'object', 'last_payment_error', 'message') ?? 'The payment attempt failed',
          }
        : null;
    const status = failure ? null : intentStatus(str(event, 'data', 'object', 'status'));
    return { eventId, type, vendorReference: intentId, status, failure };
  }
}
