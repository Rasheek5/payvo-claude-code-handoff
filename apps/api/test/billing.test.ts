import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, startApp, type TestApp } from './harness.js';

let t: TestApp;
let root: string;
let finance: string;
let support: string;

const DAY = 86_400;
const emailsTo = (to: string, template: string) => t.email.sent.filter((m) => m.to === to && m.template === template);
const invoiceIdIn = (text: string) => /\/i\/(inv_[A-Za-z0-9_-]{20})/.exec(text)![1]!;

/** An approved merchant whose onboarding chose `plan` (approval starts the subscription). */
async function approvedMerchant(email: string, legalName: string, plan: object, country = 'SG') {
  const m = await t.createActiveMerchant(email, legalName);
  await t.prisma.merchant.update({ where: { id: m.id }, data: { status: 'PENDING_REVIEW', country } });
  await t.prisma.merchantOnboarding.create({ data: { merchantId: m.id, plan, submittedAt: t.clock.now() } });
  const res = await t.req('POST', `/admin/applications/${m.id}/decision`, { decision: 'APPROVED' }, root);
  expect(res.status).toBe(200);
  return m.id;
}

const subscriptions = async () => (await t.req('GET', '/admin/subscriptions', undefined, root)).body;
const subscriptionOf = async (merchantId: string) => (await subscriptions()).data.find((s: { merchant: { id: string } }) => s.merchant.id === merchantId);
const invoicesOf = async (merchantId: string, status?: string) =>
  (await t.req('GET', `/admin/invoices?merchantId=${merchantId}${status ? `&status=${status}` : ''}`, undefined, root)).body;

beforeAll(async () => {
  t = await startApp();
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
  await t.createActiveAdmin('finance@payvo.io', 'FINANCE');
  await t.createActiveAdmin('support@payvo.io', 'SUPPORT');
  root = await login(t, 'admin', 'root@payvo.io');
  finance = await login(t, 'admin', 'finance@payvo.io');
  support = await login(t, 'admin', 'support@payvo.io');

  // A test-mode card route in SG so invoices can be paid through hosted checkout.
  const sim = (await t.req('POST', '/admin/vendors', { name: 'Test Processor', slug: 'payvo-test', adapter: 'simulator', countries: ['SG'], methods: ['cards'] }, root)).body.id;
  await t.req('POST', `/admin/vendors/${sim}/credentials`, { label: 'test', type: 'test', keyId: 'sim_key', secret: 'sim_secret_value' }, root);
  await t.req('PUT', `/admin/vendors/${sim}/fees`, { fees: [{ method: 'cards', currency: 'SGD', percent: '1.0', fixed: '0' }] }, root);
  await t.req('PATCH', `/admin/vendors/${sim}`, { status: 'ACTIVE' }, root);
  await t.req('PUT', '/admin/payment-methods', { country: 'SG', method: 'cards', enabled: true }, root);
  await t.req('POST', '/admin/routing/rules', { country: 'SG', method: 'cards', currency: 'SGD', primaryVendorId: sim }, root);
});
afterAll(() => t?.close());

describe('plans', () => {
  it('lists the standard plans with local prices; only Subscriptions editors change them', async () => {
    const res = await t.req('GET', '/admin/plans', undefined, support);
    expect(res.status).toBe(200);
    expect(res.body.map((p: { id: string }) => p.id)).toEqual(['starter', 'growth', 'business']);
    const growth = res.body[1];
    expect(growth).toMatchObject({ name: 'Growth', popular: true, custom: false, active: true, subscribers: 0 });
    expect(growth.prices.SGD).toEqual({ monthly: 39_900, annual: 399_000 });
    expect(growth.prices.VND).toEqual({ monthly: 7_490_000, annual: 74_900_000 });

    expect((await t.req('PUT', '/admin/plans/growth', { ...growth, prices: [] }, support)).status).toBe(403);
  });

  it('creates a custom plan and edits prices (audited)', async () => {
    const body = { name: 'Enterprise Acme', features: [{ text: 'Dedicated manager', included: true }], monthlyTransactionLimit: null, prices: [{ currency: 'SGD', monthly: 250_000, annual: 2_500_000 }] };
    const created = await t.req('POST', '/admin/plans', body, finance);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ custom: true, name: 'Enterprise Acme', prices: { SGD: { monthly: 250_000, annual: 2_500_000 } } });
    expect(created.body.id).toMatch(/^plan_[0-9a-f]{12}$/);

    const dup = await t.req('POST', '/admin/plans', { ...body, prices: [body.prices[0], body.prices[0]] }, finance);
    expect(dup.status).toBe(400);

    const edited = await t.req('PUT', `/admin/plans/${created.body.id}`, { ...body, prices: [{ currency: 'SGD', monthly: 260_000, annual: 2_600_000 }] }, finance);
    expect(edited.body.prices.SGD.monthly).toBe(260_000);
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'Plan', entityId: created.body.id }, orderBy: { id: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['plan.created', 'plan.updated']);
  });

  it('onboarding offers standard plans priced in the merchant country currency', async () => {
    await t.createActiveMerchant('owner@delhi.in', 'Delhi Retail');
    const cookie = await login(t, 'merchant', 'owner@delhi.in');
    await t.req('PUT', '/merchant/onboarding/steps/business', { data: { country: 'IN' } }, cookie);
    const view = (await t.req('GET', '/merchant/onboarding', undefined, cookie)).body;
    expect(view.plans.map((p: { id: string }) => p.id)).toEqual(['starter', 'growth', 'business']);
    expect(view.plans[0]).toMatchObject({ currency: 'INR', monthly: 799_900, annual: 7_999_000 });

    // A plan that is not offered (custom, or not priced here) does not complete the step.
    await t.req('PUT', '/merchant/onboarding/steps/plan', { data: { planId: 'plan_unknown', cycle: 'monthly' } }, cookie);
    const step = (await t.req('GET', '/merchant/onboarding', undefined, cookie)).body.steps.plan;
    expect(step).toEqual({ complete: false, issues: [{ path: 'planId', message: 'This plan is not available. Choose another.' }] });
  });
});

describe('approval → subscription → invoice → pay online', () => {
  let merchantId: string;
  let invoiceId: string;

  it('approval starts the chosen plan and emails the first invoice', async () => {
    merchantId = await approvedMerchant('owner@lumen.sg', 'Lumen Goods Pte Ltd', { planId: 'growth', cycle: 'monthly' });
    const sub = await subscriptionOf(merchantId);
    expect(sub).toMatchObject({
      plan: { id: 'growth', name: 'Growth' },
      cycle: 'monthly',
      currency: 'SGD',
      amount: 39_900,
      status: 'active',
      startDate: '2026-12-13T00:00:00.000Z',
      currentPeriodStart: '2026-12-13T00:00:00.000Z',
      currentPeriodEnd: '2027-01-13T00:00:00.000Z',
      nextBillingAt: '2027-01-13T00:00:00.000Z',
      openInvoices: 1,
    });

    const [invoice] = await invoicesOf(merchantId);
    expect(invoice).toMatchObject({ status: 'open', overdue: false, currency: 'SGD', amount: 39_900, description: 'Growth plan · Monthly', dueAt: '2026-12-20T09:00:00.000Z' });
    expect(invoice.number).toMatch(/^INV-2026-\d{6}$/);
    invoiceId = invoice.id;

    const [mail] = emailsTo('owner@lumen.sg', 'invoice-issued');
    expect(mail!.subject).toBe(`Payvo invoice ${invoice.number} for SGD 399.00`);
    expect(invoiceIdIn(mail!.text)).toBe(invoiceId);
  });

  it('the hosted invoice page is public, and only for real invoice ids', async () => {
    const page = await t.req('GET', `/billing/invoices/${invoiceId}`);
    expect(page.status).toBe(200);
    expect(page.body).toMatchObject({ status: 'open', billedTo: { legalName: 'Lumen Goods Pte Ltd', country: 'SG' }, amount: 39_900, currency: 'SGD', payOnline: true, bankTransfer: null });
    expect(page.body).not.toHaveProperty('merchantId');
    expect((await t.req('GET', '/billing/invoices/inv_doesnotexist000000000')).status).toBe(404);
  });

  it('"Pay now" collects it through hosted checkout under the Payvo billing account', async () => {
    const pay = await t.req('POST', `/billing/invoices/${invoiceId}/pay`);
    expect(pay.status).toBe(200);
    const sessionId = /\/c\/(cs_[A-Za-z0-9_-]+)$/.exec(pay.body.url)![1]!;
    // Reused while fresh.
    expect((await t.req('POST', `/billing/invoices/${invoiceId}/pay`)).body.url).toBe(pay.body.url);

    const checkout = (await t.req('GET', `/checkout/sessions/${sessionId}`)).body;
    expect(checkout).toMatchObject({ merchant: { name: 'Payvo' }, amount: 39_900, currency: 'SGD', successUrl: `http://localhost:3003/i/${invoiceId}` });

    const started = await t.req('POST', `/checkout/sessions/${sessionId}/payments`, { method: 'cards', attemptKey: 'att-invoice-1' });
    const paymentId = started.body.session.payment.id;
    await t.req('POST', `/checkout/sessions/${sessionId}/payments/${paymentId}/simulate`, { outcome: 'succeed' });

    const [invoice] = await invoicesOf(merchantId);
    expect(invoice).toMatchObject({ status: 'paid', paidVia: 'checkout' });
    expect((await t.req('POST', `/billing/invoices/${invoiceId}/pay`)).status).toBe(409);

    await t.billing.runOnce();
    expect(emailsTo('owner@lumen.sg', 'invoice-paid')).toHaveLength(1);
    await t.billing.runOnce();
    expect(emailsTo('owner@lumen.sg', 'invoice-paid')).toHaveLength(1);

    // The billing account is not a merchant anyone manages.
    const merchants = (await t.req('GET', '/admin/merchants', undefined, root)).body;
    expect(JSON.stringify(merchants)).not.toContain('payvo_platform');
  });

  it('the merchant sees their plan and invoices', async () => {
    const cookie = await login(t, 'merchant', 'owner@lumen.sg');
    const billing = (await t.req('GET', '/merchant/billing', undefined, cookie)).body;
    expect(billing.subscription).toMatchObject({ plan: { name: 'Growth' }, amount: 39_900, currency: 'SGD', status: 'active' });
    expect(billing.invoices).toHaveLength(1);
    expect(billing.invoices[0]).toMatchObject({ status: 'paid', url: `http://localhost:3003/i/${invoiceId}` });
  });
});

describe('renewals, reminders and Past Due', () => {
  let merchantId: string;

  it('issues the next invoice when the period starts, then reminds and flags it', async () => {
    merchantId = await approvedMerchant('owner@kopi.sg', 'Kopi Co', { planId: 'starter', cycle: 'monthly' });
    // Pay the first invoice by bank transfer.
    const [first] = await invoicesOf(merchantId);
    const paid = await t.req('POST', `/admin/invoices/${first.id}/mark-paid`, { via: 'bank_transfer', reference: 'DBS-TRF-0091', paidOn: '2026-12-13' }, finance);
    expect(paid.body).toMatchObject({ status: 'paid', paidVia: 'bank_transfer', paidReference: 'DBS-TRF-0091' });
    expect(emailsTo('owner@kopi.sg', 'invoice-paid')).toHaveLength(1);

    t.clock.advance(31 * DAY); // 2027-01-13 09:00
    await t.billing.runOnce();
    const open = await invoicesOf(merchantId, 'open');
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ periodStart: '2027-01-13T00:00:00.000Z', periodEnd: '2027-02-13T00:00:00.000Z', amount: 12_900 });
    // Running again does not bill twice.
    await t.billing.runOnce();
    expect(await invoicesOf(merchantId, 'open')).toHaveLength(1);

    t.clock.advance(10 * DAY); // 3 days overdue
    await t.billing.runOnce();
    expect(emailsTo('owner@kopi.sg', 'invoice-reminder')).toHaveLength(1);
    expect((await invoicesOf(merchantId, 'overdue'))[0]).toMatchObject({ overdue: true, remindersSent: 1 });

    t.clock.advance(4 * DAY); // 7 days overdue
    await t.billing.runOnce();
    await t.billing.runOnce();
    expect(emailsTo('owner@kopi.sg', 'invoice-reminder')).toHaveLength(2);
    expect((await subscriptionOf(merchantId)).status).toBe('active');

    t.clock.advance(7 * DAY); // 14 days overdue
    await t.billing.runOnce();
    const sub = await subscriptionOf(merchantId);
    expect(sub.status).toBe('past_due');
    expect((await subscriptions()).stats.pastDue).toBeGreaterThanOrEqual(1);
  });

  it('paying the late invoice lifts Past Due', async () => {
    const [late] = await invoicesOf(merchantId, 'overdue');
    const res = await t.req('POST', `/admin/invoices/${late.id}/mark-paid`, { via: 'other', reference: 'Cheque 000123', paidOn: '2027-02-03' }, finance);
    expect(res.status).toBe(200);
    expect((await subscriptionOf(merchantId)).status).toBe('active');
    const actions = (await t.prisma.auditLog.findMany({ where: { entityType: 'Subscription' }, select: { action: true } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['subscription.past_due', 'subscription.reactivated']));
    // Already paid.
    expect((await t.req('POST', `/admin/invoices/${late.id}/mark-paid`, { via: 'other', reference: 'again', paidOn: '2027-02-03' }, finance)).status).toBe(409);
  });
});

describe('admin subscriptions', () => {
  it('adds a subscription for an approved merchant without one, on a custom plan', async () => {
    const m = await approvedMerchant('owner@globex.sg', 'Globex SG', { planId: 'custom', cycle: 'annual', custom: {} });
    expect(await subscriptionOf(m)).toBeUndefined();
    const billable = (await t.req('GET', '/admin/subscriptions/billable-merchants', undefined, finance)).body;
    expect(billable).toContainEqual({ id: m, legalName: 'Globex SG', country: 'SG', currency: 'SGD' });

    const plan = (await t.req('GET', '/admin/plans', undefined, finance)).body.find((p: { custom: boolean }) => p.custom);
    const today = t.clock.now().toISOString().slice(0, 10);
    expect((await t.req('POST', '/admin/subscriptions', { merchantId: m, planId: plan.id, cycle: 'annual', startDate: '2020-01-01' }, finance)).status).toBe(400);
    expect((await t.req('POST', '/admin/subscriptions', { merchantId: m, planId: plan.id, cycle: 'annual', startDate: today }, support)).status).toBe(403);

    const created = await t.req('POST', '/admin/subscriptions', { merchantId: m, planId: plan.id, cycle: 'annual', startDate: today }, finance);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ plan: { custom: true }, cycle: 'annual', amount: 2_600_000, openInvoices: 1 });
    const again = await t.req('POST', '/admin/subscriptions', { merchantId: m, planId: 'growth', cycle: 'monthly', startDate: today }, finance);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('SUBSCRIPTION_EXISTS');
  });

  it('plan changes apply from the next invoice; voiding and cancelling stop billing', async () => {
    const m = await approvedMerchant('owner@north.sg', 'North Pte Ltd', { planId: 'starter', cycle: 'monthly' });
    const sub = await subscriptionOf(m);
    const changed = await t.req('PATCH', `/admin/subscriptions/${sub.id}`, { planId: 'business' }, finance);
    expect(changed.body).toMatchObject({ plan: { id: 'business' }, amount: 104_900 });
    // The invoice already issued keeps its amount.
    const [first] = await invoicesOf(m);
    expect(first.amount).toBe(12_900);
    // Start date is fixed once invoiced.
    expect((await t.req('PATCH', `/admin/subscriptions/${sub.id}`, { startDate: '2027-06-01' }, finance)).status).toBe(400);

    const voided = await t.req('POST', `/admin/invoices/${first.id}/void`, { reason: 'Billed on the wrong plan' }, finance);
    expect(voided.body).toMatchObject({ status: 'void', voidReason: 'Billed on the wrong plan' });
    expect((await t.req('GET', `/billing/invoices/${first.id}`)).body.payOnline).toBe(false);

    const canceled = await t.req('PATCH', `/admin/subscriptions/${sub.id}`, { status: 'canceled' }, finance);
    expect(canceled.body).toMatchObject({ status: 'canceled', nextBillingAt: null });
    expect((await subscriptions()).stats.churnedThisMonth).toBe(1);
    t.clock.advance(40 * DAY);
    await t.billing.runOnce();
    expect(await invoicesOf(m, 'open')).toHaveLength(0);
  });

  it('reports MRR per currency, annual plans as 1/12', async () => {
    const { stats } = await subscriptions();
    const sgd = stats.mrr.find((x: { currency: string }) => x.currency === 'SGD');
    // Growth monthly 399 + Starter monthly 129 + custom annual 26,000 / 12.
    expect(sgd.amount).toBe(39_900 + 12_900 + Math.round(2_600_000 / 12));
  });
});
