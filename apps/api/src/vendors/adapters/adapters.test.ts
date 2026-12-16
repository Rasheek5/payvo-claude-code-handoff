import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { RazorpayAdapter } from './razorpay.adapter.js';
import { StripeAdapter } from './stripe.adapter.js';
import { VendorHttp, type VendorHttpRequest, type VendorHttpResponse } from './vendor-http.js';

class StubHttp extends VendorHttp {
  last?: VendorHttpRequest;
  readonly requests: VendorHttpRequest[] = [];
  constructor(private readonly reply: (req: VendorHttpRequest) => Promise<VendorHttpResponse>) {
    super();
  }
  request(req: VendorHttpRequest) {
    this.last = req;
    this.requests.push(req);
    return this.reply(req);
  }
}
const ok = () => Promise.resolve({ status: 200, body: '{}' });
const hmac = (secret: string, payload: string) => createHmac('sha256', secret).update(payload).digest('hex');

describe('StripeAdapter', () => {
  const now = new Date('2026-12-13T09:00:00Z');
  const t = Math.floor(now.getTime() / 1000);

  it('validates key prefixes against the credential type', () => {
    const a = new StripeAdapter(new StubHttp(ok));
    expect(a.validateFormat({ type: 'test', keyId: 'pk_test_abc', secret: 'sk_test_abc' })).toBeNull();
    expect(a.validateFormat({ type: 'live', keyId: 'pk_live_abc', secret: 'rk_live_abc' })).toBeNull();
    expect(a.validateFormat({ type: 'live', keyId: 'pk_test_abc', secret: 'sk_live_abc' })).toMatch(/pk_live_/);
    expect(a.validateFormat({ type: 'live', keyId: 'pk_live_abc', secret: 'sk_test_abc' })).toMatch(/sk_live_/);
    expect(a.validateFormat({ type: 'sandbox', keyId: 'pk_test_abc', secret: 'sk_test_abc' })).toBeNull();
  });

  it('checks credentials with a bearer token against the fixed Stripe host', async () => {
    const http = new StubHttp(ok);
    const r = await new StripeAdapter(http).checkCredentials({ type: 'test', keyId: 'pk_test_1', secret: 'sk_test_1' });
    expect(r).toMatchObject({ ok: true, httpStatus: 200, error: null });
    expect(http.last).toMatchObject({ method: 'GET', url: 'https://api.stripe.com/v1/balance', headers: { authorization: 'Bearer sk_test_1' } });
  });

  it('reports auth failures and network errors without response bodies', async () => {
    const denied = await new StripeAdapter(new StubHttp(() => Promise.resolve({ status: 401, body: '{"secret":"leak"}' }))).checkCredentials({
      type: 'test', keyId: 'pk_test_1', secret: 'sk_test_bad',
    });
    expect(denied).toMatchObject({ ok: false, httpStatus: 401, error: 'Authentication failed (401)' });
    const timeout = Object.assign(new Error('t'), { name: 'TimeoutError' });
    const down = await new StripeAdapter(new StubHttp(() => Promise.reject(timeout))).checkCredentials({ type: 'test', keyId: 'pk_test_1', secret: 'sk_test_1' });
    expect(down).toEqual({ ok: false, httpStatus: null, latencyMs: null, error: 'Timed out' });
  });

  it('verifies webhook signatures with timestamp tolerance', () => {
    const a = new StripeAdapter(new StubHttp(ok));
    const body = '{"id":"evt_1"}';
    const sig = hmac('whsec_x', `${t}.${body}`);
    const headers = (s: string, ts = t) => ({ 'stripe-signature': `t=${ts},v1=${s}` });
    expect(a.verifyWebhookSignature({ rawBody: body, headers: headers(sig), secret: 'whsec_x', now })).toBe(true);
    expect(a.verifyWebhookSignature({ rawBody: body + ' ', headers: headers(sig), secret: 'whsec_x', now })).toBe(false);
    expect(a.verifyWebhookSignature({ rawBody: body, headers: headers(sig), secret: 'whsec_other', now })).toBe(false);
    const old = hmac('whsec_x', `${t - 600}.${body}`);
    expect(a.verifyWebhookSignature({ rawBody: body, headers: headers(old, t - 600), secret: 'whsec_x', now })).toBe(false);
    expect(a.verifyWebhookSignature({ rawBody: body, headers: {}, secret: 'whsec_x', now })).toBe(false);
  });
});

describe('RazorpayAdapter', () => {
  it('validates key id prefix', () => {
    const a = new RazorpayAdapter(new StubHttp(ok));
    expect(a.validateFormat({ type: 'live', keyId: 'rzp_live_1', secret: 'whatever' })).toBeNull();
    expect(a.validateFormat({ type: 'live', keyId: 'rzp_test_1', secret: 'whatever' })).toMatch(/rzp_live_/);
  });

  it('checks credentials with basic auth', async () => {
    const http = new StubHttp(ok);
    await new RazorpayAdapter(http).checkCredentials({ type: 'test', keyId: 'rzp_test_1', secret: 's3cret' });
    expect(http.last?.url).toBe('https://api.razorpay.com/v1/payments?count=1');
    expect(http.last?.headers.authorization).toBe(`Basic ${Buffer.from('rzp_test_1:s3cret').toString('base64')}`);
  });

  it('verifies webhook signatures', () => {
    const a = new RazorpayAdapter(new StubHttp(ok));
    const body = '{"event":"payment.captured"}';
    const now = new Date();
    expect(a.verifyWebhookSignature({ rawBody: body, headers: { 'x-razorpay-signature': hmac('wh', body) }, secret: 'wh', now })).toBe(true);
    expect(a.verifyWebhookSignature({ rawBody: body, headers: { 'x-razorpay-signature': hmac('nope', body) }, secret: 'wh', now })).toBe(false);
    expect(a.verifyWebhookSignature({ rawBody: body, headers: { 'x-razorpay-signature': 'zz' }, secret: 'wh', now })).toBe(false);
  });
});

describe('payments via adapters', () => {
  const cred = { type: 'test' as const, keyId: 'rzp_test_key', secret: 'rzp_secret' };
  const payment = { paymentId: 'pay_abc', amount: 50_000, currency: 'INR' as const, method: 'upi' as const, reference: 'ord-9', description: null, customerEmail: null, mandateReference: null };

  it('Razorpay creates an Order with basic auth and classifies errors', async () => {
    const http = new StubHttp(() => Promise.resolve({ status: 200, body: JSON.stringify({ id: 'order_1', status: 'created' }) }));
    const a = new RazorpayAdapter(http);
    expect(await a.createPayment(cred, payment)).toMatchObject({ kind: 'created', vendorReference: 'order_1', status: 'pending', clientSecret: null });
    expect(http.last).toMatchObject({ method: 'POST', url: 'https://api.razorpay.com/v1/orders' });
    expect(JSON.parse(http.last!.body!)).toEqual({ amount: 50_000, currency: 'INR', receipt: 'pay_abc', notes: { payvo_payment_id: 'pay_abc', payvo_reference: 'ord-9' } });

    const rejected = new RazorpayAdapter(new StubHttp(() => Promise.resolve({ status: 400, body: JSON.stringify({ error: { description: 'Amount too low' } }) })));
    expect(await rejected.createPayment(cred, payment)).toMatchObject({ kind: 'rejected', error: 'Amount too low', httpStatus: 400 });
    const down = new RazorpayAdapter(new StubHttp(() => Promise.resolve({ status: 502, body: '<html>' })));
    expect(await down.createPayment(cred, payment)).toMatchObject({ kind: 'retryable_error', error: 'Vendor error (502)' });
    const garbled = new RazorpayAdapter(new StubHttp(() => Promise.resolve({ status: 200, body: 'not json' })));
    expect(await garbled.createPayment(cred, payment)).toMatchObject({ kind: 'retryable_error', error: 'Unexpected response from the vendor' });
  });

  it('Stripe refuses methods it does not offer without calling out', async () => {
    const http = new StubHttp(ok);
    const r = await new StripeAdapter(http).createPayment({ type: 'test', keyId: 'pk_test_1', secret: 'sk_test_1' }, payment);
    expect(r).toMatchObject({ kind: 'retryable_error', error: 'Stripe does not support upi' });
    expect(http.last).toBeUndefined();
  });

  it('Razorpay parses payment and order events by order id', () => {
    const a = new RazorpayAdapter(new StubHttp(ok));
    const captured = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_x', order_id: 'order_1' } } } });
    expect(a.parseWebhook(captured, { 'x-razorpay-event-id': 'ev1' })).toEqual({
      object: 'payment',
      eventId: 'ev1',
      type: 'payment.captured',
      vendorReference: 'order_1',
      status: 'succeeded',
      failure: null,
    });
    const failed = JSON.stringify({ event: 'payment.failed', payload: { payment: { entity: { order_id: 'order_1', error_code: 'BAD_REQUEST_ERROR', error_description: 'UPI declined' } } } });
    expect(a.parseWebhook(failed, { 'x-razorpay-event-id': 'ev2' })).toMatchObject({ status: null, failure: { code: 'BAD_REQUEST_ERROR', message: 'UPI declined' } });
    expect(a.parseWebhook(JSON.stringify({ event: 'refund.created' }), { 'x-razorpay-event-id': 'ev3' })).toBeNull();
    expect(a.parseWebhook(captured, {})).toBeNull();
  });
});

describe('refunds via adapters', () => {
  const refund = { refundId: 're_abc', paymentReference: 'order_1', amount: 2_500, currency: 'INR' as const, reason: 'duplicate' as const };

  it('Stripe refunds the intent with the refund id as idempotency key', async () => {
    const http = new StubHttp(() => Promise.resolve({ status: 200, body: JSON.stringify({ id: 're_s1', status: 'succeeded' }) }));
    const r = await new StripeAdapter(http).refund({ type: 'test', keyId: 'pk_test_1', secret: 'sk_test_1' }, { ...refund, paymentReference: 'pi_1', currency: 'SGD' });
    expect(r).toMatchObject({ kind: 'created', vendorReference: 're_s1', status: 'succeeded' });
    expect(http.last).toMatchObject({ method: 'POST', url: 'https://api.stripe.com/v1/refunds', headers: { 'idempotency-key': 're_abc' } });
    expect(Object.fromEntries(new URLSearchParams(http.last!.body as string))).toEqual({
      payment_intent: 'pi_1',
      amount: '2500',
      reason: 'duplicate',
      'metadata[payvo_refund_id]': 're_abc',
    });
    const rejected = new StripeAdapter(new StubHttp(() => Promise.resolve({ status: 400, body: JSON.stringify({ error: { message: 'Charge already refunded' } }) })));
    expect(await rejected.refund({ type: 'test', keyId: 'pk', secret: 'sk' }, refund)).toMatchObject({ kind: 'rejected', error: 'Charge already refunded' });
  });

  it('Razorpay refunds the order\'s captured payment', async () => {
    const http = new StubHttp((req) =>
      Promise.resolve(
        req.method === 'GET'
          ? { status: 200, body: JSON.stringify({ items: [{ id: 'pay_failed', status: 'failed' }, { id: 'pay_ok', status: 'captured' }] }) }
          : { status: 200, body: JSON.stringify({ id: 'rfnd_1', status: 'pending' }) },
      ),
    );
    const r = await new RazorpayAdapter(http).refund({ type: 'test', keyId: 'rzp_test_1', secret: 's' }, refund);
    expect(r).toMatchObject({ kind: 'created', vendorReference: 'rfnd_1', status: 'pending' });
    expect(http.requests[1]).toMatchObject({ method: 'POST', url: 'https://api.razorpay.com/v1/payments/pay_ok/refund' });
    expect(JSON.parse(http.requests[1]!.body!)).toMatchObject({ amount: 2_500, speed: 'normal', receipt: 're_abc' });

    const none = new RazorpayAdapter(new StubHttp(() => Promise.resolve({ status: 200, body: JSON.stringify({ items: [] }) })));
    expect(await none.refund({ type: 'test', keyId: 'rzp_test_1', secret: 's' }, refund)).toMatchObject({ kind: 'rejected' });
  });

  it('parses refund webhooks from both vendors', () => {
    const stripe = new StripeAdapter(new StubHttp(ok));
    const updated = JSON.stringify({ id: 'evt_9', type: 'refund.updated', data: { object: { id: 're_s1', status: 'failed', failure_reason: 'expired_or_canceled_card' } } });
    expect(stripe.parseWebhook(updated)).toEqual({
      object: 'refund',
      eventId: 'evt_9',
      type: 'refund.updated',
      vendorReference: 're_s1',
      status: 'failed',
      failure: { code: 'expired_or_canceled_card', message: 'The processor could not complete the refund' },
    });
    const razorpay = new RazorpayAdapter(new StubHttp(ok));
    const processed = JSON.stringify({ event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_1', status: 'processed' } } } });
    expect(razorpay.parseWebhook(processed, { 'x-razorpay-event-id': 'ev9' })).toMatchObject({ object: 'refund', vendorReference: 'rfnd_1', status: 'succeeded', failure: null });
  });

  it('vendors without mandates step aside for routing', async () => {
    const http = new StubHttp(ok);
    expect(await new StripeAdapter(http).createMandate()).toMatchObject({ kind: 'retryable_error' });
    expect(http.last).toBeUndefined();
  });
});

describe('Razorpay NACH e-mandates', () => {
  const cred = { type: 'test' as const, keyId: 'rzp_test_1', secret: 's3cret' };
  const mandate = { mandateId: 'mdt_1', method: 'nach' as const, currency: 'INR' as const, maxAmount: 500_000, frequency: 'monthly', reference: 'PLAN-1', customerEmail: 'a@b.in', customerName: 'Asha', validUntil: '2027-12-31' };
  /** Razorpay as seen by the adapter: a registration link authorised by pay_auth, token confirmed. */
  const razorpay = (tokenStatus = 'confirmed', invoice: object = { id: 'inv_1', status: 'paid', payment_id: 'pay_auth', short_url: 'https://rzp.io/i/abc' }) =>
    new StubHttp(async (req) => {
      const path = new URL(req.url).pathname;
      const body = (json: object, status = 200) => ({ status, body: JSON.stringify(json) });
      if (path === '/v1/subscription_registration/auth_links') return body({ id: 'inv_1', short_url: 'https://rzp.io/i/abc' });
      if (path === '/v1/invoices/inv_1') return body(invoice);
      if (path === '/v1/payments/pay_auth') return body({ id: 'pay_auth', customer_id: 'cust_1', token_id: 'token_1' });
      if (path === '/v1/customers/cust_1/tokens/token_1') return body(req.method === 'DELETE' ? { deleted: true } : { id: 'token_1', recurring_details: { status: tokenStatus } });
      if (path === '/v1/customers/cust_1') return body({ id: 'cust_1', email: 'a@b.in', contact: '+919000000000' });
      if (path === '/v1/orders') return body({ id: 'order_9' });
      if (path === '/v1/payments/create/recurring') return body({ razorpay_payment_id: 'pay_9', razorpay_order_id: 'order_9' });
      return body({}, 404);
    });

  it('registers a mandate as a registration link and redirects the customer to it', async () => {
    const http = razorpay();
    const a = new RazorpayAdapter(http);
    expect(await a.createMandate(cred, mandate)).toMatchObject({ kind: 'created', vendorReference: 'inv_1' });
    expect(JSON.parse(http.requests[0]!.body!)).toMatchObject({
      type: 'link',
      amount: 0,
      currency: 'INR',
      receipt: 'mdt_1',
      subscription_registration: { method: 'emandate', max_amount: 500_000, frequency: 'monthly', expire_at: 1830297599 },
    });
    expect(await a.mandateAction(cred, { vendorReference: 'inv_1' })).toEqual({ ok: true, action: { type: 'redirect', url: 'https://rzp.io/i/abc' } });
    expect(await a.createMandate(cred, { ...mandate, method: 'egiro', currency: 'SGD' })).toMatchObject({ kind: 'retryable_error' });
  });

  it('reads the mandate state from the recurring token', async () => {
    expect(await new RazorpayAdapter(razorpay('confirmed')).getMandateStatus(cred, 'inv_1')).toEqual({ ok: true, status: 'active', failure: null });
    expect(await new RazorpayAdapter(razorpay('initiated')).getMandateStatus(cred, 'inv_1')).toEqual({ ok: true, status: null, failure: null });
    expect(await new RazorpayAdapter(razorpay('rejected')).getMandateStatus(cred, 'inv_1')).toMatchObject({ ok: true, status: 'failed' });
    const unpaid = razorpay('confirmed', { id: 'inv_1', status: 'issued' });
    expect(await new RazorpayAdapter(unpaid).getMandateStatus(cred, 'inv_1')).toEqual({ ok: true, status: null, failure: null });
    const expired = razorpay('confirmed', { id: 'inv_1', status: 'expired' });
    expect(await new RazorpayAdapter(expired).getMandateStatus(cred, 'inv_1')).toMatchObject({ ok: true, status: 'failed', failure: { code: 'authorisation_expired' } });
  });

  it('charges with an auto-captured order and a recurring payment on the token', async () => {
    const http = razorpay();
    const r = await new RazorpayAdapter(http).createPayment(cred, { paymentId: 'pay_x', amount: 29_900, currency: 'INR', method: 'nach', reference: 'PLAN-1-JAN', description: null, customerEmail: null, mandateReference: 'inv_1' });
    expect(r).toMatchObject({ kind: 'created', vendorReference: 'order_9', status: 'processing' });
    const order = http.requests.find((q) => q.url.endsWith('/v1/orders'))!;
    expect(JSON.parse(order.body!)).toMatchObject({ amount: 29_900, currency: 'INR', payment_capture: true });
    const charge = http.requests.find((q) => q.url.endsWith('/v1/payments/create/recurring'))!;
    expect(JSON.parse(charge.body!)).toMatchObject({ email: 'a@b.in', contact: '+919000000000', order_id: 'order_9', customer_id: 'cust_1', token: 'token_1', recurring: true });
  });

  it('cancels by deleting the token', async () => {
    const http = razorpay();
    expect(await new RazorpayAdapter(http).cancelMandate(cred, 'inv_1')).toEqual({ ok: true, error: null });
    expect(http.last).toMatchObject({ method: 'DELETE', url: 'https://api.razorpay.com/v1/customers/cust_1/tokens/token_1' });
  });
});

describe('checkout actions and status', () => {
  const cred = { type: 'test' as const, keyId: 'rzp_test_1', secret: 's3cret' };
  const req = { vendorReference: 'order_1', clientSecret: null, method: 'netbanking' as const, bank: 'hdfc', returnUrl: 'https://pay.example/c/cs_1' };

  it('Razorpay opens Checkout for the order with its bank code', async () => {
    const r = await new RazorpayAdapter(new StubHttp(ok)).checkoutAction(cred, req);
    expect(r).toEqual({ ok: true, action: { type: 'razorpay', keyId: 'rzp_test_1', orderId: 'order_1', method: 'netbanking', bank: 'HDFC' } });
    expect(await new RazorpayAdapter(new StubHttp(ok)).checkoutAction(cred, { ...req, method: 'paynow' })).toMatchObject({ ok: false, rejected: true });
  });

  it('Razorpay status comes from the order payments', async () => {
    const items = (...xs: object[]) => new StubHttp(() => Promise.resolve({ status: 200, body: JSON.stringify({ items: xs }) }));
    const a = (http: StubHttp) => new RazorpayAdapter(http).getStatus(cred, 'order_1');
    expect(await a(items({ status: 'failed', error_code: 'BAD_REQUEST_ERROR', error_description: 'Declined' }, { status: 'captured' }))).toEqual({ ok: true, status: 'succeeded', failure: null });
    expect(await a(items({ status: 'authorized' }))).toEqual({ ok: true, status: 'processing', failure: null });
    expect(await a(items({ status: 'failed', error_code: 'BAD_REQUEST_ERROR', error_description: 'Declined' }))).toEqual({
      ok: true,
      status: null,
      failure: { code: 'BAD_REQUEST_ERROR', message: 'Declined' },
    });
    const http = items();
    await a(http);
    expect(http.requests[0]!.url).toBe('https://api.razorpay.com/v1/orders/order_1/payments');
  });

  it('Stripe cards hand the client secret to Elements; FPX confirms with the bank and redirects', async () => {
    const stripeCred = { type: 'test' as const, keyId: 'pk_test_1', secret: 'sk_test_1' };
    const cards = await new StripeAdapter(new StubHttp(ok)).checkoutAction(stripeCred, { ...req, method: 'cards', clientSecret: 'pi_1_secret' });
    expect(cards).toEqual({ ok: true, action: { type: 'stripe_card', publishableKey: 'pk_test_1', clientSecret: 'pi_1_secret' } });

    const http = new StubHttp((r) =>
      Promise.resolve(
        r.method === 'GET'
          ? { status: 200, body: JSON.stringify({ status: 'requires_payment_method' }) }
          : { status: 200, body: JSON.stringify({ status: 'requires_action', next_action: { redirect_to_url: { url: 'https://bank.example/fpx' } } }) },
      ),
    );
    const fpx = await new StripeAdapter(http).checkoutAction(stripeCred, { ...req, vendorReference: 'pi_1', method: 'fpx', bank: 'maybank' });
    expect(fpx).toEqual({ ok: true, action: { type: 'redirect', url: 'https://bank.example/fpx' } });
    expect(Object.fromEntries(new URLSearchParams(http.requests[1]!.body as string))).toEqual({
      'payment_method_data[type]': 'fpx',
      'payment_method_data[fpx][bank]': 'maybank2u',
      return_url: 'https://pay.example/c/cs_1',
    });
  });

  it('Stripe status maps the intent and its last error', async () => {
    const http = new StubHttp(() =>
      Promise.resolve({ status: 200, body: JSON.stringify({ status: 'requires_payment_method', last_payment_error: { code: 'card_declined', message: 'Declined' } }) }),
    );
    expect(await new StripeAdapter(http).getStatus({ type: 'test', keyId: 'pk', secret: 'sk' }, 'pi_1')).toEqual({
      ok: true,
      status: 'pending',
      failure: { code: 'card_declined', message: 'Declined' },
    });
    const down = new StripeAdapter(new StubHttp(() => Promise.resolve({ status: 503, body: '' })));
    expect(await down.getStatus({ type: 'test', keyId: 'pk', secret: 'sk' }, 'pi_1')).toMatchObject({ ok: false });
  });
});
