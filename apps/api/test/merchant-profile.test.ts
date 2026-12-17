import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OnboardingData } from '../src/onboarding/onboarding-data.js';
import { login, startApp, type TestApp } from './harness.js';

/** Merchant panel → Business Profile: contact edits apply at once; verified details need Payvo. */

let t: TestApp;
let root: string;
let owner: string;
let viewer: string;
let other: string;
let merchantId: string;

const business = {
  legalName: 'Lumen Goods Pte Ltd', registrationNumber: '201912345K', entityType: 'Private Limited (Pte Ltd)', incorporatedOn: '2019-04-02',
  industry: 'E-commerce / Retail', description: 'Homeware sold online across Singapore.', street: '1 Raffles Place', city: 'Singapore', postalCode: '048616',
  country: 'SG', businessEmail: 'hello@lumen.sg', phonePrefix: '+65', phone: '6123 4567', website: 'https://lumen.sg',
};
const director = { id: 'dir_000001', firstName: 'Mei', lastName: 'Tan', dob: '1985-03-01', nationality: 'Singaporean', idType: 'NRIC (Singapore)', idNumber: 'S1234567D', email: 'mei@lumen.sg', role: 'Director', address: '1 Raffles Place', primary: true };
const account = { id: 'bank_000001', holderName: 'Lumen Goods Pte Ltd', bankName: 'DBS Bank', currency: 'SGD', accountNumber: '012-345678-9', swift: 'DBSSSGSG', primary: true };
const profile = async (token = owner) => (await t.req('GET', '/merchant/profile', undefined, token)).body;
const queue = async (status = 'pending') => (await t.req('GET', `/admin/profile-changes?status=${status}`, undefined, root)).body;

beforeAll(async () => {
  t = await startApp();
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
  root = await login(t, 'admin', 'root@payvo.io');
  const data = t.app.get(OnboardingData);
  for (const email of ['owner@lumen.sg', 'owner@other.sg']) {
    const m = await t.createActiveMerchant(email, email === 'owner@lumen.sg' ? 'Lumen Goods Pte Ltd' : 'Other Pte Ltd');
    await t.prisma.merchant.update({ where: { id: m.id }, data: { status: 'APPROVED' } });
    await t.prisma.merchantOnboarding.create({
      data: { merchantId: m.id, business, ...data.dataFor(m.id, 'directors', { directors: [director] }), ...data.dataFor(m.id, 'bank', { accounts: [account] }) },
    });
    if (email === 'owner@lumen.sg') merchantId = m.id;
  }
  const viewerRole = await t.prisma.merchantRole.findFirstOrThrow({ where: { merchantId, name: 'Viewer' } });
  const { passwordHash } = await t.prisma.merchantUser.findFirstOrThrow({ where: { email: 'owner@lumen.sg' } });
  await t.prisma.merchantUser.create({ data: { merchantId, email: 'viewer@lumen.sg', roleId: viewerRole.id, status: 'ACTIVE', emailVerifiedAt: t.clock.now(), passwordHash } });
  owner = await login(t, 'merchant', 'owner@lumen.sg');
  viewer = await login(t, 'merchant', 'viewer@lumen.sg');
  other = await login(t, 'merchant', 'owner@other.sg');
});
afterAll(() => t?.close());

describe('business profile', () => {
  it('shows the onboarding details; view-only members see ID and account numbers masked', async () => {
    expect(await profile()).toMatchObject({ merchant: { legalName: 'Lumen Goods Pte Ltd', country: 'SG' }, business: { website: 'https://lumen.sg' }, directors: [{ idNumber: 'S1234567D' }], accounts: [{ accountNumber: '012-345678-9' }], masked: false });
    expect(await profile(viewer)).toMatchObject({ directors: [{ idNumber: '•••• 567D' }], accounts: [{ accountNumber: '•••• 78-9' }], masked: true });
    expect((await t.req('PUT', '/merchant/profile/contact', { businessEmail: 'x@lumen.sg', phonePrefix: '+65', phone: '6123 4567' }, viewer)).status).toBe(403);
  });

  it('contact details apply at once (audited); verified fields sent with them are ignored', async () => {
    const res = await t.req('PUT', '/merchant/profile/contact', { businessEmail: 'team@lumen.sg', phonePrefix: '+65', phone: '6999 0000', supportEmail: 'help@lumen.sg', legalName: 'Sneaky Ltd' }, owner);
    expect(res.status).toBe(204);
    expect((await profile()).business).toMatchObject({ businessEmail: 'team@lumen.sg', supportEmail: 'help@lumen.sg', legalName: 'Lumen Goods Pte Ltd' });
    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'merchant.profile.updated' } });
    expect(audit).toMatchObject({ merchantId, before: { businessEmail: 'hello@lumen.sg' }, after: { businessEmail: 'team@lumen.sg' } });
  });

  it('a business change waits for Payvo; approving applies it everywhere', async () => {
    const { country: _c, businessEmail: _e, phonePrefix: _p, phone: _ph, ...reviewed } = business;
    const sent = await t.req('POST', '/merchant/profile/changes', { section: 'business', data: { ...reviewed, legalName: 'Lumen Home Pte Ltd', street: '8 Marina View' } }, owner);
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ section: 'business', status: 'pending', submittedBy: 'Wei Lim' });
    expect((await t.req('POST', '/merchant/profile/changes', { section: 'business', data: reviewed }, owner)).status).toBe(409);
    expect((await profile()).merchant.legalName).toBe('Lumen Goods Pte Ltd');

    const listed = await queue();
    expect(listed.stats.pending).toBe(1);
    expect(listed.data[0]).toMatchObject({ merchantName: 'Lumen Goods Pte Ltd', before: { legalName: 'Lumen Goods Pte Ltd', street: '1 Raffles Place' }, after: { legalName: 'Lumen Home Pte Ltd', street: '8 Marina View' } });

    expect((await t.req('POST', `/admin/profile-changes/${sent.body.id}/decision`, { decision: 'approve' }, root)).status).toBe(204);
    expect((await t.req('POST', `/admin/profile-changes/${sent.body.id}/decision`, { decision: 'reject', note: 'late' }, root)).status).toBe(409);
    const now = await profile();
    expect(now).toMatchObject({ merchant: { legalName: 'Lumen Home Pte Ltd' }, business: { street: '8 Marina View', businessEmail: 'team@lumen.sg' } });
    expect(now.changes[0]).toMatchObject({ status: 'approved', reviewedBy: 'Payvo support' });
    expect(t.email.lastTo('owner@lumen.sg')).toMatchObject({ template: 'profile-change-decided', subject: 'Your business details change is approved' });
  });

  it('a bank change Payvo turns down needs a reason the merchant sees; pending ones can be withdrawn', async () => {
    const newAccount = { ...account, id: 'bank_000002', accountNumber: '099-111111-1' };
    const sent = (await t.req('POST', '/merchant/profile/changes', { section: 'bank', data: { accounts: [newAccount] } }, owner)).body;
    expect((await queue()).data[0]).toMatchObject({ section: 'bank', before: [{ accountNumber: '012-345678-9' }], after: [{ accountNumber: '099-111111-1' }] });
    // The proposed account number is stored encrypted.
    expect((await t.prisma.profileChange.findUniqueOrThrow({ where: { id: sent.id } })).dataSealed).not.toContain('099-111111-1');

    expect((await t.req('POST', `/admin/profile-changes/${sent.id}/decision`, { decision: 'reject' }, root)).status).toBe(400);
    await t.req('POST', `/admin/profile-changes/${sent.id}/decision`, { decision: 'reject', note: 'Upload a bank statement in the new name.' }, root);
    expect((await profile()).changes[0]).toMatchObject({ section: 'bank', status: 'rejected', note: 'Upload a bank statement in the new name.' });
    const mail = t.email.lastTo('owner@lumen.sg')!;
    expect(mail.subject).toBe('Your settlement accounts change was not approved');
    expect(mail.text).toContain('Upload a bank statement in the new name.');
    expect((await profile()).accounts[0].accountNumber).toBe('012-345678-9');

    const again = (await t.req('POST', '/merchant/profile/changes', { section: 'bank', data: { accounts: [newAccount] } }, owner)).body;
    expect((await t.req('DELETE', `/merchant/profile/changes/${again.id}`, undefined, other)).status).toBe(404);
    expect((await t.req('DELETE', `/merchant/profile/changes/${again.id}`, undefined, owner)).status).toBe(204);
    expect((await queue()).stats.pending).toBe(0);
  });

  it('the logo applies at once, must really be a PNG or JPG, and is public for checkout', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
    const upload = (bytes: Buffer, type: string, token = owner) => t.req('POST', '/merchant/profile/logo', bytes, token, { 'content-type': type });
    expect((await upload(png, 'image/png', viewer)).status).toBe(403);
    expect((await upload(Buffer.from('<svg onload=alert(1)>'), 'image/png')).status).toBe(400);
    expect((await upload(Buffer.concat([png, Buffer.alloc(200 * 1024)]), 'image/png')).status).toBe(400);
    expect((await t.req('POST', '/merchant/profile/logo', '<svg/>', owner, { 'content-type': 'image/svg+xml' })).status).toBe(415);

    const res = await upload(png, 'image/png');
    expect(res.status).toBe(201);
    expect(res.body.logoUrl).toMatch(new RegExp(`^/api/public/merchants/${merchantId}/logo\\?v=\\d+$`));
    expect((await profile()).merchant.logoUrl).toBe(res.body.logoUrl);

    const pub = await t.req('GET', `/public/merchants/${merchantId}/logo`);
    expect(pub.status).toBe(200);
    expect(pub.raw.headers).toMatchObject({ 'content-type': 'image/png', 'x-content-type-options': 'nosniff' });
    expect(pub.raw.rawPayload.equals(png)).toBe(true);

    expect((await t.req('DELETE', '/merchant/profile/logo', undefined, owner)).status).toBe(204);
    expect((await t.req('GET', `/public/merchants/${merchantId}/logo`)).status).toBe(404);
    expect(await t.prisma.auditLog.count({ where: { merchantId, action: { startsWith: 'merchant.profile.logo_' } } })).toBe(2);
  });
});
