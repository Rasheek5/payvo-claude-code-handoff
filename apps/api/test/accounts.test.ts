import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OnboardingData } from '../src/onboarding/onboarding-data.js';
import { login, startApp, type TestApp } from './harness.js';

let t: TestApp;
let root: string;
let support: string;
let merchantId: string;
let mainKey: string;
let outletKey: string;
let outletId: string;

const DAY = 86_400;
const as = (key: string) => (method: 'GET' | 'POST', url: string, body?: object, idem?: string) =>
  t.req(method, url, body, undefined, { authorization: `Bearer ${key}`, ...(idem ? { 'idempotency-key': idem } : {}) });

/** A succeeded SG card payment for the key's account, through hosted checkout and the test processor. */
async function paid(key: string, amount: number, idem: string) {
  const session = await as(key)('POST', '/v1/checkout/sessions', { amount, currency: 'SGD', country: 'SG', reference: idem, successUrl: 'https://shop.example/ok', cancelUrl: 'https://shop.example/no' }, idem);
  expect(session.status).toBe(201);
  const started = await t.req('POST', `/checkout/sessions/${session.body.id}/payments`, { method: 'cards', attemptKey: `${idem}-attempt` });
  const payment = started.body.session.payment as { id: string; status: string };
  if (payment.status === 'pending') await t.req('POST', `/checkout/sessions/${session.body.id}/payments/${payment.id}/simulate`, { outcome: 'succeed' });
  return (await as(key)('GET', `/v1/payments/${payment.id}`)).body as { id: string; accountId: string; status: string };
}

beforeAll(async () => {
  t = await startApp();
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
  await t.createActiveAdmin('support@payvo.io', 'SUPPORT');
  root = await login(t, 'admin', 'root@payvo.io');
  support = await login(t, 'admin', 'support@payvo.io');

  merchantId = (await t.createActiveMerchant('owner@lumen.sg', 'Lumen Goods Pte Ltd')).id;
  await t.prisma.merchant.update({ where: { id: merchantId }, data: { status: 'APPROVED' } });
  const bank = {
    accounts: [
      { id: 'bank_main', holderName: 'Lumen Goods Pte Ltd', bankName: 'DBS Bank', currency: 'SGD', accountNumber: '012-345678-9', swift: 'DBSSSGSG', primary: true },
      { id: 'bank_outlet', holderName: 'Lumen Outlet', bankName: 'OCBC Bank', currency: 'SGD', accountNumber: '555-000111-2', swift: 'OCBCSGSG', primary: false },
    ],
  };
  await t.prisma.merchantOnboarding.create({ data: { merchantId, ...t.app.get(OnboardingData).dataFor(merchantId, 'bank', bank) } });

  const sim = (await t.req('POST', '/admin/vendors', { name: 'Test Processor', slug: 'payvo-test', adapter: 'simulator', countries: ['SG'], methods: ['cards'] }, root)).body.id;
  await t.req('POST', `/admin/vendors/${sim}/credentials`, { label: 'test', type: 'test', keyId: 'sim_key', secret: 'sim_secret_value' }, root);
  await t.req('PUT', `/admin/vendors/${sim}/fees`, { fees: [{ method: 'cards', currency: 'SGD', percent: '1.0', fixed: '0' }] }, root);
  await t.req('PATCH', `/admin/vendors/${sim}`, { status: 'ACTIVE' }, root);
  await t.req('PUT', '/admin/payment-methods', { country: 'SG', method: 'cards', enabled: true }, root);
  await t.req('POST', '/admin/routing/rules', { country: 'SG', method: 'cards', currency: 'SGD', primaryVendorId: sim }, root);
});
afterAll(() => t?.close());

describe('merchant accounts', () => {
  it('every merchant starts with one default account', async () => {
    const list = (await t.req('GET', `/admin/merchants/${merchantId}/accounts`, undefined, root)).body;
    expect(list.bankAccounts.map((b: { id: string; primary: boolean }) => [b.id, b.primary])).toEqual([['bank_main', true], ['bank_outlet', false]]);
    expect(list.data).toEqual([
      expect.objectContaining({ id: expect.stringMatching(/^acc_/), name: 'Default', isDefault: true, bank: null, keys: { active: 0 }, payments: { live: 0, test: 0 } }),
    ]);
    const invited = await t.req('POST', '/admin/merchants/invites', { email: 'new@shop.sg', legalName: 'New Shop', country: 'SG' }, root);
    expect((await t.req('GET', `/admin/merchants/${invited.body.merchantId}/accounts`, undefined, root)).body.data).toHaveLength(1);
  });

  it('creates and edits accounts, linking one of the onboarding bank accounts (audited)', async () => {
    const res = await t.req('POST', `/admin/merchants/${merchantId}/accounts`, { name: 'Orchard Outlet', bankAccountId: 'bank_outlet' }, root);
    expect(res.status).toBe(201);
    outletId = res.body.id;
    expect(res.body).toMatchObject({ name: 'Orchard Outlet', isDefault: false, bank: { id: 'bank_outlet', bankName: 'OCBC Bank', currency: 'SGD', last4: '1112' } });

    const dup = await t.req('POST', `/admin/merchants/${merchantId}/accounts`, { name: 'Orchard Outlet' }, root);
    expect(dup.body).toMatchObject({ code: 'NAME_TAKEN', issues: [{ path: 'name' }] });
    const badBank = await t.req('POST', `/admin/merchants/${merchantId}/accounts`, { name: 'Other', bankAccountId: 'bank_nope' }, root);
    expect(badBank.body.issues[0].path).toBe('bankAccountId');
    expect((await t.req('POST', `/admin/merchants/${merchantId}/accounts`, { name: 'Nope' }, support)).status).toBe(403);

    const renamed = await t.req('PATCH', `/admin/merchants/${merchantId}/accounts/${outletId}`, { name: 'Orchard Road Outlet' }, root);
    expect(renamed.body).toMatchObject({ name: 'Orchard Road Outlet', bank: { id: 'bank_outlet' } });
    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'merchant.account_updated', entityId: outletId } });
    expect(audit).toMatchObject({ before: { name: 'Orchard Outlet' }, after: { name: 'Orchard Road Outlet' } });
  });

  it('issues keys per account (default when none is given)', async () => {
    const main = await t.req('POST', `/admin/merchants/${merchantId}/api-keys`, { label: 'Main', mode: 'test' }, root);
    expect(main.body.key.account).toMatchObject({ name: 'Default' });
    mainKey = main.body.secret;
    const outlet = await t.req('POST', `/admin/merchants/${merchantId}/api-keys`, { label: 'Outlet', mode: 'test', accountId: outletId }, root);
    expect(outlet.body.key.account).toEqual({ id: outletId, name: 'Orchard Road Outlet' });
    outletKey = outlet.body.secret;

    const other = await t.req('POST', '/admin/merchants/invites', { email: 'other@shop.sg', legalName: 'Other Shop', country: 'SG' }, root);
    const [foreign] = (await t.req('GET', `/admin/merchants/${other.body.merchantId}/accounts`, undefined, root)).body.data;
    const wrong = await t.req('POST', `/admin/merchants/${merchantId}/api-keys`, { label: 'x', mode: 'test', accountId: foreign.id }, root);
    expect(wrong.body.issues[0].path).toBe('accountId');
  });

  it('keeps payments, idempotency keys and refunds separate per account', async () => {
    const a = await paid(mainKey, 10_000, 'order-1');
    const b = await paid(outletKey, 25_000, 'order-1'); // the same Idempotency-Key on another account
    expect([a.status, b.status]).toEqual(['succeeded', 'succeeded']);
    expect(a.accountId).not.toBe(b.accountId);
    expect(b.accountId).toBe(outletId);

    expect((await as(mainKey)('GET', `/v1/payments/${b.id}`)).status).toBe(404);
    expect((await as(mainKey)('GET', '/v1/payments')).body.data.map((p: { id: string }) => p.id)).toEqual([a.id]);
    expect((await as(mainKey)('POST', '/v1/refunds', { paymentId: b.id }, 'r-1')).status).toBe(404);

    const outletOnly = await t.req('GET', `/admin/payments?merchantId=${merchantId}&accountId=${outletId}`, undefined, root);
    expect(outletOnly.body.data).toEqual([expect.objectContaining({ id: b.id, account: { id: outletId, name: 'Orchard Road Outlet' } })]);
  });

  it('shows volume and account counts on the merchants list', async () => {
    const m = (await t.req('GET', '/admin/merchants', undefined, root)).body.find((x: { id: string }) => x.id === merchantId);
    expect(m).toMatchObject({ accountCount: 2, volume: { live: [], test: [{ currency: 'SGD', amount: 35_000 }] } });
    const accounts = (await t.req('GET', `/admin/merchants/${merchantId}/accounts`, undefined, root)).body.data;
    expect(accounts.find((x: { id: string }) => x.id === outletId)).toMatchObject({ keys: { active: 1 }, payments: { live: 0, test: 1 }, volume: { test: [{ currency: 'SGD', amount: 25_000 }] } });
  });

  it('pays each account out separately, to its linked bank account', async () => {
    t.clock.advance(2 * DAY);
    expect(await t.settlements.createDue()).toBe(2);
    const list = (await t.req('GET', '/admin/settlements?mode=test', undefined, root)).body.data as { account: { id: string }; gross: number; bank: { bankName: string } }[];
    const outlet = list.find((s) => s.account.id === outletId)!;
    const main = list.find((s) => s.account.id !== outletId)!;
    expect(outlet).toMatchObject({ gross: 25_000, bank: { bankName: 'OCBC Bank' } });
    expect(main).toMatchObject({ gross: 10_000, bank: { bankName: 'DBS Bank' } }); // default: primary SGD account
  });
});
