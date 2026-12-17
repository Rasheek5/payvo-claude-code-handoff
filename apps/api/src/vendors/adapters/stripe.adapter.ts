import { Injectable } from '@nestjs/common';
import { VENDOR_ADAPTER_INFO, type CheckoutAction, type PaymentMethod, type PaymentStatus, type RefundStatus } from '@payvo/schemas';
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
  VendorRefundStatusResult,
  VendorStatusResult,
  WebhookSignatureInput,
} from './vendor-adapter.js';
import { VendorHttp } from './vendor-http.js';

/** Stripe signs webhooks with a timestamp; reject events older than this (Stripe's default tolerance). */
const WEBHOOK_TOLERANCE_SECONDS = 300;

/** Payvo method -> Stripe payment_method_types. */
const STRIPE_METHOD: Partial<Record<PaymentMethod, string>> = { cards: 'card', paynow: 'paynow', fpx: 'fpx' };

/** Payvo FPX bank ids (CHECKOUT_BANKS.fpx) -> Stripe `fpx[bank]` codes. */
const FPX_BANK: Record<string, string> = {
  maybank: 'maybank2u',
  cimb: 'cimb',
  public_bank: 'public_bank',
  rhb: 'rhb',
  hong_leong: 'hong_leong_bank',
  ambank: 'ambank',
  bank_islam: 'bank_islam',
  affin: 'affin_bank',
  alliance: 'alliance_bank',
  bsn: 'bsn',
  hsbc_my: 'hsbc',
  ocbc_my: 'ocbc',
  uob_my: 'uob',
  standard_chartered_my: 'standard_chartered',
};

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

/** Refund status -> Payvo status. requires_action (e.g. bank details needed) stays pending. */
function refundStatus(s: string | undefined): RefundStatus | null {
  switch (s) {
    case 'pending':
    case 'requires_action':
      return 'pending';
    case 'succeeded':
      return 'succeeded';
    case 'failed':
    case 'canceled':
      return 'failed';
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
    return timedCheck(() => this.http.request({ method: 'GET', url: `${this.base}/v1/balance`, headers: this.auth(cred) }));
  }

  async createPayment(cred: AdapterCredential, p: VendorPaymentRequest) {
    const type = STRIPE_METHOD[p.method];
    if (!type || p.mandateReference) return unsupported(`Stripe does not support ${p.method}`);
    const body = form({
      amount: p.amount,
      currency: p.currency.toLowerCase(),
      'payment_method_types[]': type,
      description: p.description,
      receipt_email: p.customerEmail,
      'metadata[payvo_payment_id]': p.paymentId,
      'metadata[payvo_reference]': p.reference,
    });
    return createCall(
      () =>
        this.http.request({
          method: 'POST',
          url: `${this.base}/v1/payment_intents`,
          headers: {
            ...this.auth(cred),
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
        return { kind: 'created' as const, vendorReference: id, clientSecret: str(json, 'client_secret') ?? null, status };
      },
      (json) => str(json, 'error', 'message'),
    );
  }

  /**
   * Cards: the page mounts Stripe Elements and calls confirmCardPayment with the client secret
   * (card data goes from the customer's browser to Stripe only; Stripe runs 3-D Secure).
   * PayNow and FPX are confirmed here, server side, and return a QR or a bank redirect. An intent
   * that already shows one is reused, so a page refresh doesn't confirm twice.
   */
  async checkoutAction(cred: AdapterCredential, req: CheckoutActionRequest): Promise<CheckoutActionResult> {
    if (req.method === 'cards') {
      if (!req.clientSecret) return { ok: false, error: 'Missing client secret', rejected: false };
      return { ok: true, action: { type: 'stripe_card', publishableKey: cred.keyId, clientSecret: req.clientSecret } };
    }
    if (req.method !== 'paynow' && req.method !== 'fpx') return { ok: false, error: `Stripe does not support ${req.method}`, rejected: true };

    const url = `${this.base}/v1/payment_intents/${encodeURIComponent(req.vendorReference)}`;
    const existing = await callJson(() => this.http.request({ method: 'GET', url, headers: this.auth(cred) }));
    if (!existing.ok) return { ok: false, error: existing.error, rejected: false };
    const ready = nextAction(existing.json);
    if (ready) return { ok: true, action: ready };

    let fields: Record<string, string>;
    if (req.method === 'paynow') fields = { 'payment_method_data[type]': 'paynow' };
    else {
      const bank = req.bank ? FPX_BANK[req.bank] : undefined;
      if (!bank) return { ok: false, error: 'Choose a supported bank', rejected: false };
      if (!req.returnUrl) return { ok: false, error: 'FPX needs a return URL', rejected: true };
      fields = { 'payment_method_data[type]': 'fpx', 'payment_method_data[fpx][bank]': bank, return_url: req.returnUrl };
    }
    const confirmed = await callJson(() =>
      this.http.request({ method: 'POST', url: `${url}/confirm`, headers: { ...this.auth(cred), 'content-type': 'application/x-www-form-urlencoded' }, body: form(fields) }),
    );
    if (!confirmed.ok) {
      const message = str(confirmed.json, 'error', 'message');
      const rejected = confirmed.httpStatus !== null && confirmed.httpStatus >= 400 && confirmed.httpStatus < 500 && confirmed.httpStatus !== 401 && confirmed.httpStatus !== 429;
      return { ok: false, error: rejected && message ? message.slice(0, 200) : confirmed.error, rejected };
    }
    const action = nextAction(confirmed.json);
    return action ? { ok: true, action } : { ok: false, error: 'Unexpected response from the vendor', rejected: false };
  }

  async getStatus(cred: AdapterCredential, vendorReference: string): Promise<VendorStatusResult> {
    const r = await callJson(() =>
      this.http.request({ method: 'GET', url: `${this.base}/v1/payment_intents/${encodeURIComponent(vendorReference)}`, headers: this.auth(cred) }),
    );
    if (!r.ok) return { ok: false, error: r.error };
    const code = str(r.json, 'last_payment_error', 'code');
    return {
      ok: true,
      status: intentStatus(str(r.json, 'status')),
      failure: code ? { code, message: str(r.json, 'last_payment_error', 'message') ?? 'The payment attempt failed' } : null,
    };
  }

  /** Refunds the PaymentIntent's charge. The Payvo refund id is the idempotency key. */
  refund(cred: AdapterCredential, r: VendorRefundRequest) {
    // Stripe's reasons match Payvo's except "other", which it doesn't take.
    const reason = r.reason === 'other' ? undefined : r.reason;
    return createCall(
      () =>
        this.http.request({
          method: 'POST',
          url: `${this.base}/v1/refunds`,
          headers: { ...this.auth(cred), 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': r.refundId },
          body: form({ payment_intent: r.paymentReference, amount: r.amount, reason, 'metadata[payvo_refund_id]': r.refundId }),
        }),
      (json) => {
        const id = str(json, 'id');
        const status = refundStatus(str(json, 'status'));
        if (!id || !status) throw new Error('bad body');
        if (status === 'failed') throw new Error('failed at creation');
        return { kind: 'created' as const, vendorReference: id, status };
      },
      (json) => str(json, 'error', 'message'),
    );
  }

  async getRefundStatus(cred: AdapterCredential, vendorReference: string): Promise<VendorRefundStatusResult> {
    const r = await callJson(() => this.http.request({ method: 'GET', url: `${this.base}/v1/refunds/${encodeURIComponent(vendorReference)}`, headers: this.auth(cred) }));
    if (!r.ok) return { ok: false, error: r.error };
    const status = refundStatus(str(r.json, 'status'));
    const reason = str(r.json, 'failure_reason');
    return { ok: true, status, failure: status === 'failed' ? { code: reason ?? 'refund_failed', message: 'The processor could not complete the refund' } : null };
  }

  /** Stripe has no eGIRO / NACH. */
  createMandate() {
    return Promise.resolve(unsupported('Stripe does not support eGIRO or NACH mandates'));
  }

  mandateAction() {
    return Promise.resolve({ ok: false as const, error: 'Stripe does not support mandates', rejected: true });
  }

  getMandateStatus() {
    return Promise.resolve({ ok: false as const, error: 'Stripe does not support mandates' });
  }

  cancelMandate() {
    return Promise.resolve({ ok: false, error: 'Stripe does not support mandates' });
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

  /**
   * payment_intent.* and refund events. A failed attempt leaves the intent open for another
   * try, so it's not final.
   */
  parseWebhook(rawBody: string): VendorEvent | null {
    const event = parseJson(rawBody);
    const eventId = str(event, 'id');
    const type = str(event, 'type');
    const objectId = str(event, 'data', 'object', 'id');
    if (!eventId || !type || !objectId) return null;
    if (type.startsWith('refund.') || type.startsWith('charge.refund.')) {
      const status = refundStatus(str(event, 'data', 'object', 'status'));
      const reason = str(event, 'data', 'object', 'failure_reason');
      const failure = status === 'failed' ? { code: reason ?? 'refund_failed', message: 'The processor could not complete the refund' } : null;
      return { object: 'refund', eventId, type, vendorReference: objectId, status, failure };
    }
    if (!type.startsWith('payment_intent.')) return null;
    const intentId = objectId;
    const failure =
      type === 'payment_intent.payment_failed'
        ? {
            code: str(event, 'data', 'object', 'last_payment_error', 'code') ?? 'payment_failed',
            message: str(event, 'data', 'object', 'last_payment_error', 'message') ?? 'The payment attempt failed',
          }
        : null;
    const status = failure ? null : intentStatus(str(event, 'data', 'object', 'status'));
    return { object: 'payment', eventId, type, vendorReference: intentId, status, failure };
  }

  private auth(cred: AdapterCredential) {
    return { authorization: `Bearer ${cred.secret}` };
  }
}

/** The QR or redirect an intent is waiting on, if any. */
function nextAction(intent: unknown): CheckoutAction | null {
  const qr = str(intent, 'next_action', 'paynow_display_qr_code', 'image_url_png');
  if (qr) return { type: 'qr', imageUrl: qr, data: str(intent, 'next_action', 'paynow_display_qr_code', 'data') ?? null };
  const redirect = str(intent, 'next_action', 'redirect_to_url', 'url');
  return redirect ? { type: 'redirect', url: redirect } : null;
}
