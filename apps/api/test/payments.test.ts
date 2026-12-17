import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { VendorHttpRequest } from '../src/vendors/adapters/vendor-http.js';
import { login, startApp, type TestApp } from './harness.js';
import { defaultAccountData } from '../src/merchants/merchant-accounts.service.js';
import { KeyRotation } from '../src/secrets/key-rotation.service.js';

let t: TestApp;
let root: string;
let support: string;
let merchantId: string;
let otherMerchantId: string;
let testKey: string;
let stripeA: string;
let stripeB: string;

const STRIPE_WEBHOOK_SECRET = 'whsec_stripe_test_secret';

const intent = (id: string, status = 'requires_payment_method') => ({
  status: 200,
  body: JSON.stringify({ id, status, client_secret: `${id}_secret_abc` }),
});

/** Who the fake vendor HTTP was called for, by bearer secret. */
const calledWith = (r: VendorHttpRequest) => r.headers.authorization;

const pay = (body: object, key = testKey, idem = `idem-${Math.random()}`) =>
  t.req('POST', '/v1/payments', body, undefined, { authorization: `Bearer ${key}`, 'idempotency-key': idem });

const sgCards = { amount: 10_000, currency: 'SGD', country: 'SG', method: 'cards', reference: 'order-1' };

function stripeEvent(type: string, object: object, id = `evt_${Math.random().toString(36).slice(2)}`) {
  const body = JSON.stringify({ id, type, data: { object } });
  const ts = Math.floor(t.clock.now().getTime() / 1000);
  const sig = createHmac('sha256', STRIPE_WEBHOOK_SECRET).update(`${ts}.${body}`).digest('hex');
  return { body, headers: { 'stripe-signature': `t=${ts},v1=${sig}` } };
}
const sendStripe = (slug: string, e: { body: string; headers: Record<string, string> }) => t.req('POST', `/webhooks/vendors/${slug}`, e.body, undefined, e.headers);

beforeAll(async () => {
  t = await startApp();
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
  await t.createActiveAdmin('support@payvo.io', 'SUPPORT');
  root = await login(t, 'admin', 'root@payvo.io');
  support = await login(t, 'admin', 'support@payvo.io');

  merchantId = (await t.prisma.merchant.create({ data: { legalName: 'Acme SG Pte Ltd', country: 'SG', status: 'IN_PROGRESS', accounts: defaultAccountData() } })).id;
  otherMerchantId = (await t.prisma.merchant.create({ data: { legalName: 'Other Co', country: 'SG', status: 'APPROVED', accounts: defaultAccountData() } })).id;

  const vendor = async (name: string, slug: string, secret: string) => {
    const id = (await t.req('POST', '/admin/vendors', { name, slug, adapter: 'stripe', countries: ['SG'], methods: ['cards', 'paynow'] }, root)).body.id as string;
    await t.req('POST', `/admin/vendors/${id}/credentials`, { label: 'test', type: 'test', keyId: 'pk_test_1', secret, webhookSecret: STRIPE_WEBHOOK_SECRET }, root);
    await t.req('PUT', `/admin/vendors/${id}/fees`, { fees: [{ method: 'cards', percent: '2.9', fixed: '0.30', currency: 'SGD' }] }, root);
    await t.req('PATCH', `/admin/vendors/${id}`, { status: 'ACTIVE' }, root);
    return id;
  };
  stripeA = await vendor('Stripe A', 'stripe-a', 'sk_test_AAAAAAAA');
  stripeB = await vendor('Stripe B', 'stripe-b', 'sk_test_BBBBBBBB');
  await t.req('POST', '/admin/routing/rules', { country: 'SG', method: 'cards', currency: 'SGD', primaryVendorId: stripeA, fallbackVendorId: stripeB }, root);
  await t.req('PUT', '/admin/payment-methods', { country: 'SG', method: 'cards', enabled: true }, root);

  testKey = (await t.req('POST', `/admin/merchants/${merchantId}/api-keys`, { label: 'Server', mode: 'test' }, root)).body.secret;
});
afterAll(() => t?.close());

beforeEach(() => {
  t.vendorHttp.requests.length = 0;
  t.vendorHttp.respond = () => intent(`pi_${Math.random().toString(36).slice(2)}`);
  t.webhookHttp.requests.length = 0;
  t.webhookHttp.respond = () => ({ status: 200, body: '' });
});

describe('merchant API keys (admin-issued)', () => {
  it('shows the secret once and stores only a hash', async () => {
    expect(testKey).toMatch(/^pvsk_test_[A-Za-z0-9_-]{43}$/);
    const list = (await t.req('GET', `/admin/merchants/${merchantId}/api-keys`, undefined, root)).body;
    expect(list).toEqual([expect.objectContaining({ label: 'Server', mode: 'test', status: 'active', maskedKey: `pvsk_test_…${testKey.slice(-4)}` })]);
    expect(JSON.stringify(list)).not.toContain(testKey);
    const row = await t.prisma.merchantApiKey.findFirstOrThrow({ where: { merchantId } });
    expect(row.secretHash).not.toContain(testKey.slice(10));
  });

  it('refuses live keys until the merchant is approved, and checks permissions', async () => {
    const live = await t.req('POST', `/admin/merchants/${merchantId}/api-keys`, { label: 'Live', mode: 'live' }, root);
    expect(live).toMatchObject({ status: 409, body: { code: 'MERCHANT_NOT_APPROVED' } });
    expect((await t.req('GET', `/admin/merchants/${merchantId}/api-keys`, undefined, support)).status).toBe(403);
  });

  it('rejects missing, malformed and revoked keys', async () => {
    expect((await t.req('GET', '/v1/payments')).body.code).toBe('INVALID_API_KEY');
    expect((await t.req('GET', '/v1/payments', undefined, undefined, { authorization: 'Bearer pvsk_test_nope' })).status).toBe(401);
    // A session cookie is no substitute for a key.
    expect((await t.req('GET', '/v1/payments', undefined, root)).status).toBe(401);

    const extra = (await t.req('POST', `/admin/merchants/${merchantId}/api-keys`, { label: 'Temp', mode: 'test' }, root)).body;
    expect((await t.req('GET', '/v1/payments', undefined, undefined, { authorization: `Bearer ${extra.secret}` })).status).toBe(200);
    await t.req('DELETE', `/admin/merchants/${merchantId}/api-keys/${extra.key.id}`, undefined, root);
    expect((await t.req('GET', '/v1/payments', undefined, undefined, { authorization: `Bearer ${extra.secret}` })).status).toBe(401);
  });
});

describe('merchant API key scopes and IP allowlist (docs/SECURITY.md, S5)', () => {
  const issue = async (body: object) => (await t.req('POST', `/admin/merchants/${merchantId}/api-keys`, { label: 'Scoped', mode: 'test', ...body }, root)).body;
  const call = (method: 'GET' | 'POST', url: string, secret: string, ip = '127.0.0.1') =>
    t.app.inject({ method, url, payload: method === 'POST' ? {} : undefined, headers: { authorization: `Bearer ${secret}` }, remoteAddress: ip });

  it('gives keys full access by default, and lists what each key may do', async () => {
    const full = await issue({});
    expect(full.key.scopes).toHaveLength(8);
    expect(full.key.allowedIps).toEqual([]);
  });

  it('lets a read-only key read but not write, naming the missing scope', async () => {
    const readOnly = await issue({ scopes: ['payments:read', 'refunds:read'] });
    expect(readOnly.key.scopes).toEqual(['payments:read', 'refunds:read']);
    expect((await call('GET', '/v1/payments', readOnly.secret)).statusCode).toBe(200);
    const write = await call('POST', '/v1/payments', readOnly.secret);
    expect(write.statusCode).toBe(403);
    expect(write.json()).toMatchObject({ code: 'API_KEY_SCOPE', message: expect.stringContaining('payments:write') });
    expect((await call('GET', '/v1/mandates', readOnly.secret)).json().code).toBe('API_KEY_SCOPE');
    expect((await call('POST', '/v1/checkout/sessions', readOnly.secret)).json().code).toBe('API_KEY_SCOPE');
  });

  it('accepts requests only from allowed addresses and ranges, and raises an alert otherwise', async () => {
    const locked = await issue({ allowedIps: ['203.0.113.0/24', '2001:db8::1'] });
    expect((await call('GET', '/v1/payments', locked.secret, '203.0.113.77')).statusCode).toBe(200);
    expect((await call('GET', '/v1/payments', locked.secret, '::ffff:203.0.113.8')).statusCode).toBe(200);
    expect((await call('GET', '/v1/payments', locked.secret, '2001:db8::1')).statusCode).toBe(200);
    const blocked = await call('GET', '/v1/payments', locked.secret, '198.51.100.4');
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toMatchObject({ code: 'IP_NOT_ALLOWED', message: expect.stringContaining('198.51.100.4') });
    const alert = await t.prisma.auditLog.findFirst({ where: { action: 'security.api_key_ip_blocked', entityId: locked.key.id } });
    expect(alert).toMatchObject({ merchantId });
  });

  it('rejects bad scopes and addresses', async () => {
    const r = await t.req('POST', `/admin/merchants/${merchantId}/api-keys`, { label: 'Bad', mode: 'test', scopes: [], allowedIps: ['10.0.0.300'] }, root);
    expect(r).toMatchObject({ status: 400, body: { code: 'VALIDATION_FAILED' } });
    expect(JSON.stringify(r.body)).toMatch(/at least one permission/);
    expect(JSON.stringify(r.body)).toMatch(/IP address or range/);
  });
});

describe('POST /v1/payments', () => {
  it('creates a PaymentIntent on the primary vendor and stores the vendor fee once', async () => {
    t.vendorHttp.respond = () => intent('pi_happy');
    const r = await pay({ ...sgCards, metadata: { orderId: '42' } }, testKey, 'happy-1');
    expect(r.status).toBe(201);
    expect(r.raw.headers['idempotent-replayed']).toBe('false');
    expect(r.body).toMatchObject({ object: 'payment', mode: 'test', amount: 10_000, status: 'pending', processor: 'stripe', metadata: { orderId: '42' } });
    expect(r.body.id).toMatch(/^pay_/);
    // Vendor costs, credentials and names never reach the merchant. The PaymentIntent's client
    // secret does, only as the customer's next step: it is made for the payer's browser.
    expect(JSON.stringify(r.body)).not.toMatch(/vendorFee|sk_test_|Stripe A/);
    expect(r.body.nextAction).toEqual({ type: 'stripe_card', publishableKey: 'pk_test_1', clientSecret: 'pi_happy_secret_abc' });

    const [req] = t.vendorHttp.requests;
    expect(req).toMatchObject({ method: 'POST', url: 'https://api.stripe.com/v1/payment_intents' });
    expect(req!.headers).toMatchObject({ authorization: 'Bearer sk_test_AAAAAAAA', 'idempotency-key': r.body.id });
    expect(Object.fromEntries(new URLSearchParams(req!.body))).toEqual({
      amount: '10000',
      currency: 'sgd',
      'payment_method_types[]': 'card',
      'metadata[payvo_payment_id]': r.body.id,
      'metadata[payvo_reference]': 'order-1',
    });

    const admin = (await t.req('GET', `/admin/payments/${r.body.id}`, undefined, root)).body;
    // 2.9% of 100.00 + 0.30 = 3.20
    expect(admin).toMatchObject({
      vendor: { name: 'Stripe A' },
      vendorReference: 'pi_happy',
      vendorFee: { amount: 320, currency: 'SGD', rate: '2.9000', fixed: 30, fixedCurrency: 'SGD' },
      attempts: [{ vendorName: 'Stripe A', outcome: 'created' }],
    });
    const stored = await t.prisma.payment.findUniqueOrThrow({ where: { id: r.body.id } });
    expect(stored.encryptedClientSecret).toMatch(/^k1\./);
  });

  it('never recalculates the fee: fee schedule changes do not touch old payments, and the DB refuses edits', async () => {
    const r = await pay(sgCards);
    await t.req('PUT', `/admin/vendors/${stripeA}/fees`, { fees: [{ method: 'cards', percent: '5', fixed: '0', currency: 'SGD' }] }, root);
    expect((await t.req('GET', `/admin/payments/${r.body.id}`, undefined, root)).body.vendorFee.amount).toBe(320);
    await expect(t.prisma.payment.update({ where: { id: r.body.id }, data: { vendorFee: 1n } })).rejects.toThrow(/immutable/);
    await t.req('PUT', `/admin/vendors/${stripeA}/fees`, { fees: [{ method: 'cards', percent: '2.9', fixed: '0.30', currency: 'SGD' }] }, root);
  });

  it('is idempotent per key: same body replays, different body is refused', async () => {
    const first = await pay(sgCards, testKey, 'idem-same');
    const again = await pay(sgCards, testKey, 'idem-same');
    expect(again.status).toBe(200);
    expect(again.raw.headers['idempotent-replayed']).toBe('true');
    expect(again.body.id).toBe(first.body.id);
    expect(t.vendorHttp.requests).toHaveLength(1);
    expect((await pay({ ...sgCards, amount: 1 }, testKey, 'idem-same')).body.code).toBe('IDEMPOTENCY_MISMATCH');
  });

  it('validates input and requires an Idempotency-Key', async () => {
    const noKey = await t.req('POST', '/v1/payments', sgCards, undefined, { authorization: `Bearer ${testKey}` });
    expect(noKey).toMatchObject({ status: 400, body: { code: 'VALIDATION_FAILED' } });
    expect((await pay({ ...sgCards, cardNumber: '4242424242424242' })).status).toBe(400);
    expect((await pay({ ...sgCards, method: 'upi' })).status).toBe(400);
  });

  it('reports routes that cannot take payments', async () => {
    const r = await pay({ ...sgCards, method: 'paynow' });
    expect(r).toMatchObject({ status: 422, body: { code: 'ROUTE_UNAVAILABLE' } });
    expect(await t.prisma.payment.count({ where: { method: 'paynow' } })).toBe(0);
  });

  it('falls back when the primary vendor is down, but not when it rejects the payment', async () => {
    t.vendorHttp.respond = (req) => (calledWith(req)!.includes('AAAA') ? { status: 503, body: '' } : intent('pi_fallback'));
    const ok = await pay(sgCards);
    expect(ok.body).toMatchObject({ status: 'pending' });
    expect(t.vendorHttp.requests.map(calledWith)).toEqual(['Bearer sk_test_AAAAAAAA', 'Bearer sk_test_BBBBBBBB']);
    const detail = (await t.req('GET', `/admin/payments/${ok.body.id}`, undefined, root)).body;
    expect(detail.vendor.name).toBe('Stripe B');
    expect(detail.attempts).toMatchObject([
      { vendorName: 'Stripe A', outcome: 'retryable_error', httpStatus: 503 },
      { vendorName: 'Stripe B', outcome: 'created' },
    ]);

    t.vendorHttp.requests.length = 0;
    t.vendorHttp.respond = () => ({ status: 400, body: JSON.stringify({ error: { message: 'Amount must be at least S$0.50' } }) });
    const declined = await pay({ ...sgCards, amount: 10 });
    expect(declined.body).toMatchObject({ status: 'failed', failure: { code: 'processor_declined', message: 'Amount must be at least S$0.50' } });
    expect(t.vendorHttp.requests).toHaveLength(1);

    t.vendorHttp.respond = () => {
      throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
    };
    const down = await pay(sgCards);
    expect(down.body).toMatchObject({ status: 'failed', failure: { code: 'processor_unavailable' } });
  });

  it('keeps merchants and modes apart', async () => {
    const mine = (await pay(sgCards)).body.id;
    await t.prisma.merchant.update({ where: { id: otherMerchantId }, data: { status: 'APPROVED' } });
    const other = (await t.req('POST', `/admin/merchants/${otherMerchantId}/api-keys`, { label: 'Live', mode: 'live' }, root)).body.secret as string;
    expect(other).toMatch(/^pvsk_live_/);
    const asOther = await t.req('GET', `/v1/payments/${mine}`, undefined, undefined, { authorization: `Bearer ${other}` });
    expect(asOther.status).toBe(404);
    const list = await t.req('GET', '/v1/payments?limit=2', undefined, undefined, { authorization: `Bearer ${testKey}` });
    expect(list.body).toMatchObject({ object: 'list', hasMore: true });
    expect(list.body.data).toHaveLength(2);
    // Live has no live vendor credentials, so it cannot route.
    expect((await pay(sgCards, other)).body.code).toBe('ROUTE_UNAVAILABLE');
    // Suspending approval switches live keys off immediately.
    await t.prisma.merchant.update({ where: { id: otherMerchantId }, data: { status: 'REJECTED' } });
    expect((await t.req('GET', '/v1/payments', undefined, undefined, { authorization: `Bearer ${other}` })).status).toBe(401);
  });
});

describe('next action: the customer\'s step for a merchant-built payment page', () => {
  let simKey: string;
  const myCards = { amount: 4_590, currency: 'MYR', country: 'MY', method: 'cards', reference: 'kl-1' };
  const myFpx = { ...myCards, method: 'fpx', bank: 'maybank', returnUrl: 'https://shop.example/orders/kl-1' };
  const payMy = (body: object) => pay(body, simKey);

  beforeAll(async () => {
    // Malaysia through Payvo's test processor, for a merchant of its own.
    const sim = (await t.req('POST', '/admin/vendors', { name: 'Test MY', slug: 'test-my', adapter: 'simulator', countries: ['MY'], methods: ['cards', 'fpx'] }, root)).body.id as string;
    await t.req('POST', `/admin/vendors/${sim}/credentials`, { label: 'Test', type: 'test', keyId: 'sim_1', secret: 'sim_secret_1' }, root);
    await t.req('PUT', `/admin/vendors/${sim}/fees`, { fees: ['cards', 'fpx'].map((method) => ({ method, percent: '1.5', fixed: '0', currency: 'MYR' })) }, root);
    await t.req('PATCH', `/admin/vendors/${sim}`, { status: 'ACTIVE' }, root);
    for (const method of ['cards', 'fpx']) {
      await t.req('POST', '/admin/routing/rules', { country: 'MY', method, currency: 'MYR', primaryVendorId: sim, fallbackVendorId: null }, root);
      await t.req('PUT', '/admin/payment-methods', { country: 'MY', method, enabled: true }, root);
    }
    const my = (await t.prisma.merchant.create({ data: { legalName: 'Kopi KL', country: 'MY', status: 'IN_PROGRESS', accounts: defaultAccountData() } })).id;
    simKey = (await t.req('POST', `/admin/merchants/${my}/api-keys`, { label: 'Server', mode: 'test' }, root)).body.secret;
  });

  it('returns the step on create and retrieve, but not in lists, and none once the payment is final', async () => {
    const created = await pay(sgCards);
    const got = await t.req('GET', `/v1/payments/${created.body.id}`, undefined, undefined, { authorization: `Bearer ${testKey}` });
    expect(got.body.nextAction).toEqual(created.body.nextAction);
    expect(got.body.nextAction).toMatchObject({ type: 'stripe_card' });
    const list = await t.req('GET', '/v1/payments?limit=1', undefined, undefined, { authorization: `Bearer ${testKey}` });
    expect(list.body.data[0]).not.toHaveProperty('nextAction');

    const sim = await payMy(myCards);
    expect(sim.body).toMatchObject({ status: 'pending', nextAction: { type: 'simulator' } });
    const done = await t.req('POST', `/v1/payments/${sim.body.id}/simulate`, { outcome: 'succeed' }, undefined, { authorization: `Bearer ${simKey}` });
    expect(done).toMatchObject({ status: 200, body: { status: 'succeeded' } });
    const after = await t.req('GET', `/v1/payments/${sim.body.id}`, undefined, undefined, { authorization: `Bearer ${simKey}` });
    expect(after.body).toMatchObject({ status: 'succeeded', nextAction: null });
  });

  it('simulates declines in test mode only, once, and only for the caller\'s own payments', async () => {
    const sim = await payMy(myCards);
    const simulate = (id: string, body: object, key = simKey) => t.req('POST', `/v1/payments/${id}/simulate`, body, undefined, { authorization: `Bearer ${key}` });
    expect((await simulate(sim.body.id, { outcome: 'fail', failureCode: 'insufficient_funds' })).body).toMatchObject({
      status: 'failed',
      failure: { code: 'insufficient_funds' },
    });
    expect((await simulate(sim.body.id, { outcome: 'succeed' })).body.code).toBe('INVALID_STATE');
    expect((await simulate((await payMy(myCards)).body.id, { outcome: 'succeed' }, testKey)).status).toBe(404);
    expect((await simulate((await pay(sgCards)).body.id, { outcome: 'succeed' }, testKey)).body.code).toBe('INVALID_STATE'); // Stripe, not the test processor
    expect((await simulate(sim.body.id, { outcome: 'maybe' })).status).toBe(400);
  });

  it('needs the bank and a return URL for bank payments, and keeps the bank for the next step', async () => {
    const { bank: _bank, ...noBank } = myFpx;
    const { returnUrl: _url, ...noReturn } = myFpx;
    expect((await payMy(noBank)).body.issues).toEqual([expect.objectContaining({ path: 'bank' })]);
    expect((await payMy({ ...myFpx, bank: 'hdfc' })).body.issues).toEqual([expect.objectContaining({ path: 'bank' })]);
    expect((await payMy(noReturn)).body.issues).toEqual([expect.objectContaining({ path: 'returnUrl' })]);
    expect((await payMy({ ...myCards, bank: 'maybank' })).body.issues).toEqual([expect.objectContaining({ path: 'bank' })]);

    const r = await payMy(myFpx);
    expect(r).toMatchObject({ status: 201, body: { method: 'fpx', nextAction: { type: 'simulator' } } });
    expect((await t.prisma.payment.findUniqueOrThrow({ where: { id: r.body.id } })).bank).toBe('maybank');
  });
});

describe('vendor webhooks -> payment status -> merchant webhooks', () => {
  let endpointSecret: string;

  beforeAll(async () => {
    const ep = await t.req('POST', `/admin/merchants/${merchantId}/webhook-endpoints`, { url: 'https://acme.example/hooks', mode: 'test', events: ['payment.succeeded', 'payment.failed'] }, root);
    expect(ep.status).toBe(201);
    endpointSecret = ep.body.secret;
    expect(endpointSecret).toMatch(/^whsec_/);
    expect(ep.body.endpoint.maskedSecret).toBe(`whsec_…${endpointSecret.slice(-4)}`);
    // Anything older is not for this endpoint.
    await t.prisma.webhookDelivery.deleteMany({});
  });

  it('verifies the signature, moves the payment forward and delivers a signed event', async () => {
    t.vendorHttp.respond = () => intent('pi_hook');
    const p = (await pay(sgCards)).body;

    const event = stripeEvent('payment_intent.succeeded', { id: 'pi_hook', status: 'succeeded' }, 'evt_1');
    expect((await sendStripe('stripe-a', event)).body).toEqual({ received: true, result: 'applied' });
    expect((await t.req('GET', `/v1/payments/${p.id}`, undefined, undefined, { authorization: `Bearer ${testKey}` })).body.status).toBe('succeeded');

    // Retried by the vendor: acknowledged, not applied twice.
    expect((await sendStripe('stripe-a', event)).body.result).toBe('duplicate');

    expect(await t.dispatcher.runOnce()).toBe(1);
    const [sent] = t.webhookHttp.requests;
    expect(sent).toMatchObject({ method: 'POST', url: 'https://acme.example/hooks' });
    const payload = JSON.parse(sent!.body!);
    expect(payload).toMatchObject({ object: 'event', type: 'payment.succeeded', mode: 'test', data: { id: p.id, status: 'succeeded' } });
    expect(sent!.headers['payvo-event-id']).toBe(payload.id);
    const [, ts, sig] = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(sent!.headers['payvo-signature']!)!;
    expect(sig).toBe(createHmac('sha256', endpointSecret).update(`${ts}.${sent!.body}`).digest('hex'));
    expect(JSON.stringify(payload)).not.toMatch(/vendorFee|secret/);

    const deliveries = (await t.req('GET', `/admin/webhooks/deliveries?merchantId=${merchantId}`, undefined, root)).body;
    expect(deliveries.data[0]).toMatchObject({ eventType: 'payment.succeeded', status: 'delivered', attempts: 1, lastStatusCode: 200 });
    expect(await t.dispatcher.runOnce()).toBe(0);
  });

  it('rejects bad signatures and ignores events that would move a payment backwards', async () => {
    const forged = stripeEvent('payment_intent.succeeded', { id: 'pi_hook', status: 'succeeded' });
    // Flip the first hex digit of the signature (always a real change).
    forged.headers['stripe-signature'] = forged.headers['stripe-signature']!.replace(/v1=(.)/, (_, c: string) => `v1=${c === '0' ? '1' : '0'}`);
    expect((await sendStripe('stripe-a', forged)).body.code).toBe('WEBHOOK_SIGNATURE_INVALID');

    const stale = stripeEvent('payment_intent.processing', { id: 'pi_hook', status: 'processing' });
    expect((await sendStripe('stripe-a', stale)).body.result).toBe('ignored_transition');
    const unknown = stripeEvent('payment_intent.succeeded', { id: 'pi_unknown', status: 'succeeded' });
    expect((await sendStripe('stripe-a', unknown)).body.result).toBe('unknown_payment');
    expect((await sendStripe('nope', unknown)).status).toBe(404);
  });

  it('records a failed attempt without ending the payment', async () => {
    t.vendorHttp.respond = () => intent('pi_retry');
    const p = (await pay(sgCards)).body;
    const e = stripeEvent('payment_intent.payment_failed', { id: 'pi_retry', status: 'requires_payment_method', last_payment_error: { code: 'card_declined', message: 'Your card was declined.' } });
    expect((await sendStripe('stripe-a', e)).body.result).toBe('failure_recorded');
    expect((await t.req('GET', `/v1/payments/${p.id}`, undefined, undefined, { authorization: `Bearer ${testKey}` })).body).toMatchObject({
      status: 'pending',
      failure: { code: 'card_declined' },
    });
  });

  it('retries failed deliveries on the schedule, gives up, and can be retried by an admin', async () => {
    await t.prisma.webhookDelivery.deleteMany({});
    t.webhookHttp.respond = () => ({ status: 500, body: 'oops' });
    t.vendorHttp.respond = () => intent('pi_retries');
    await pay(sgCards);
    await sendStripe('stripe-a', stripeEvent('payment_intent.succeeded', { id: 'pi_retries', status: 'succeeded' }));

    await t.dispatcher.runOnce();
    let d = await t.prisma.webhookDelivery.findFirstOrThrow();
    expect(d).toMatchObject({ status: 'pending', attempts: 1, lastStatusCode: 500, lastError: 'Endpoint responded 500' });
    expect(d.nextAttemptAt!.getTime() - t.clock.now().getTime()).toBe(60_000);
    expect(await t.dispatcher.runOnce()).toBe(0); // not due yet

    for (const delay of [60, 300, 1800, 7200, 21600, 43200, 86400]) {
      t.clock.advance(delay);
      expect(await t.dispatcher.runOnce()).toBe(1);
    }
    d = await t.prisma.webhookDelivery.findFirstOrThrow();
    expect(d).toMatchObject({ status: 'failed', attempts: 8, nextAttemptAt: null });

    expect((await t.req('POST', `/admin/webhooks/deliveries/${d.id}/retry`, undefined, support)).status).toBe(403);
    t.webhookHttp.respond = () => ({ status: 204, body: '' });
    const retried = await t.req('POST', `/admin/webhooks/deliveries/${d.id}/retry`, undefined, root);
    expect(retried.body).toMatchObject({ status: 'pending', attempts: 0 });
    await t.dispatcher.runOnce();
    expect(await t.prisma.webhookDelivery.findFirstOrThrow()).toMatchObject({ status: 'delivered', attempts: 1 });
    expect((await t.req('POST', `/admin/webhooks/deliveries/${d.id}/retry`, undefined, root)).status).toBe(409);
  });

  it('manages endpoints: disable stops new deliveries; delete removes them', async () => {
    const list = (await t.req('GET', `/admin/merchants/${merchantId}/webhook-endpoints`, undefined, support)).body;
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(endpointSecret);
    const id = list[0].id;
    expect((await t.req('PATCH', `/admin/merchants/${merchantId}/webhook-endpoints/${id}`, { enabled: false }, root)).body.enabled).toBe(false);

    await t.prisma.webhookDelivery.deleteMany({});
    t.vendorHttp.respond = () => intent('pi_off');
    await pay(sgCards);
    await sendStripe('stripe-a', stripeEvent('payment_intent.succeeded', { id: 'pi_off', status: 'succeeded' }));
    expect(await t.prisma.webhookDelivery.count()).toBe(0);
    expect(await t.prisma.outboxEvent.count({ where: { type: 'payment.succeeded' } })).toBeGreaterThan(0);

    expect((await t.req('DELETE', `/admin/merchants/${merchantId}/webhook-endpoints/${id}`, undefined, root)).status).toBe(204);
    expect((await t.req('GET', `/admin/merchants/${merchantId}/webhook-endpoints`, undefined, root)).body).toEqual([]);
  });
});

describe('admin merchant + payment views', () => {
  it('lists merchants and payments with vendor costs for staff', async () => {
    const merchants = (await t.req('GET', '/admin/merchants', undefined, support)).body;
    expect(merchants.map((m: { legalName: string }) => m.legalName)).toEqual(expect.arrayContaining(['Acme SG Pte Ltd', 'Other Co']));
    const detail = (await t.req('GET', `/admin/merchants/${merchantId}`, undefined, support)).body;
    expect(detail.stats.payments).toBeGreaterThan(5);
    const page = (await t.req('GET', `/admin/payments?merchantId=${merchantId}&limit=3`, undefined, support)).body;
    expect(page.data).toHaveLength(3);
    expect(page.nextCursor).toBe(page.data[2].id);
    const next = (await t.req('GET', `/admin/payments?merchantId=${merchantId}&limit=3&cursor=${page.nextCursor}`, undefined, support)).body;
    expect(next.data[0].id).not.toBe(page.data[2].id);

    const vendor = (await t.req('GET', `/admin/vendors/${stripeA}`, undefined, support)).body;
    expect(vendor.merchants).toEqual([expect.objectContaining({ id: merchantId, legalName: 'Acme SG Pte Ltd', payments: expect.any(Number) })]);
  });
});

describe('customer PII at rest (docs/SECURITY.md, S3)', () => {
  it('stores the customer email encrypted, with a blind index; the API and vendor see plaintext', async () => {
    const r = await pay({ ...sgCards, customerEmail: 'Ada@Example.com' });
    expect(r.body.customerEmail).toBe('ada@example.com'); // normalised on input

    const [row] = await t.prisma.$queryRaw<{ customerEmail: string; customerEmailHash: string }[]>`
      SELECT "customerEmail", "customerEmailHash" FROM "Payment" WHERE "id" = ${r.body.id}`;
    expect(row!.customerEmail).toMatch(/^k1\./);
    expect(row!.customerEmail).not.toMatch(/ada|example/i);
    // Same hash however the address is typed, so risk rules match the customer.
    expect(row!.customerEmailHash).toBe(t.prisma.pii.emailHash(' ada@EXAMPLE.com'));
    expect(row!.customerEmailHash).toMatch(/^[0-9a-f]{64}$/);

    expect((await t.req('GET', `/admin/payments/${r.body.id}`, undefined, root)).body.customerEmail).toBe('ada@example.com');
    expect(t.vendorHttp.requests.at(-1)!.body).toContain('receipt_email=ada%40example.com');
  });

  it('refuses to filter on an encrypted field (it could never match)', async () => {
    await expect(t.prisma.payment.findFirst({ where: { customerEmail: 'ada@example.com' } })).rejects.toThrow(/use customerEmailHash/);
    await expect(t.prisma.mandate.count({ where: { OR: [{ customerName: 'Ada' }] } })).rejects.toThrow(/encrypted/);
  });

  it('encrypts IP addresses in new audit entries and shows them to staff', async () => {
    const [row] = await t.prisma.$queryRaw<{ ip: string }[]>`SELECT "ip" FROM "AuditLog" WHERE "ip" IS NOT NULL ORDER BY "createdAt" DESC LIMIT 1`;
    expect(row!.ip).toMatch(/^k1\./);
    const log = (await t.req('GET', '/admin/audit-log', undefined, root)).body;
    expect(log.data.find((e: { ip: string | null }) => e.ip)?.ip).toBe('127.0.0.1');
  });

  it('encrypts customer fields inside webhook event payloads, and reads them back', async () => {
    const data = { object: 'mandate', id: 'mdt_1', customerEmail: 'ada@example.com', customerName: 'Ada L', nested: [{ customerEmail: 'b@example.com' }] };
    await t.prisma.outboxEvent.create({ data: { id: 'evt_pii', merchantId, mode: 'test', type: 'mandate.active', payload: { id: 'evt_pii', data } } });
    const [raw] = await t.prisma.$queryRaw<{ payload: string }[]>`SELECT "payload"::text AS payload FROM "OutboxEvent" WHERE "id" = 'evt_pii'`;
    expect(raw!.payload).not.toMatch(/example\.com|Ada L/);
    expect(raw!.payload).toContain('"customerEmail": "k1.');
    expect((await t.prisma.outboxEvent.findUniqueOrThrow({ where: { id: 'evt_pii' } })).payload).toEqual({ id: 'evt_pii', data });
    await t.prisma.outboxEvent.delete({ where: { id: 'evt_pii' } });
  });

  it('still reads rows written before encryption', async () => {
    const r = await pay({ ...sgCards, customerEmail: 'legacy@example.com' });
    await t.prisma.$executeRaw`UPDATE "Payment" SET "customerEmail" = 'legacy@example.com', "customerEmailHash" = NULL WHERE "id" = ${r.body.id}`;
    expect((await t.req('GET', `/admin/payments/${r.body.id}`, undefined, root)).body.customerEmail).toBe('legacy@example.com');

    // keys:rotate seals it and sets the blind index; running it again does nothing.
    const rotate = () => t.app.get(KeyRotation).run();
    expect((await rotate()).resealed).toEqual({ 'Payment.customerEmail': 1 });
    expect((await rotate()).resealed).toEqual({});
    const [row] = await t.prisma.$queryRaw<{ customerEmail: string; customerEmailHash: string }[]>`
      SELECT "customerEmail", "customerEmailHash" FROM "Payment" WHERE "id" = ${r.body.id}`;
    expect(row!.customerEmail).toMatch(/^k1\./);
    expect(row!.customerEmailHash).toBe(t.prisma.pii.emailHash('legacy@example.com'));
    expect((await t.req('GET', `/admin/payments/${r.body.id}`, undefined, root)).body.customerEmail).toBe('legacy@example.com');
  });
});
