import { expect, type Page } from '@playwright/test';

export const ADMIN = 'http://localhost:3101';
export const MERCHANT = 'http://localhost:3102';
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
