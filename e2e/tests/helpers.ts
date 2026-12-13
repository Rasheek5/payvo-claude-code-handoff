import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const ADMIN = 'http://localhost:3101';
export const MERCHANT = 'http://localhost:3102';
export const CHECKOUT = 'http://localhost:3103';
export const API = 'http://127.0.0.1:4100';
export const ROOT = { email: 'root@payvo.io', password: 'Correct-Horse9!' };
export const SUPPORT = { email: 'support@payvo.io', password: 'Correct-Horse9!' };

interface Mail {
  to: string;
  template: string;
  text: string;
}

async function mails(to: string): Promise<Mail[]> {
  return (await fetch(`http://127.0.0.1:4199/emails?to=${encodeURIComponent(to)}`)).json() as Promise<Mail[]>;
}

/** Waits for the newest email of `template` to `to` that arrived after `after` emails. */
export async function waitForMail(to: string, template: string, after = 0): Promise<Mail> {
  let found: Mail | undefined;
  await expect
    .poll(async () => {
      const list = await mails(to);
      found = list.slice(after).filter((m) => m.template === template).at(-1);
      return !!found;
    })
    .toBe(true);
  return found!;
}

export const mailCount = async (to: string) => (await mails(to)).length;
export const otpOf = (m: Mail) => /\b(\d{6})\b/.exec(m.text)![1]!;
export const setupPathOf = (m: Mail) => new URL(/(https?:\/\/\S+\/setup\/\S+)/.exec(m.text)![1]!).pathname;

export async function typeOtp(page: Page, code: string) {
  await page.getByLabel('Digit 1').focus();
  await page.keyboard.type(code);
}

/** Full admin sign-in (password + emailed code). */
export async function adminSignIn(page: Page, email = ROOT.email, password = ROOT.password) {
  await page.goto(`${ADMIN}/login`);
  const before = await mailCount(email);
  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign In →' }).click();
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await typeOtp(page, otpOf(await waitForMail(email, 'otp', before)));
  await expect(page).toHaveURL(`${ADMIN}/`);
}

/** The admin shell shows the signed-in user's name in the sidebar footer. */
export async function expectSignedInAs(page: Page, name: string) {
  await expect(page.locator('.sidebar-footer .user-nm')).toHaveText(name);
}

export async function adminSignOut(page: Page) {
  await page.locator('.sidebar-footer').getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`${ADMIN}/login`);
}

export const SHOP = 'https://shop.example';

/**
 * Hosted checkout in Malaysia through the built-in test processor, plus a merchant with a test
 * key (returned). Needs an admin session on `api`.
 */
export async function seedTestCheckout(api: APIRequestContext): Promise<string> {
  const call = async (path: string, data: object, method: 'post' | 'put' | 'patch' = 'post') => {
    const res = await api[method](`${ADMIN}/api${path}`, { data });
    expect(res.ok(), `${method} ${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const vendor = await call('/admin/vendors', { name: 'Payvo Test MY', slug: 'payvo-test-my', adapter: 'simulator', countries: ['MY'], methods: ['cards', 'fpx'] });
  await call(`/admin/vendors/${vendor.id}/credentials`, { label: 'Test', type: 'test', keyId: 'sim_e2e', secret: 'sim_secret_e2e' });
  await call(`/admin/vendors/${vendor.id}/fees`, { fees: ['cards', 'fpx'].map((method) => ({ method, percent: '1.5', fixed: '0', currency: 'MYR' })) }, 'put');
  await call(`/admin/vendors/${vendor.id}`, { status: 'ACTIVE' }, 'patch');
  for (const method of ['cards', 'fpx']) {
    await call('/admin/routing/rules', { country: 'MY', method, currency: 'MYR', primaryVendorId: vendor.id, fallbackVendorId: null });
    await call('/admin/payment-methods', { country: 'MY', method, enabled: true }, 'put');
  }
  const { merchantId } = await call('/admin/merchants/invites', { email: 'pay@kopi-kl.my', legalName: 'Kopi KL Sdn Bhd', country: 'MY' });
  return (await call(`/admin/merchants/${merchantId}/api-keys`, { label: 'Checkout', mode: 'test' })).secret;
}

/** What a merchant's server does: create a session, then send the customer to its URL. */
export async function createCheckoutSession(api: APIRequestContext, merchantKey: string, body: object = {}) {
  const res = await api.post(`${API}/v1/checkout/sessions`, {
    headers: { authorization: `Bearer ${merchantKey}`, 'idempotency-key': `e2e-${Date.now()}-${Math.random()}` },
    data: { amount: 4_590, currency: 'MYR', country: 'MY', reference: 'KL-1042', description: 'Flat white ×3', successUrl: `${SHOP}/thanks`, cancelUrl: `${SHOP}/cart`, ...body },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as { id: string; url: string };
}

/**
 * Admin (signed in on `admin`) invites a merchant; the owner completes account setup on `page`
 * and lands on onboarding.
 */
export async function merchantFromInvite(admin: Page, page: Page, invite: { email: string; legalName: string; country: string }, password = 'Lumen-Owner-2026!') {
  const res = await admin.request.post(`${ADMIN}/api/admin/merchants/invites`, { data: invite });
  expect(res.status()).toBe(201);
  await page.goto(`${MERCHANT}${setupPathOf(await waitForMail(invite.email, 'merchant-invite'))}`);
  await page.getByLabel('First Name *').fill('Mei');
  await page.getByLabel('Last Name *').fill('Lim');
  await page.getByLabel('New Password *').fill(password);
  await page.getByLabel('Confirm Password *').fill(password);
  const before = await mailCount(invite.email);
  await page.getByRole('button', { name: 'Continue →' }).click();
  await typeOtp(page, otpOf(await waitForMail(invite.email, 'otp', before)));
  await page.getByRole('button', { name: 'Continue →' }).click();
  await page.getByRole('link', { name: 'Start Onboarding →' }).click();
  await expect(page).toHaveURL(`${MERCHANT}/onboarding`);
}
