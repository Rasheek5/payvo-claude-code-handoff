import { expect, test, type Page } from '@playwright/test';
import { ADMIN, adminSignIn, mailCount, otpOf, ROOT, typeOtp, waitForMail } from './helpers';

/** Test hook: this browser's session needs a fresh code again, as if 10 minutes had passed. */
async function expireStepUp(page: Page) {
  const sid = (await page.context().cookies(ADMIN)).find((c) => c.name === 'payvo_admin_sid')!.value;
  const r = await fetch(`http://127.0.0.1:4199/expire-step-up?sid=${encodeURIComponent(sid)}`, { method: 'POST' });
  expect(await r.json()).toEqual({ expired: true });
}

test('a sensitive action asks for a fresh emailed code, then goes through', async ({ page }) => {
  await adminSignIn(page);
  await expireStepUp(page);
  await page.getByRole('link', { name: 'API Keys' }).click();
  await page.getByRole('button', { name: '+ Create Key' }).click();
  const create = page.getByRole('dialog', { name: 'Create API key' });
  await create.getByLabel('Label').fill('Step-up check');
  const before = await mailCount(ROOT.email);
  await create.getByRole('button', { name: 'Create key' }).click();

  const confirm = page.getByRole('dialog', { name: 'Confirm it’s you' });
  await expect(confirm).toContainText(ROOT.email);
  const mail = await waitForMail(ROOT.email, 'step-up', before);
  await typeOtp(page, '000000');
  await expect(confirm.getByRole('alert')).toContainText('Incorrect code');
  await typeOtp(page, otpOf(mail));

  // The original action went through without being clicked again.
  await expect(page.getByRole('dialog', { name: 'API key created' })).toBeVisible();
});

test('your sessions: sign out another browser', async ({ page, browser }) => {
  const other = await browser.newPage();
  await adminSignIn(other);
  await adminSignIn(page);

  await page.locator('.sidebar-footer').getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Your sessions' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your sessions' });
  await expect(dialog.getByText('This browser')).toBeVisible();
  await dialog.getByRole('button', { name: 'Sign out all other sessions' }).click();
  await expect(dialog.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);

  await other.reload();
  await expect(other).toHaveURL(`${ADMIN}/login`);
  await other.close();
});
