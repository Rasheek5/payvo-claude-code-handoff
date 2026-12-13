import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, startApp, type TestApp } from './harness.js';

let t: TestApp;
let root: string;
let stripe: string;
let razorpay: string;
let backup: string;

beforeAll(async () => {
  t = await startApp();
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
  root = await login(t, 'admin', 'root@payvo.io');
  const mk = async (body: object) => (await t.req('POST', '/admin/vendors', body, root)).body.id as string;
  stripe = await mk({ name: 'Stripe', slug: 'stripe', adapter: 'stripe', countries: ['SG', 'MY'], methods: ['cards', 'paynow'] });
  backup = await mk({ name: 'Stripe Backup', slug: 'stripe-b', adapter: 'stripe', countries: ['SG'], methods: ['cards', 'paynow'] });
  razorpay = await mk({ name: 'Razorpay', slug: 'razorpay', adapter: 'razorpay', countries: ['IN'], methods: ['cards', 'upi'] });
});
afterAll(() => t?.close());

const rule = (over: object = {}) => ({ country: 'SG', method: 'paynow', currency: 'SGD', primaryVendorId: stripe, fallbackVendorId: backup, ...over });

async function activate(id: string, keyId = 'pk_test_1', secret = 'sk_test_12345678') {
  await t.req('POST', `/admin/vendors/${id}/credentials`, { label: 'k', type: 'test', keyId, secret }, root);
  await t.req('PATCH', `/admin/vendors/${id}`, { status: 'ACTIVE' }, root);
}

const setPaynowFee = (id: string) => t.req('PUT', `/admin/vendors/${id}/fees`, { fees: [{ method: 'paynow', percent: '1.5', fixed: '0', currency: 'SGD' }] }, root);

describe('routing rules (Mapper)', () => {
  it('creates a rule and refuses duplicates', async () => {
    const r = await t.req('POST', '/admin/routing/rules', rule(), root);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ country: 'SG', method: 'paynow', currency: 'SGD', primary: { name: 'Stripe' }, fallback: { name: 'Stripe Backup' }, enabled: true });
    expect((await t.req('POST', '/admin/routing/rules', rule(), root)).body.code).toBe('RULE_EXISTS');
  });

  it('validates country/method combos and vendor capabilities', async () => {
    const r1 = await t.req('POST', '/admin/routing/rules', rule({ method: 'upi' }), root);
    expect(r1.body.issues[0].path).toBe('method');
    const r2 = await t.req('POST', '/admin/routing/rules', rule({ country: 'IN', method: 'upi', currency: 'INR', fallbackVendorId: null }), root);
    expect(r2.body).toMatchObject({ code: 'VENDOR_UNSUPPORTED' });
    const r3 = await t.req('POST', '/admin/routing/rules', rule({ method: 'cards', fallbackVendorId: stripe }), root);
    expect(r3.body.issues[0].path).toBe('fallbackVendorId');
    const r4 = await t.req('POST', '/admin/routing/rules', rule({ method: 'cards', primaryVendorId: 'nope', fallbackVendorId: null }), root);
    expect(r4.body.issues[0]).toMatchObject({ path: 'primaryVendorId', message: 'Unknown vendor' });
  });

  it('updates vendors/enabled but not the rule key, and deletes', async () => {
    const created = (await t.req('POST', '/admin/routing/rules', rule({ method: 'cards', fallbackVendorId: null }), root)).body;
    const upd = await t.req('PUT', `/admin/routing/rules/${created.id}`, rule({ method: 'cards', primaryVendorId: backup, fallbackVendorId: stripe, enabled: false }), root);
    expect(upd.body).toMatchObject({ primary: { name: 'Stripe Backup' }, fallback: { name: 'Stripe' }, enabled: false });
    expect((await t.req('PUT', `/admin/routing/rules/${created.id}`, rule({ method: 'paynow' }), root)).status).toBe(400);
    expect((await t.req('DELETE', `/admin/routing/rules/${created.id}`, undefined, root)).status).toBe(204);
    expect((await t.req('DELETE', `/admin/routing/rules/${created.id}`, undefined, root)).status).toBe(404);
  });

  it('blocks removing a vendor capability that a rule depends on', async () => {
    const r = await t.req('PATCH', `/admin/vendors/${backup}`, { methods: ['cards'] }, root);
    expect(r.body).toMatchObject({ code: 'VENDOR_IN_USE', message: expect.stringContaining('SG/paynow/SGD') });
  });
});

describe('route resolution and pay methods', () => {
  const resolve = () => t.req('GET', '/admin/routing/resolve?country=SG&method=paynow&currency=SGD', undefined, root);
  const setMethod = (enabled: boolean) => t.req('PUT', '/admin/payment-methods', { country: 'SG', method: 'paynow', enabled }, root);

  it('explains why a payment cannot be routed, step by step', async () => {
    expect((await resolve()).body.skipped).toEqual([{ vendorId: null, name: null, reason: 'METHOD_DISABLED' }]);
    await setMethod(true);
    expect((await resolve()).body.skipped.map((s: { reason: string }) => s.reason)).toEqual(['VENDOR_NOT_ACTIVE', 'VENDOR_NOT_ACTIVE']);

    await activate(backup);
    expect((await resolve()).body.skipped.map((s: { reason: string }) => s.reason)).toEqual(['VENDOR_NOT_ACTIVE', 'VENDOR_NO_FEE']);
    await setPaynowFee(backup);
    const r = (await resolve()).body;
    expect(r.candidates).toEqual([{ vendorId: backup, name: 'Stripe Backup', as: 'fallback' }]);
    expect(r.skipped).toEqual([{ vendorId: stripe, name: 'Stripe', reason: 'VENDOR_NOT_ACTIVE' }]);

    await activate(stripe);
    await setPaynowFee(stripe);
    expect((await resolve()).body.candidates.map((c: { as: string }) => c.as)).toEqual(['primary', 'fallback']);

    // Mode-aware: only test credentials exist, so nothing can take live payments.
    const live = await t.req('GET', '/admin/routing/resolve?country=SG&method=paynow&currency=SGD&mode=live', undefined, root);
    expect(live.body.skipped.map((s: { reason: string }) => s.reason)).toEqual(['VENDOR_NO_CREDENTIAL', 'VENDOR_NO_CREDENTIAL']);

    const none = await t.req('GET', '/admin/routing/resolve?country=MY&method=cards&currency=MYR', undefined, root);
    expect(none.body.skipped[0].reason).toBe('METHOD_DISABLED');

    // A fee only counts for payments in its own currency.
    await t.req('POST', '/admin/routing/rules', rule({ currency: 'USD', fallbackVendorId: null }), root);
    const usd = await t.req('GET', '/admin/routing/resolve?country=SG&method=paynow&currency=USD', undefined, root);
    expect(usd.body.skipped).toEqual([{ vendorId: stripe, name: 'Stripe', reason: 'VENDOR_NO_FEE' }]);
    await t.req('PUT', `/admin/vendors/${stripe}/fees`, { fees: [{ method: 'paynow', percent: '1.5', fixed: '0', currency: 'SGD' }, { method: 'paynow', percent: '1.8', fixed: '0.10', currency: 'USD' }] }, root);
    expect((await t.req('GET', '/admin/routing/resolve?country=SG&method=paynow&currency=USD', undefined, root)).body.candidates).toHaveLength(1);
    await t.req('DELETE', `/admin/routing/rules/${(await t.prisma.routingRule.findFirstOrThrow({ where: { currency: 'USD' } })).id}`, undefined, root);
  });

  it('lists every country/method with enabled, active vendors and routing coverage', async () => {
    const list = (await t.req('GET', '/admin/payment-methods', undefined, root)).body as { country: string; method: string }[];
    expect(list).toHaveLength(13); // COUNTRY_METHODS: SG 3, IN 4, MY 2, ID/TH/PH/VN 1 each
    expect(list.find((m) => m.country === 'SG' && m.method === 'paynow')).toMatchObject({
      enabled: true,
      routed: true,
      vendors: [{ name: 'Stripe' }, { name: 'Stripe Backup' }],
    });
    expect(list.find((m) => m.country === 'IN' && m.method === 'upi')).toMatchObject({ enabled: false, routed: false, vendors: [] });

    const off = await setMethod(false);
    expect(off.body.enabled).toBe(false);
    expect((await t.req('PUT', '/admin/payment-methods', { country: 'SG', method: 'upi', enabled: true }, root)).status).toBe(400);
    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'payment_method.updated' }, orderBy: { id: 'desc' } });
    expect(audit).toMatchObject({ entityId: 'SG:paynow', before: { enabled: true }, after: { enabled: false } });
  });
});
