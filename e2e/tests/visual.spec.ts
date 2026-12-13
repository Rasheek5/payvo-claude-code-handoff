/**
 * Captures prototype vs. app screenshots for manual side-by-side review (no assertions).
 * Run: pnpm --filter @payvo/e2e e2e --grep @visual   -> e2e/screenshots/
 */
import { test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { ADMIN, MERCHANT, adminSignIn, mailCount, otpOf, setupPathOf, waitForMail } from './helpers';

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
