import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OnboardingData } from '../src/onboarding/onboarding-data.js';
import { PrivacyService } from '../src/privacy/privacy.service.js';
import { OpsNotifier } from '../src/settings/ops-notifier.js';
import { SecretBox } from '../src/secrets/secret-box.service.js';
import { SettlementPayouts } from '../src/settlements/settlement-payouts.js';
import { bankContext } from '../src/settlements/settlement-views.js';
import { login, startApp, type TestApp } from './harness.js';

let t: TestApp;
let root: string;
let finance: string;
let compliance: string;
let support: string;
let merchantId: string;
let key: string;
let simId: string;

const DAY = 86_400;
const STRIPE_WEBHOOK_SECRET = 'whsec_phase8';
const api = (method: 'GET' | 'POST', url: string, body?: object, idem?: string) =>
  t.req(method, url, body, undefined, { authorization: `Bearer ${key}`, ...(idem ? { 'idempotency-key': idem } : {}) });
const events = (type: string) => t.prisma.outboxEvent.findMany({ where: { merchantId, type }, orderBy: { createdAt: 'asc' } });
let seq = 0;

/** A succeeded SG card payment through hosted checkout and the test processor. */
async function paidPayment(amount: number, extra: object = {}): Promise<string> {
  const session = await api('POST', '/v1/checkout/sessions', { amount, currency: 'SGD', country: 'SG', reference: `order-${++seq}`, successUrl: 'https://shop.example/ok', cancelUrl: 'https://shop.example/no', ...extra }, `cs-${seq}`);
  expect(session.status).toBe(201);
  const started = await t.req('POST', `/checkout/sessions/${session.body.id}/payments`, { method: 'cards', attemptKey: `attempt-${seq}-abcdef` });
  const paymentId = started.body.session.payment.id as string;
  if (started.body.session.payment.status === 'pending') {
    await t.req('POST', `/checkout/sessions/${session.body.id}/payments/${paymentId}/simulate`, { outcome: 'succeed' });
  }
  return paymentId;
}
const payment = async (id: string) => (await t.req('GET', `/admin/payments/${id}`, undefined, root)).body;

beforeAll(async () => {
  t = await startApp();
  for (const [email, role] of [['root@payvo.io', 'SUPER_ADMIN'], ['finance@payvo.io', 'FINANCE'], ['compliance@payvo.io', 'COMPLIANCE'], ['support@payvo.io', 'SUPPORT']] as const) {
    await t.createActiveAdmin(email, role);
  }
  root = await login(t, 'admin', 'root@payvo.io');
  finance = await login(t, 'admin', 'finance@payvo.io');
  compliance = await login(t, 'admin', 'compliance@payvo.io');
  support = await login(t, 'admin', 'support@payvo.io');

  const merchant = await t.createActiveMerchant('owner@lumen.sg', 'Lumen Goods Pte Ltd');
  merchantId = merchant.id;
  await t.prisma.merchant.update({ where: { id: merchantId }, data: { status: 'APPROVED' } });
  // The settlement account from onboarding (stored encrypted, as the onboarding flow does).
  const bank = { accounts: [{ id: 'acct_1', holderName: 'Lumen Goods Pte Ltd', bankName: 'DBS Bank', currency: 'SGD', accountNumber: '012-345678-9', swift: 'DBSSSGSG', primary: true }] };
  await t.prisma.merchantOnboarding.create({ data: { merchantId, ...t.app.get(OnboardingData).dataFor(merchantId, 'bank', bank) } });
  key = (await t.req('POST', `/admin/merchants/${merchantId}/api-keys`, { label: 'Server', mode: 'test' }, root)).body.secret;

  simId = (await t.req('POST', '/admin/vendors', { name: 'Test Processor', slug: 'payvo-test', adapter: 'simulator', countries: ['SG'], methods: ['cards', 'egiro'] }, root)).body.id;
  await t.req('POST', `/admin/vendors/${simId}/credentials`, { label: 'test', type: 'test', keyId: 'sim_key', secret: 'sim_secret_value' }, root);
  await t.req('PUT', `/admin/vendors/${simId}/fees`, { fees: [{ method: 'cards', currency: 'SGD', percent: '1.0', fixed: '0' }, { method: 'egiro', currency: 'SGD', percent: '0.5', fixed: '0.20' }] }, root);
  await t.req('PATCH', `/admin/vendors/${simId}`, { status: 'ACTIVE' }, root);
  for (const method of ['cards', 'egiro']) {
    await t.req('PUT', '/admin/payment-methods', { country: 'SG', method, enabled: true }, root);
    await t.req('POST', '/admin/routing/rules', { country: 'SG', method, currency: 'SGD', primaryVendorId: simId }, root);
  }
});
afterAll(() => t?.close());

describe('risk rules', () => {
  let reviewRule: string;

  it('Compliance manages rules (audited); Support cannot see them', async () => {
    const res = await t.req('POST', '/admin/risk-rules', { name: 'High value SGD', action: 'review', score: 60, conditions: [{ type: 'amount_at_least', currency: 'SGD', amount: 500_000 }] }, compliance);
    expect(res.status).toBe(201);
    reviewRule = res.body.id;
    expect(res.body).toMatchObject({ id: expect.stringMatching(/^rr_/), active: true, matches30d: 0 });
    const bad = await t.req('POST', '/admin/risk-rules', { name: 'Twice', action: 'block', score: 10, conditions: [{ type: 'new_customer' }, { type: 'new_customer' }] }, compliance);
    expect(bad.status).toBe(400);
    expect((await t.req('GET', '/admin/risk-rules', undefined, support)).status).toBe(403);
    expect((await t.req('POST', '/admin/risk-rules', { name: 'x', action: 'block', score: 1, conditions: [{ type: 'new_customer' }] }, finance)).status).toBe(403);
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'RiskRule', entityId: reviewRule } });
    expect(audit?.action).toBe('risk_rule.created');
  });

  it('holds a matching payment before it reaches a vendor; approving sends it on', async () => {
    const id = await paidPayment(600_000, { customerEmail: 'big@buyer.sg' });
    const held = await payment(id);
    expect(held).toMatchObject({ status: 'in_review', vendor: null, risk: { score: 60, action: 'review', rules: [{ id: reviewRule, name: 'High value SGD' }], newCustomer: true, review: { status: 'pending' } } });
    expect((await events('payment.in_review')).map((e) => (e.payload as { data: { id: string } }).data.id)).toContain(id);

    const queue = (await t.req('GET', '/admin/risk-reviews', undefined, support)).body;
    expect(queue.stats).toMatchObject({ pending: 1, highRisk: 0 });
    expect(queue.data.map((p: { id: string }) => p.id)).toEqual([id]);
    expect((await t.req('POST', `/admin/risk-reviews/${id}`, { decision: 'approve' }, support)).status).toBe(403);

    const approved = await t.req('POST', `/admin/risk-reviews/${id}`, { decision: 'approve', note: 'Known corporate buyer' }, compliance);
    expect(approved.status).toBe(200);
    expect(approved.body).toMatchObject({ status: 'pending', vendor: { id: simId }, risk: { review: { status: 'approved', note: 'Known corporate buyer' } } });
    expect((await t.req('POST', `/admin/risk-reviews/${id}`, { decision: 'decline' }, compliance)).status).toBe(409);
    expect((await t.req('GET', '/admin/risk-reviews', undefined, compliance)).body.stats).toMatchObject({ pending: 0, approvedToday: 1 });
  });

  it('declining fails a held payment; block rules fail at once', async () => {
    const held = await paidPayment(700_000);
    const declined = await t.req('POST', `/admin/risk-reviews/${held}`, { decision: 'decline' }, compliance);
    expect(declined.body).toMatchObject({ status: 'failed', failure: { code: 'risk_declined' } });

    await t.req('POST', '/admin/risk-rules', { name: 'Disposable email', action: 'block', score: 90, conditions: [{ type: 'email_domain_in', domains: ['mailinator.com'] }] }, compliance);
    const blocked = await api('POST', '/v1/payments', { amount: 1_000, currency: 'SGD', country: 'SG', method: 'cards', reference: 'o-b', customerEmail: 'x@MAILINATOR.com' }, 'blocked-1');
    expect(blocked.body).toMatchObject({ status: 'failed', failure: { code: 'risk_blocked', message: 'This payment was declined.' } });
    expect((await payment(blocked.body.id)).risk).toMatchObject({ action: 'block', score: 90, review: null });
  });

  it('velocity counts this customer\'s payments in the window, including this one', async () => {
    const rule = (await t.req('POST', '/admin/risk-rules', { name: 'Card testing', action: 'review', score: 80, conditions: [{ type: 'velocity', count: 3, minutes: 10 }] }, compliance)).body;
    const pay = (n: number) => api('POST', '/v1/payments', { amount: 100, currency: 'SGD', country: 'SG', method: 'cards', reference: `v-${n}`, customerEmail: 'fast@cards.sg' }, `velocity-${n}`);
    expect((await pay(1)).body.status).toBe('pending');
    expect((await pay(2)).body.status).toBe('pending');
    expect((await pay(3)).body.status).toBe('in_review');
    expect((await t.req('GET', '/admin/risk-reviews?filter=high_risk', undefined, compliance)).body.stats.highRisk).toBe(1);
    await t.req('PUT', `/admin/risk-rules/${rule.id}`, { name: rule.name, action: rule.action, score: rule.score, conditions: rule.conditions, active: false }, compliance).then((r) => expect(r.status).toBe(200));
    expect((await pay(4)).body.status).toBe('pending');
  });

  it('auto-approves holds from Payvo rules below the limit for the currency (audited)', async () => {
    const rule = (await t.req('POST', '/admin/risk-rules', { name: 'All new SGD', action: 'review', score: 20, conditions: [{ type: 'amount_at_least', currency: 'SGD', amount: 1 }] }, compliance)).body;
    const pay = (amount: number, n: number) => api('POST', '/v1/payments', { amount, currency: 'SGD', country: 'SG', method: 'cards', reference: `aa-${n}`, customerEmail: `aa${n}@shop.sg` }, `auto-approve-${n}`);
    expect((await pay(10_000, 1)).body.status).toBe('in_review');

    expect((await t.req('PUT', '/admin/risk-settings/auto-approve', { enabled: true, limits: { SGD: 50_000 } }, support)).status).toBe(403);
    const set = await t.req('PUT', '/admin/risk-settings/auto-approve', { enabled: true, limits: { SGD: 50_000 } }, compliance);
    expect(set.status).toBe(200);
    expect((await t.req('GET', '/admin/risk-settings/auto-approve', undefined, support)).body).toEqual({ enabled: true, limits: { SGD: 50_000 } });

    const below = await pay(10_000, 2);
    expect(below.body.status).toBe('pending');
    expect((await payment(below.body.id)).risk).toMatchObject({ action: 'review', review: { status: 'approved', by: 'Auto-approved' } });
    expect((await pay(50_000, 3)).body.status).toBe('in_review');

    await t.req('PUT', '/admin/risk-settings/auto-approve', { enabled: false, limits: { SGD: 50_000 } }, compliance);
    expect((await pay(10_000, 4)).body.status).toBe('in_review');
    expect(await t.prisma.auditLog.count({ where: { action: 'risk.auto_approve.updated' } })).toBe(2);
    await t.req('DELETE', `/admin/risk-rules/${rule.id}`, undefined, compliance);
    for (const p of (await t.req('GET', '/admin/risk-reviews', undefined, compliance)).body.data) {
      await t.req('POST', `/admin/risk-reviews/${p.id}`, { decision: 'decline' }, compliance);
    }
  });

  it('merchants add their own rules; they approve holds only their rules made', async () => {
    const owner = await login(t, 'merchant', 'owner@lumen.sg');
    const rule = await t.req('POST', '/merchant/risk-rules', { name: 'Big orders', action: 'review', score: 40, conditions: [{ type: 'amount_at_least', currency: 'SGD', amount: 200_000 }] }, owner);
    expect(rule.status).toBe(201);
    expect((await t.req('GET', '/merchant/risk-rules', undefined, owner)).body.map((r: { name: string }) => r.name)).toEqual(['Big orders']);
    expect((await t.req('GET', '/admin/risk-rules', undefined, compliance)).body.some((r: { id: string }) => r.id === rule.body.id)).toBe(false);
    const payvoRule = (await t.req('GET', '/admin/risk-rules', undefined, compliance)).body[0];
    expect((await t.req('DELETE', `/merchant/risk-rules/${payvoRule.id}`, undefined, owner)).status).toBe(404);

    const pay = (amount: number, n: number) => api('POST', '/v1/payments', { amount, currency: 'SGD', country: 'SG', method: 'cards', reference: `m-${n}`, customerEmail: `m${n}@shop.sg` }, `merchant-rule-${n}`);
    const ours = (await pay(250_000, 1)).body.id as string;
    const both = (await pay(600_000, 2)).body.id as string;
    const queue = (await t.req('GET', '/merchant/risk-reviews', undefined, owner)).body.data as { id: string; risk: { approvedBy: string; rules: { name: string }[] } }[];
    expect(queue.find((p) => p.id === ours)!.risk).toMatchObject({ approvedBy: 'merchant', rules: [{ name: 'Big orders' }] });
    // Payvo's rule names stay private.
    expect(queue.find((p) => p.id === both)!.risk).toMatchObject({ approvedBy: 'payvo', rules: [{ name: 'Payvo risk check' }, { name: 'Big orders' }] });

    expect((await t.req('POST', `/merchant/risk-reviews/${both}`, { decision: 'approve' }, owner)).status).toBe(403);
    const approved = await t.req('POST', `/merchant/risk-reviews/${ours}`, { decision: 'approve' }, owner);
    expect(approved.body).toMatchObject({ status: 'pending', vendor: { id: simId } });
    expect((await t.req('POST', `/admin/risk-reviews/${both}`, { decision: 'decline' }, compliance)).status).toBe(200);
    expect((await t.req('DELETE', `/merchant/risk-rules/${rule.body.id}`, undefined, owner)).status).toBe(204);
  });
});

describe('refunds', () => {
  it('merchant API: partial refund, idempotent, never more than is left', async () => {
    const id = await paidPayment(5_000);
    const first = await api('POST', '/v1/refunds', { paymentId: id, amount: 1_000, reason: 'requested_by_customer' }, 'refund-1');
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ object: 'refund', paymentId: id, amount: 1_000, currency: 'SGD', status: 'succeeded' });
    expect(first.body.id).toMatch(/^re_/);
    const again = await api('POST', '/v1/refunds', { paymentId: id, amount: 1_000, reason: 'requested_by_customer' }, 'refund-1');
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.body.id);
    expect((await api('POST', '/v1/refunds', { paymentId: id, amount: 2_000 }, 'refund-1')).body.code).toBe('IDEMPOTENCY_MISMATCH');

    const tooMuch = await api('POST', '/v1/refunds', { paymentId: id, amount: 4_001 }, 'refund-2');
    expect(tooMuch).toMatchObject({ status: 422, body: { code: 'REFUND_TOO_LARGE', message: 'At most SGD 40.00 can still be refunded' } });
    expect((await api('GET', `/v1/payments/${id}`)).body.amountRefunded).toBe(1_000);
    expect((await events('refund.succeeded')).length).toBe(1);
    expect((await api('GET', `/v1/refunds?paymentId=${id}`)).body.data).toHaveLength(1);
  });

  it('admin refunds the rest (audited) and nothing more is refundable', async () => {
    const id = await paidPayment(3_000);
    await api('POST', '/v1/refunds', { paymentId: id, amount: 500 }, 'refund-3');
    expect((await t.req('POST', `/admin/payments/${id}/refunds`, { reason: 'duplicate' }, support)).status).toBe(403);
    const rest = await t.req('POST', `/admin/payments/${id}/refunds`, { reason: 'duplicate', note: 'Customer charged twice' }, finance);
    expect(rest.status).toBe(201);
    expect(rest.body).toMatchObject({ amount: 2_500, status: 'succeeded', initiatedBy: { type: 'admin' }, merchant: { id: merchantId } });
    expect((await t.req('POST', `/admin/payments/${id}/refunds`, { reason: 'other' }, finance)).body.code).toBe('REFUND_NOT_ALLOWED');
    const list = (await t.req('GET', `/admin/refunds?paymentId=${id}`, undefined, support)).body;
    expect(list.data.map((r: { initiatedBy: { name: string } }) => r.initiatedBy.name).sort()).toEqual(['API key “Server”', 'finance@payvo.io']);
    expect(await t.prisma.auditLog.count({ where: { action: 'refund.created', entityId: rest.body.id } })).toBe(1);
  });

  it('refuses refunds on payments that did not succeed', async () => {
    const pending = await api('POST', '/v1/payments', { amount: 100, currency: 'SGD', country: 'SG', method: 'cards', reference: 'p-1' }, 'pending-1');
    expect((await api('POST', '/v1/refunds', { paymentId: pending.body.id }, 'refund-4')).body.code).toBe('REFUND_NOT_ALLOWED');
  });

  it('retries temporary vendor failures, then follows the vendor webhook', async () => {
    const stripe = (await t.req('POST', '/admin/vendors', { name: 'Stripe SG', slug: 'stripe-sg', adapter: 'stripe', countries: ['SG'], methods: ['cards'] }, root)).body.id;
    await t.req('POST', `/admin/vendors/${stripe}/credentials`, { label: 'test', type: 'test', keyId: 'pk_test_1', secret: 'sk_test_AAAAAAAA', webhookSecret: STRIPE_WEBHOOK_SECRET }, root);
    const cred = await t.prisma.vendorCredential.findFirstOrThrow({ where: { vendorId: stripe } });
    const p = await t.prisma.payment.create({
      data: { id: 'pay_stripe_refund', merchantId, accountId: (await t.prisma.merchantAccount.findFirstOrThrow({ where: { merchantId } })).id, mode: 'test', amount: 10_000, currency: 'SGD', country: 'SG', method: 'cards', status: 'succeeded', reference: 'stripe-1', idempotencyKey: 'stripe-1', requestHash: 'x', vendorId: stripe, vendorCredentialId: cred.id, vendorReference: 'pi_123', succeededAt: t.clock.now() },
    });
    t.vendorHttp.respond = () => ({ status: 503, body: '' });
    const r = await api('POST', '/v1/refunds', { paymentId: p.id }, 'refund-stripe');
    expect(r.body.status).toBe('pending');
    expect(await t.prisma.refund.findUnique({ where: { id: r.body.id } })).toMatchObject({ attempts: 1, vendorReference: null });

    t.vendorHttp.respond = () => ({ status: 200, body: JSON.stringify({ id: 're_stripe_1', status: 'pending' }) });
    await t.refunds.runDue();
    expect((await t.prisma.refund.findUnique({ where: { id: r.body.id } }))!.vendorReference).toBeNull();
    t.clock.advance(61);
    await t.refunds.runDue();
    expect(await t.prisma.refund.findUnique({ where: { id: r.body.id } })).toMatchObject({ status: 'pending', vendorReference: 're_stripe_1' });

    const body = JSON.stringify({ id: 'evt_refund_1', type: 'refund.updated', data: { object: { id: 're_stripe_1', status: 'succeeded' } } });
    const ts = Math.floor(t.clock.now().getTime() / 1000);
    const sig = createHmac('sha256', STRIPE_WEBHOOK_SECRET).update(`${ts}.${body}`).digest('hex');
    const hook = await t.req('POST', '/webhooks/vendors/stripe-sg', body, undefined, { 'stripe-signature': `t=${ts},v1=${sig}` });
    expect(hook.body).toEqual({ received: true, result: 'applied' });
    expect((await api('GET', `/v1/refunds/${r.body.id}`)).body.status).toBe('succeeded');
    t.vendorHttp.respond = () => ({ status: 200, body: '{}' });
  });
});

describe('mandates', () => {
  let mandateId: string;

  it('creates an eGIRO mandate the customer authorises on the hosted page', async () => {
    const res = await api('POST', '/v1/mandates', { method: 'egiro', currency: 'SGD', maxAmount: 50_000, frequency: 'monthly', reference: 'sub-77', customerEmail: 'ali@home.sg' }, 'mandate-1');
    expect(res.status).toBe(201);
    mandateId = res.body.id;
    expect(res.body).toMatchObject({ object: 'mandate', status: 'pending', processor: 'simulator', url: `http://localhost:3003/m/${mandateId}` });
    expect((await api('POST', '/v1/mandates', { method: 'egiro', currency: 'INR', maxAmount: 1, reference: 'x', customerEmail: 'a@b.co' }, 'mandate-x')).status).toBe(400);

    const page = (await t.req('GET', `/mandates/${mandateId}`)).body;
    expect(page).toMatchObject({ status: 'pending', merchant: { name: 'Lumen Goods Pte Ltd' }, maxAmount: 50_000, frequency: 'monthly' });
    expect(page.banks.map((b: { id: string }) => b.id)).toContain('dbs');
    expect(page.customerEmail).toBeUndefined();

    expect((await t.req('POST', `/mandates/${mandateId}/simulate`, { outcome: 'approve' })).status).toBe(409);
    const auth = await t.req('POST', `/mandates/${mandateId}/authorise`, { bank: 'dbs' });
    expect(auth.body.action).toEqual({ type: 'simulator' });
    expect(auth.body.mandate).toMatchObject({ status: 'pending', bank: 'DBS Bank' });
    const active = await t.req('POST', `/mandates/${mandateId}/simulate`, { outcome: 'approve' });
    expect(active.body.status).toBe('active');
    expect((await events('mandate.active')).length).toBe(1);
  });

  it('charges an active mandate up to its maximum, on the mandate\'s processor', async () => {
    const charge = await api('POST', '/v1/payments', { amount: 29_900, currency: 'SGD', country: 'SG', method: 'egiro', reference: 'dec-bill', mandateId }, 'charge-1');
    expect(charge.status).toBe(201);
    expect(charge.body).toMatchObject({ status: 'succeeded', mandateId, customerEmail: 'ali@home.sg', processor: 'simulator' });
    expect((await payment(charge.body.id)).vendorFee).toMatchObject({ amount: 170, rate: '0.5000' });

    const above = await api('POST', '/v1/payments', { amount: 50_001, currency: 'SGD', country: 'SG', method: 'egiro', reference: 'x', mandateId }, 'charge-2');
    expect(above.body).toMatchObject({ code: 'MANDATE_UNUSABLE', message: "The amount is above the mandate's maximum of SGD 500.00" });
    expect((await api('POST', '/v1/payments', { amount: 100, currency: 'SGD', country: 'SG', method: 'egiro', reference: 'x' }, 'charge-3')).status).toBe(400);

    const admin = (await t.req('GET', '/admin/mandates', undefined, support)).body;
    expect(admin.stats).toMatchObject({ active: 1, chargesThisMonth: 1 });
    expect(admin.data[0]).toMatchObject({ id: mandateId, bank: 'DBS Bank', charges: { count: 1, succeededAmount: 29_900 } });
  });

  it('cancels (merchant or admin) and stops charges; unauthorised mandates fail after 7 days', async () => {
    expect((await api('POST', `/v1/mandates/${mandateId}/cancel`)).body.status).toBe('canceled');
    const after = await api('POST', '/v1/payments', { amount: 100, currency: 'SGD', country: 'SG', method: 'egiro', reference: 'x', mandateId }, 'charge-4');
    expect(after.body.code).toBe('MANDATE_UNUSABLE');

    const stale = (await api('POST', '/v1/mandates', { method: 'egiro', currency: 'SGD', maxAmount: 100, reference: 'stale', customerEmail: 'z@z.sg' }, 'mandate-2')).body;
    t.clock.advance(7 * DAY);
    await t.mandates.expireDue();
    expect((await api('GET', `/v1/mandates/${stale.id}`)).body).toMatchObject({ status: 'failed', failure: { code: 'authorisation_expired' } });
    t.clock.advance(-7 * DAY);
  });
  it('runs NACH through Razorpay e-mandates: registration link, bank approval in the background, recurring charges', async () => {
    const rzp = (await t.req('POST', '/admin/vendors', { name: 'Razorpay', slug: 'razorpay', adapter: 'razorpay', countries: ['IN'], methods: ['nach'] }, root)).body.id;
    await t.req('POST', `/admin/vendors/${rzp}/credentials`, { label: 'test', type: 'test', keyId: 'rzp_test_1', secret: 'rzp_secret_1234' }, root);
    await t.req('PUT', `/admin/vendors/${rzp}/fees`, { fees: [{ method: 'nach', currency: 'INR', percent: '0', fixed: '5' }] }, root);
    await t.req('PATCH', `/admin/vendors/${rzp}`, { status: 'ACTIVE' }, root);
    await t.req('PUT', '/admin/payment-methods', { country: 'IN', method: 'nach', enabled: true }, root);
    await t.req('POST', '/admin/routing/rules', { country: 'IN', method: 'nach', currency: 'INR', primaryVendorId: rzp }, root);

    let token = 'initiated';
    t.vendorHttp.respond = (req) => {
      const path = new URL(req.url).pathname;
      const json = (body: object) => ({ status: 200, body: JSON.stringify(body) });
      if (path === '/v1/subscription_registration/auth_links') return json({ id: 'inv_nach', short_url: 'https://rzp.io/i/nach' });
      if (path === '/v1/invoices/inv_nach') return json({ id: 'inv_nach', status: 'paid', payment_id: 'pay_auth', short_url: 'https://rzp.io/i/nach' });
      if (path === '/v1/payments/pay_auth') return json({ customer_id: 'cust_1', token_id: 'token_1' });
      if (path === '/v1/customers/cust_1/tokens/token_1') return json({ recurring_details: { status: token } });
      if (path === '/v1/customers/cust_1') return json({ email: 'asha@home.in', contact: '+919000000000' });
      if (path === '/v1/orders') return json({ id: 'order_nach_1' });
      if (path === '/v1/payments/create/recurring') return json({ razorpay_payment_id: 'pay_rec_1' });
      return json({});
    };
    const created = await api('POST', '/v1/mandates', { method: 'nach', currency: 'INR', maxAmount: 500_000, frequency: 'monthly', reference: 'gym-12', customerEmail: 'asha@home.in' }, 'mandate-nach');
    expect(created.body).toMatchObject({ status: 'pending', method: 'nach' });
    const id = created.body.id as string;
    const go = await t.req('POST', `/mandates/${id}/authorise`, { bank: 'hdfc' });
    expect(go.body.action).toEqual({ type: 'redirect', url: 'https://rzp.io/i/nach' });

    // The bank is still deciding: nothing changes. Once it confirms, the background check activates the mandate.
    t.clock.advance(11 * 60);
    await t.mandates.syncPending();
    expect((await api('GET', `/v1/mandates/${id}`)).body.status).toBe('pending');
    token = 'confirmed';
    t.clock.advance(11 * 60);
    await t.mandates.syncPending();
    expect((await api('GET', `/v1/mandates/${id}`)).body.status).toBe('active');

    const charge = await api('POST', '/v1/payments', { amount: 99_900, currency: 'INR', country: 'IN', method: 'nach', reference: 'gym-12-jan', mandateId: id }, 'charge-nach');
    expect(charge.body).toMatchObject({ status: 'processing', processor: 'razorpay' });
    expect((await payment(charge.body.id)).vendorReference).toBe('order_nach_1');
    t.vendorHttp.respond = () => ({ status: 200, body: '{}' });
  });
});

describe('settlements', () => {
  it('pays out T+2, net of refunds and stored vendor fees, once', async () => {
    // Everything so far succeeded "today" (day D). Nothing is due on D or D+1.
    expect(await t.settlements.createDue()).toBe(0);
    t.clock.advance(DAY);
    expect(await t.settlements.createDue()).toBe(0);
    t.clock.advance(DAY);
    expect(await t.settlements.createDue()).toBe(1);
    expect(await t.settlements.createDue()).toBe(0);

    const list = (await t.req('GET', '/admin/settlements?mode=test', undefined, finance)).body;
    expect(list.data).toHaveLength(1);
    const s = list.data[0];
    const sums = await t.prisma.payment.aggregate({ where: { merchantId, status: 'succeeded' }, _sum: { amount: true, vendorFee: true } });
    const refunded = await t.prisma.refund.aggregate({ where: { merchantId, status: 'succeeded' }, _sum: { amount: true } });
    expect(s).toMatchObject({
      status: 'pending',
      currency: 'SGD',
      gross: Number(sums._sum.amount),
      fees: Number(sums._sum.vendorFee),
      refunds: Number(refunded._sum.amount),
      net: Number(sums._sum.amount! - sums._sum.vendorFee! - refunded._sum.amount!),
      bank: { bankName: 'DBS Bank', holderName: 'Lumen Goods Pte Ltd', last4: '6789' },
      cutoffDate: '2026-12-14',
    });
    expect(list.stats).toMatchObject({ pendingCount: 1, pending: [{ currency: 'SGD', net: s.net }] });
    expect((await t.req('GET', '/admin/settlements?mode=test', undefined, support)).status).toBe(403);

    const detail = (await t.req('GET', `/admin/settlements/${s.id}`, undefined, finance)).body;
    expect(detail.lines.filter((l: { type: string }) => l.type === 'refund').every((l: { amount: number }) => l.amount < 0)).toBe(true);

    const bank = await t.req('GET', `/admin/settlements/${s.id}/bank-details`, undefined, finance);
    expect(bank.body).toMatchObject({ accountNumber: '012-345678-9', swift: 'DBSSSGSG' });
    expect(await t.prisma.auditLog.count({ where: { action: 'settlement.bank_details_viewed', entityId: s.id } })).toBe(1);
  });

  it('Finance marks it paid: merchant email and settlement.paid event', async () => {
    const s = (await t.req('GET', '/admin/settlements?mode=test', undefined, finance)).body.data[0];
    expect((await t.req('POST', `/admin/settlements/${s.id}/mark-paid`, { reference: 'x', paidOn: '2026-12-15' }, finance)).status).toBe(400);
    const paid = await t.req('POST', `/admin/settlements/${s.id}/mark-paid`, { reference: 'DBS-PAYOUT-1', paidOn: '2026-12-15' }, finance);
    expect(paid.body).toMatchObject({ status: 'paid', paidReference: 'DBS-PAYOUT-1' });
    const mail = t.email.sent.filter((m) => m.to === 'owner@lumen.sg' && m.template === 'settlement-paid');
    expect(mail).toHaveLength(1);
    expect(mail[0]!.text).toContain('DBS Bank ••6789');
    const [event] = await events('settlement.paid');
    expect((event!.payload as { data: object }).data).toMatchObject({ id: s.id, object: 'settlement', net: s.net });
    expect(JSON.stringify(event!.payload)).not.toContain('accountNumber');
    expect((await t.req('POST', `/admin/settlements/${s.id}/mark-paid`, { reference: 'again', paidOn: '2026-12-15' }, finance)).status).toBe(409);
  });

  it('skips a day whose refunds exceed its payments; the lines roll over', async () => {
    const id = await paidPayment(1_000);
    t.clock.advance(2 * DAY);
    expect(await t.settlements.createDue()).toBe(1);

    // A refund of an already paid-out payment, and nothing else: the net is negative, so no payout.
    await api('POST', '/v1/refunds', { paymentId: id }, 'refund-rollover');
    t.clock.advance(2 * DAY);
    expect(await t.settlements.createDue()).toBe(0);

    // The next day with payments absorbs the refund.
    await paidPayment(9_000);
    t.clock.advance(2 * DAY);
    expect(await t.settlements.createDue()).toBe(1);
    const latest = (await t.req('GET', '/admin/settlements?mode=test', undefined, finance)).body.data[0];
    expect(latest).toMatchObject({ paymentCount: 1, refundCount: 1, gross: 9_000, refunds: 1_000, fees: 90, net: 7_910 });
  });
});

describe('dev sandbox', () => {
  it('creates a test checkout through the API path, with the equivalent request', async () => {
    const owner = await login(t, 'merchant', 'owner@lumen.sg');
    const accountId = (await t.prisma.merchantAccount.findFirstOrThrow({ where: { merchantId } })).id;
    const res = await t.req('POST', '/merchant/sandbox/checkout-sessions', { accountId, amount: 4_590, currency: 'SGD', reference: 'sandbox-1' }, owner);
    expect(res.status).toBe(201);
    expect(res.body.session).toMatchObject({ object: 'checkout_session', mode: 'test', status: 'open', amount: 4_590, country: 'SG' });
    expect(res.body.request).toMatchObject({ method: 'POST', url: expect.stringMatching(/\/v1\/checkout\/sessions$/), body: { amount: 4_590, currency: 'SGD', country: 'SG' } });
    const other = await t.createActiveMerchant('owner@elsewhere.sg', 'Elsewhere Pte Ltd');
    const foreign = (await t.prisma.merchantAccount.findFirstOrThrow({ where: { merchantId: other.id } })).id;
    expect((await t.req('POST', '/merchant/sandbox/checkout-sessions', { accountId: foreign, amount: 100, currency: 'SGD', reference: 'x' }, owner)).status).toBe(404);
  });

  it('sends a test event to one test endpoint only, built from the latest test object', async () => {
    const owner = await login(t, 'merchant', 'owner@lumen.sg');
    const add = (mode: string) => t.req('POST', '/merchant/webhooks/endpoints', { url: `https://lumen.example/${mode}`, mode, events: ['refund.created'] }, owner);
    const live = (await add('live')).body.endpoint;
    const test = (await add('test')).body.endpoint;
    expect((await t.req('POST', '/merchant/sandbox/webhooks', { endpointId: live.id, type: 'payment.succeeded' }, owner)).status).toBe(400);

    const sent = await t.req('POST', '/merchant/sandbox/webhooks', { endpointId: test.id, type: 'checkout.session.completed' }, owner);
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ type: 'checkout.session.completed', endpointUrl: 'https://lumen.example/test', payload: { type: 'checkout.session.completed', mode: 'test', data: { object: 'checkout_session', reference: 'sandbox-1' } } });
    // Delivered to that endpoint even though it doesn't subscribe to the event, and to no other.
    expect(await t.prisma.webhookDelivery.findMany({ where: { eventId: sent.body.eventId }, select: { endpointId: true } })).toEqual([{ endpointId: test.id }]);
  });

  it('lets staff run the same tools for a merchant, audited in the merchant log', async () => {
    const accountId = (await t.prisma.merchantAccount.findFirstOrThrow({ where: { merchantId } })).id;
    const base = `/admin/sandbox/merchants/${merchantId}`;
    const res = await t.req('POST', `${base}/checkout-sessions`, { accountId, amount: 1_250, currency: 'SGD', reference: 'staff-1' }, root);
    expect(res.status).toBe(201);
    expect(res.body.session).toMatchObject({ mode: 'test', amount: 1_250 });
    // It returns to the admin sandbox, on the same merchant.
    expect(res.body.request.body.successUrl).toMatch(new RegExp(`/sandbox\\?merchant=${merchantId}&checkout=success$`));

    const endpoint = await t.prisma.webhookEndpoint.findFirstOrThrow({ where: { merchantId, mode: 'test' } });
    const sent = await t.req('POST', `${base}/webhooks`, { endpointId: endpoint.id, type: 'checkout.session.completed' }, root);
    expect(sent.status).toBe(201);

    const entries = await t.prisma.auditLog.findMany({ where: { merchantId, action: { startsWith: 'sandbox.' } }, orderBy: { id: 'asc' } });
    expect(entries.map((e) => [e.action, e.actorType])).toEqual([
      ['sandbox.test_checkout_created', 'ADMIN'],
      ['sandbox.test_webhook_sent', 'ADMIN'],
    ]);
    // Another merchant's account can't be used, and roles without the sandbox can't use it.
    const other = await t.prisma.merchantAccount.findFirstOrThrow({ where: { merchantId: { not: merchantId } } });
    expect((await t.req('POST', `${base}/checkout-sessions`, { accountId: other.id, amount: 100, currency: 'SGD', reference: 'x' }, root)).status).toBe(404);
    expect((await t.req('POST', `${base}/checkout-sessions`, { accountId, amount: 100, currency: 'SGD', reference: 'x' }, support)).status).toBe(403);
  });
});

describe('payout providers', () => {
  let sim: string;
  let rzpx: string;
  const RZPX_WEBHOOK_SECRET = 'rzpx_whsec_1';
  const pendingSettlements = async () => (await t.req('GET', '/admin/settlements?mode=test&status=pending', undefined, finance)).body.data as { id: string; net: number }[];

  it('Finance sets up providers: secrets never returned, test-only adapters refuse live', async () => {
    expect((await t.req('POST', '/admin/payout-providers', { name: 'Sim live', adapter: 'simulator', mode: 'live', currencies: ['SGD'] }, finance)).status).toBe(400);
    const noSecret = await t.req('POST', '/admin/payout-providers', { name: 'RazorpayX', adapter: 'razorpayx', mode: 'test', currencies: ['INR'], credentials: { keyId: 'rzp_test_x', accountNumber: '2323230000123456' } }, finance);
    expect(noSecret.body.issues).toEqual([expect.objectContaining({ path: 'credentials.keySecret' })]);
    const liveKey = { keyId: 'rzp_live_x', keySecret: 'rzpx-secret-9876', accountNumber: '2323230000123456' };
    expect((await t.req('POST', '/admin/payout-providers', { name: 'RazorpayX', adapter: 'razorpayx', mode: 'test', currencies: ['INR'], credentials: liveKey }, finance)).status).toBe(422);
    expect((await t.req('POST', '/admin/payout-providers', { name: 'RazorpayX', adapter: 'razorpayx', mode: 'test', currencies: ['SGD'], credentials: liveKey }, finance)).status).toBe(400);

    const created = await t.req(
      'POST',
      '/admin/payout-providers',
      { name: 'RazorpayX', adapter: 'razorpayx', mode: 'test', currencies: ['INR'], credentials: { ...liveKey, keyId: 'rzp_test_x' }, webhookSecret: RZPX_WEBHOOK_SECRET },
      finance,
    );
    expect(created.status).toBe(201);
    rzpx = created.body.id;
    expect(created.body).toMatchObject({ id: expect.stringMatching(/^pop_/), credentialHint: 'rzp_test_x · 2323230000123456', hasWebhookSecret: true, webhookUrl: expect.stringMatching(new RegExp(`/webhooks/payouts/${rzpx}$`)) });
    expect(JSON.stringify(created.body)).not.toContain('rzpx-secret');
    expect((await t.prisma.payoutProvider.findUniqueOrThrow({ where: { id: rzpx } })).credentialsSealed).not.toContain('rzpx-secret');

    sim = (await t.req('POST', '/admin/payout-providers', { name: 'Test payouts', adapter: 'simulator', mode: 'test', currencies: ['SGD'] }, finance)).body.id;
    expect((await t.req('PUT', '/admin/payout-providers/defaults', { mode: 'test', currency: 'SGD', providerId: rzpx }, finance)).status).toBe(409);
    const list = await t.req('PUT', '/admin/payout-providers/defaults', { mode: 'test', currency: 'SGD', providerId: sim }, finance);
    expect(list.body.defaults).toEqual([{ mode: 'test', currency: 'SGD', provider: { id: sim, name: 'Test payouts' } }]);
    expect((await t.req('GET', '/admin/payout-providers', undefined, support)).status).toBe(403);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'PayoutProvider' } })).toBe(3);
  });

  it('sends a settlement through a provider; the background check pays it and the merchant hears', async () => {
    const [s] = await pendingSettlements();
    const sent = await t.req('POST', `/admin/settlements/${s!.id}/send`, { providerId: sim }, finance);
    expect(sent.body).toMatchObject({ status: 'processing', payout: { provider: { id: sim, name: 'Test payouts' }, reference: expect.stringMatching(/^simpo_ok_/) } });
    expect((await t.req('POST', `/admin/settlements/${s!.id}/send`, { providerId: sim }, finance)).status).toBe(409);
    expect((await t.req('POST', `/admin/settlements/${s!.id}/mark-paid`, { reference: 'by-hand', paidOn: t.clock.now().toISOString().slice(0, 10) }, finance)).status).toBe(409);
    expect((await t.req('POST', `/admin/settlements/${s!.id}/send`, { providerId: sim }, support)).status).toBe(403);

    // Checked again only after the interval.
    await t.app.get(SettlementPayouts).checkProcessing();
    expect((await t.req('GET', `/admin/settlements/${s!.id}`, undefined, finance)).body.status).toBe('processing');
    t.clock.advance(6 * 60);
    await t.app.get(SettlementPayouts).checkProcessing();
    const paid = (await t.req('GET', `/admin/settlements/${s!.id}`, undefined, finance)).body;
    expect(paid).toMatchObject({ status: 'paid', paidReference: expect.stringMatching(/^SIMPO_OK_/) });
    expect((await events('settlement.paid')).some((e) => (e.payload as { data: { id: string } }).data.id === s!.id)).toBe(true);
    await t.settlements.sendPaidEmails();
    expect(t.email.sent.filter((m) => m.template === 'settlement-paid' && m.text.includes(paid.paidReference))).toHaveLength(1);
  });

  it('a bounced transfer fails the settlement; Finance can still pay it by hand', async () => {
    const [s] = await pendingSettlements();
    // This payout goes to an account the test provider bounces.
    const bank = { id: 'acct_1', holderName: 'Lumen Goods Pte Ltd', bankName: 'DBS Bank', currency: 'SGD', accountNumber: '012-340000-0000', swift: 'DBSSSGSG', primary: true };
    await t.prisma.settlement.update({ where: { id: s!.id }, data: { bankSealed: t.app.get(SecretBox).seal(JSON.stringify(bank), bankContext(s!.id)) } });

    await t.req('POST', `/admin/settlements/${s!.id}/send`, { providerId: sim }, finance);
    t.clock.advance(6 * 60);
    await t.app.get(SettlementPayouts).checkProcessing();
    const failed = (await t.req('GET', `/admin/settlements/${s!.id}`, undefined, finance)).body;
    expect(failed).toMatchObject({ status: 'failed', failureReason: 'Test payouts: Account closed (test payout)' });
    const paid = await t.req('POST', `/admin/settlements/${s!.id}/mark-paid`, { reference: 'DBS-RETRY-1', paidOn: t.clock.now().toISOString().slice(0, 10) }, finance);
    expect(paid.body).toMatchObject({ status: 'paid', paidReference: 'DBS-RETRY-1' });
  });

  it('provider webhooks need a valid signature; deactivating a provider clears its defaults', async () => {
    const body = JSON.stringify({ event: 'payout.processed', payload: { payout: { entity: { id: 'pout_unknown', status: 'processed', utr: 'UTR1' } } } });
    const sign = (secret: string) => createHmac('sha256', secret).update(body).digest('hex');
    expect((await t.req('POST', `/webhooks/payouts/${rzpx}`, JSON.parse(body), undefined, { 'x-razorpay-signature': sign('wrong') })).status).toBe(400);
    expect((await t.req('POST', `/webhooks/payouts/${sim}`, JSON.parse(body), undefined, { 'x-razorpay-signature': sign(RZPX_WEBHOOK_SECRET) })).status).toBe(400);
    const ok = await t.req('POST', `/webhooks/payouts/${rzpx}`, JSON.parse(body), undefined, { 'x-razorpay-signature': sign(RZPX_WEBHOOK_SECRET) });
    expect(ok.body).toEqual({ received: true, result: 'unknown_payout' });

    const off = await t.req('PATCH', `/admin/payout-providers/${sim}`, { active: false }, finance);
    expect(off.body).toMatchObject({ active: false });
    expect((await t.req('GET', '/admin/payout-providers', undefined, finance)).body.defaults).toEqual([]);
  });
});

describe('dashboard, live activity, analytics, reports', () => {
  it('dashboard and analytics report SGD figures', async () => {
    const d = (await t.req('GET', '/admin/insights/dashboard?mode=test', undefined, support)).body;
    expect(d).toMatchObject({ mode: 'test', currency: 'SGD', currencies: expect.arrayContaining(['SGD']) });
    expect(d.volume7d).toHaveLength(7);
    expect(d.vendorHealth.map((v: { name: string }) => v.name)).toContain('Test Processor');
    expect(d.byCountry[0]).toMatchObject({ country: 'SG', currency: 'SGD', sharePct: 100 });
    expect(d.topMerchants[0]).toMatchObject({ id: merchantId, currency: 'SGD' });

    const a = (await t.req('GET', '/admin/insights/analytics?mode=test&month=2026-12', undefined, support)).body;
    expect(a).toMatchObject({ month: '2026-12', currency: 'SGD' });
    expect(a.transactions.value).toBeGreaterThan(0);
    expect(a.byMethod.map((m: { method: string }) => m.method)).toEqual(expect.arrayContaining(['cards', 'egiro']));
  });

  it('live feed lists payments, refunds and mandates newest first, with filters and paging', async () => {
    const feed = (await t.req('GET', '/admin/insights/live?mode=test&limit=5', undefined, support)).body;
    expect(feed.events).toHaveLength(5);
    expect(feed.nextBefore).toBe(feed.events[4].at);
    const older = (await t.req('GET', `/admin/insights/live?mode=test&limit=5&before=${encodeURIComponent(feed.nextBefore)}`, undefined, support)).body;
    expect(older.events[0].at <= feed.events[4].at).toBe(true);
    const recurring = (await t.req('GET', '/admin/insights/live?mode=test&filter=recurring', undefined, support)).body;
    expect(new Set(recurring.events.map((e: { kind: string }) => e.kind))).toEqual(new Set(['payment', 'mandate']));
    const revenue = (await t.req('GET', '/admin/insights/revenue?mode=test&granularity=daily', undefined, support)).body;
    expect(revenue.series.points).toHaveLength(14);
    expect(revenue.vendorCosts.some((c: { method: string; fees: number }) => c.method === 'egiro' && c.fees === 170)).toBe(true);
  });

  it('CSV reports neutralise spreadsheet formulas and are audited', async () => {
    await api('POST', '/v1/payments', { amount: 100, currency: 'SGD', country: 'SG', method: 'cards', reference: '=HYPERLINK("http://evil")' }, 'formula-1');
    const res = await t.req('GET', '/admin/reports/payments?from=2026-12-01&to=2026-12-31&mode=test', undefined, support);
    expect(res.status).toBe(200);
    expect(res.raw.headers['content-type']).toContain('text/csv');
    expect(res.raw.headers['content-disposition']).toContain('payvo-payments-test-2026-12-01-to-2026-12-31.csv');
    const csv = res.raw.body;
    expect(csv.split('\r\n')[0]).toMatch(/^payment_id,created_at,merchant,status/);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(await t.prisma.auditLog.count({ where: { action: 'report.exported' } })).toBe(1);
    expect((await t.req('GET', '/admin/reports/payments?from=2026-12-31&to=2026-12-01', undefined, support)).status).toBe(400);
  });
});

describe('customer data rights and retention (docs/SECURITY.md, S5)', () => {
  const ERIN = 'Erin@Example.com';
  let owner: string;
  let otherKey: string;
  let paymentId: string;
  let mandateId: string;

  beforeAll(async () => {
    owner = await login(t, 'merchant', 'owner@lumen.sg');
    const other = await t.createActiveMerchant('owner@other.sg', 'Other Shop Pte Ltd');
    await t.prisma.merchant.update({ where: { id: other.id }, data: { status: 'APPROVED' } });
    otherKey = (await t.req('POST', `/admin/merchants/${other.id}/api-keys`, { label: 'Server', mode: 'test' }, root)).body.secret;
    paymentId = await paidPayment(4200, { customerEmail: ERIN });
    mandateId = (await api('POST', '/v1/mandates', { method: 'egiro', currency: 'SGD', maxAmount: 9_000, frequency: 'monthly', reference: 'erin-sub', customerEmail: 'erin@example.com', customerName: 'Erin Tan' }, 'mandate-erin')).body.id;
    // The same customer at another merchant.
    const s = await t.req('POST', '/v1/checkout/sessions', { amount: 100, currency: 'SGD', country: 'SG', reference: 'o-1', successUrl: 'https://o.example/ok', cancelUrl: 'https://o.example/no', customerEmail: 'erin@example.com' }, undefined, { authorization: `Bearer ${otherKey}`, 'idempotency-key': 'other-1' });
    expect(s.status).toBe(201);
  });

  const lookup = (who: string, realm: 'admin' | 'merchant') => t.req('POST', `/${realm}/privacy/customers/lookup`, { email: 'erin@EXAMPLE.com ' }, who);
  const erase = (who: string, realm: 'admin' | 'merchant') => t.req('POST', `/${realm}/privacy/customers/erase`, { email: 'erin@example.com' }, who);

  it('finds a customer across merchants for staff, and only its own customers for a merchant', async () => {
    const staff = await lookup(root, 'admin');
    expect(staff.status).toBe(200);
    expect(staff.body).toMatchObject({ email: 'erin@example.com', payments: 1, checkoutSessions: 2, mandates: 1, openMandates: 1 });
    expect(staff.body.recentPayments).toEqual([expect.objectContaining({ id: paymentId, merchant: 'Lumen Goods Pte Ltd', amount: 4200, currency: 'SGD' })]);

    const own = await lookup(owner, 'merchant');
    expect(own.body).toMatchObject({ payments: 1, checkoutSessions: 1, mandates: 1 });
    expect(own.body.recentPayments[0].merchant).toBeNull();

    expect((await lookup(support, 'admin')).status).toBe(403);
    const audit = await t.prisma.auditLog.findFirst({ where: { action: 'privacy.customer_lookup' } });
    expect(audit?.entityId).toMatch(/^cust_[0-9a-f]{16}$/);
    expect(JSON.stringify([audit?.entityId, audit?.before, audit?.after])).not.toMatch(/erin/i);
  });

  it('refuses to erase while a mandate is open, then removes the email and name everywhere', async () => {
    expect((await erase(owner, 'merchant')).body.code).toBe('OPEN_MANDATES');
    await api('POST', `/v1/mandates/${mandateId}/cancel`, {}, 'cancel-erin');

    const res = await erase(owner, 'merchant');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ payments: 1, checkoutSessions: 1, mandates: 1, webhookEvents: expect.any(Number) });
    expect(res.body.webhookEvents).toBeGreaterThan(0);

    // The records stay, without the customer.
    expect(await payment(paymentId)).toMatchObject({ id: paymentId, amount: 4200, customerEmail: null });
    const m = await t.prisma.mandate.findUniqueOrThrow({ where: { id: mandateId } });
    expect(m).toMatchObject({ customerEmail: null, customerName: null, customerEmailHash: null });
    const [{ n }] = await t.prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM "OutboxEvent" WHERE "payload"->'data'->>'id' IN (${paymentId}, ${mandateId}) AND ("payload"->'data'->>'customerEmail' IS NOT NULL OR "payload"->'data'->>'customerName' IS NOT NULL)`;
    expect(Number(n)).toBe(0);

    // Gone for this merchant; the other merchant's own record is theirs to erase.
    expect((await lookup(owner, 'merchant')).body).toMatchObject({ payments: 0, checkoutSessions: 0, mandates: 0 });
    expect((await lookup(root, 'admin')).body).toMatchObject({ payments: 0, checkoutSessions: 1 });
    const audit = await t.prisma.auditLog.findFirst({ where: { action: 'privacy.customer_erased' } });
    expect(audit).toMatchObject({ merchantId, after: res.body });
  });

  it('applies the retention periods: old customer details removed, old webhook events deleted', async () => {
    const privacy = t.app.get(PrivacyService);
    expect((await t.req('GET', '/admin/privacy/retention', undefined, root)).body).toEqual({ customerDataDays: 2555, webhookEventDays: 90 });
    expect(await privacy.applyRetention()).toEqual({ payments: 0, checkoutSessions: 0, mandates: 0, webhookEvents: 0 });

    const withEmail = () => t.prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM "Payment" WHERE "customerEmail" IS NOT NULL`.then((r) => Number(r[0]!.n));
    expect(await withEmail()).toBeGreaterThan(0);
    t.clock.advance(91 * DAY);
    const events = await privacy.applyRetention();
    expect(events.webhookEvents).toBeGreaterThan(0);
    expect(events.payments).toBe(0);
    expect(await t.prisma.outboxEvent.count()).toBe(0);

    t.clock.advance(2555 * DAY);
    const old = await privacy.applyRetention();
    expect(old.payments).toBeGreaterThan(0);
    expect(await withEmail()).toBe(0);
    expect(await privacy.applyRetention()).toEqual({ payments: 0, checkoutSessions: 0, mandates: 0, webhookEvents: 0 });
  });
});

describe('admin settings: maintenance mode and notifications', () => {
  const setMaintenance = (body: object, who = root) => t.req('PUT', '/admin/settings/maintenance', body, who);

  it('pauses new payments, checkouts and refunds while on; staff see the status', async () => {
    const paid = await paidPayment(3_000);
    expect((await setMaintenance({ enabled: true, message: 'Back at 02:00 SGT' }, finance)).status).toBe(403);
    const on = await setMaintenance({ enabled: true, message: 'Back at 02:00 SGT' });
    expect(on.body).toMatchObject({ enabled: true, message: 'Back at 02:00 SGT', since: expect.any(String) });
    expect((await t.req('GET', '/admin/settings/status', undefined, support)).body.enabled).toBe(true);

    const refused = await api('POST', '/v1/checkout/sessions', { amount: 100, currency: 'SGD', country: 'SG', reference: 'm-1', successUrl: 'https://s.example/ok', cancelUrl: 'https://s.example/no' }, 'maint-1');
    expect(refused).toMatchObject({ status: 503, body: { code: 'MAINTENANCE', message: 'Back at 02:00 SGT' } });
    expect((await api('POST', '/v1/refunds', { paymentId: paid, amount: 100, reason: 'requested_by_customer' }, 'maint-r')).status).toBe(503);
    // Reading still works.
    expect((await api('GET', `/v1/payments/${paid}`)).status).toBe(200);

    const alert = await t.prisma.auditLog.findFirst({ where: { action: 'security.maintenance_enabled' } });
    expect(alert).not.toBeNull();
    expect(await t.prisma.auditLog.count({ where: { action: 'settings.maintenance_on' } })).toBe(1);

    const off = await setMaintenance({ enabled: false, message: null });
    expect(off.body).toEqual({ enabled: false, message: null, since: null });
    expect(await t.prisma.auditLog.count({ where: { action: 'settings.maintenance_off' } })).toBe(1);
    expect((await api('POST', '/v1/checkout/sessions', { amount: 100, currency: 'SGD', country: 'SG', reference: 'm-2', successUrl: 'https://s.example/ok', cancelUrl: 'https://s.example/no' }, 'maint-2')).status).toBe(201);
  });

  it('emails high-value live payments per currency, once, and never replays history', async () => {
    const notifier = t.app.get(OpsNotifier);
    const save = (body: object) => t.req('PUT', '/admin/settings/notifications', body, root);
    expect((await save({ recipients: ['ops@payvo.io', 'not-an-email'], highValue: { enabled: true, thresholds: {} }, vendorDowntime: { enabled: true } })).status).toBe(400);
    const saved = await save({ recipients: ['ops@payvo.io'], highValue: { enabled: true, thresholds: { SGD: 100_000 } }, vendorDowntime: { enabled: true } });
    expect(saved.status).toBe(200);
    expect((await t.req('GET', '/admin/settings', undefined, root)).body.notifications).toMatchObject({ recipients: ['ops@payvo.io'], highValue: { thresholds: { SGD: 100_000 } } });

    await notifier.scanHighValue(); // first run: starts from now
    const live = async (amount: number) => {
      const id = await paidPayment(amount);
      await t.prisma.$executeRaw`UPDATE "Payment" SET "mode" = 'live' WHERE "id" = ${id}`;
      return id;
    };
    t.clock.advance(1);
    const small = await live(4_000);
    const big = await live(150_000); // below the earlier 5,000 SGD review rule, so it succeeds
    const before = t.email.sent.length;
    await notifier.scanHighValue();
    const mails = t.email.sent.slice(before).filter((m) => m.template === 'ops-notification');
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ to: 'ops@payvo.io', subject: expect.stringContaining('High-value payment') });
    expect(mails[0]!.text).toContain(big);
    expect(mails[0]!.text).not.toContain(small);
    await notifier.scanHighValue();
    expect(t.email.sent.length).toBe(before + 1);
  });

  it('emails when a vendor starts failing health checks and when it recovers', async () => {
    const notifier = t.app.get(OpsNotifier);
    const cred = await t.prisma.vendorCredential.findFirstOrThrow({ where: { vendorId: simId, revokedAt: null } });
    const check = async (ok: boolean) => {
      t.clock.advance(60);
      await t.prisma.vendorHealthCheck.create({ data: { vendorId: simId, credentialId: cred.id, ok, httpStatus: ok ? 200 : 503, checkedAt: t.clock.now() } });
      const before = t.email.sent.length;
      await notifier.vendorChecked(cred.id);
      return t.email.sent.slice(before).map((m) => m.subject);
    };
    await check(true);
    expect(await check(true)).toEqual([]);
    expect(await check(false)).toEqual(['[Payvo] Test Processor is failing health checks']);
    expect(await check(false)).toEqual([]);
    expect(await check(true)).toEqual(['[Payvo] Test Processor is healthy again']);
  });
});

