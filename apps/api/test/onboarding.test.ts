import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { KYC_DOCUMENTS } from '@payvo/schemas';
import { login, startApp, type TestApp } from './harness.js';

let t: TestApp;
let root: string;
let support: string;
let merchant: string;
let other: string;
let merchantId: string;

const PDF = Buffer.from('%PDF-1.7\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake-png-data')]);

const business = {
  legalName: 'Acme Trading Pte Ltd',
  registrationNumber: '202300012Z',
  entityType: 'Private Limited (Pte Ltd)',
  incorporatedOn: '2020-01-15',
  industry: 'E-commerce / Retail',
  description: 'We sell consumer electronics online across Singapore.',
  street: '1 Raffles Place',
  city: 'Singapore',
  postalCode: '048616',
  country: 'SG',
  businessEmail: 'ops@acme.sg',
  phonePrefix: '+65',
  phone: '6123 4567',
  website: 'https://acme.example',
};
const directors = {
  directors: [
    { id: 'dir_000001', firstName: 'Wei', lastName: 'Lim', dob: '1985-04-02', nationality: 'Singaporean', idType: 'NRIC (Singapore)', idNumber: 'S1234567A', email: 'wei@acme.sg', ownership: 60, role: 'Director', address: '10 Orchard Rd', primary: true },
  ],
};
const bank = { accounts: [{ id: 'bank_00001', holderName: 'Acme Trading Pte Ltd', bankName: 'DBS Bank', currency: 'SGD', accountNumber: '0012345678', swift: 'DBSSSGSG', primary: true }] };
const plan = { planId: 'growth', cycle: 'monthly' };
const payments = { methods: ['cards', 'paynow'], monthlyVolume: '$10,000 – $50,000', averageTransaction: '$50 – $200', peakCurrency: 'SGD', acceptCountries: 'Singapore only' };

const save = (step: string, data: object, cookie = merchant) => t.req('PUT', `/merchant/onboarding/steps/${step}`, { data }, cookie);
const upload = (type: string, bytes: Buffer, contentType = 'application/pdf', name = 'doc.pdf', cookie = merchant) =>
  t.req('POST', `/merchant/onboarding/documents/${type}/files?name=${encodeURIComponent(name)}`, bytes, cookie, { 'content-type': contentType });
const view = async (cookie = merchant) => (await t.req('GET', '/merchant/onboarding', undefined, cookie)).body;

function site(pages: Record<string, { status?: number; html?: string }>) {
  t.websites.pages.clear();
  for (const [url, p] of Object.entries(pages)) t.websites.pages.set(url, { url, status: p.status ?? 200, html: p.html ?? '<html></html>' });
}

beforeAll(async () => {
  t = await startApp();
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
  await t.createActiveAdmin('support@payvo.io', 'SUPPORT');
  root = await login(t, 'admin', 'root@payvo.io');
  support = await login(t, 'admin', 'support@payvo.io');
  merchantId = (await t.createActiveMerchant('owner@acme.sg')).id;
  await t.createActiveMerchant('owner@other.sg', 'Other Co');
  merchant = await login(t, 'merchant', 'owner@acme.sg');
  other = await login(t, 'merchant', 'owner@other.sg');
});
afterAll(() => t?.close());

describe('merchant onboarding', () => {
  it('starts with every step incomplete', async () => {
    const v = await view();
    expect(v).toMatchObject({ editable: true, merchant: { id: merchantId, status: 'EMAIL_OPENED' }, files: [], website: null, submittedAt: null, review: null });
    expect(Object.values(v.steps as Record<string, { complete: boolean }>).every((s) => !s.complete)).toBe(true);
    expect(v.reference).toMatch(/^APP-\d{4}-[A-Z0-9]{6}$/);
    expect((await t.req('GET', '/merchant/onboarding', undefined, root)).status).toBe(401);
  });

  it('autosaves drafts and reports what is missing', async () => {
    const partial = await save('business', { legalName: 'Acme', businessEmail: 'ops@' });
    expect(partial.status).toBe(200);
    expect(partial.body.merchant.status).toBe('IN_PROGRESS');
    expect(partial.body.drafts).toEqual({ business: { legalName: 'Acme', businessEmail: 'ops@' } }); // unsaved steps are omitted
    expect(partial.body.steps.business.complete).toBe(false);
    expect(partial.body.steps.business.issues).toEqual(expect.arrayContaining([expect.objectContaining({ path: 'businessEmail' }), expect.objectContaining({ path: 'registrationNumber' })]));

    expect((await save('business', business)).body.steps.business).toEqual({ complete: true, issues: [] });
    expect((await save('nope', {})).status).toBe(400);
    expect((await t.req('PUT', '/merchant/onboarding/steps/plan', { data: 'x' }, merchant)).status).toBe(400);
  });

  it('encrypts director and bank details at rest', async () => {
    const twoPrimaries = { directors: [directors.directors[0], { ...directors.directors[0], id: 'dir_000002' }] };
    expect((await save('directors', twoPrimaries)).body.steps.directors.issues).toEqual([expect.objectContaining({ message: 'Mark exactly one director as primary' })]);
    const v = (await save('directors', directors)).body;
    expect(v.steps.directors.complete).toBe(true);
    expect(v.drafts.directors.directors[0].idNumber).toBe('S1234567A');
    expect((await save('bank', bank)).body.steps.bank.complete).toBe(true);

    const row = await t.prisma.merchantOnboarding.findUniqueOrThrow({ where: { merchantId } });
    expect(row.directorsSealed).toMatch(/^k1\./);
    expect(row.directorsSealed).not.toContain('S1234567A');
    expect(row.bankSealed).not.toContain('0012345678');
  });

  it('accepts PDF/JPG/PNG KYC files, encrypted in storage', async () => {
    const res = await upload('business_registration', PDF, 'application/pdf', 'BizFile.pdf');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: expect.stringMatching(/^kyc_/), documentType: 'business_registration', fileName: 'BizFile.pdf', contentType: 'application/pdf', size: PDF.length });

    const row = await t.prisma.kycFile.findUniqueOrThrow({ where: { id: res.body.id } });
    const stored = t.storage.objects.get(row.storageKey)!;
    expect(stored.subarray(0, 2).toString()).toBe('k1');
    expect(stored.includes(Buffer.from('%PDF'))).toBe(false);

    expect((await upload('selfie', PNG, 'image/png', 'selfie.png')).status).toBe(201);
    const fake = await upload('memorandum', Buffer.from('<script>alert(1)</script>'), 'application/pdf');
    expect(fake.status).toBe(400);
    expect((await upload('memorandum', PDF, 'text/html')).status).toBe(415);
    expect((await upload('passport_scan', PDF)).status).toBe(400);
    expect((await upload('memorandum', PDF, 'application/pdf', '../../etc/passwd')).status).toBe(400);
    const tooBig = await upload('memorandum', Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]));
    expect(tooBig.status).toBe(413);

    // Raw bodies are only accepted on the upload route.
    expect((await t.req('PUT', '/merchant/onboarding/steps/plan', PDF, merchant, { 'content-type': 'application/pdf' })).status).toBe(415);
  });

  it('removes files, and only the owner can', async () => {
    const id = (await upload('proof_of_address', PDF)).body.id as string;
    const key = (await t.prisma.kycFile.findUniqueOrThrow({ where: { id } })).storageKey;
    expect((await t.req('DELETE', `/merchant/onboarding/files/${id}`, undefined, other)).status).toBe(404);
    expect((await t.req('DELETE', `/merchant/onboarding/files/${id}`, undefined, merchant)).status).toBe(204);
    expect(t.storage.objects.has(key)).toBe(false);
    expect((await view()).files.map((f: { id: string }) => f.id)).not.toContain(id);
  });

  it('checks the website: HTTPS and the policy pages', async () => {
    site({
      'https://acme.example/': {
        html: '<a href="/privacy">Privacy Policy</a> <a href="/terms">Terms</a> <a href="/shop/returns">Returns &amp; refunds</a> <a href="mailto:help@acme.example">Help</a>',
      },
      'https://acme.example/privacy': {},
      'https://acme.example/terms': { status: 404 },
      'https://acme.example/shop/returns': {},
    });
    const res = await t.req('POST', '/merchant/onboarding/website-check', { url: 'https://acme.example' }, merchant);
    expect(res.status).toBe(200);
    const byId = Object.fromEntries(res.body.results.map((r: { id: string }) => [r.id, r]));
    expect(byId).toMatchObject({
      https: { status: 'pass' },
      privacy: { status: 'pass', url: 'https://acme.example/privacy' },
      terms: { status: 'fail', detail: '/terms returns HTTP 404' },
      refund: { status: 'pass' },
      contact: { status: 'pass', detail: 'Support email link found' },
      products: { status: 'manual' },
    });
    expect((await view()).steps.website.complete).toBe(true);

    // Rate limited per merchant.
    expect((await t.req('POST', '/merchant/onboarding/website-check', { url: 'https://acme.example' }, merchant)).status).toBe(429);
    t.clock.advance(30);
    t.websites.pages.clear();
    const down = (await t.req('POST', '/merchant/onboarding/website-check', { url: 'https://acme.example' }, merchant)).body;
    expect(down.results.filter((r: { status: string }) => r.status === 'fail')).toHaveLength(5);
    expect((await t.req('POST', '/merchant/onboarding/website-check', { url: 'ftp://acme.example' }, merchant)).status).toBe(400);
  });

  it('refuses to submit until every step is complete', async () => {
    const res = await t.req('POST', '/merchant/onboarding/submit', { declaration: true }, merchant);
    expect(res.status).toBe(422);
    expect(res.body.issues.map((i: { path: string }) => i.path)).toEqual(['documents', 'plan', 'payments']);
    expect((await t.req('POST', '/merchant/onboarding/submit', { declaration: false }, merchant)).status).toBe(400);
  });

  it('submits a complete application for review', async () => {
    for (const d of KYC_DOCUMENTS.filter((x) => x.required)) {
      if (!(await view()).files.some((f: { documentType: string }) => f.documentType === d.type)) expect((await upload(d.type, PDF)).status).toBe(201);
    }
    await save('plan', { planId: 'custom', cycle: 'annual' });
    expect((await view()).steps.plan.issues).toEqual([expect.objectContaining({ path: 'custom' })]);
    await save('plan', plan);
    await save('payments', payments);
    await save('business', { ...business, legalName: 'Acme Trading Pte. Ltd.' });

    const res = await t.req('POST', '/merchant/onboarding/submit', { declaration: true }, merchant);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ editable: false, merchant: { status: 'PENDING_REVIEW', legalName: 'Acme Trading Pte. Ltd.' }, submittedAt: expect.any(String) });
    expect(t.email.lastTo('owner@acme.sg')).toMatchObject({ template: 'application-received' });
    expect((await save('plan', plan)).status).toBe(409);
    expect((await t.req('POST', '/merchant/onboarding/submit', { declaration: true }, merchant)).status).toBe(409);
  });
});

describe('admin review (Confirmations → Applications)', () => {
  it('lists the queue; viewers cannot open applications', async () => {
    const list = (await t.req('GET', '/admin/applications', undefined, support)).body;
    expect(list.stats).toEqual({ pending: 1, approvedLast30Days: 0, rejectedLast30Days: 0 });
    expect(list.data).toEqual([
      expect.objectContaining({ merchantId, legalName: 'Acme Trading Pte. Ltd.', industry: 'E-commerce / Retail', planId: 'growth', documents: 6, websiteIssues: 5, submittedAt: expect.any(String) }),
    ]);
    expect((await t.req('GET', `/admin/applications/${merchantId}`, undefined, support)).status).toBe(403);
    expect((await t.req('POST', `/admin/applications/${merchantId}/decision`, { decision: 'APPROVED' }, support)).status).toBe(403);
  });

  it('shows the full application to reviewers and audits it', async () => {
    const res = await t.req('GET', `/admin/applications/${merchantId}`, undefined, root);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'PENDING_REVIEW',
      owner: { email: 'owner@acme.sg' },
      business: { registrationNumber: '202300012Z' },
      directors: [expect.objectContaining({ idNumber: 'S1234567A' })],
      bankAccounts: [expect.objectContaining({ accountNumber: '0012345678' })],
      plan: { planId: 'growth' },
      history: [],
    });
    const fileId = res.body.files.find((f: { contentType: string }) => f.contentType === 'image/png').id;
    const dl = await t.req('GET', `/admin/applications/${merchantId}/files/${fileId}`, undefined, root);
    expect(dl.status).toBe(200);
    expect(dl.raw.rawPayload.equals(PNG)).toBe(true);
    expect(dl.raw.headers['content-disposition']).toBe(`attachment; filename="selfie.png"; filename*=UTF-8''selfie.png`);
    expect(dl.raw.headers['cache-control']).toBe('no-store');

    const actions = (await t.prisma.auditLog.findMany({ where: { entityId: merchantId } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['merchant.application.submitted', 'merchant.application.viewed', 'merchant.kyc_file.downloaded']));
  });

  it('rejects with a reason; the merchant fixes and resubmits; then approval', async () => {
    expect((await t.req('POST', `/admin/applications/${merchantId}/decision`, { decision: 'REJECTED', reason: 'blurry' }, root)).status).toBe(400);
    const reason = 'The proof of address is older than 3 months. Upload a recent utility bill.';
    const rej = await t.req('POST', `/admin/applications/${merchantId}/decision`, { decision: 'REJECTED', reason }, root);
    expect(rej.body).toEqual({ merchantId, status: 'REJECTED' });
    expect(t.email.lastTo('owner@acme.sg')).toMatchObject({ template: 'application-rejected' });
    expect(t.email.lastTo('owner@acme.sg')!.text).toContain(reason);

    const v = await view();
    expect(v).toMatchObject({ editable: true, merchant: { status: 'REJECTED' }, review: { decision: 'REJECTED', reason } });
    expect((await upload('proof_of_address', PDF, 'application/pdf', 'utility-bill.pdf')).status).toBe(201);
    expect((await t.req('POST', '/merchant/onboarding/submit', { declaration: true }, merchant)).body.merchant.status).toBe('PENDING_REVIEW');

    const ok = await t.req('POST', `/admin/applications/${merchantId}/decision`, { decision: 'APPROVED' }, root);
    expect(ok.body).toEqual({ merchantId, status: 'APPROVED' });
    expect(t.email.lastTo('owner@acme.sg')).toMatchObject({ template: 'application-approved' });
    expect((await t.req('POST', `/admin/applications/${merchantId}/decision`, { decision: 'APPROVED' }, root)).status).toBe(409);
    expect((await t.req('POST', '/admin/applications/missing/decision', { decision: 'APPROVED' }, root)).status).toBe(404);

    const detail = (await t.req('GET', `/admin/applications/${merchantId}`, undefined, root)).body;
    expect(detail.history.map((h: { decision: string }) => h.decision)).toEqual(['REJECTED', 'APPROVED']);
    expect((await t.req('GET', '/admin/applications?status=APPROVED', undefined, root)).body.stats).toEqual({ pending: 0, approvedLast30Days: 1, rejectedLast30Days: 1 });
    expect((await view()).editable).toBe(false);
    expect((await save('plan', plan)).status).toBe(409);

    // Live keys need approval; now they can be issued.
    expect((await t.req('POST', `/admin/merchants/${merchantId}/api-keys`, { label: 'Live', mode: 'live' }, root)).status).toBe(201);
  });
});
