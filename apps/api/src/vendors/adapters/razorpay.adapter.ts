import { Injectable } from '@nestjs/common';
import { VENDOR_ADAPTER_INFO, type PaymentStatus } from '@payvo/schemas';
import { createPaymentCall, parseJson, str, timedCheck } from './check.js';
import { hmacSha256Hex, safeEqualHex } from '../../common/hmac.js';
import type { AdapterCredential, VendorAdapter, VendorEvent, VendorPaymentRequest, WebhookSignatureInput } from './vendor-adapter.js';
import { VendorHttp } from './vendor-http.js';

/** Razorpay `receipt` is limited to 40 characters. */
const RECEIPT_MAX = 40;

/** Event -> Payvo status. payment.failed is one failed attempt on an order that stays payable. */
const EVENT_STATUS: Record<string, PaymentStatus | null> = {
  'payment.authorized': 'processing',
  'payment.captured': 'succeeded',
  'order.paid': 'succeeded',
  'payment.failed': null,
};

@Injectable()
export class RazorpayAdapter implements VendorAdapter {
  readonly id = 'razorpay' as const;
  private readonly base = VENDOR_ADAPTER_INFO.razorpay.baseUrl;

  constructor(private readonly http: VendorHttp) {}

  validateFormat({ type, keyId }: Pick<AdapterCredential, 'type' | 'keyId' | 'secret'>): string | null {
    const mode = type === 'live' ? 'live' : 'test';
    return keyId.startsWith(`rzp_${mode}_`) ? null : `Key ID should start with rzp_${mode}_ for a ${type} credential`;
  }

  checkCredentials(cred: AdapterCredential) {
    return timedCheck(() => this.http.request({ method: 'GET', url: `${this.base}/v1/payments?count=1`, headers: { authorization: this.auth(cred) } }));
  }

  /** Creates an Order; the customer pays it in checkout (Phase 5), which raises payment/order webhooks. */
  createPayment(cred: AdapterCredential, p: VendorPaymentRequest) {
    return createPaymentCall(
      () =>
        this.http.request({
          method: 'POST',
          url: `${this.base}/v1/orders`,
          headers: { authorization: this.auth(cred), 'content-type': 'application/json' },
          body: JSON.stringify({
            amount: p.amount,
            currency: p.currency,
            receipt: p.paymentId.slice(0, RECEIPT_MAX),
            notes: { payvo_payment_id: p.paymentId, payvo_reference: p.reference },
          }),
        }),
      (json) => {
        const id = str(json, 'id');
        if (!id) throw new Error('bad body');
        return { kind: 'created', vendorReference: id, clientSecret: null, status: 'pending' };
      },
      (json) => str(json, 'error', 'description'),
    );
  }

  /** `X-Razorpay-Signature: <hex hmac of the raw body>`. */
  verifyWebhookSignature({ rawBody, headers, secret }: WebhookSignatureInput): boolean {
    const signature = headers['x-razorpay-signature'];
    return !!signature && safeEqualHex(signature, hmacSha256Hex(secret, rawBody));
  }

  /** Payments are matched by order id. The event id comes from the `x-razorpay-event-id` header. */
  parseWebhook(rawBody: string, headers: Record<string, string | undefined>): VendorEvent | null {
    const event = parseJson(rawBody);
    const type = str(event, 'event');
    const eventId = headers['x-razorpay-event-id'];
    if (!type || !eventId || !(type in EVENT_STATUS)) return null;
    const orderId = str(event, 'payload', 'payment', 'entity', 'order_id') ?? str(event, 'payload', 'order', 'entity', 'id');
    if (!orderId) return null;
    const failure =
      type === 'payment.failed'
        ? {
            code: str(event, 'payload', 'payment', 'entity', 'error_code') ?? 'payment_failed',
            message: str(event, 'payload', 'payment', 'entity', 'error_description') ?? 'The payment attempt failed',
          }
        : null;
    return { eventId, type, vendorReference: orderId, status: EVENT_STATUS[type] ?? null, failure };
  }

  private auth(cred: AdapterCredential) {
    return `Basic ${Buffer.from(`${cred.keyId}:${cred.secret}`).toString('base64')}`;
  }
}
