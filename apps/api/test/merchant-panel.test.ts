import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, startApp, type TestApp } from './harness.js';

/**
 * Merchant panel (Phase 9): Dashboard, Live Activity, Analytics, Refunds, Settlements, Mandates,
 * Reports, API Keys, Webhooks and Audit Log reuse the admin queries, pinned to the signed-in
 * user's merchant.
 */
let t: TestApp;
let root: string;
let owner: string;
let viewer: string;
let pending: string;
const ids = { lumen: '', other: '' };

/** One merchant's activity, written straight to the DB: the flows that create it are tested elsewhere. */
async function seed(merchantId: string, tag: string, amount: number) {
  const accountId = (await t.prisma.merchantAccount.findFirstOrThrow({ where: { merchantId } })).id;
  const now = t.clock.now();
  const own = { merchantId, accountId, mode: 'test' as const, currency: 'SGD', createdAt: now };
  const payment = await t.prisma.payment.create({
    data: { ...own, id: `pay_${tag}`, amount, country: 'SG', method: 'cards', status: 'succeeded', reference: `order-${tag}`, idempotencyKey: tag, requestHash: 'x', succeededAt: now, customerEmail: `buyer@${tag}.sg` },
  });
  await t.prisma.payment.create({
    data: { ...own, id: `pay_${tag}_held`, amount: 999, country: 'SG', method: 'cards', status: 'in_review', reviewStatus: 'pending', riskScore: 72, riskAction: 'review', reference: `held-${tag}`, idempotencyKey: `${tag}-held`, requestHash: 'x' },
  });
  await t.prisma.refund.create({ data: { ...own, id: `rf_${tag}`, paymentId: payment.id, amount: 100, reason: 'requested_by_customer', createdByAdminId: (await t.prisma.adminUser.findFirstOrThrow()).id } });
  await t.prisma.mandate.create({
    data: { ...own, id: `mdt_${tag}`, method: 'egiro', maxAmount: 50_000, frequency: 'monthly', reference: `sub-${tag}`, customerEmail: `m@${tag}.sg`, idempotencyKey: `m-${tag}`, requestHash: 'x', authoriseBy: now, status: 'active' },
  });
  await t.prisma.settlement.create({
    data: { ...own, id: `stl_${tag}`, cutoffDate: now, gross: amount, refunds: 100, fees: 10, net: amount - 110, paymentCount: 1, refundCount: 1, status: 'processing', bankName: 'DBS Bank', bankHolder: tag, bankLast4: '6789', sentAt: now },
  });
}

beforeAll(async () => {
  t = await startApp();
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
  root = await login(t, 'admin', 'root@payvo.io');

  for (const [key, email, name] of [['lumen', 'owner@lumen.sg', 'Lumen Goods Pte Ltd'], ['other', 'owner@other.sg', 'Other Shop Pte Ltd']] as const) {
    const m = await t.createActiveMerchant(email, name);
    await t.prisma.merchant.update({ where: { id: m.id }, data: { status: 'APPROVED' } });
    ids[key] = m.id;
  }
  await seed(ids.lumen, 'lumen', 10_000);
  await seed(ids.other, 'other', 77_000);
  // Month-to-date figures end at "now": step past the seeded rows.
  t.clock.advance(60);

  const viewerRole = await t.prisma.merchantRole.findFirstOrThrow({ where: { merchantId: ids.lumen, name: 'Viewer' } });
  await t.prisma.merchantUser.create({
    data: { merchantId: ids.lumen, email: 'viewer@lumen.sg', roleId: viewerRole.id, status: 'ACTIVE', emailVerifiedAt: t.clock.now(), passwordHash: (await t.prisma.merchantUser.findFirstOrThrow({ where: { email: 'owner@lumen.sg' } })).passwordHash },
  });
  owner = await login(t, 'merchant', 'owner@lumen.sg');
  viewer = await login(t, 'merchant', 'viewer@lumen.sg');

  const waiting = await t.createActiveMerchant('owner@waiting.sg', 'Waiting Pte Ltd');
  await t.prisma.merchant.update({ where: { id: waiting.id }, data: { status: 'PENDING_REVIEW' } });
  pending = await login(t, 'merchant', 'owner@waiting.sg');
});
afterAll(() => t?.close());

describe('merchant panel scope', () => {
  it('dashboard counts only the merchant’s own payments, refunds, mandates and payouts', async () => {
    const res = await t.req('GET', '/merchant/insights/dashboard?mode=test', undefined, owner);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      currency: 'SGD',
      volumeToday: { value: 10_000 },
      heldForReview: 1,
      pendingRefunds: 1,
      activeMandates: 1,
      payoutsOwed: [{ currency: 'SGD', net: 9_890, count: 1 }],
      lastPayout: null,
    });
    expect(res.body.volume7d).toHaveLength(7);
    expect(res.body.volume7d.at(-1)).toMatchObject({ amount: 10_000, count: 1 });
  });

  it('live feed and analytics show only the merchant’s events', async () => {
    const feed = (await t.req('GET', '/merchant/insights/live?mode=test', undefined, owner)).body;
    expect(feed.events.length).toBeGreaterThan(0);
    expect(new Set(feed.events.map((e: { merchant: { id: string } }) => e.merchant.id))).toEqual(new Set([ids.lumen]));
    const analytics = (await t.req('GET', '/merchant/insights/analytics?mode=test', undefined, owner)).body;
    expect(analytics.volume.value).toBe(10_000);
    // The admin view still covers every merchant.
    expect((await t.req('GET', '/admin/insights/analytics?mode=test', undefined, root)).body.volume.value).toBe(87_000);
  });

  it('refunds, mandates and settlements lists ignore a merchantId in the query', async () => {
    const refunds = (await t.req('GET', `/merchant/refunds?merchantId=${ids.other}`, undefined, owner)).body;
    expect(refunds.data.map((r: { id: string }) => r.id)).toEqual(['rf_lumen']);
    expect(refunds.stats.pending).toBe(1);
    // Refunds made by Payvo staff never show the staff member's name to merchants.
    expect(refunds.data[0].initiatedBy).toEqual({ type: 'admin', name: 'Payvo support' });

    const mandates = (await t.req('GET', `/merchant/mandates?mode=test&merchantId=${ids.other}`, undefined, owner)).body;
    expect(mandates.data.map((m: { id: string }) => m.id)).toEqual(['mdt_lumen']);

    const settlements = (await t.req('GET', `/merchant/settlements?mode=test&merchantId=${ids.other}`, undefined, owner)).body;
    expect(settlements.data.map((s: { id: string }) => s.id)).toEqual(['stl_lumen']);
    expect(settlements.data[0]).toMatchObject({ bank: { last4: '6789' }, payout: null });
  });

  it('one merchant cannot open or cancel another’s settlement or mandate', async () => {
    expect((await t.req('GET', '/merchant/settlements/stl_lumen', undefined, owner)).body).toMatchObject({ id: 'stl_lumen', lines: [] });
    expect((await t.req('GET', '/merchant/settlements/stl_other', undefined, owner)).status).toBe(404);
    expect((await t.req('POST', '/merchant/mandates/mdt_other/cancel', {}, owner)).status).toBe(404);
    expect((await t.prisma.mandate.findUniqueOrThrow({ where: { id: 'mdt_other' } })).status).toBe('active');
  });

  it('reports export only the merchant’s rows, audited as the merchant user', async () => {
    const day = t.clock.now().toISOString().slice(0, 10);
    const res = await t.req('GET', `/merchant/reports/payments?from=${day}&to=${day}&mode=test&merchantId=${ids.other}`, undefined, owner);
    expect(res.status).toBe(200);
    expect(res.raw.headers['x-report-rows']).toBe('2');
    expect(res.raw.body).toContain('pay_lumen');
    expect(res.raw.body).not.toContain('pay_other');
    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'report.exported' }, orderBy: { createdAt: 'desc' } });
    expect(audit.actorType).toBe('MERCHANT_USER');
  });
});

describe('developer screens', () => {
  it('the team issues and revokes its own API keys; staff show as Payvo support', async () => {
    const staffKey = await t.req('POST', `/admin/merchants/${ids.lumen}/api-keys`, { label: 'From Payvo', mode: 'test' }, root);
    expect(staffKey.status).toBe(201);

    const accounts = (await t.req('GET', '/merchant/api-keys/accounts', undefined, owner)).body;
    expect(accounts).toEqual([{ id: expect.any(String), name: expect.any(String) }]);
    const created = await t.req('POST', '/merchant/api-keys', { label: 'Checkout server', mode: 'live', accountId: accounts[0].id }, owner);
    expect(created.status).toBe(201);
    expect(created.body.secret).toMatch(/^pvsk_live_/);

    const keys = (await t.req('GET', '/merchant/api-keys', undefined, owner)).body;
    expect(keys.map((k: { label: string; createdBy: string }) => [k.label, k.createdBy])).toEqual([
      ['Checkout server', 'owner@lumen.sg'],
      ['From Payvo', 'Payvo support'],
    ]);
    expect(JSON.stringify(keys)).not.toContain(created.body.secret);
    // Staff still see who issued each key.
    expect((await t.req('GET', `/admin/merchants/${ids.lumen}/api-keys`, undefined, root)).body.at(-1).createdBy).toBe('root@payvo.io');

    expect((await t.req('DELETE', `/merchant/api-keys/${staffKey.body.key.id}`, undefined, owner)).body.status).toBe('revoked');
    const otherKey = await t.req('POST', `/admin/merchants/${ids.other}/api-keys`, { label: 'Other', mode: 'test' }, root);
    expect((await t.req('DELETE', `/merchant/api-keys/${otherKey.body.key.id}`, undefined, owner)).status).toBe(404);
  });

  it('a Viewer cannot see API keys at all', async () => {
    const res = await t.req('GET', '/merchant/api-keys', undefined, viewer);
    expect(res.status).toBe(403);
  });

  it('the team manages its webhook endpoints and retries only its own deliveries', async () => {
    const created = await t.req('POST', '/merchant/webhooks/endpoints', { url: 'https://lumen.example/hooks', mode: 'test', events: ['payment.succeeded'] }, owner);
    expect(created.status).toBe(201);
    expect(created.body.secret).toMatch(/^whsec_/);
    const id = created.body.endpoint.id as string;
    expect((await t.req('PATCH', `/merchant/webhooks/endpoints/${id}`, { enabled: false }, owner)).body.enabled).toBe(false);
    expect((await t.req('GET', '/merchant/webhooks/endpoints', undefined, owner)).body.map((e: { id: string }) => e.id)).toEqual([id]);
    expect((await t.req('PATCH', `/merchant/webhooks/endpoints/${id}`, { enabled: true }, viewer)).status).toBe(403);

    const other = await t.req('POST', `/admin/merchants/${ids.other}/webhook-endpoints`, { url: 'https://other.example/hooks', mode: 'test', events: ['payment.succeeded'] }, root);
    expect((await t.req('DELETE', `/merchant/webhooks/endpoints/${other.body.endpoint.id}`, undefined, owner)).status).toBe(404);

    for (const [merchantId, endpointId, tag] of [[ids.lumen, id, 'lumen'], [ids.other, other.body.endpoint.id, 'other']]) {
      await t.prisma.outboxEvent.create({ data: { id: `evt_${tag}`, merchantId, mode: 'test', type: 'payment.succeeded', payload: {} } });
      await t.prisma.webhookDelivery.create({ data: { id: `dlv_${tag}`, eventId: `evt_${tag}`, endpointId, merchantId, status: 'failed', attempts: 8 } });
    }
    const deliveries = (await t.req('GET', `/merchant/webhooks/deliveries?merchantId=${ids.other}`, undefined, owner)).body;
    expect(deliveries.data.map((d: { id: string }) => d.id)).toEqual(['dlv_lumen']);
    expect((await t.req('POST', '/merchant/webhooks/deliveries/dlv_other/retry', undefined, owner)).status).toBe(404);
    expect((await t.req('POST', '/merchant/webhooks/deliveries/dlv_lumen/retry', undefined, owner)).body.status).toBe('pending');
  });

  it('the audit log shows the merchant’s own trail, with Payvo staff anonymised', async () => {
    const all = async (session: string, path: string) => (await t.req('GET', path, undefined, session)).body.data as { action: string; actorType: string; actorEmail: string | null; ip: string | null; after: unknown }[];
    const entries = await all(owner, `/merchant/audit-log?limit=200`);
    const actions = entries.map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['merchant.api_key_created', 'merchant.api_key_revoked', 'webhook_endpoint.created', 'webhook_delivery.retried', 'auth.login']));
    // Nothing about the other merchant, and no staff-only reads.
    expect(entries.every((e) => JSON.stringify(e).indexOf(ids.other) === -1)).toBe(true);

    const staff = entries.find((e) => e.action === 'merchant.api_key_created' && e.actorType === 'ADMIN')!;
    expect(staff).toMatchObject({ actorEmail: null, ip: null, after: null });
    const own = entries.find((e) => e.action === 'merchant.api_key_created' && e.actorType === 'MERCHANT_USER')!;
    expect(own.actorEmail).toBe('owner@lumen.sg');

    expect((await t.req('GET', '/merchant/audit-log', undefined, viewer)).status).toBe(403);
    // Staff still see everything.
    expect((await all(root, '/admin/audit-log?limit=200')).some((e) => e.action === 'merchant.api_key_created' && e.actorEmail === 'root@payvo.io')).toBe(true);
  });
});

describe('merchant panel access', () => {
  it('roles decide what a user can see and do', async () => {
    expect((await t.req('GET', '/merchant/refunds', undefined, viewer)).status).toBe(200);
    const cancel = await t.req('POST', '/merchant/mandates/mdt_lumen/cancel', {}, viewer);
    expect(cancel.status).toBe(403);
    expect(cancel.body.message).toBe('Your role does not allow this');

    const done = await t.req('POST', '/merchant/mandates/mdt_lumen/cancel', { reason: 'Customer moved banks' }, owner);
    expect(done.status).toBe(200);
    expect(done.body.status).toBe('canceled');
    expect(await t.prisma.auditLog.count({ where: { action: 'mandate.canceled', entityId: 'mdt_lumen', actorType: 'MERCHANT_USER' } })).toBe(1);
  });

  it('a merchant not yet approved gets no panel data', async () => {
    const res = await t.req('GET', '/merchant/insights/dashboard', undefined, pending);
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Available once your account is approved');
  });

  it('admin and merchant sessions never cross', async () => {
    expect((await t.req('GET', '/merchant/refunds', undefined, root)).status).toBe(401);
    expect((await t.req('GET', '/admin/refunds', undefined, owner)).status).toBe(401);
    expect((await t.req('GET', '/merchant/refunds')).status).toBe(401);
  });
});

describe('confirmations (held payments)', () => {
  it('shows only the merchant’s held payments; merchants decline but don’t approve', async () => {
    const queue = (await t.req('GET', `/merchant/risk-reviews?merchantId=${ids.other}`, undefined, owner)).body;
    expect(queue.data.map((p: { id: string }) => p.id)).toEqual(['pay_lumen_held']);
    expect(queue.stats.pending).toBe(1);

    const approve = await t.req('POST', '/merchant/risk-reviews/pay_lumen_held', { decision: 'approve' }, owner);
    expect(approve.status).toBe(403);
    expect((await t.req('POST', '/merchant/risk-reviews/pay_other_held', { decision: 'decline' }, owner)).status).toBe(404);
    expect((await t.req('POST', '/merchant/risk-reviews/pay_lumen_held', { decision: 'decline' }, viewer)).status).toBe(403);

    const declined = await t.req('POST', '/merchant/risk-reviews/pay_lumen_held', { decision: 'decline', note: 'Not our customer' }, owner);
    expect(declined.status).toBe(200);
    expect(declined.body.status).toBe('failed');
    expect(await t.prisma.auditLog.count({ where: { action: 'payment.review_declined', entityId: 'pay_lumen_held', merchantId: ids.lumen } })).toBe(1);
  });

  it('decisions by Payvo staff show as Payvo support, without the internal note', async () => {
    const { accountId } = await t.prisma.payment.findUniqueOrThrow({ where: { id: 'pay_lumen' } });
    await t.prisma.payment.create({
      data: { id: 'pay_lumen_held2', merchantId: ids.lumen, accountId, mode: 'test', currency: 'SGD', amount: 500, country: 'SG', method: 'cards', status: 'in_review', reviewStatus: 'pending', riskScore: 72, riskAction: 'review', reference: 'held-2', idempotencyKey: 'held-2', requestHash: 'x', createdAt: t.clock.now() },
    });
    expect((await t.req('POST', '/admin/risk-reviews/pay_lumen_held2', { decision: 'decline', note: 'Internal: card testing ring' }, root)).status).toBe(200);
    const declined = (await t.req('GET', '/merchant/risk-reviews?filter=declined', undefined, owner)).body.data as { id: string; risk: { review: { by: string; note: string | null } } }[];
    const staff = declined.find((p) => p.id === 'pay_lumen_held2')!;
    expect(staff.risk.review).toMatchObject({ by: 'Payvo support', note: null });
    const own = declined.find((p) => p.id === 'pay_lumen_held')!;
    expect(own.risk.review).toMatchObject({ by: 'Wei Lim', note: 'Not our customer' });
  });
});
