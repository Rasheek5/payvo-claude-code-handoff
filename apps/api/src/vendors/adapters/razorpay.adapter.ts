import { Injectable } from '@nestjs/common';
import { VENDOR_ADAPTER_INFO, type PaymentStatus, type RefundStatus } from '@payvo/schemas';
import { callJson, createCall, parseJson, str, timedCheck, unsupported } from './check.js';
import { hmacSha256Hex, safeEqualHex } from '../../common/hmac.js';
import type {
  AdapterCredential,
  CheckoutActionRequest,
  CheckoutActionResult,
  MandateActionResult,
  VendorAdapter,
  VendorEvent,
  VendorMandateRequest,
  VendorMandateResult,
  VendorMandateStatusResult,
  VendorPaymentRequest,
  VendorPaymentResult,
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

/**
 * NACH mandates are Razorpay e-mandates. Payvo's mandate reference is the registration link
 * (invoice, `inv_…`); once the customer authorises it, its payment carries the customer and the
 * recurring token, whose `recurring_details.status` is the mandate's state at the bank.
 */
const TOKEN_STATUS: Record<string, 'active' | 'failed' | 'canceled' | null> = {
  initiated: null,
  confirmed: 'active',
  rejected: 'failed',
  cancelled: 'canceled',
  paused: null,
};
const MANDATE_REJECTED = { code: 'authorisation_declined', message: 'The bank rejected the mandate.' };
const LINK_EXPIRED = { code: 'authorisation_expired', message: 'The customer did not authorise the mandate in time.' };

type MandateToken = { state: 'authorised'; customerId: string; tokenId: string } | { state: 'waiting' } | { state: 'expired' } | { state: 'error'; error: string };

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
  createPayment(cred: AdapterCredential, p: VendorPaymentRequest): Promise<VendorPaymentResult> {
    if (p.mandateReference) return this.chargeMandate(cred, p, p.mandateReference);
    return this.createOrder(cred, p, false);
  }

  private createOrder(cred: AdapterCredential, p: VendorPaymentRequest, capture: boolean): Promise<VendorPaymentResult> {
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
            ...(capture ? { payment_capture: true } : {}),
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

  /**
   * NACH e-mandate: a registration link the customer authorises on Razorpay's page (Razorpay
   * collects the bank account). Needs recurring payments enabled on the Razorpay account.
   */
  createMandate(cred: AdapterCredential, m: VendorMandateRequest): Promise<VendorMandateResult> {
    if (m.method !== 'nach' || m.currency !== 'INR') return Promise.resolve(unsupported('Razorpay mandates are NACH in INR only'));
    return createCall(
      () =>
        this.http.request({
          method: 'POST',
          url: `${this.base}/v1/subscription_registration/auth_links`,
          headers: { authorization: this.auth(cred), 'content-type': 'application/json' },
          body: JSON.stringify({
            customer: { name: m.customerName ?? m.customerEmail, email: m.customerEmail },
            type: 'link',
            // E-mandate registration takes no money now; charges come later against the token.
            amount: 0,
            currency: 'INR',
            description: `Mandate ${m.reference}`.slice(0, 255),
            subscription_registration: {
              method: 'emandate',
              max_amount: m.maxAmount,
              frequency: m.frequency,
              ...(m.validUntil ? { expire_at: Math.floor(Date.parse(`${m.validUntil}T23:59:59Z`) / 1000) } : {}),
            },
            receipt: m.mandateId.slice(0, RECEIPT_MAX),
            email_notify: false,
            sms_notify: false,
            notes: { payvo_mandate_id: m.mandateId, payvo_reference: m.reference },
          }),
        }),
      (json) => {
        const id = str(json, 'id');
        if (!id) throw new Error('bad body');
        return { kind: 'created' as const, vendorReference: id };
      },
      (json) => str(json, 'error', 'description'),
    );
  }

  /** Sends the customer to the registration link (Razorpay's own page picks the bank). */
  async mandateAction(cred: AdapterCredential, req: { vendorReference: string }): Promise<MandateActionResult> {
    const r = await this.get(cred, `/v1/invoices/${encodeURIComponent(req.vendorReference)}`);
    if (!r.ok) return { ok: false, error: r.error, rejected: false };
    const url = str(r.json, 'short_url');
    const status = str(r.json, 'status');
    if (status === 'expired' || status === 'cancelled') return { ok: false, error: 'The mandate link has expired', rejected: true };
    return url ? { ok: true, action: { type: 'redirect', url } } : { ok: false, error: 'Unexpected response from the vendor', rejected: false };
  }

  async getMandateStatus(cred: AdapterCredential, vendorReference: string): Promise<VendorMandateStatusResult> {
    const token = await this.mandateToken(cred, vendorReference);
    if (token.state === 'error') return { ok: false, error: token.error };
    if (token.state === 'waiting') return { ok: true, status: null, failure: null };
    if (token.state === 'expired') return { ok: true, status: 'failed', failure: LINK_EXPIRED };
    const r = await this.get(cred, `/v1/customers/${encodeURIComponent(token.customerId)}/tokens/${encodeURIComponent(token.tokenId)}`);
    if (!r.ok) return { ok: false, error: r.error };
    const status = TOKEN_STATUS[str(r.json, 'recurring_details', 'status') ?? ''] ?? null;
    return { ok: true, status, failure: status === 'failed' ? MANDATE_REJECTED : null };
  }

  async cancelMandate(cred: AdapterCredential, vendorReference: string): Promise<{ ok: boolean; error: string | null }> {
    const token = await this.mandateToken(cred, vendorReference);
    if (token.state === 'error') return { ok: false, error: token.error };
    if (token.state !== 'authorised') {
      const r = await callJson(() =>
        this.http.request({ method: 'POST', url: `${this.base}/v1/invoices/${encodeURIComponent(vendorReference)}/cancel`, headers: { authorization: this.auth(cred) } }),
      );
      return { ok: r.ok || token.state === 'expired', error: r.ok ? null : r.error };
    }
    const r = await callJson(() =>
      this.http.request({
        method: 'DELETE',
        url: `${this.base}/v1/customers/${encodeURIComponent(token.customerId)}/tokens/${encodeURIComponent(token.tokenId)}`,
        headers: { authorization: this.auth(cred) },
      }),
    );
    return { ok: r.ok, error: r.ok ? null : r.error };
  }

  /**
   * A charge on an authorised e-mandate: an auto-captured order, then a recurring payment on the
   * token. The order id is the payment's reference, so the usual order webhooks settle it.
   */
  private async chargeMandate(cred: AdapterCredential, p: VendorPaymentRequest, mandateReference: string): Promise<VendorPaymentResult> {
    const token = await this.mandateToken(cred, mandateReference);
    if (token.state === 'error') return { kind: 'retryable_error', error: token.error, httpStatus: null, latencyMs: null };
    if (token.state !== 'authorised') return { kind: 'rejected', error: 'The mandate is not authorised at the bank', httpStatus: null, latencyMs: null };
    const customer = await this.get(cred, `/v1/customers/${encodeURIComponent(token.customerId)}`);
    if (!customer.ok) return { kind: 'retryable_error', error: customer.error, httpStatus: customer.httpStatus, latencyMs: null };
    const order = await this.createOrder(cred, p, true);
    if (order.kind !== 'created') return order;
    const charge = await createCall(
      () =>
        this.http.request({
          method: 'POST',
          url: `${this.base}/v1/payments/create/recurring`,
          headers: { authorization: this.auth(cred), 'content-type': 'application/json' },
          body: JSON.stringify({
            email: str(customer.json, 'email') ?? p.customerEmail,
            contact: str(customer.json, 'contact'),
            amount: p.amount,
            currency: p.currency,
            order_id: order.vendorReference,
            customer_id: token.customerId,
            token: token.tokenId,
            recurring: true,
            description: (p.description ?? p.reference).slice(0, 255),
            notes: { payvo_payment_id: p.paymentId },
          }),
        }),
      (json) => {
        if (!str(json, 'razorpay_payment_id')) throw new Error('bad body');
        return { kind: 'created' as const, vendorReference: order.vendorReference, clientSecret: null, status: 'processing' as const };
      },
      (json) => str(json, 'error', 'description'),
    );
    return charge;
  }

  /** Registration link -> its authorisation payment -> customer and recurring token. */
  private async mandateToken(cred: AdapterCredential, invoiceId: string): Promise<MandateToken> {
    const invoice = await this.get(cred, `/v1/invoices/${encodeURIComponent(invoiceId)}`);
    if (!invoice.ok) return { state: 'error', error: invoice.error };
    const paymentId = str(invoice.json, 'payment_id');
    if (!paymentId) return str(invoice.json, 'status') === 'expired' ? { state: 'expired' } : { state: 'waiting' };
    const payment = await this.get(cred, `/v1/payments/${encodeURIComponent(paymentId)}`);
    if (!payment.ok) return { state: 'error', error: payment.error };
    const customerId = str(payment.json, 'customer_id') ?? str(invoice.json, 'customer_id');
    const tokenId = str(payment.json, 'token_id');
    return customerId && tokenId ? { state: 'authorised', customerId, tokenId } : { state: 'waiting' };
  }

  private get(cred: AdapterCredential, path: string) {
    return callJson(() => this.http.request({ method: 'GET', url: `${this.base}${path}`, headers: { authorization: this.auth(cred) } }));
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
