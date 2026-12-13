import { expect, test } from '@playwright/test';
import { ADMIN, SUPPORT, adminSignIn } from './helpers';

test.describe.configure({ mode: 'serial' });

test('vendor: create, credentials, activate, fees', async ({ page }) => {
  await adminSignIn(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Vendors' }).click();
  await page.getByRole('button', { name: '+ Add Vendor' }).click();

  const form = page.getByRole('dialog', { name: 'Add vendor' });
  await form.getByLabel('Name').fill('Stripe SG');
  await expect(form.getByLabel('Slug')).toHaveValue('stripe-sg');
  await form.getByRole('button', { name: 'Create vendor' }).click();
  await expect(form.getByText('Choose at least one country')).toBeVisible();
  await form.getByRole('checkbox', { name: /Singapore/ }).check();
  await form.getByRole('checkbox', { name: /^Cards/ }).check();
  await form.getByRole('checkbox', { name: /^PayNow/ }).check();
  await expect(form.getByRole('checkbox', { name: /^UPI/ })).toHaveCount(0); // not offered in SG
  await form.getByRole('button', { name: 'Create vendor' }).click();

  await expect(page).toHaveURL(/\/vendors\/[^/?]+$/);
  await expect(page.getByRole('heading', { name: /Stripe SG/ })).toBeVisible();
  await expect(page.locator('.ph-sub')).toContainText('Draft');
  await expect(page.getByText('/webhooks/vendors/stripe-sg')).toBeVisible();

  // Activation needs a credential.
  await page.getByRole('button', { name: 'Activate' }).click();
  await expect(page.getByRole('status')).toHaveText('Add an active credential before activating this vendor');

  // Credentials: wrong format, then a good one, then a connection test.
  await page.getByRole('link', { name: /^Credentials/ }).click();
  await expect(page.getByText('No credentials yet.')).toBeVisible();
  await page.getByRole('button', { name: '+ Add credential' }).click();
  const cred = page.getByRole('dialog', { name: 'Add Stripe credential' });
  await cred.getByLabel('Label').fill('Sandbox');
  await cred.getByRole('radio', { name: 'Live' }).check();
  await cred.getByLabel('Publishable key').fill('pk_test_51Abc');
  await cred.getByLabel('Secret key').fill('sk_test_51AbcDEFghij');
  await cred.getByRole('button', { name: 'Save credential' }).click();
  await expect(cred.getByText(/should start with pk_live_/)).toBeVisible();
  await cred.getByRole('radio', { name: 'Test' }).check();
  await cred.getByRole('button', { name: 'Save credential' }).click();
  await expect(cred).toBeHidden();

  const row = page.getByRole('row').filter({ hasText: 'Sandbox' });
  await expect(row).toContainText('pk_test_51Abc');
  await expect(row).toContainText('••••ghij');
  await expect(page.locator('body')).not.toContainText('sk_test_51AbcDEFghij');
  await row.getByRole('button', { name: 'Test' }).click();
  await expect(page.getByRole('status')).toContainText('Connected to Stripe SG');
  await expect(row).toContainText('OK');

  await page.getByRole('button', { name: 'Activate' }).click();
  await expect(page.locator('.ph-sub')).toContainText('Active');

  // Fees.
  await page.getByRole('link', { name: /^Fees/ }).click();
  // One row per method and payment currency; "+ Add fee" fills local-currency rows first.
  const addFee = page.getByRole('button', { name: '+ Add fee' });
  await addFee.click();
  await page.getByLabel('cards SGD percent').fill('3.4');
  await page.getByLabel('cards SGD fixed fee').fill('0.5');
  await addFee.click();
  await page.getByLabel('paynow SGD percent').fill('150');
  await page.getByRole('button', { name: 'Save fees' }).click();
  await expect(page.getByText('Use a percentage like 2.9 (max 4 decimals)')).toBeVisible();
  await page.getByLabel('paynow SGD percent').fill('0.25');
  // A cards fee for USD payments, then a duplicate SGD cards row that the server refuses.
  const feeRow = (n: number) => page.locator('tbody tr').nth(n);
  await addFee.click();
  await feeRow(2).getByLabel('Fee 3 method').selectOption('cards');
  await feeRow(2).getByLabel(/currency$/).selectOption('USD');
  await page.getByLabel('cards USD percent').fill('3.9');
  await addFee.click();
  await feeRow(3).getByLabel('Fee 4 method').selectOption('cards');
  await feeRow(3).getByLabel(/currency$/).selectOption('SGD');
  await feeRow(3).getByLabel('cards SGD percent').fill('1');
  await page.getByRole('button', { name: 'Save fees' }).click();
  await expect(page.getByText('One fee per method and currency')).toBeVisible();
  await page.getByRole('button', { name: 'Remove cards SGD fee' }).last().click();
  await page.getByRole('button', { name: 'Save fees' }).click();
  await expect(page.getByRole('status')).toHaveText('Fee schedule saved');
  await page.reload();
  await expect(page.getByLabel('cards SGD fixed fee')).toHaveValue('0.50');
  await expect(page.getByLabel('cards USD percent')).toHaveValue('3.9');

  // Overview reflects the work.
  await page.getByRole('link', { name: 'Overview' }).click();
  await expect(page.locator('.sc').filter({ hasText: 'Fee from' })).toContainText('0.25%');
  await expect(page.locator('.sc').filter({ hasText: 'Uptime' })).toContainText('100%');

  await page.getByRole('link', { name: '← All vendors' }).click();
  await expect(page.getByRole('link', { name: 'Stripe SG, Active' })).toContainText('paynow');
});

test('pay methods and mapper: enable, route, test the route', async ({ page }) => {
  await adminSignIn(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Pay Methods' }).click();
  const paynow = page.getByRole('switch', { name: 'PayNow in Singapore' });
  await expect(paynow).toHaveAttribute('aria-checked', 'false');
  await paynow.click();
  await expect(page.getByRole('status')).toHaveText('PayNow in Singapore enabled');
  await expect(paynow).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.mtr').filter({ hasText: 'PayNow' })).toContainText('No routing rule');

  await page.getByRole('navigation').getByRole('link', { name: 'Mapper' }).click();
  await expect(page.getByText('No routing rules yet.')).toBeVisible();

  // Before a rule exists, the tester explains why.
  await page.getByRole('button', { name: 'Test route' }).click();
  const tester = page.getByRole('dialog', { name: 'Test route' });
  await tester.getByLabel('Method').selectOption('paynow');
  await tester.getByRole('button', { name: 'Test' }).click();
  await expect(tester.getByText('No routing rule for this combination')).toBeVisible();
  await tester.getByRole('button', { name: 'Done' }).click();

  await page.getByRole('button', { name: '+ Add Rule' }).click();
  const ruleForm = page.getByRole('dialog', { name: 'Add routing rule' });
  await ruleForm.getByLabel('Method').selectOption('paynow');
  await ruleForm.getByLabel('Primary vendor').selectOption({ label: 'Stripe SG' });
  await ruleForm.getByRole('button', { name: 'Add rule' }).click();
  await expect(ruleForm).toBeHidden();
  const rule = page.getByRole('listitem', { name: 'Singapore PayNow SGD' });
  await expect(rule).toContainText('Stripe SG');
  await expect(rule).toContainText('No fallback');

  await page.getByRole('button', { name: 'Test route' }).click();
  await tester.getByLabel('Method').selectOption('paynow');
  await tester.getByRole('button', { name: 'Test' }).click();
  await expect(tester.getByRole('status', { name: 'Route result' })).toContainText('1. Stripe SG');
  await tester.getByRole('button', { name: 'Done' }).click();

  // Disabling the rule is reflected by the tester.
  await rule.getByRole('switch').click();
  await expect(page.getByRole('status')).toHaveText('Rule disabled');
  await page.getByRole('button', { name: 'Test route' }).click();
  await tester.getByLabel('Method').selectOption('paynow');
  await tester.getByRole('button', { name: 'Test' }).click();
  await expect(tester.getByText('The routing rule is turned off')).toBeVisible();
  await tester.getByRole('button', { name: 'Done' }).click();

  await page.getByRole('navigation').getByRole('link', { name: 'Pay Methods' }).click();
  await expect(page.locator('.mtr').filter({ hasText: 'PayNow' })).toContainText('No routing rule'); // rule is off
});

test('support role sees vendors and routing read-only', async ({ page }) => {
  await adminSignIn(page, SUPPORT.email, SUPPORT.password);
  await page.goto(`${ADMIN}/vendors`);
  await expect(page.getByRole('link', { name: /Stripe SG/ })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Add Vendor' })).toHaveCount(0);
  await page.getByRole('link', { name: /Stripe SG/ }).click();
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await page.goto(`${ADMIN}/mapper`);
  await expect(page.getByRole('button', { name: '+ Add Rule' })).toHaveCount(0);
  await expect(page.getByRole('listitem', { name: 'Singapore PayNow SGD' })).toContainText('Off');
  await page.goto(`${ADMIN}/methods`);
  await expect(page.getByRole('switch', { name: 'PayNow in Singapore' })).toBeDisabled();
});
