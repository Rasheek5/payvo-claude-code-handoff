import { expect, test } from '@playwright/test';
import { ADMIN, MERCHANT, ROOT, adminSignIn, mailCount, otpOf, setupPathOf, typeOtp, waitForMail } from './helpers';

test.describe.configure({ mode: 'serial' });

test('admin login: wrong password, then password + emailed code', async ({ page }) => {
  await page.goto(`${ADMIN}/`);
  await expect(page).toHaveURL(`${ADMIN}/login`);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();

  // Client-side validation.
  await page.getByRole('button', { name: 'Sign In →' }).click();
  await expect(page.getByText('Please enter a valid email address')).toBeVisible();

  await page.getByLabel('Email Address').fill(ROOT.email);
  await page.getByLabel('Password', { exact: true }).fill('Wrong-Password9!');
  await page.getByRole('button', { name: 'Sign In →' }).click();
  await expect(page.getByText('Incorrect email or password. Please try again.')).toBeVisible();

  await page.getByLabel('Password', { exact: true }).fill(ROOT.password);
  const before = await mailCount(ROOT.email);
  await page.getByRole('button', { name: 'Sign In →' }).click();
  await expect(page.getByText(`Enter the 6-digit code we emailed to ${ROOT.email}`)).toBeVisible();
  await expect(page.getByText('Resend code')).toHaveCount(0); // 30 s cooldown

  const code = otpOf(await waitForMail(ROOT.email, 'otp', before));
  const wrong = code === '000000' ? '111111' : '000000';
  await typeOtp(page, wrong);
  await expect(page.getByText(/Incorrect code\. Please try again\. 4 attempts remaining\./)).toBeVisible();

  await typeOtp(page, code);
  await expect(page).toHaveURL(`${ADMIN}/`);
  await expect(page.getByRole('heading', { name: 'Signed in as Arjun Mehta' })).toBeVisible();

  // Signed-in users skip the login page; sign out returns to it.
  await page.goto(`${ADMIN}/login`);
  await expect(page).toHaveURL(`${ADMIN}/`);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`${ADMIN}/login`);
  await page.goto(`${ADMIN}/`);
  await expect(page).toHaveURL(`${ADMIN}/login`);
});

test('admin invite -> setup page (password, email code) -> signed in', async ({ page, request }) => {
  await adminSignIn(page);
  // No team UI until Phase 2: invite through the API with the signed-in session.
  const res = await page.request.post(`${ADMIN}/api/admin/team/invites`, { data: { email: 'mei@payvo.io', role: 'OPERATIONS' } });
  expect(res.status()).toBe(201);
  const path = setupPathOf(await waitForMail('mei@payvo.io', 'admin-invite'));
  await page.context().clearCookies();

  await page.goto(`${ADMIN}${path}`);
  await expect(page.getByRole('heading', { name: 'Create your password' })).toBeVisible();
  await expect(page.locator('.left-meta')).toContainText('Arjun Mehta');
  await expect(page.locator('.left-meta')).toContainText('Operations');
  await expect(page.getByLabel('Email Address')).toHaveValue('mei@payvo.io');

  // Password policy is enforced in the UI (all four rules).
  await page.getByLabel('First Name *').fill('Mei');
  await page.getByLabel('Last Name *').fill('Lim');
  await page.getByLabel('New Password *').fill('weakpassword');
  await expect(page.locator('.pw-str-lbl')).toHaveText('Weak');
  await page.getByLabel('Confirm Password *').fill('weakpassword');
  await page.getByRole('button', { name: 'Continue →' }).click();
  await expect(page.getByText(/Password needs an uppercase letter, a number, a special character/)).toBeVisible();

  await page.getByLabel('New Password *').fill('Str0ng-Password!');
  await expect(page.locator('.pw-str-lbl')).toHaveText('Strong');
  await page.getByLabel('Confirm Password *').fill('Str0ng-Password!');
  const before = await mailCount('mei@payvo.io');
  await page.getByRole('button', { name: 'Continue →' }).click();
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();

  await typeOtp(page, otpOf(await waitForMail('mei@payvo.io', 'otp', before)));
  await expect(page.getByRole('heading', { name: 'Admin account activated!' })).toBeVisible();
  await expect(page.getByText('Added to team as Operations')).toBeVisible();
  await expect(page.getByText(/Recovery codes/)).toHaveCount(0);
  await page.getByRole('link', { name: 'Open Admin Panel →' }).click();
  await expect(page.getByRole('heading', { name: 'Signed in as Mei Lim' })).toBeVisible();

  // The link is single-use.
  await page.goto(`${ADMIN}${path}`);
  await expect(page.getByRole('heading', { name: 'This link has already been used' })).toBeVisible();
  void request;
});

test('merchant invite -> setup with profile step -> merchant app', async ({ page }) => {
  await adminSignIn(page);
  const res = await page.request.post(`${ADMIN}/api/admin/merchants/invites`, {
    data: { email: 'owner@kopi.sg', legalName: 'Kopi Pte Ltd', country: 'SG' },
  });
  expect(res.status()).toBe(201);
  const path = setupPathOf(await waitForMail('owner@kopi.sg', 'merchant-invite'));

  await page.goto(`${MERCHANT}${path}`);
  await expect(page.locator('.left-meta')).toContainText('Kopi Pte Ltd');
  await expect(page.locator('.prog-bar')).toContainText('Your Profile');
  await page.getByLabel('First Name *').fill('Ann');
  await page.getByLabel('Last Name *').fill('Tan');
  await page.getByLabel('New Password *').fill('Kopi-Owner-2026!');
  await page.getByLabel('Confirm Password *').fill('Kopi-Owner-2026!');
  const before = await mailCount('owner@kopi.sg');
  await page.getByRole('button', { name: 'Continue →' }).click();
  await typeOtp(page, otpOf(await waitForMail('owner@kopi.sg', 'otp', before)));

  await expect(page.getByRole('heading', { name: 'Tell us about your business' })).toBeVisible();
  await expect(page.getByLabel('Business Legal Name *')).toHaveValue('Kopi Pte Ltd');
  await page.getByLabel('Job Title').fill('Director');
  await page.getByLabel('Expected Monthly Volume').selectOption('500K_1M');
  await page.getByLabel('How did you hear about Payvo?').selectOption('PARTNER');
  await page.getByRole('button', { name: 'Continue →' }).click();
  await expect(page.getByRole('heading', { name: "You're all set!" })).toBeVisible();
  await page.getByRole('link', { name: 'Start Onboarding →' }).click();
  await expect(page).toHaveURL(`${MERCHANT}/`);
  await expect(page.getByRole('heading', { name: 'Signed in as Ann Tan' })).toBeVisible();

  // The merchant session is not an admin session. (Locally both apps share the localhost
  // cookie jar, so drop the admin cookie from the earlier sign-in; in prod they are separate hosts.)
  await page.context().clearCookies({ name: 'payvo_admin_sid' });
  await page.goto(`${ADMIN}/`);
  await expect(page).toHaveURL(`${ADMIN}/login`);
});

test('forgot password -> reset link -> new password -> sign in', async ({ page }) => {
  await page.goto(`${MERCHANT}/login`);
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: /Forgot your/ })).toBeVisible();
  await page.getByLabel('Email Address').fill('owner@kopi.sg');
  await page.getByRole('button', { name: 'Send Reset Link →' }).click();
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();
  await expect(page.getByText(/Resend in 0:\d\d/)).toBeVisible();

  const path = setupPathOf(await waitForMail('owner@kopi.sg', 'password-reset'));
  await page.goto(`${MERCHANT}${path}`);
  await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
  await expect(page.getByLabel('First Name *')).toHaveCount(0);
  await page.getByLabel('New Password *').fill('Kopi-Reset-2026!');
  await page.getByLabel('Confirm Password *').fill('Kopi-Reset-2026!');
  await page.getByRole('button', { name: 'Continue →' }).click();
  await expect(page.getByRole('heading', { name: 'Password updated!' })).toBeVisible();
  await waitForMail('owner@kopi.sg', 'password-changed');

  await page.getByRole('link', { name: 'Back to Sign In →' }).click();
  await expect(page).toHaveURL(`${MERCHANT}/login`);
  await page.getByLabel('Email Address').fill('owner@kopi.sg');
  await page.getByLabel('Password', { exact: true }).fill('Kopi-Reset-2026!');
  const before = await mailCount('owner@kopi.sg');
  await page.getByRole('button', { name: 'Sign In →' }).click();
  await typeOtp(page, otpOf(await waitForMail('owner@kopi.sg', 'otp', before)));
  await expect(page.getByRole('heading', { name: 'Signed in as Ann Tan' })).toBeVisible();
});

test('unknown email on forgot shows the same screen (no account enumeration)', async ({ page }) => {
  await page.goto(`${ADMIN}/login`);
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByLabel('Admin Email Address').fill('ghost@payvo.io');
  await page.getByRole('button', { name: 'Send Reset Link →' }).click();
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();
});

test('invalid setup link', async ({ page }) => {
  await page.goto(`${ADMIN}/setup/not-a-real-token`);
  await expect(page.getByRole('heading', { name: 'This link is not valid' })).toBeVisible();
});
