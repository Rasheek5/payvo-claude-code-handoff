import { Injectable } from '@nestjs/common';
import { VENDOR_ADAPTER_INFO, type PaymentStatus, type RefundStatus } from '@payvo/schemas';
import { callJson, createCall, parseJson, str, timedCheck, unsupported } from './check.js';
import { hmacSha256Hex, safeEqualHex } from '../../common/hmac.js';
import type {
  AdapterCredential,
  CheckoutActionRequest,
  CheckoutActionResult,
  VendorAdapter,
  VendorEvent,
  VendorPaymentRequest,
  VendorRefundRequest,
  VendorRefundResult,
  VendorRefundStatusResult,
  VendorStatusResult,
  WebhookSignatureInput,
} from './vendor-adapter.js';
import { VendorHttp } from './vendor-http.js';

/** Razorpay `receipt` is limited to 40 characters. */
const RECEIPT_MAX = 40;

/** Payvo net banking bank ids (CHECKOUT_BANKS.netbanking) -> Razorpay bank codes. */
const NETBANKING_BANK: Record<string, string> = {
  hdfc: 'HDFC',
  icici: 'ICIC',
  sbi: 'SBIN',
  axis: 'UTIB',
  kotak: 'KKBK',
  yes: 'YESB',
  pnb: 'PUNB_R',
  bob: 'BARB_R',
  canara: 'CNRB',
  idfc: 'IDFB',
};

/** Event -> Payvo status. payment.failed is one failed attempt on an order that stays payable. */
const EVENT_STATUS: Record<string, PaymentStatus | null> = {
  'payment.authorized': 'processing',
  'payment.captured': 'succeeded',
  'order.paid': 'succeeded',
  'payment.failed': null,
};

/** Refund entity status -> Payvo status. */
const REFUND_STATUS: Record<string, RefundStatus> = { created: 'pending', pending: 'pending', processed: 'succeeded', failed: 'failed' };
const REFUND_FAILURE = { code: 'refund_failed', message: 'The processor could not complete the refund' };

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
    if (p.mandateReference) return Promise.resolve(unsupported('NACH mandates are not set up with Razorpay'));
    return createCall(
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
        return { kind: 'created' as const, vendorReference: id, clientSecret: null, status: 'pending' as const };
      },
      (json) => str(json, 'error', 'description'),
    );
  }

  /** The page opens Razorpay Checkout for the order (Razorpay collects UPI/card/bank details). */
  async checkoutAction(cred: AdapterCredential, req: CheckoutActionRequest): Promise<CheckoutActionResult> {
    if (req.method !== 'upi' && req.method !== 'cards' && req.method !== 'netbanking') {
      return { ok: false, error: `Razorpay checkout does not support ${req.method}`, rejected: true };
    }
    const bank = req.method === 'netbanking' && req.bank ? (NETBANKING_BANK[req.bank] ?? null) : null;
    return { ok: true, action: { type: 'razorpay', keyId: cred.keyId, orderId: req.vendorReference, method: req.method, bank } };
  }

  /** Order payments: captured = succeeded, authorized = processing, otherwise still payable. */
  async getStatus(cred: AdapterCredential, orderId: string): Promise<VendorStatusResult> {
    const r = await callJson(() =>
      this.http.request({ method: 'GET', url: `${this.base}/v1/orders/${encodeURIComponent(orderId)}/payments`, headers: { authorization: this.auth(cred) } }),
    );
    if (!r.ok) return { ok: false, error: r.error };
    const items = (r.json as { items?: unknown[] }).items ?? [];
    const statuses = items.map((i) => str(i, 'status'));
    if (statuses.includes('captured')) return { ok: true, status: 'succeeded', failure: null };
    if (statuses.includes('authorized')) return { ok: true, status: 'processing', failure: null };
    const failed = items.find((i) => str(i, 'status') === 'failed');
    const code = failed ? str(failed, 'error_code') : undefined;
    return { ok: true, status: null, failure: code ? { code, message: str(failed, 'error_description') ?? 'The payment attempt failed' } : null };
  }

  /** Razorpay refunds a payment, not an order: find the order's captured payment first. */
  async refund(cred: AdapterCredential, r: VendorRefundRequest): Promise<VendorRefundResult> {
    const payments = await callJson(() =>
      this.http.request({ method: 'GET', url: `${this.base}/v1/orders/${encodeURIComponent(r.paymentReference)}/payments`, headers: { authorization: this.auth(cred) } }),
    );
    if (!payments.ok) return { kind: 'retryable_error', error: payments.error, httpStatus: payments.httpStatus, latencyMs: null };
    const items = (payments.json as { items?: unknown[] }).items ?? [];
    const paymentId = str(items.find((i) => str(i, 'status') === 'captured'), 'id');
    if (!paymentId) return { kind: 'rejected', error: 'The order has no captured payment to refund', httpStatus: payments.httpStatus, latencyMs: null };
    return createCall(
      () =>
        this.http.request({
          method: 'POST',
          url: `${this.base}/v1/payments/${encodeURIComponent(paymentId)}/refund`,
          headers: { authorization: this.auth(cred), 'content-type': 'application/json' },
          body: JSON.stringify({ amount: r.amount, speed: 'normal', receipt: r.refundId.slice(0, RECEIPT_MAX), notes: { payvo_refund_id: r.refundId, reason: r.reason } }),
        }),
      (json) => {
        const id = str(json, 'id');
        const status = REFUND_STATUS[str(json, 'status') ?? ''];
        if (!id || !status || status === 'failed') throw new Error('bad body');
        return { kind: 'created' as const, vendorReference: id, status };
      },
      (json) => str(json, 'error', 'description'),
    );
  }

  async getRefundStatus(cred: AdapterCredential, vendorReference: string): Promise<VendorRefundStatusResult> {
    const r = await callJson(() => this.http.request({ method: 'GET', url: `${this.base}/v1/refunds/${encodeURIComponent(vendorReference)}`, headers: { authorization: this.auth(cred) } }));
    if (!r.ok) return { ok: false, error: r.error };
    const status = REFUND_STATUS[str(r.json, 'status') ?? ''] ?? null;
    return { ok: true, status, failure: status === 'failed' ? REFUND_FAILURE : null };
  }

  /** NACH via Razorpay e-mandates needs a recurring-enabled account; not set up yet (ADR-001). */
  createMandate() {
    return Promise.resolve(unsupported('NACH mandates are not set up with Razorpay'));
  }

  mandateAction() {
    return Promise.resolve({ ok: false as const, error: 'NACH mandates are not set up with Razorpay', rejected: true });
  }

  getMandateStatus() {
    return Promise.resolve({ ok: false as const, error: 'NACH mandates are not set up with Razorpay' });
  }

  cancelMandate() {
    return Promise.resolve({ ok: false, error: 'NACH mandates are not set up with Razorpay' });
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
    if (!type || !eventId) return null;
    if (type.startsWith('refund.')) {
      const refundId = str(event, 'payload', 'refund', 'entity', 'id');
      if (!refundId) return null;
      const status = REFUND_STATUS[str(event, 'payload', 'refund', 'entity', 'status') ?? ''] ?? null;
      return { object: 'refund', eventId, type, vendorReference: refundId, status, failure: status === 'failed' ? REFUND_FAILURE : null };
    }
    if (!(type in EVENT_STATUS)) return null;
    const orderId = str(event, 'payload', 'payment', 'entity', 'order_id') ?? str(event, 'payload', 'order', 'entity', 'id');
    if (!orderId) return null;
    const failure =
      type === 'payment.failed'
        ? {
            code: str(event, 'payload', 'payment', 'entity', 'error_code') ?? 'payment_failed',
            message: str(event, 'payload', 'payment', 'entity', 'error_description') ?? 'The payment attempt failed',
          }
        : null;
    return { object: 'payment', eventId, type, vendorReference: orderId, status: EVENT_STATUS[type] ?? null, failure };
  }

  private auth(cred: AdapterCredential) {
    return `Basic ${Buffer.from(`${cred.keyId}:${cred.secret}`).toString('base64')}`;
  }
}
