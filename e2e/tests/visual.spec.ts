/**
 * Captures prototype vs. app screenshots for manual side-by-side review (no assertions).
 * Run: pnpm --filter @payvo/e2e e2e --grep @visual   -> e2e/screenshots/
 */
import { test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { ADMIN, MERCHANT, adminSignIn, createCheckoutSession, merchantFromInvite, seedTestCheckout, mailCount, otpOf, setupPathOf, waitForMail } from './helpers';

const proto = (f: string) => `file://${fileURLToPath(new URL(`../../docs/design/prototypes/${f}`, import.meta.url))}`;
const shot = (name: string) => ({ path: `screenshots/${name}.png`, fullPage: false, animations: 'disabled' as const });

test('@visual login', async ({ page }) => {
  await page.goto(proto('payvo-login.html'));
  await page.screenshot(shot('login-proto'));
  await page.goto(`${ADMIN}/login`);
  await page.screenshot(shot('login-app'));
  await page.goto(`${MERCHANT}/login`);
  await page.screenshot(shot('login-app-merchant'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ADMIN}/login`);
  await page.screenshot(shot('login-app-mobile'));
});

test('@visual setup', async ({ page }) => {
  await page.goto(proto('payvo-setup.html'));
  await page.screenshot(shot('setup-proto'));
  await adminSignIn(page);
  await page.request.post(`${ADMIN}/api/admin/team/invites`, { data: { email: 'visual@payvo.io', role: 'COMPLIANCE' } });
  const path = setupPathOf(await waitForMail('visual@payvo.io', 'admin-invite'));
  await page.context().clearCookies();
  await page.goto(`${ADMIN}${path}`);
  await page.getByLabel('First Name *').fill('Sarah');
  await page.getByLabel('Last Name *').fill('Tan');
  await page.getByLabel('New Password *').fill('Visual-Check-2026!');
  await page.screenshot(shot('setup-app'));
  await page.getByLabel('Confirm Password *').fill('Visual-Check-2026!');
  const before = await mailCount('visual@payvo.io');
  await page.getByRole('button', { name: 'Continue →' }).click();
  await page.getByRole('heading', { name: 'Verify your email' }).waitFor();
  await page.screenshot(shot('setup-app-2fa'));
  await page.getByLabel('Digit 1').focus();
  await page.keyboard.type(otpOf(await waitForMail('visual@payvo.io', 'otp', before)));
  await page.getByRole('heading', { name: 'Admin account activated!' }).waitFor();
  await page.screenshot(shot('setup-app-ok'));
});

test('@visual admin shell', async ({ page }) => {
  await page.goto(proto('payvo-admin-v3.html'));
  await page.screenshot(shot('admin-proto'));
  await page.getByText('Team & Roles').first().click();
  await page.screenshot(shot('admin-proto-team'));
  await adminSignIn(page);
  await page.goto(`${ADMIN}/team`);
  await page.screenshot(shot('admin-app-team'));
  await page.getByRole('button', { name: '+ Invite Admin' }).click();
  await page.screenshot(shot('admin-app-invite'));
  await page.goto(`${ADMIN}/api-keys`);
  await page.request.post(`${ADMIN}/api/admin/api-keys`, {
    data: { label: 'Ledger sync', type: 'live', scopes: ['payments:read', 'reports:read'], expiresInDays: 90 },
  });
  await page.reload();
  await page.screenshot(shot('admin-app-keys'));
  await page.goto(`${ADMIN}/audit-log`);
  await page.screenshot(shot('admin-app-audit'));
  await page.goto(`${ADMIN}/vendors`);
  await page.screenshot(shot('admin-app-soon'));
});

test('@visual vendors, mapper, methods', async ({ page }) => {
  await page.goto(proto('payvo-admin-v3.html'));
  for (const [nav, name] of [['Vendors', 'vendors'], ['Mapper', 'mapper'], ['Pay Methods', 'methods']] as const) {
    await page.locator('.nav-item', { hasText: nav }).click();
    await page.screenshot(shot(`proto-${name}`));
  }

  await adminSignIn(page);
  const post = (path: string, data: object, method: 'post' | 'put' | 'patch' = 'post') => page.request[method](`${ADMIN}/api${path}`, { data });
  const mk = async (data: object) => (await (await post('/admin/vendors', data)).json()) as { id: string };
  const stripe = await mk({ name: 'Stripe', slug: 'stripe', adapter: 'stripe', countries: ['SG'], methods: ['cards', 'paynow', 'egiro'] });
  const rzp = await mk({ name: 'Razorpay', slug: 'razorpay', adapter: 'razorpay', countries: ['IN'], methods: ['cards', 'upi', 'nach', 'netbanking'] });
  await post(`/admin/vendors/${stripe.id}/credentials`, { label: 'Production', type: 'test', keyId: 'pk_test_51Visual', secret: 'sk_test_51VisualKey99' });
  await post(`/admin/vendors/${rzp.id}/credentials`, { label: 'Production', type: 'test', keyId: 'rzp_test_Visual', secret: 'rzpsecretVisual1' });
  await post(`/admin/vendors/${stripe.id}`, { status: 'ACTIVE' }, 'patch');
  await post(`/admin/vendors/${stripe.id}/fees`, { fees: [{ method: 'cards', percent: '3.4', fixed: '0.50', currency: 'SGD' }, { method: 'paynow', percent: '0.25', fixed: '0', currency: 'SGD' }] }, 'put');
  await post('/admin/routing/rules', { country: 'SG', method: 'paynow', currency: 'SGD', primaryVendorId: stripe.id, fallbackVendorId: null });
  await post('/admin/routing/rules', { country: 'IN', method: 'upi', currency: 'INR', primaryVendorId: rzp.id, fallbackVendorId: null });
  await post('/admin/payment-methods', { country: 'SG', method: 'paynow', enabled: true }, 'put');

  await page.goto(`${ADMIN}/vendors`);
  await page.screenshot(shot('app-vendors'));
  await page.goto(`${ADMIN}/vendors/${stripe.id}`);
  await page.screenshot(shot('app-vendor-overview'));
  await page.goto(`${ADMIN}/vendors/${stripe.id}?tab=credentials`);
  await page.screenshot(shot('app-vendor-credentials'));
  await page.goto(`${ADMIN}/vendors/${stripe.id}?tab=fees`);
  await page.screenshot(shot('app-vendor-fees'));
  await page.goto(`${ADMIN}/vendors`);
  await page.getByRole('button', { name: '+ Add Vendor' }).click();
  await page.screenshot(shot('app-vendor-form'));
  await page.goto(`${ADMIN}/mapper`);
  await page.screenshot(shot('app-mapper'));
  await page.getByRole('button', { name: '+ Add Rule' }).click();
  await page.screenshot(shot('app-mapper-rule'));
  await page.goto(`${ADMIN}/methods`);
  await page.screenshot(shot('app-methods'));
});

test('@visual merchants, payments, webhooks', async ({ page, request }) => {
  await page.goto(proto('payvo-admin-v3.html'));
  await page.locator('.nav-item', { hasText: 'Merchants' }).click();
  await page.screenshot(shot('proto-merchants'));
  await page.getByRole('button', { name: 'View →' }).first().click();
  await page.screenshot(shot('proto-merchant-detail'));

  await adminSignIn(page);
  const post = async (path: string, data: object, method: 'post' | 'put' | 'patch' = 'post') =>
    (await page.request[method](`${ADMIN}/api${path}`, { data })).json();
  const stripe = await post('/admin/vendors', { name: 'Stripe SG', slug: 'stripe-sg-visual', adapter: 'stripe', countries: ['SG'], methods: ['cards'] });
  await post(`/admin/vendors/${stripe.id}/credentials`, { label: 'Test', type: 'test', keyId: 'pk_test_1', secret: 'sk_test_visual01' });
  await post(`/admin/vendors/${stripe.id}/fees`, { fees: [{ method: 'cards', percent: '3.4', fixed: '0.50', currency: 'SGD' }] }, 'put');
  await post(`/admin/vendors/${stripe.id}`, { status: 'ACTIVE' }, 'patch');
  await post('/admin/routing/rules', { country: 'SG', method: 'cards', currency: 'SGD', primaryVendorId: stripe.id, fallbackVendorId: null });
  await post('/admin/payment-methods', { country: 'SG', method: 'cards', enabled: true }, 'put');
  for (const [legalName, email, country] of [
    ['TechStore Pte Ltd', 'api@techstore.sg', 'SG'],
    ['StyleHub India', 'ops@stylehub.in', 'IN'],
    ['FoodCo Sdn Bhd', 'pay@foodco.my', 'MY'],
  ]) {
    await post('/admin/merchants/invites', { legalName, email, country });
  }
  const merchants = (await (await page.request.get(`${ADMIN}/api/admin/merchants`)).json()) as { id: string; legalName: string }[];
  const tech = merchants.find((m) => m.legalName.startsWith('TechStore'))!;
  const { secret } = await post(`/admin/merchants/${tech.id}/api-keys`, { label: 'Backend', mode: 'test' });
  await post(`/admin/merchants/${tech.id}/webhook-endpoints`, { url: 'http://127.0.0.1:4199/hooks', mode: 'test', events: ['payment.succeeded', 'payment.failed'] });
  for (const [i, amount] of [12_990, 4_550, 129_900, 2_000].entries()) {
    await request.post('http://127.0.0.1:4100/v1/payments', {
      headers: { authorization: `Bearer ${secret}`, 'idempotency-key': `visual-${i}` },
      data: { amount, currency: 'SGD', country: 'SG', method: 'cards', reference: `ORD-10${i}` },
    });
  }

  await page.goto(`${ADMIN}/merchants`);
  await page.screenshot(shot('app-merchants'));
  await page.goto(`${ADMIN}/merchants/${tech.id}`);
  await page.screenshot(shot('app-merchant-overview'));
  await page.goto(`${ADMIN}/merchants/${tech.id}?tab=payments`);
  await page.screenshot(shot('app-merchant-payments'));
  await page.getByRole('button', { name: /^pay_/ }).first().click();
  await page.screenshot(shot('app-payment-modal'));
  await page.goto(`${ADMIN}/merchants/${tech.id}?tab=api-keys`);
  await page.screenshot(shot('app-merchant-keys'));
  await page.goto(`${ADMIN}/merchants/${tech.id}?tab=webhooks`);
  await page.screenshot(shot('app-merchant-webhooks'));
  await page.goto(`${ADMIN}/webhooks`);
  await page.screenshot(shot('app-webhooks'));
  await page.goto(`${ADMIN}/merchants`);
  await page.getByRole('button', { name: '+ Invite Merchant' }).click();
  await page.screenshot(shot('app-merchant-invite'));
});

test('@visual checkout', async ({ page }) => {
  for (const [label, size] of [['', { width: 1280, height: 860 }], ['-mobile', { width: 390, height: 844 }]] as const) {
    await page.setViewportSize(size);
    await page.goto(proto('payvo-checkout.html'));
    await page.screenshot(shot(`checkout-proto${label}`));
    await page.getByRole('button', { name: 'Card + 3DS' }).click();
    await page.screenshot(shot(`checkout-proto-card${label}`));
  }
  await page.setViewportSize({ width: 1280, height: 860 });
  await adminSignIn(page);
  const key = await seedTestCheckout(page.request);
  await page.context().clearCookies();
  const session = await createCheckoutSession(page.request, key, { amount: 124_800, reference: 'ORD-2024-08821', description: 'MacBook Pro 14" + AppleCare' });
  for (const [label, size] of [['', { width: 1280, height: 860 }], ['-mobile', { width: 390, height: 844 }]] as const) {
    await page.setViewportSize(size);
    await page.goto(session.url);
    await page.screenshot(shot(`checkout-app${label}`));
    await page.getByRole('button', { name: /Credit \/ Debit Card/ }).click();
    await page.getByLabel('Card Number').waitFor();
    await page.screenshot(shot(`checkout-app-card${label}`));
  }
  await page.getByLabel('Card Number').fill('4000000000000002');
  await page.getByLabel('Expiry Date').fill('1234');
  await page.getByLabel('CVV / CVC').fill('123');
  await page.getByRole('button', { name: /securely$/ }).click();
  await page.getByRole('heading', { name: 'Payment failed' }).waitFor();
  await page.screenshot(shot('checkout-app-failure-mobile'));
  await page.goto(proto('payvo-checkout.html'));
  await page.getByRole('button', { name: 'Failure' }).click();
  await page.screenshot(shot('checkout-proto-failure-mobile'));
});

test('@visual onboarding', async ({ page, browser }) => {
  const steps = ['Business Details', 'Director / UBO', 'KYC Documents', 'Bank Accounts', 'Choose a Plan', 'Website Verification', 'Payment Config', 'Review & Submit'];
  await page.goto(proto('payvo-onboarding.html'));
  for (const [i, name] of steps.entries()) {
    await page.locator('.step-item', { hasText: name }).click();
    await page.screenshot(shot(`onboarding-proto-${i + 1}`));
  }
  await page.goto(proto('payvo-admin-v3.html'));
  await page.locator('.nav-item', { hasText: 'Confirmations' }).click();
  await page.screenshot(shot('proto-confirmations'));

  await adminSignIn(page);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const m = await ctx.newPage();
  await merchantFromInvite(page, m, { email: 'visual@techstore.sg', legalName: 'TechStore Pte Ltd', country: 'SG' });
  for (const [i, name] of steps.entries()) {
    await m.getByRole('button', { name: new RegExp(name.replace(/[/&]/g, '.')) }).click();
    await m.getByRole('heading', { level: 1 }).waitFor();
    await m.screenshot(shot(`onboarding-app-${i + 1}`));
  }
  await ctx.close();
  await page.goto(`${ADMIN}/confirmations`);
  await page.screenshot(shot('app-confirmations'));
});
