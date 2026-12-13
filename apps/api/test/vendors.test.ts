import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, startApp, type TestApp } from './harness.js';

let t: TestApp;
let root: string;

beforeAll(async () => {
  t = await startApp();
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
  await t.createActiveAdmin('support@payvo.io', 'SUPPORT');
  await t.createActiveAdmin('fin@payvo.io', 'FINANCE');
  root = await login(t, 'admin', 'root@payvo.io');
});
afterAll(() => t?.close());

const stripe = { name: 'Stripe', slug: 'stripe-sg', adapter: 'stripe', countries: ['SG'], methods: ['cards', 'paynow'] };
const testCred = { label: 'Sandbox', type: 'test', keyId: 'pk_test_51abc', secret: 'sk_test_51abcdefgh9XyZ', webhookSecret: 'whsec_123' };

async function createVendor(body: object = stripe) {
  const r = await t.req('POST', '/admin/vendors', body, root);
  expect(r.status).toBe(201);
  return r.body as { id: string };
}

describe('vendors', () => {
  it('creates a DRAFT vendor with the adapter base URL and a webhook URL', async () => {
    const v = await createVendor();
    const r = await t.req('GET', `/admin/vendors/${v.id}`, undefined, root);
    expect(r.body).toMatchObject({
      name: 'Stripe',
      status: 'DRAFT',
      baseUrl: 'https://api.stripe.com',
      webhookUrl: 'http://localhost:4000/webhooks/vendors/stripe-sg',
      activeCredentials: 0,
      stats: { uptime: null, avgLatencyMs: null, lowestPercent: null },
      fees: [],
      credentials: [],
    });
    expect((await t.req('GET', '/admin/vendors', undefined, root)).body).toHaveLength(1);
  });

  it('validates slug, adapter, and methods against countries', async () => {
    expect((await t.req('POST', '/admin/vendors', stripe, root)).body.code).toBe('SLUG_TAKEN');
    const bad = await t.req('POST', '/admin/vendors', { ...stripe, slug: 'Bad Slug', adapter: 'paypal' }, root);
    expect(bad.body.issues.map((i: { path: string }) => i.path).sort()).toEqual(['adapter', 'slug']);
    const upi = await t.req('POST', '/admin/vendors', { ...stripe, slug: 'stripe-2', methods: ['cards', 'upi'] }, root);
    expect(upi.body.issues[0]).toMatchObject({ path: 'methods', message: expect.stringContaining('upi') });
  });

  it('enforces permissions: Support can view, not edit; Finance gets nothing on Mapper', async () => {
    const support = await login(t, 'admin', 'support@payvo.io');
    expect((await t.req('GET', '/admin/vendors', undefined, support)).status).toBe(200);
    expect((await t.req('POST', '/admin/vendors', { ...stripe, slug: 'x-1' }, support)).status).toBe(403);
    const fin = await login(t, 'admin', 'fin@payvo.io');
    expect((await t.req('GET', '/admin/routing/rules', undefined, fin)).status).toBe(403);
  });
});

describe('vendor credentials', () => {
  it('encrypts secrets at rest, never returns them, and audits without them', async () => {
    const v = await createVendor({ ...stripe, slug: 'stripe-cred' });
    const r = await t.req('POST', `/admin/vendors/${v.id}/credentials`, testCred, root);
    expect(r.status).toBe(201);
    const cred = r.body.credentials[0];
    expect(cred).toMatchObject({ label: 'Sandbox', type: 'test', keyId: 'pk_test_51abc', maskedSecret: '••••9XyZ', hasWebhookSecret: true, status: 'active' });
    expect(JSON.stringify(r.body)).not.toContain(testCred.secret);

    const row = await t.prisma.vendorCredential.findUniqueOrThrow({ where: { id: cred.id } });
    expect(row.encryptedSecret).toMatch(/^k1\./);
    expect(JSON.stringify(row)).not.toContain(testCred.secret);
    expect(JSON.stringify(row)).not.toContain(testCred.webhookSecret);
    const audit = await t.prisma.auditLog.findMany({ where: { action: { startsWith: 'vendor.' } } });
    expect(JSON.stringify(audit.map((a) => [a.before, a.after]))).not.toContain(testCred.secret);
  });

  it('rejects keys that do not match the credential type', async () => {
    const v = await createVendor({ ...stripe, slug: 'stripe-fmt' });
    const r = await t.req('POST', `/admin/vendors/${v.id}/credentials`, { ...testCred, type: 'live' }, root);
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ code: 'CREDENTIAL_FORMAT', message: expect.stringContaining('pk_live_') });
  });

  it('tests a connection with the decrypted secret and records the result', async () => {
    const v = await createVendor({ ...stripe, slug: 'stripe-check' });
    const credId = (await t.req('POST', `/admin/vendors/${v.id}/credentials`, testCred, root)).body.credentials[0].id;

    t.vendorHttp.respond = () => ({ status: 200, body: '{}' });
    const ok = await t.req('POST', `/admin/vendors/${v.id}/credentials/${credId}/check`, undefined, root);
    expect(ok.body).toMatchObject({ ok: true, httpStatus: 200, credentialId: credId });
    expect(t.vendorHttp.requests.at(-1)!.headers.authorization).toBe(`Bearer ${testCred.secret}`);

    t.vendorHttp.respond = () => ({ status: 401, body: '' });
    const bad = await t.req('POST', `/admin/vendors/${v.id}/credentials/${credId}/check`, undefined, root);
    expect(bad.body).toMatchObject({ ok: false, httpStatus: 401, error: 'Authentication failed (401)' });

    const detail = (await t.req('GET', `/admin/vendors/${v.id}`, undefined, root)).body;
    expect(detail.stats.uptime).toBe(0.5);
    expect(detail.recentChecks).toHaveLength(2);
    expect(detail.credentials[0].lastCheck.ok).toBe(false);
    t.vendorHttp.respond = () => ({ status: 200, body: '{}' });
  });

  it('activation needs an active credential; the last one of an ACTIVE vendor cannot be revoked', async () => {
    const v = await createVendor({ ...stripe, slug: 'stripe-life' });
    expect((await t.req('PATCH', `/admin/vendors/${v.id}`, { status: 'ACTIVE' }, root)).body.code).toBe('INVALID_STATE');
    const credId = (await t.req('POST', `/admin/vendors/${v.id}/credentials`, testCred, root)).body.credentials[0].id;
    expect((await t.req('PATCH', `/admin/vendors/${v.id}`, { status: 'ACTIVE' }, root)).body.status).toBe('ACTIVE');

    const revoke = () => t.req('POST', `/admin/vendors/${v.id}/credentials/${credId}/revoke`, undefined, root);
    expect((await revoke()).body.code).toBe('INVALID_STATE');
    await t.req('PATCH', `/admin/vendors/${v.id}`, { status: 'PAUSED' }, root);
    const revoked = await revoke();
    expect(revoked.body.credentials[0].status).toBe('revoked');
    expect((await revoke()).body.code).toBe('INVALID_STATE');
    expect((await t.req('POST', `/admin/vendors/${v.id}/credentials/${credId}/check`, undefined, root)).body.code).toBe('INVALID_STATE');
  });

  it('keeps notes unless explicitly changed', async () => {
    const v = await createVendor({ ...stripe, slug: 'stripe-notes', notes: 'Primary SG processor' });
    await t.req('PATCH', `/admin/vendors/${v.id}`, { name: 'Stripe SG' }, root);
    expect((await t.req('GET', `/admin/vendors/${v.id}`, undefined, root)).body).toMatchObject({ name: 'Stripe SG', notes: 'Primary SG processor' });
    expect((await t.req('PATCH', `/admin/vendors/${v.id}`, { notes: '' }, root)).body.notes).toBeNull();
  });
});

describe('vendor fees', () => {
  it('replaces the schedule, storing fixed fees in minor units', async () => {
    const v = await createVendor({ ...stripe, slug: 'stripe-fees' });
    const r = await t.req('PUT', `/admin/vendors/${v.id}/fees`, {
      fees: [
        { method: 'cards', percent: '3.4', fixed: '0.50', currency: 'SGD' },
        { method: 'paynow', percent: '0.25', fixed: '0', currency: 'SGD' },
      ],
    }, root);
    expect(r.status).toBe(200);
    expect(r.body.fees).toEqual([
      { method: 'cards', percent: '3.4', fixed: '0.50', currency: 'SGD' },
      { method: 'paynow', percent: '0.25', fixed: '0.00', currency: 'SGD' },
    ]);
    expect(r.body.stats.lowestPercent).toBe('0.25');
    const row = await t.prisma.vendorFee.findFirstOrThrow({ where: { vendorId: v.id, method: 'cards' } });
    expect(row.fixedMinor).toBe(50n);
  });

  it('rejects unsupported methods, duplicates, bad numbers and too many decimals', async () => {
    const v = await createVendor({ ...stripe, slug: 'stripe-fees-bad' });
    const put = (fees: object[]) => t.req('PUT', `/admin/vendors/${v.id}/fees`, { fees }, root);
    expect((await put([{ method: 'egiro', percent: '1', fixed: '0', currency: 'SGD' }])).body.issues[0].path).toBe('fees.0.method');
    expect((await put([{ method: 'cards', percent: '1', fixed: '0', currency: 'SGD' }, { method: 'cards', percent: '2', fixed: '0', currency: 'SGD' }])).status).toBe(400);
    expect((await put([{ method: 'cards', percent: '150', fixed: '0', currency: 'SGD' }])).body.issues[0].path).toBe('fees.0.percent');
    expect((await put([{ method: 'cards', percent: '1', fixed: '0.5', currency: 'VND' }])).body.issues[0].path).toBe('fees.0.fixed');
  });

  it('keeps one fee per method and currency (a currency may differ per row)', async () => {
    const v = await createVendor({ ...stripe, slug: 'stripe-fees-cur' });
    const put = (fees: object[]) => t.req('PUT', `/admin/vendors/${v.id}/fees`, { fees }, root);
    const both = await put([
      { method: 'cards', percent: '3.4', fixed: '0.50', currency: 'SGD' },
      { method: 'cards', percent: '2.9', fixed: '1.00', currency: 'MYR' },
    ]);
    expect(both.body.fees.map((f: { currency: string }) => f.currency)).toEqual(['MYR', 'SGD']);
    const dup = await put([{ method: 'cards', percent: '1', fixed: '0', currency: 'MYR' }, { method: 'cards', percent: '2', fixed: '0', currency: 'MYR' }]);
    expect(dup.body.issues[0]).toEqual({ path: 'fees', message: 'One fee per method and currency' });
  });

  it('drops fees for methods removed from the vendor', async () => {
    const v = await createVendor({ ...stripe, slug: 'stripe-fees-drop' });
    await t.req('PUT', `/admin/vendors/${v.id}/fees`, { fees: [{ method: 'paynow', percent: '1', fixed: '0', currency: 'SGD' }] }, root);
    const r = await t.req('PATCH', `/admin/vendors/${v.id}`, { methods: ['cards'] }, root);
    expect(r.body.fees).toEqual([]);
  });
});

describe('scheduled health checks', () => {
  it('tests each active credential of active vendors once per interval', async () => {
    const v = (await t.req('POST', '/admin/vendors', { name: 'Health', slug: 'health', adapter: 'stripe', countries: ['SG'], methods: ['cards'] }, root)).body;
    await t.req('POST', `/admin/vendors/${v.id}/credentials`, { label: 'k', type: 'test', keyId: 'pk_test_h', secret: 'sk_test_health01' }, root);
    await t.req('PATCH', `/admin/vendors/${v.id}`, { status: 'ACTIVE' }, root);
    const before = await t.prisma.vendorHealthCheck.count();
    const activeCreds = await t.prisma.vendorCredential.count({ where: { revokedAt: null, vendor: { status: 'ACTIVE' } } });
    expect(activeCreds).toBeGreaterThan(0);
    t.clock.advance(3600);
    expect(await t.healthChecks.runOnce()).toBe(activeCreds);
    expect(await t.prisma.vendorHealthCheck.count()).toBe(before + activeCreds);
    // Not due again until the interval (5 min) has passed.
    expect(await t.healthChecks.runOnce()).toBe(0);
    t.clock.advance(301);
    expect(await t.healthChecks.runOnce()).toBe(activeCreds);
  });
});
