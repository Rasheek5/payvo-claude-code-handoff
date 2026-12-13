import { expect, test } from '@playwright/test';
import { ADMIN, CHECKOUT, SUPPORT, adminSignIn, mailCount, waitForMail } from './helpers';

/**
 * Billing (Phase 7). Runs after onboarding.spec, whose approved merchant (Lumen Goods, Growth,
 * annual) has a subscription and an open invoice. Adds no payment routes: online invoice
 * payment is covered by the API tests; here the invoice is settled by bank transfer.
 */
test.describe.configure({ mode: 'serial' });

const OWNER = 'owner@lumen.sg';

test('subscriptions: MRR, plans, edit a plan price, and the subscription table', async ({ page }) => {
  await adminSignIn(page);
  await page.goto(`${ADMIN}/subscriptions`);
  await expect(page.getByRole('heading', { level: 1, name: 'Subscriptions' })).toBeVisible();

  // Annual SGD 3,990 counts as 3,990 / 12 = 332.50 a month.
  await expect(page.locator('.sc', { hasText: 'MRR' })).toContainText('SGD 332.50');
  const row = page.getByRole('row', { name: /Lumen Goods Pte Ltd/ });
  await expect(row).toContainText('Growth');
  await expect(row).toContainText('SGD 3,990.00');
  await expect(row).toContainText('Annual');
  await expect(row).toContainText('Active');

  const growth = page.locator('.plan-tile', { hasText: 'Growth' });
  await expect(growth).toContainText('SGD399/mo');
  await expect(growth).toContainText('1 subscriber');
  await page.getByRole('switch', { name: 'Show annual prices' }).click();
  await expect(growth).toContainText('SGD3,990/yr');

  // Edit Plan: a new SGD price (applies to new subscriptions only).
  await page.getByRole('button', { name: 'Edit Growth plan' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Growth Plan' });
  await dialog.getByLabel('SGD monthly price').fill('419');
  await dialog.getByLabel('SGD annual price').fill('');
  await dialog.getByRole('button', { name: 'Save Plan' }).click();
  await expect(page.getByText('Growth updated')).toBeVisible();
  await expect(growth).toContainText('SGD4,190/yr');
  await expect(row).toContainText('SGD 3,990.00');
});

test('invoices: the pay link, then marking a bank transfer paid', async ({ page, browser }) => {
  const issued = await waitForMail(OWNER, 'invoice-issued');
  const link = /(https?:\/\/\S+\/i\/inv_\S+)/.exec(issued.text)![1]!;
  expect(link.startsWith(`${CHECKOUT}/i/`)).toBe(true);

  // The merchant's invoice page (no login). No SG payment route exists in this run.
  const ctx = await browser.newContext();
  const m = await ctx.newPage();
  await m.goto(link);
  await expect(m.getByTestId('invoice-amount')).toHaveText('3,990.00');
  await expect(m.getByText('Lumen Goods Pte Ltd')).toBeVisible();
  await expect(m.getByText('Growth plan · Annual')).toBeVisible();
  await expect(m.getByText(/Online payment is not available/)).toBeVisible();

  await adminSignIn(page);
  await page.goto(`${ADMIN}/subscriptions?tab=invoices&status=open`);
  const row = page.getByRole('row', { name: /Lumen Goods Pte Ltd/ });
  await expect(row).toContainText('Open');
  await row.getByRole('button', { name: 'Mark paid' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Mark Paid' }).click();
  await expect(dialog.getByText('Add the transfer reference')).toBeVisible();
  await dialog.getByLabel('Reference *').fill('DBS-TRF-55120');
  const before = await mailCount(OWNER);
  await dialog.getByRole('button', { name: 'Mark Paid' }).click();
  await expect(page.getByText(/marked paid · receipt emailed/)).toBeVisible();
  await waitForMail(OWNER, 'invoice-paid', before);

  await page.goto(`${ADMIN}/subscriptions?tab=invoices&status=paid`);
  await expect(page.getByRole('row', { name: /Lumen Goods Pte Ltd/ })).toContainText('Bank transfer');

  await m.reload();
  await expect(m.locator('.inv-status')).toContainText('Paid');
  await expect(m.getByRole('button', { name: /^Pay / })).toHaveCount(0);
  await ctx.close();
});

test('support sees subscriptions and invoices read-only', async ({ page }) => {
  await adminSignIn(page, SUPPORT.email, SUPPORT.password);
  await page.goto(`${ADMIN}/subscriptions`);
  await expect(page.getByRole('row', { name: /Lumen Goods Pte Ltd/ })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Add Subscription' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Edit/ })).toHaveCount(0);
  await page.goto(`${ADMIN}/subscriptions?tab=invoices`);
  await expect(page.getByRole('button', { name: 'Mark paid' })).toHaveCount(0);
});
