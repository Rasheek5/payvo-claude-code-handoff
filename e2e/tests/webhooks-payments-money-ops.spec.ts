import { expect, test, type APIRequestContext } from '@playwright/test';
import { ADMIN, API, SHOP, adminSignIn } from './helpers';

/**
 * Phase 8: risk review, refunds, mandates, reports and the insight pages. Runs after
 * vendors-routing (which expects an empty Mapper) in file order. Self-contained: its own
 * test processor for Thailand cards and Singapore eGIRO, and its own merchant, so it does not
 * depend on (or disturb) the other specs' routes.
 */
test.describe.configure({ mode: 'serial' });

let merchantId = '';
let merchantKey = '';

const merchantApi = (api: APIRequestContext, path: string, data: object) =>
  api.post(`${API}${path}`, {
    headers: { authorization: `Bearer ${merchantKey}`, 'idempotency-key': `e2e-${Date.now()}-${Math.random()}` },
    data,
  });

test('a held payment waits for review, then the customer pays; staff refund part of it', async ({ page, context }) => {
  await adminSignIn(page);
  const call = async (path: string, data: object, method: 'post' | 'put' | 'patch' = 'post') => {
    const res = await page.request[method](`${ADMIN}/api${path}`, { data });
    expect(res.ok(), `${method} ${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const vendor = await call('/admin/vendors', { name: 'Payvo Test TH', slug: 'payvo-test-th', adapter: 'simulator', countries: ['TH', 'SG'], methods: ['cards', 'egiro'] });
  await call(`/admin/vendors/${vendor.id}/credentials`, { label: 'Test', type: 'test', keyId: 'sim_th', secret: 'sim_secret_th' });
  await call(`/admin/vendors/${vendor.id}/fees`, { fees: [{ method: 'cards', percent: '2.0', fixed: '0', currency: 'THB' }, { method: 'egiro', percent: '0.5', fixed: '0', currency: 'SGD' }] }, 'put');
  await call(`/admin/vendors/${vendor.id}`, { status: 'ACTIVE' }, 'patch');
  await call('/admin/routing/rules', { country: 'TH', method: 'cards', currency: 'THB', primaryVendorId: vendor.id, fallbackVendorId: null });
  await call('/admin/routing/rules', { country: 'SG', method: 'egiro', currency: 'SGD', primaryVendorId: vendor.id, fallbackVendorId: null });
  await call('/admin/payment-methods', { country: 'TH', method: 'cards', enabled: true }, 'put');
  await call('/admin/payment-methods', { country: 'SG', method: 'egiro', enabled: true }, 'put');
  ({ merchantId } = await call('/admin/merchants/invites', { email: 'pay@siam-crafts.th', legalName: 'Siam Crafts Co', country: 'TH' }));
  merchantKey = (await call(`/admin/merchants/${merchantId}/api-keys`, { label: 'Shop', mode: 'test' })).secret;

  // Compliance-style rule, added in the UI: large THB orders are held for review.
  await page.goto(`${ADMIN}/risk`);
  await page.getByRole('button', { name: '+ Add Rule' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Name *').fill('Large THB order');
  await modal.getByLabel('Risk score *').fill('80');
  await modal.getByLabel('Currency').selectOption('THB');
  await modal.getByLabel('Amount', { exact: true }).fill('10000');
  await modal.getByRole('button', { name: 'Add Rule' }).click();
  await expect(page.getByRole('row', { name: /Large THB order/ })).toContainText('Amount at least THB 10,000.00');

  // The customer pays THB 12,000 by card: the payment is held before reaching the vendor.
  const res = await merchantApi(page.request, '/v1/checkout/sessions', { amount: 1_200_000, currency: 'THB', country: 'TH', reference: 'SC-88', customerEmail: 'nok@example.th', successUrl: `${SHOP}/thanks`, cancelUrl: `${SHOP}/cart` });
  expect(res.status()).toBe(201);
  const shopper = await context.newPage();
  await shopper.goto((await res.json()).url);
  await shopper.getByRole('button', { name: /Credit \/ Debit Card/ }).click();
  await expect(shopper.getByText('Confirming your payment…')).toBeVisible();
  await expect(shopper.getByRole('button', { name: 'Waiting for approval…' })).toBeDisabled();

  // Staff approve it in Confirmations → Payments.
  await page.goto(`${ADMIN}/confirmations?tab=payments`);
  const card = page.locator('.conf-card', { hasText: 'Siam Crafts Co' });
  await expect(card).toContainText('High Risk');
  await expect(card).toContainText('Large THB order');
  await card.getByRole('button', { name: '✓ Approve' }).click();
  await page.getByRole('dialog').getByLabel('Note').fill('Repeat wholesale buyer');
  await page.getByRole('button', { name: 'Approve Payment' }).click();
  await expect(page.getByText('Approved · sent to Payvo Test TH')).toBeVisible();

  // The checkout carries on by itself; the customer pays with a test card.
  await expect(shopper.getByLabel('Card Number')).toBeVisible({ timeout: 10_000 });
  await shopper.getByLabel('Card Number').fill('4242424242424242');
  await shopper.getByLabel('Expiry Date').fill('1234');
  await shopper.getByLabel('CVV / CVC').fill('123');
  await shopper.getByLabel('Cardholder Name').fill('Nok Chai');
  await shopper.getByRole('button', { name: /^Pay THB 12,000\.00 securely$/ }).click();
  await expect(shopper.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
  const paymentId = (await shopper.getByTestId('payment-id').textContent())!;
  await shopper.close();

  // Finance refunds THB 2,000 from the payment's detail.
  await page.goto(`${ADMIN}/merchants/${merchantId}?tab=payments`);
  await page.getByRole('button', { name: paymentId }).click();
  const detail = page.getByRole('dialog');
  await expect(detail).toContainText('Held for review');
  await expect(detail).toContainText('Repeat wholesale buyer');
  await detail.getByRole('button', { name: '↩ Refund' }).click();
  await detail.getByLabel('Amount (THB) *').fill('2000');
  await detail.getByRole('button', { name: 'Refund THB 2000' }).click();
  await expect(detail.locator('.attempts').first()).toContainText('THB 2,000.00');
  await expect(detail).toContainText('Succeeded');
  await expect(detail).toContainText('THB 2,000.00');

  await page.goto(`${ADMIN}/refunds`);
  await expect(page.getByRole('row', { name: /Siam Crafts Co/ })).toContainText('THB 2,000.00');
});

test('a customer authorises an eGIRO mandate; the merchant charges it', async ({ page }) => {
  await adminSignIn(page);
  const created = await merchantApi(page.request, '/v1/mandates', { method: 'egiro', currency: 'SGD', maxAmount: 50_000, frequency: 'monthly', reference: 'PLAN-7', customerEmail: 'li@example.sg', returnUrl: `${SHOP}/account` });
  expect(created.status(), await created.text()).toBe(201);
  const mandate = await created.json();

  await page.goto(mandate.url);
  await expect(page.getByText('Mandate Details')).toBeVisible();
  await expect(page.getByTestId('mandate-max')).toHaveText('500.00');
  await expect(page.getByRole('button', { name: 'Select your bank' })).toBeDisabled();
  await page.getByRole('radio', { name: 'DBS Bank' }).click();
  await page.getByRole('button', { name: 'Continue to DBS Bank' }).click();
  await expect(page.getByText('Waiting for DBS Bank…')).toBeVisible();
  await page.getByRole('button', { name: '✓ Approve' }).click();
  await expect(page.getByText('Direct debit set up')).toBeVisible();

  const charge = await merchantApi(page.request, '/v1/payments', { amount: 29_900, currency: 'SGD', country: 'SG', method: 'egiro', reference: 'PLAN-7-JAN', mandateId: mandate.id });
  expect(await charge.json()).toMatchObject({ status: 'succeeded', mandateId: mandate.id });

  await page.goto(`${ADMIN}/mandates?mode=test`);
  const row = page.getByRole('row', { name: new RegExp(mandate.id) });
  await expect(row).toContainText('Active');
  await expect(row).toContainText('1 charge');
  await expect(row).toContainText('DBS Bank');
});

test('dashboard, live activity and reports', async ({ page }) => {
  await adminSignIn(page);
  await expect(page.getByText('Transaction Volume')).toBeVisible();
  await page.goto(`${ADMIN}/?mode=test`);
  await expect(page.getByText('Vendor Health Status')).toBeVisible();
  await expect(page.getByText('Payvo Test TH').first()).toBeVisible();

  await page.goto(`${ADMIN}/live?mode=test`);
  await expect(page.locator('.act-item', { hasText: 'Siam Crafts Co' }).first()).toBeVisible();
  await page.getByRole('link', { name: 'Revenue & Costs' }).click();
  await expect(page.getByText('Vendor processing costs')).toBeVisible();

  await page.goto(`${ADMIN}/analytics?mode=test`);
  await expect(page.getByText('Top Payment Methods')).toBeVisible();

  await page.goto(`${ADMIN}/reports`);
  await page.getByRole('button', { name: 'Test' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Refunds CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^payvo-refunds-test-\d{4}-\d{2}-01-to-\d{4}-\d{2}-\d{2}\.csv$/);
  await expect(page.getByText(/Refunds: \d+ rows? downloaded/)).toBeVisible();
});

test('Finance adds a payout provider and makes it the default for a currency', async ({ page }) => {
  await adminSignIn(page);
  await page.goto(`${ADMIN}/settlements?mode=test`);
  await page.getByRole('link', { name: 'Payout providers' }).click();
  await expect(page.getByText('No payout providers yet.')).toBeVisible();

  await page.getByRole('button', { name: '+ Add provider' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Provider', { exact: true }).selectOption('simulator');
  await expect(modal.getByRole('radio', { name: 'Live mode' })).toBeDisabled();
  await modal.getByLabel('Name *').fill('Test payouts');
  await modal.getByRole('button', { name: 'Add provider' }).click();
  await expect(page.getByText('Test payouts added')).toBeVisible();

  const row = page.getByRole('row', { name: /Test payouts/ });
  await expect(row).toContainText('Payvo Test Payouts');
  const sgd = page.getByLabel('Default payout provider for Test SGD');
  await expect(sgd).toHaveValue('');
  await sgd.selectOption({ label: 'Test payouts' });
  await expect(page.getByText('Test SGD default saved')).toBeVisible();
  await expect(sgd).toHaveValue(/^pop_/);

  await row.getByRole('switch', { name: 'Test payouts active' }).click();
  await expect(page.getByText('Test payouts deactivated')).toBeVisible();
  await expect(page.getByText('Every currency is paid by manual bank transfer.')).toBeVisible();
});
