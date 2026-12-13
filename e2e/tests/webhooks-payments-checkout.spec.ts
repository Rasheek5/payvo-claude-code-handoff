import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { API, CHECKOUT, SHOP, adminSignIn, createCheckoutSession, seedTestCheckout } from './helpers';

// Specs share one database and run in file order (after vendors-routing, which expects an empty
// Mapper). Malaysia only, through the built-in test processor, so no other spec is affected.
test.describe.configure({ mode: 'serial' });

let merchantKey = '';
const createSession = (api: APIRequestContext, body: object = {}) => createCheckoutSession(api, merchantKey, body);

/** Alerts inside the checkout sheet (Next.js has its own route-announcer alert). */
const alert = (page: Page) => page.getByRole('main', { name: 'Checkout' }).getByRole('alert');
const payButton = (page: Page) => page.getByRole('button', { name: /^Pay MYR 45\.90 securely$/ });

async function fillCard(page: Page, number: string) {
  await page.getByLabel('Card Number').fill(number);
  await page.getByLabel('Expiry Date').fill('1234');
  await page.getByLabel('CVV / CVC').fill('123');
  await page.getByLabel('Cardholder Name').fill('Aisyah Rahman');
}

test('card: a decline, then 3-D Secure and success', async ({ page }) => {
  await adminSignIn(page);
  merchantKey = await seedTestCheckout(page.request);
  await page.context().clearCookies();

  const session = await createSession(page.request);
  expect(session.url).toBe(`${CHECKOUT}/c/${session.id}`);
  await page.goto(session.url);

  await expect(page.getByTestId('test-mode')).toBeVisible();
  await expect(page.getByText('Kopi KL Sdn Bhd')).toBeVisible();
  await expect(page.getByTestId('checkout-amount')).toHaveText('45.90');
  await expect(page.getByText('#KL-1042')).toBeVisible();
  await expect(page.getByRole('button', { name: /Credit \/ Debit Card/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /FPX/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /PayNow|UPI/ })).toHaveCount(0);

  // Only test cards are accepted.
  await page.getByRole('button', { name: /Credit \/ Debit Card/ }).click();
  await fillCard(page, '5555555555554444');
  await payButton(page).click();
  await expect(alert(page)).toHaveText('Use one of the test cards listed above.');

  await fillCard(page, '4000000000000002');
  await payButton(page).click();
  await expect(page.getByText('Processing payment…')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Payment failed' })).toBeVisible();
  await expect(page.getByText('Your bank declined the transaction.')).toBeVisible();

  await page.getByRole('button', { name: 'Try a different card' }).click();
  await fillCard(page, '4000002760003184');
  await payButton(page).click();
  await expect(page.getByText('3D Secure Authentication')).toBeVisible();
  for (const [i, d] of [...'123456'].entries()) await page.getByLabel(`Digit ${i + 1}`).fill(d);
  await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
  const paymentId = (await page.getByTestId('payment-id').textContent())!;
  expect(paymentId).toMatch(/^pay_/);

  // The merchant sees the session completed by that payment.
  const res = await page.request.get(`${API}/v1/checkout/sessions/${session.id}`, { headers: { authorization: `Bearer ${merchantKey}` } });
  expect(await res.json()).toMatchObject({ status: 'complete', paymentId });

  // Reloading shows the receipt again; the button returns to the store.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
  await page.route(`${SHOP}/**`, (r) => r.fulfill({ body: 'Thanks!' }));
  await page.getByRole('button', { name: 'Return to Kopi KL Sdn Bhd →' }).click();
  await page.waitForURL(`${SHOP}/thanks`);
});

test('FPX: pick a bank and pay', async ({ page }) => {
  const session = await createSession(page.request, { methods: ['fpx'] });
  await page.goto(session.url);
  await page.getByRole('button', { name: /FPX/ }).click();

  await page.getByRole('button', { name: 'Continue to Bank' }).click();
  await expect(alert(page)).toHaveText('Select your bank to continue');
  await page.getByLabel('Search bank').fill('cimb');
  await expect(page.getByRole('radio')).toHaveCount(1);
  await page.getByRole('radio', { name: 'CIMB Clicks' }).click();
  await expect(page.getByText("CIMB Clicks selected — you will be redirected to your bank's login page")).toBeVisible();
  await page.getByRole('button', { name: 'Continue to Bank' }).click();
  await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
  await expect(page.getByText('FPX', { exact: true })).toBeVisible();
});

test('unknown links and cancelling', async ({ page }) => {
  await page.goto(`${CHECKOUT}/c/cs_AAAAAAAAAAAAAAAAAAAA`);
  await expect(page.getByRole('heading', { name: 'Checkout not found' })).toBeVisible();

  const session = await createSession(page.request);
  await page.goto(session.url);
  await page.route(`${SHOP}/**`, (r) => r.fulfill({ body: 'Cart' }));
  await page.getByRole('button', { name: 'Cancel and return to Kopi KL Sdn Bhd' }).click();
  await page.waitForURL(`${SHOP}/cart`);
});
