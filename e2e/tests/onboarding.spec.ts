import { expect, test, type Page } from '@playwright/test';
import { ADMIN, MERCHANT, SUPPORT, adminSignIn, mailCount, merchantFromInvite, otpOf, setupPathOf, typeOtp, waitForMail } from './helpers';

/**
 * Phase 6: merchant onboarding (payvo-onboarding.html) -> admin review in Confirmations ->
 * changes requested -> resubmit -> approval. Website checks use the API server's fake fetcher
 * (*.e2e.test sites); KYC files go to a temp directory, encrypted.
 */
const OWNER = 'owner@lumen.sg';
const PDF = { name: 'bizfile.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n') };
const PNG = { name: 'selfie.png', mimeType: 'image/png', buffer: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('e2e')]) };

const next = (page: Page) => page.getByRole('button', { name: 'Save & Continue →' }).click();
const heading = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
const saved = (page: Page) => expect(page.getByText('All changes saved')).toBeVisible();

test('merchant onboarding -> review -> changes requested -> resubmit -> approved', async ({ page, browser }) => {
  // Onboarding, review and a walk through every merchant panel screen.
  test.setTimeout(240_000);

  // Admin invites the merchant; the owner finishes account setup in their own browser.
  await adminSignIn(page);
  const merchantCtx = await browser.newContext();
  const m = await merchantCtx.newPage();
  await merchantFromInvite(page, m, { email: OWNER, legalName: 'Lumen Goods Pte Ltd', country: 'SG' });
  let before: number;

  // ── Step 1: Business details. Continue shows what is missing. ──
  await heading(m, 'Business Details');
  await expect(m.getByLabel('Legal Business Name')).toHaveValue('Lumen Goods Pte Ltd');
  await next(m);
  await expect(m.getByText('Please complete the highlighted fields')).toBeVisible();
  await expect(m.locator('.field', { hasText: 'Registration Number' }).getByRole('alert')).toHaveText('Required');
  await m.getByLabel('Registration Number').fill('202312345K');
  await m.getByLabel('Business Entity Type').selectOption('Private Limited (Pte Ltd)');
  await m.getByLabel('Date of Incorporation').fill('2021-03-01');
  await m.getByLabel('Industry').selectOption('E-commerce / Retail');
  await m.getByLabel('Business Description').fill('Handmade homeware sold online across Singapore.');
  await m.getByLabel('Street Address').fill('8 Marina View, #20-01');
  await m.getByLabel('City').fill('Singapore');
  await m.getByLabel('Postal Code').fill('018960');
  await m.getByLabel('Business Email').fill('hello@lumen.sg');
  await m.getByLabel('Business Phone').fill('6123 4567');
  await m.getByLabel('Website URL').fill('https://shop.lumen.e2e.test');
  await saved(m);

  // Drafts are autosaved: after a reload the wizard resumes at the first incomplete step.
  await m.reload();
  await heading(m, 'Directors & Owners');
  await m.getByRole('button', { name: '← Back' }).click();
  await expect(m.getByLabel('Registration Number')).toHaveValue('202312345K');
  await next(m);

  // ── Step 2: Directors ──
  await heading(m, 'Directors & Owners');
  await m.getByLabel('First Name').fill('Mei');
  await m.getByLabel('Last Name').fill('Lim');
  await m.getByLabel('Date of Birth').fill('1986-07-14');
  await m.getByLabel('Nationality').selectOption('Singaporean');
  await m.getByLabel('ID Type').selectOption('NRIC (Singapore)');
  await m.getByLabel('ID Number').fill('S8612345D');
  await m.getByLabel('Email Address').fill('mei@lumen.sg');
  await m.getByLabel('Ownership %').fill('100');
  await m.getByLabel('Residential Address').fill('12 Holland Ave, Singapore 278991');
  await next(m);

  // ── Step 3: KYC documents ──
  await heading(m, 'KYC Documents');
  for (const [doc, file] of [
    ['Business Registration Certificate', PDF],
    ['Memorandum & Articles of Association', PDF],
    ['Bank Statements', PDF],
    ['Government-Issued Photo ID', PNG],
    ['Selfie with ID', PNG],
    ['Proof of Address', PDF],
  ] as const) {
    await m.getByLabel(`Add file: ${doc}`).setInputFiles(file);
    await expect(m.locator('.kyc-item', { hasText: doc }).getByText('Uploaded')).toBeVisible();
  }
  // A file whose bytes don't match its type is refused.
  await m.getByLabel('Add file: Audited Financial Statements').setInputFiles({ name: 'fake.pdf', mimeType: 'application/pdf', buffer: Buffer.from('<html>not a pdf</html>') });
  await expect(m.getByText(/fake\.pdf: The file's contents don't match its type/)).toBeVisible();
  await expect(m.getByText('All required documents uploaded')).toBeVisible();
  await next(m);

  // ── Step 4: Bank account ──
  await heading(m, 'Bank Accounts');
  await m.getByLabel('Account Holder Name').fill('Lumen Goods Pte Ltd');
  await m.getByLabel('Bank Name').selectOption('DBS Bank');
  await m.getByLabel('Account Number').fill('0721234567');
  await m.getByLabel('SWIFT / BIC Code').fill('DBSSSGSG');
  await next(m);

  // ── Step 5: Plan (Growth preselected; switch to annual) ──
  await heading(m, 'Choose a Plan');
  await m.getByRole('switch', { name: 'Bill annually' }).click();
  await expect(m.locator('.plan-summary')).toContainText('SGD 3,990/year · billed annually');
  await next(m);

  // ── Step 6: Website verification ──
  await heading(m, 'Website Verification');
  await expect(m.locator('#web-url')).toHaveValue('https://shop.lumen.e2e.test');
  await next(m);
  await expect(m.getByText('Run the website checks to continue')).toBeVisible();
  await m.getByRole('button', { name: 'Run checks' }).click();
  await expect(m.getByText('All automated checks passed.')).toBeVisible();
  await expect(m.locator('[data-check="privacy"]')).toContainText('Found /privacy');
  await expect(m.locator('[data-check="products"]')).toContainText('Manual review');
  await next(m);

  // ── Step 7: Payment configuration ──
  await heading(m, 'Payment Configuration');
  await m.getByLabel('Cards').check();
  await m.getByLabel('PayNow').check();
  await m.getByLabel('Expected Monthly Volume').selectOption('$10,000 – $50,000');
  await m.getByLabel('Average Transaction Value').selectOption('$50 – $200');
  await m.getByLabel('Countries to Accept Payments From').selectOption('Singapore only');
  await next(m);

  // ── Review & submit ──
  await heading(m, 'Review & Submit');
  await expect(m.locator('.review-section', { hasText: 'Bank Account' })).toContainText('••••••4567');
  await expect(m.locator('.review-missing')).toHaveCount(0);
  await m.getByRole('button', { name: 'Submit Application →' }).click();
  await expect(m.getByText('Please read and accept the declaration to submit')).toBeVisible();
  await m.getByRole('checkbox', { name: /I confirm that all information/ }).check();
  await m.getByRole('button', { name: 'Submit Application →' }).click();
  await expect(m.getByRole('dialog', { name: 'Application submitted!' })).toBeVisible();
  await waitForMail(OWNER, 'application-received');
  await m.getByRole('button', { name: 'Go to Merchant Dashboard →' }).click();
  await expect(m.getByRole('heading', { name: 'Application under review' })).toBeVisible();
  // Submitted applications can't be edited.
  await m.goto(`${MERCHANT}/onboarding`);
  await expect(m).toHaveURL(`${MERCHANT}/application`);

  // ── Admin: Confirmations -> Applications ──
  await page.goto(`${ADMIN}/confirmations`);
  const card = page.locator('.conf-card', { hasText: 'Lumen Goods Pte Ltd' });
  await expect(card).toContainText('Growth plan · 6 documents');
  await card.getByRole('link', { name: '🔍 Review' }).click();
  await expect(page.getByRole('heading', { name: 'Lumen Goods Pte Ltd' })).toBeVisible();
  await expect(page.getByText('S8612345D')).toBeVisible();
  await expect(page.getByText('0721234567')).toBeVisible();
  // KYC files are decrypted and served as downloads.
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: '↓ selfie.png' }).first().click();
  expect((await download).suggestedFilename()).toBe('selfie.png');

  await page.getByRole('button', { name: '✕ Request changes' }).click();
  await page.getByLabel('What the merchant needs to fix').fill('Please upload a proof of address dated within the last 3 months.');
  before = await mailCount(OWNER);
  await page.getByRole('button', { name: 'Send to merchant' }).click();
  await expect(page.getByText('Changes requested; the merchant has been emailed')).toBeVisible();
  expect((await waitForMail(OWNER, 'application-rejected', before)).text).toContain('dated within the last 3 months');

  // ── Merchant fixes and resubmits ──
  await m.goto(`${MERCHANT}/`);
  await expect(m).toHaveURL(`${MERCHANT}/onboarding`);
  await expect(m.getByText('Changes requested by our compliance team.')).toBeVisible();
  await expect(m.getByText('Please upload a proof of address dated within the last 3 months.')).toBeVisible();
  await m.getByRole('button', { name: /KYC Documents/ }).click();
  await m.getByLabel('Add file: Proof of Address').setInputFiles({ ...PDF, name: 'utility-bill-nov.pdf' });
  await expect(m.getByText('utility-bill-nov.pdf')).toBeVisible();
  await m.getByRole('button', { name: /Review & Submit/ }).click();
  await m.getByRole('checkbox', { name: /I confirm that all information/ }).check();
  await m.getByRole('button', { name: 'Submit Application →' }).click();
  await expect(m.getByRole('dialog', { name: 'Application submitted!' })).toBeVisible();

  // ── Admin approves ──
  await page.goto(`${ADMIN}/confirmations`);
  await page.locator('.conf-card', { hasText: 'Lumen Goods Pte Ltd' }).getByRole('link', { name: '🔍 Review' }).click();
  await expect(page.getByText('✕ Changes requested')).toBeVisible();
  await page.getByRole('button', { name: '✓ Approve application' }).click();
  before = await mailCount(OWNER);
  await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Lumen Goods Pte Ltd approved')).toBeVisible();
  await waitForMail(OWNER, 'application-approved', before);
  await expect(page.getByText('✓ Approved by Arjun Mehta')).toBeVisible();

  // Approved merchants land in the panel (same shell as admin); the owner sees every section.
  await m.goto(`${MERCHANT}/`);
  await expect(m.locator('.sidebar-footer .user-rl')).toHaveText('Owner');
  await expect(m.getByRole('navigation').getByRole('link', { name: 'Team & Roles' })).toBeVisible();
  // Approval started the chosen plan and issued the first invoice (Settings → Plan & billing).
  await m.getByRole('navigation').getByRole('link', { name: 'Settings' }).click();
  const billing = m.getByRole('region', { name: 'Billing' });
  await expect(billing).toContainText('Growth · Annual');
  await expect(billing).toContainText('SGD 3,990/year');
  await expect(billing.getByRole('link', { name: /INV-\d{4}-\d{6}/ })).toContainText('SGD 3,990.00');
  await waitForMail(OWNER, 'invoice-issued');

  // The admin panel's money screens, scoped to Lumen (no activity yet: fresh account).
  const nav = m.getByRole('navigation');
  await nav.getByRole('link', { name: 'Dashboard' }).click();
  await expect(m.getByRole('heading', { name: /Good (morning|afternoon|evening), Mei/ })).toBeVisible();
  await expect(m.getByText("Here's how Lumen Goods Pte Ltd is doing today.")).toBeVisible();
  await expect(m.locator('.sc', { hasText: 'Owed to You' })).toContainText('No payouts pending');
  await nav.getByRole('link', { name: 'Live Activity' }).click();
  await expect(m.getByText('No events yet. New ones appear here as they happen.')).toBeVisible();
  await nav.getByRole('link', { name: 'Analytics' }).click();
  await expect(m.getByText('Your payment volume and growth.')).toBeVisible();
  await nav.getByRole('link', { name: 'Confirmations' }).click();
  await expect(m.getByText('No payments waiting for review.')).toBeVisible();
  await m.getByRole('link', { name: 'Rules', exact: true }).click();
  await expect(m.getByRole('cell', { name: 'No rules of your own yet.' })).toBeVisible();
  await nav.getByRole('link', { name: 'Refunds' }).click();
  await expect(m.getByRole('cell', { name: 'No refunds here.' })).toBeVisible();
  await expect(m.getByRole('columnheader', { name: 'Merchant' })).toHaveCount(0);
  await nav.getByRole('link', { name: 'Settlements' }).click();
  await expect(m.getByRole('link', { name: 'Scheduled' })).toBeVisible();
  await expect(m.getByRole('cell', { name: /No payouts yet/ })).toBeVisible();
  await nav.getByRole('link', { name: 'Mandates' }).click();
  await expect(m.getByRole('cell', { name: /No mandates here\. Create them/ })).toBeVisible();
  await nav.getByRole('link', { name: 'Reports' }).click();
  const csv = m.waitForEvent('download');
  await m.getByRole('button', { name: 'Download Processing fees CSV' }).click();
  expect((await csv).suggestedFilename()).toMatch(/^payvo-vendor-costs-live-.*\.csv$/);
  await expect(m.getByText('Processing fees: 0 rows downloaded')).toBeVisible();

  // Developer screens: the team issues its own live key (shown once) and adds an endpoint.
  await nav.getByRole('link', { name: 'API Keys' }).click();
  await m.getByRole('button', { name: '+ Generate Key' }).click();
  const gen = m.getByRole('dialog', { name: 'Generate API key' });
  await gen.getByLabel('Label').fill('Checkout server');
  await gen.getByRole('radio', { name: 'Live' }).check();
  await gen.getByRole('button', { name: 'Generate key' }).click();
  const reveal = m.getByRole('dialog', { name: 'API key created' });
  const liveKey = (await reveal.getByTestId('revealed-secret').textContent())!;
  expect(liveKey).toMatch(/^pvsk_live_/);
  await reveal.getByRole('button', { name: "I've saved the secret" }).click();
  await expect(m.getByRole('row', { name: /Checkout server/ })).toContainText(OWNER);
  await expect(m.getByText(liveKey)).toHaveCount(0);

  await nav.getByRole('link', { name: 'Webhooks' }).click();
  await m.getByRole('button', { name: '+ Add Endpoint' }).click();
  const add = m.getByRole('dialog', { name: 'Add webhook endpoint' });
  await add.getByLabel('Endpoint URL').fill('https://lumen.example/payvo');
  await add.getByRole('button', { name: 'Add endpoint' }).click();
  await m.getByRole('dialog', { name: 'Endpoint added' }).getByRole('button', { name: "I've saved the secret" }).click();
  await expect(m.getByRole('row', { name: /lumen\.example/ })).toBeVisible();
  await expect(m.getByRole('cell', { name: /No deliveries yet/ })).toBeVisible();

  // The Audit Log shows the team's own changes and Payvo's decision, without staff names.
  await nav.getByRole('link', { name: 'Audit Log' }).click();
  await expect(m.getByRole('row', { name: /merchant\.api_key_created/ })).toContainText(OWNER);
  await expect(m.getByRole('row', { name: /merchant\.application\.approved/ })).toContainText('Payvo support');
  await expect(m.getByText('merchant.application.viewed')).toHaveCount(0);

  // Team & Roles: a custom role, and a teammate who joins with it and sees only those sections.
  await nav.getByRole('link', { name: 'Team & Roles' }).click();
  await m.getByRole('button', { name: '+ New Role' }).click();
  const roleModal = m.getByRole('dialog', { name: 'New role' });
  await roleModal.getByLabel('Name').fill('Support desk');
  await roleModal.getByRole('radiogroup', { name: 'Dashboard access' }).getByRole('radio', { name: 'View' }).click();
  await roleModal.getByRole('radiogroup', { name: 'Refunds access' }).getByRole('radio', { name: 'Edit' }).click();
  await roleModal.getByRole('button', { name: 'Create role' }).click();
  await expect(m.getByRole('row', { name: /Support desk/ })).toContainText('Edit 1 · View 1');

  const MATE = 'ana@lumen.sg';
  await m.getByRole('button', { name: '+ Invite Teammate' }).click();
  const invite = m.getByRole('dialog', { name: 'Invite teammate' });
  await invite.getByLabel('Work email').fill(MATE);
  await invite.getByLabel('Role').selectOption({ label: 'Support desk' });
  await invite.getByRole('button', { name: 'Send invite' }).click();
  await expect(m.getByRole('row', { name: new RegExp(MATE) })).toContainText('Invited');

  const mateCtx = await browser.newContext();
  const mate = await mateCtx.newPage();
  await mate.goto(`${MERCHANT}${setupPathOf(await waitForMail(MATE, 'member-invite'))}`);
  await expect(mate.getByText('Support desk').first()).toBeVisible();
  await mate.getByLabel('First Name *').fill('Ana');
  await mate.getByLabel('Last Name *').fill('Cruz');
  await mate.getByLabel('New Password *').fill('Ana-Teammate-2026!');
  await mate.getByLabel('Confirm Password *').fill('Ana-Teammate-2026!');
  const sent = await mailCount(MATE);
  await mate.getByRole('button', { name: 'Continue →' }).click();
  await typeOtp(mate, otpOf(await waitForMail(MATE, 'otp', sent)));
  await mate.getByRole('link', { name: 'Open Dashboard →' }).click();
  await expect(mate.locator('.sidebar-footer .user-rl')).toHaveText('Support desk');
  const mateNav = mate.getByRole('complementary', { name: 'Main navigation' }).getByRole('navigation');
  await expect(mateNav.getByRole('link')).toHaveText([/Dashboard$/, /Refunds$/]);
  await mateCtx.close();
  await m.reload();
  await expect(m.getByRole('row', { name: new RegExp(MATE) })).toContainText('Active');

  // Business Profile: contact details save at once; a new address waits for Payvo to approve it.
  await nav.getByRole('link', { name: 'Business Profile' }).click();
  await m.getByLabel('Support email').fill('help@lumen.sg');
  await m.getByRole('button', { name: 'Save contact details' }).click();
  await expect(m.getByText('Contact details saved')).toBeVisible();
  await m.getByRole('link', { name: 'Request change' }).first().click();
  await m.getByLabel('Street Address').fill('8 Marina View');
  await m.getByRole('button', { name: 'Send for review' }).click();
  await expect(m.getByRole('row', { name: /Business details/ })).toContainText('Waiting for review');

  await page.goto(`${ADMIN}/confirmations?tab=profile`);
  await page.locator('.conf-card', { hasText: 'Lumen Goods Pte Ltd' }).getByRole('button', { name: '🔍 Review' }).click();
  const review = page.getByRole('dialog');
  await expect(review.locator('.kv-changed')).toHaveText('8 Marina View');
  await review.getByRole('button', { name: 'Approve change' }).click();
  await expect(page.getByText('No profile changes waiting for review.')).toBeVisible();
  await m.reload();
  await expect(m.getByRole('row', { name: /Business details/ })).toContainText('Approved');
  await expect(m.getByText('8 Marina View')).toBeVisible();

  // Dev Sandbox: a test checkout, with the API call that makes the same session.
  await nav.getByRole('link', { name: 'Dev Sandbox' }).click();
  await m.getByRole('button', { name: 'Create test checkout' }).click();
  await expect(m.getByRole('link', { name: 'Open hosted checkout ↗' })).toHaveAttribute('href', /cs_/);
  await expect(m.getByText('/v1/checkout/sessions \\')).toBeVisible();
  await merchantCtx.close();
});

test('support agents see the queue but cannot open applications', async ({ page }) => {
  await adminSignIn(page, SUPPORT.email, SUPPORT.password);
  await page.goto(`${ADMIN}/confirmations?status=APPROVED`);
  await expect(page.locator('.conf-card', { hasText: 'Lumen Goods Pte Ltd' })).toBeVisible();
  await page.goto(`${ADMIN}/confirmations/applications/anything`);
  await expect(page.getByRole('heading', { name: "You don't have access to this page" })).toBeVisible();
});
