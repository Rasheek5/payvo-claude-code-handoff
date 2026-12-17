import { createHmac } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ADMIN, SUPPORT, adminSignIn } from './helpers';

// Specs share one database and run in file order: this one runs after vendors-routing, which
// expects an empty Mapper. It uses India/UPI so it never touches that spec's Singapore setup.
test.describe.configure({ mode: 'serial' });

const sidebar = (page: Page, name: string) => page.getByRole('complementary', { name: 'Main navigation' }).getByRole('link', { name });
const merchantTab = (page: Page, name: RegExp | string) => page.getByRole('navigation', { name: 'Merchant sections' }).getByRole('link', { name });

const API = 'http://127.0.0.1:4100';
const HOOKS = 'http://127.0.0.1:4199/hooks';
const RZP_WEBHOOK_SECRET = 'rzp_whsec_e2e_secret';

interface ReceivedHook {
  headers: Record<string, string>;
  body: string;
}

let merchantKey = '';
let paymentId = '';

/** Razorpay IN / UPI, set up through the admin API (the Vendors and Mapper UIs have their own specs). */
async function seedRazorpay(api: APIRequestContext) {
  const post = async (path: string, data: object, method: 'post' | 'put' | 'patch' = 'post') => {
    const res = await api[method](`${ADMIN}/api${path}`, { data });
    expect(res.ok(), `${method} ${path}: ${await res.text()}`).toBe(true);
    return res.json();
  };
  const vendor = await post('/admin/vendors', { name: 'Razorpay IN', slug: 'razorpay-in', adapter: 'razorpay', countries: ['IN'], methods: ['upi'] });
  await post(`/admin/vendors/${vendor.id}/credentials`, { label: 'Test', type: 'test', keyId: 'rzp_test_e2e', secret: 'rzp_secret_e2e', webhookSecret: RZP_WEBHOOK_SECRET });
  await post(`/admin/vendors/${vendor.id}/fees`, { fees: [{ method: 'upi', percent: '2', fixed: '0', currency: 'INR' }] }, 'put');
  await post(`/admin/vendors/${vendor.id}`, { status: 'ACTIVE' }, 'patch');
  await post('/admin/routing/rules', { country: 'IN', method: 'upi', currency: 'INR', primaryVendorId: vendor.id, fallbackVendorId: null });
  await post('/admin/payment-methods', { country: 'IN', method: 'upi', enabled: true }, 'put');
}

test('merchant integration: invite, issue a key, add a webhook endpoint', async ({ page }) => {
  await adminSignIn(page);
  await seedRazorpay(page.request);

  await sidebar(page, 'Merchants').click();
  await page.getByRole('button', { name: '+ Invite Merchant' }).click();
  const invite = page.getByRole('dialog', { name: 'Invite Merchant' });
  await invite.getByLabel('Business Name *').fill('Chai Point Pvt Ltd');
  await invite.getByLabel('Contact Email *').fill('ops@chaipoint.in');
  await invite.getByLabel('Country *').selectOption('IN');
  await invite.getByRole('button', { name: 'Send Invite →' }).click();
  await expect(page.getByRole('status')).toHaveText('Invite sent to ops@chaipoint.in');
  const row = page.getByRole('row', { name: /Chai Point/ });
  await expect(row).toContainText('Invited');

  await row.getByRole('link', { name: 'View Chai Point Pvt Ltd' }).click();
  await expect(page.getByRole('heading', { name: 'Chai Point Pvt Ltd' })).toBeVisible();

  // API key: live is off until approval; a test key is shown once.
  await merchantTab(page, 'API Keys').click();
  await page.getByRole('button', { name: '+ Generate Key' }).click();
  const gen = page.getByRole('dialog', { name: 'Generate API key' });
  await expect(gen.getByRole('radio', { name: 'Live' })).toBeDisabled();
  await gen.getByLabel('Label').fill('Backend');
  await gen.getByRole('button', { name: 'Generate key' }).click();
  const reveal = page.getByRole('dialog', { name: 'API key created' });
  merchantKey = (await reveal.getByTestId('revealed-secret').textContent())!;
  expect(merchantKey).toMatch(/^pvsk_test_/);
  await reveal.getByRole('button', { name: "I've saved the secret" }).click();
  await expect(page.getByRole('row', { name: /Backend/ })).toContainText(`pvsk_test_…${merchantKey.slice(-4)}`);
  await expect(page.getByRole('row', { name: /Backend/ })).toContainText('Full access');
  await expect(page.getByText(merchantKey)).toHaveCount(0);

  // Webhook endpoint pointing at the E2E receiver.
  await merchantTab(page, 'Webhooks').click();
  await expect(page.getByText('No endpoints.')).toBeVisible();
  await page.getByRole('button', { name: '+ Add Endpoint' }).click();
  const add = page.getByRole('dialog', { name: 'Add webhook endpoint' });
  await add.getByLabel('Endpoint URL').fill(HOOKS);
  await add.getByRole('button', { name: 'Add endpoint' }).click();
  const secret = page.getByRole('dialog', { name: 'Endpoint added' });
  await expect(secret.getByTestId('revealed-secret')).toHaveText(/^whsec_/);
  await secret.getByRole('button', { name: "I've saved the secret" }).click();
  await expect(page.getByRole('row', { name: new RegExp(HOOKS) }).getByRole('switch')).toHaveAttribute('aria-checked', 'true');
});

test('payment: POST /v1/payments, vendor webhook, signed merchant webhook, admin views', async ({ page, request }) => {
  const created = await request.post(`${API}/v1/payments`, {
    headers: { authorization: `Bearer ${merchantKey}`, 'idempotency-key': 'e2e-order-1' },
    data: { amount: 50_000, currency: 'INR', country: 'IN', method: 'upi', reference: 'order-1' },
  });
  expect(created.status()).toBe(201);
  const payment = await created.json();
  expect(payment).toMatchObject({ object: 'payment', status: 'pending', processor: 'razorpay', amount: 50_000 });
  paymentId = payment.id;

  // Razorpay reports the capture; Payvo verifies the signature and moves the payment on.
  await adminSignIn(page);
  const detail = await (await page.request.get(`${ADMIN}/api/admin/payments/${paymentId}`)).json();
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_rzp_1', order_id: detail.vendorReference } } } });
  const signature = createHmac('sha256', RZP_WEBHOOK_SECRET).update(body).digest('hex');
  const hook = await request.post(`${API}/webhooks/vendors/razorpay-in`, {
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': signature, 'x-razorpay-event-id': 'evt_e2e_1' },
    data: body,
  });
  expect(await hook.json()).toEqual({ received: true, result: 'applied' });

  // The worker delivers a signed payment.succeeded to the merchant's endpoint.
  let received: ReceivedHook | undefined;
  await expect
    .poll(async () => {
      const hooks = (await (await request.get(HOOKS)).json()) as ReceivedHook[];
      received = hooks.find((h) => JSON.parse(h.body).data?.id === paymentId);
      return received ? JSON.parse(received.body).type : null;
    })
    .toBe('payment.succeeded');
  expect(received!.headers['payvo-signature']).toMatch(/^t=\d+,v1=[a-f0-9]{64}$/);

  // Admin: payment with stored vendor fee (2% of INR 500.00) and its routing attempt.
  await page.goto(`${ADMIN}/merchants`);
  await page.getByRole('link', { name: 'View Chai Point Pvt Ltd' }).click();
  await merchantTab(page, /^Payments/).click();
  const row = page.getByRole('row', { name: new RegExp(paymentId) });
  await expect(row).toContainText('INR 500.00');
  await expect(row).toContainText('Succeeded');
  await expect(row).toContainText('Razorpay IN');
  await expect(row).toContainText('INR 10.00');
  await row.getByRole('button', { name: paymentId }).click();
  const modal = page.getByRole('dialog', { name: 'INR 500.00' });
  await expect(modal).toContainText('2.0000% + INR 0.00');
  await expect(modal.locator('.attempts')).toContainText('Accepted');
  await modal.getByRole('button', { name: 'Done' }).click();

  // Webhooks screen: the delivery, filterable by status.
  await sidebar(page, 'Webhooks').click();
  await page.getByRole('link', { name: 'Delivered' }).click();
  await expect(page.getByRole('row', { name: /payment\.succeeded/ }).first()).toContainText('Chai Point Pvt Ltd');
  await page.getByRole('link', { name: 'Failed' }).click();
  await expect(page.getByText('No deliveries match these filters.')).toBeVisible();
});

test('support sees merchants and payments, but not keys or webhook controls', async ({ page }) => {
  await adminSignIn(page, SUPPORT.email, SUPPORT.password);
  await sidebar(page, 'Merchants').click();
  await expect(page.getByRole('button', { name: '+ Invite Merchant' })).toHaveCount(0);
  await page.getByRole('link', { name: 'View Chai Point Pvt Ltd' }).click();
  await expect(merchantTab(page, 'API Keys')).toHaveCount(0);
  await merchantTab(page, 'Webhooks').click();
  await expect(page.getByRole('button', { name: '+ Add Endpoint' })).toHaveCount(0);
  await expect(page.getByRole('switch')).toBeDisabled();
});
