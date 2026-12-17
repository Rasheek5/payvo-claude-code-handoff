import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MAX_ATTEMPTS_PER_SESSION } from '../src/checkout/checkout.service.js';
import { login, startApp, type TestApp } from './harness.js';
import { defaultAccountData } from '../src/merchants/merchant-accounts.service.js';

let t: TestApp;
let root: string;
let merchantId: string;
let testKey: string;
let otherKey: string;
let stripeId: string;

const auth = (key = testKey, idem = `idem-${Math.random()}`) => ({ authorization: `Bearer ${key}`, 'idempotency-key': idem });
const sgSession = { amount: 124_800, currency: 'SGD', country: 'SG', reference: 'ORD-8821', successUrl: 'https://shop.example/thanks', cancelUrl: 'https://shop.example/cart' };

const createSession = async (body: object = sgSession, key = testKey) => {
  const res = await t.req('POST', '/v1/checkout/sessions', body, undefined, auth(key));
  expect(res.status).toBe(201);
  return res.body.id as string;
};
const view = async (id: string) => (await t.req('GET', `/checkout/sessions/${id}`)).body;
const start = (id: string, method: string, extra: object = {}, attemptKey = `att-${Math.random().toString(36).slice(2, 12)}`) =>
  t.req('POST', `/checkout/sessions/${id}/payments`, { method, attemptKey, ...extra });
const simulate = (id: string, paymentId: string, body: object) => t.req('POST', `/checkout/sessions/${id}/payments/${paymentId}/simulate`, body);

beforeAll(async () => {
  t = await startApp();
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
  root = await login(t, 'admin', 'root@payvo.io');

  merchantId = (await t.prisma.merchant.create({ data: { legalName: 'TechStore SG', country: 'SG', status: 'IN_PROGRESS', accounts: defaultAccountData() } })).id;
  const other = (await t.prisma.merchant.create({ data: { legalName: 'Other Co', country: 'SG', status: 'IN_PROGRESS', accounts: defaultAccountData() } })).id;

  const vendor = async (body: object, cred: object, fees: { method: string; currency: string }[]) => {
    const id = (await t.req('POST', '/admin/vendors', body, root)).body.id as string;
    expect((await t.req('POST', `/admin/vendors/${id}/credentials`, { label: 'test', type: 'test', ...cred }, root)).status).toBe(201);
    await t.req('PUT', `/admin/vendors/${id}/fees`, { fees: fees.map((f) => ({ ...f, percent: '1.0', fixed: '0' })) }, root);
    await t.req('PATCH', `/admin/vendors/${id}`, { status: 'ACTIVE' }, root);
    return id;
  };
  const simId = await vendor(
    { name: 'Test Processor', slug: 'payvo-test', adapter: 'simulator', countries: ['SG', 'MY'], methods: ['cards', 'fpx'] },
    { keyId: 'sim_key', secret: 'sim_secret_value' },
    [
      { method: 'cards', currency: 'SGD' },
      { method: 'fpx', currency: 'MYR' },
    ],
  );
  stripeId = await vendor(
    { name: 'Stripe SG', slug: 'stripe-sg', adapter: 'stripe', countries: ['SG'], methods: ['paynow'] },
    { keyId: 'pk_test_123', secret: 'sk_test_ABCDEFGH' },
    [{ method: 'paynow', currency: 'SGD' }],
  );
  for (const [country, method, currency, vendorId] of [
    ['SG', 'cards', 'SGD', simId],
    ['SG', 'paynow', 'SGD', stripeId],
    ['MY', 'fpx', 'MYR', simId],
  ] as const) {
    await t.req('PUT', '/admin/payment-methods', { country, method, enabled: true }, root);
    await t.req('POST', '/admin/routing/rules', { country, method, currency, primaryVendorId: vendorId }, root);
  }
  // Enabled but not routable: hidden from the page.
  await t.req('PUT', '/admin/payment-methods', { country: 'SG', method: 'egiro', enabled: true }, root);

  testKey = (await t.req('POST', `/admin/merchants/${merchantId}/api-keys`, { label: 'Server', mode: 'test' }, root)).body.secret;
  otherKey = (await t.req('POST', `/admin/merchants/${other}/api-keys`, { label: 'Server', mode: 'test' }, root)).body.secret;
  await t.req('POST', `/admin/merchants/${merchantId}/webhook-endpoints`, { url: 'https://shop.example/hooks', mode: 'test', events: ['payment.succeeded', 'checkout.session.completed', 'checkout.session.expired'] }, root);
});
afterAll(() => t?.close());

beforeEach(() => {
  t.vendorHttp.requests.length = 0;
  t.webhookHttp.requests.length = 0;
});

describe('POST /v1/checkout/sessions', () => {
  it('creates a session with a hosted URL and replays by Idempotency-Key', async () => {
    const headers = auth(testKey, 'cs-idem-1');
    const first = await t.req('POST', '/v1/checkout/sessions', sgSession, undefined, headers);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({
      object: 'checkout_session',
      mode: 'test',
      status: 'open',
      amount: 124_800,
      methods: null,
      paymentId: null,
      url: `http://localhost:3003/c/${first.body.id}`,
      expiresAt: '2026-12-13T09:30:00.000Z',
    });
    expect(first.body.id).toMatch(/^cs_[A-Za-z0-9_-]{20}$/);

    const again = await t.req('POST', '/v1/checkout/sessions', sgSession, undefined, headers);
    expect(again.status).toBe(200);
    expect(again.raw.headers['idempotent-replayed']).toBe('true');
    expect(again.body.id).toBe(first.body.id);
    expect((await t.req('POST', '/v1/checkout/sessions', { ...sgSession, amount: 1 }, undefined, headers)).body.code).toBe('IDEMPOTENCY_MISMATCH');

    expect((await t.req('GET', `/v1/checkout/sessions/${first.body.id}`, undefined, undefined, auth())).body.id).toBe(first.body.id);
    expect((await t.req('GET', `/v1/checkout/sessions/${first.body.id}`, undefined, undefined, auth(otherKey))).status).toBe(404);
  });

  it('validates the request', async () => {
    const bad = async (body: object, headers = auth()) => (await t.req('POST', '/v1/checkout/sessions', body, undefined, headers)).body;
    expect((await bad({ ...sgSession, methods: ['upi'] })).issues).toEqual([expect.objectContaining({ path: 'methods' })]);
    expect((await bad({ ...sgSession, methods: ['egiro'] })).code).toBe('VALIDATION_FAILED');
    expect((await bad({ ...sgSession, successUrl: 'javascript:alert(1)' })).code).toBe('VALIDATION_FAILED');
    expect((await bad({ ...sgSession, expiresInMinutes: 1 })).code).toBe('VALIDATION_FAILED');
    expect((await bad(sgSession, { authorization: `Bearer ${testKey}` } as never)).code).toBe('VALIDATION_FAILED');
    expect((await t.req('POST', '/v1/checkout/sessions', sgSession)).status).toBe(401);
  });
});

describe('hosted checkout', () => {
  it('shows only routable methods and no internals', async () => {
    const id = await createSession();
    const v = await view(id);
    expect(v).toMatchObject({ id, status: 'open', merchant: { name: 'TechStore SG', website: 'shop.example' }, amount: 124_800, currency: 'SGD', methods: ['cards', 'paynow'], payment: null });
    expect(JSON.stringify(v)).not.toMatch(/merchantId|idempotency|requestHash|vendor/i);

    const limited = await createSession({ ...sgSession, methods: ['paynow'] });
    expect((await view(limited)).methods).toEqual(['paynow']);
  });

  it('404s unknown or malformed ids', async () => {
    expect((await t.req('GET', '/checkout/sessions/cs_AAAAAAAAAAAAAAAAAAAA')).status).toBe(404);
    expect((await t.req('GET', '/checkout/sessions/not-an-id')).status).toBe(404);
  });

  it('fails, retries and completes with the test processor', async () => {
    const id = await createSession();
    const attemptKey = 'attempt-one';
    const first = await start(id, 'cards', {}, attemptKey);
    expect(first.status).toBe(200);
    expect(first.body.action).toEqual({ type: 'simulator' });
    expect(first.body.session.payment).toMatchObject({ method: 'cards', status: 'pending', failure: null });
    const paymentId = first.body.session.payment.id as string;
    expect(t.vendorHttp.requests).toEqual([]); // no network

    // Double-click / refresh with the same attempt key: same payment.
    expect((await start(id, 'cards', {}, attemptKey)).body.session.payment.id).toBe(paymentId);

    const failed = (await simulate(id, paymentId, { outcome: 'fail', failureCode: 'insufficient_funds' })).body;
    expect(failed).toMatchObject({ status: 'open', payment: { id: paymentId, status: 'failed', failure: { code: 'insufficient_funds' } } });
    expect((await simulate(id, paymentId, { outcome: 'succeed' })).body.code).toBe('INVALID_STATE');

    const retry = (await start(id, 'cards')).body.session.payment.id as string;
    expect(retry).not.toBe(paymentId);
    const done = (await simulate(id, retry, { outcome: 'succeed' })).body;
    expect(done).toMatchObject({ status: 'complete', methods: [], payment: { id: retry, status: 'succeeded' } });

    const merchantView = (await t.req('GET', `/v1/checkout/sessions/${id}`, undefined, undefined, auth())).body;
    expect(merchantView).toMatchObject({ status: 'complete', paymentId: retry, completedAt: expect.any(String) });
    expect((await t.req('GET', `/v1/payments/${retry}`, undefined, undefined, auth())).body.checkoutSessionId).toBe(id);
    expect((await start(id, 'cards')).body.code).toBe('CHECKOUT_CLOSED');

    await t.dispatcher.runOnce();
    const types = t.webhookHttp.requests.map((r) => JSON.parse(r.body as string).type);
    expect(types).toEqual(expect.arrayContaining(['payment.succeeded', 'checkout.session.completed']));
    const completed = t.webhookHttp.requests.map((r) => JSON.parse(r.body as string)).find((e) => e.type === 'checkout.session.completed');
    expect(completed.data).toMatchObject({ id, status: 'complete', paymentId: retry });
  });

  it('tells client SDKs the outcome: open, processing while a payment is underway, then completed', async () => {
    const result = async (id: string) => (await t.req('GET', `/checkout/sessions/${id}/result`)).body;
    const id = await createSession();
    expect(await result(id)).toEqual({ object: 'checkout_result', sessionId: id, status: 'open', paymentId: null });

    // Started and waiting on the customer or processor: never reported as a cancel.
    const paymentId = (await start(id, 'cards')).body.session.payment.id as string;
    expect(await result(id)).toMatchObject({ status: 'processing', paymentId });

    // Declined: nothing underway, so closing the page now is a cancel.
    await simulate(id, paymentId, { outcome: 'fail', failureCode: 'card_declined' });
    expect(await result(id)).toMatchObject({ status: 'open', paymentId: null });

    const retry = (await start(id, 'cards')).body.session.payment.id as string;
    await simulate(id, retry, { outcome: 'succeed' });
    expect(await result(id)).toEqual({ object: 'checkout_result', sessionId: id, status: 'completed', paymentId: retry });

    const short = await createSession({ ...sgSession, expiresInMinutes: 5 });
    t.clock.advance(5 * 60 + 1);
    expect(await result(short)).toMatchObject({ status: 'expired', paymentId: null });
    expect((await t.req('GET', '/checkout/sessions/cs_nope/result')).status).toBe(404);
  });

  it('rejects unavailable methods and bank methods without a bank', async () => {
    const id = await createSession();
    expect((await start(id, 'upi')).body.code).toBe('METHOD_UNAVAILABLE');
    const sg = await createSession({ ...sgSession, methods: ['paynow'] });
    expect((await start(sg, 'cards')).body.code).toBe('METHOD_UNAVAILABLE');

    const my = await createSession({ ...sgSession, country: 'MY', currency: 'MYR' });
    expect((await view(my)).methods).toEqual(['fpx']);
    expect((await start(my, 'fpx')).body.issues).toEqual([expect.objectContaining({ path: 'bank' })]);
    expect((await start(my, 'fpx', { bank: 'nope' })).status).toBe(400);
    expect((await start(my, 'fpx', { bank: 'maybank' })).body.action).toEqual({ type: 'simulator' });
  });

  it('caps payment attempts per session', async () => {
    const id = await createSession();
    for (let i = 0; i < MAX_ATTEMPTS_PER_SESSION; i++) expect((await start(id, 'cards', {}, `attempt-${i}`)).status).toBe(200);
    expect((await start(id, 'cards')).body.code).toBe('TOO_MANY_ATTEMPTS');
    expect((await start(id, 'cards', {}, 'attempt-3')).status).toBe(200); // a repeat is still fine
  });

  it('expires sessions and tells the merchant', async () => {
    const id = await createSession({ ...sgSession, expiresInMinutes: 5 });
    t.clock.advance(5 * 60 + 1);
    expect(await t.checkout.expireDue()).toBeGreaterThanOrEqual(1);
    expect((await view(id)).status).toBe('expired');
    expect((await start(id, 'cards')).body.code).toBe('CHECKOUT_CLOSED');
    expect(await t.checkout.expireDue()).toBe(0);

    await t.dispatcher.runOnce();
    const expired = t.webhookHttp.requests.map((r) => JSON.parse(r.body as string)).filter((e) => e.type === 'checkout.session.expired');
    expect(expired.map((e) => e.data.id)).toContain(id);
  });

  it('confirms PayNow with Stripe, shows the QR and syncs the result', async () => {
    const id = await createSession({ ...sgSession, methods: ['paynow'] });
    const qr = { paynow_display_qr_code: { image_url_png: 'https://qr.stripe.example/qr.png', data: '000201...' } };
    t.vendorHttp.respond = (r) => {
      if (r.method === 'POST' && r.url.endsWith('/v1/payment_intents')) return { status: 200, body: JSON.stringify({ id: 'pi_paynow', status: 'requires_payment_method', client_secret: 'pi_paynow_secret' }) };
      if (r.method === 'GET') return { status: 200, body: JSON.stringify({ id: 'pi_paynow', status: 'requires_payment_method' }) };
      return { status: 200, body: JSON.stringify({ id: 'pi_paynow', status: 'requires_action', next_action: qr }) };
    };
    const res = (await start(id, 'paynow')).body;
    expect(res.action).toEqual({ type: 'qr', imageUrl: 'https://qr.stripe.example/qr.png', data: '000201...' });
    const confirm = t.vendorHttp.requests.find((r) => r.url.endsWith('/confirm'))!;
    expect(Object.fromEntries(new URLSearchParams(confirm.body as string))).toEqual({ 'payment_method_data[type]': 'paynow' });
    const paymentId = res.session.payment.id as string;

    // The customer pays; the page polls sync. Vendor calls are throttled per payment.
    t.vendorHttp.requests.length = 0;
    t.vendorHttp.respond = () => ({ status: 200, body: JSON.stringify({ id: 'pi_paynow', status: 'processing' }) });
    expect((await t.req('POST', `/checkout/sessions/${id}/payments/${paymentId}/sync`)).body.payment.status).toBe('processing');
    t.vendorHttp.respond = () => ({ status: 200, body: JSON.stringify({ id: 'pi_paynow', status: 'succeeded' }) });
    expect((await t.req('POST', `/checkout/sessions/${id}/payments/${paymentId}/sync`)).body.payment.status).toBe('processing');
    expect(t.vendorHttp.requests).toHaveLength(1);
    t.clock.advance(6);
    const synced = (await t.req('POST', `/checkout/sessions/${id}/payments/${paymentId}/sync`)).body;
    expect(synced).toMatchObject({ status: 'complete', payment: { status: 'succeeded' } });

    // Simulation is test-processor only.
    expect((await simulate(id, paymentId, { outcome: 'succeed' })).body.code).toBe('INVALID_STATE');
  });

  it('fails the payment when the vendor refuses to confirm it', async () => {
    const id = await createSession({ ...sgSession, methods: ['paynow'] });
    t.vendorHttp.respond = (r) => {
      if (r.method === 'POST' && r.url.endsWith('/v1/payment_intents')) return { status: 200, body: JSON.stringify({ id: 'pi_refused', status: 'requires_payment_method', client_secret: 's' }) };
      if (r.method === 'GET') return { status: 200, body: JSON.stringify({ id: 'pi_refused', status: 'requires_payment_method' }) };
      return { status: 400, body: JSON.stringify({ error: { message: 'PayNow is not enabled on this account' } }) };
    };
    const res = (await start(id, 'paynow')).body;
    expect(res.action).toBeNull();
    expect(res.session).toMatchObject({ status: 'open', payment: { status: 'failed', failure: { code: 'processor_declined', message: 'PayNow is not enabled on this account' } } });
  });

  it('keeps the test processor out of live mode', async () => {
    const simId = (await t.prisma.vendor.findFirstOrThrow({ where: { slug: 'payvo-test' } })).id;
    const res = await t.req('POST', `/admin/vendors/${simId}/credentials`, { label: 'live', type: 'live', keyId: 'sim_live', secret: 'sim_live_secret' }, root);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('CREDENTIAL_FORMAT');
  });
});
