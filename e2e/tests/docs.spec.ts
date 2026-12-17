import { expect, test } from '@playwright/test';

const DOCS = 'http://localhost:3104';

const PAGES = [
  '/',
  '/quickstart',
  '/authentication',
  '/testing',
  '/checkout',
  '/payments',
  '/webhooks',
  '/refunds',
  '/mandates',
  '/errors',
  '/reference/checkout-sessions',
  '/reference/payments',
  '/reference/refunds',
  '/reference/mandates',
  '/reference/events',
];

test('every docs page renders and runs without browser errors (CSP included)', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(`${page.url()}: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));

  for (const path of PAGES) {
    await page.goto(`${DOCS}${path}`);
    await expect(page.locator('h1')).toBeVisible();
    // Client components hydrated: the sidebar marks the current page.
    await expect(page.locator('.d-side a[aria-current="page"]')).toHaveAttribute('href', path);
  }
  expect(errors).toEqual([]);
});

test('picking a language switches every code sample on the page, and Copy copies it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: DOCS });
  await page.goto(`${DOCS}/reference/payments`);

  const python = page.getByRole('tab', { name: 'Python' });
  await python.first().click();
  for (const tab of await python.all()) await expect(tab).toHaveAttribute('aria-selected', 'true');

  const sample = page.locator('#create-payment .code').first();
  await expect(sample).toContainText('requests.post(');
  await sample.getByRole('button', { name: 'Copy' }).click();
  await expect(sample.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('"Idempotency-Key": "order-1042-attempt-1"');
});

test('openapi.json describes the API for SDK generators', async ({ request }) => {
  const res = await request.get(`${DOCS}/openapi.json`);
  expect(res.ok()).toBe(true);
  const doc = await res.json();
  expect(doc.openapi).toBe('3.1.0');
  expect(Object.keys(doc.paths)).toContain('/v1/payments');
  expect(doc.paths['/v1/payments'].post.requestBody.content['application/json'].schema.required).toEqual(
    expect.arrayContaining(['amount', 'currency', 'country', 'method', 'reference']),
  );
});
