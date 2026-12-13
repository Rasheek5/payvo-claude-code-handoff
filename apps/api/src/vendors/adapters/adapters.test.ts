import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { RazorpayAdapter } from './razorpay.adapter.js';
import { StripeAdapter } from './stripe.adapter.js';
import { VendorHttp, type VendorHttpRequest, type VendorHttpResponse } from './vendor-http.js';

class StubHttp extends VendorHttp {
  last?: VendorHttpRequest;
  constructor(private readonly reply: () => Promise<VendorHttpResponse>) {
    super();
  }
  request(req: VendorHttpRequest) {
    this.last = req;
    return this.reply();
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
