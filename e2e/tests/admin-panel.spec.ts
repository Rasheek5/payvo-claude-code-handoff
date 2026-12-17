import { expect, test, type Page } from '@playwright/test';
import { ADMIN, SUPPORT, adminSignIn, adminSignOut, setupPathOf, waitForMail } from './helpers';

test.describe.configure({ mode: 'serial' });

const row = (page: Page, text: string) => page.getByRole('row').filter({ hasText: text });

test('shell: grouped navigation, breadcrumb, and not-found page', async ({ page }) => {
  await adminSignIn(page);
  const nav = page.getByRole('navigation');
  for (const group of ['Overview', 'Management', 'Infrastructure', 'System']) {
    await expect(nav.getByRole('list', { name: group })).toBeVisible();
  }
  await nav.getByRole('link', { name: 'Risk Rules' }).click();
  await expect(page).toHaveURL(`${ADMIN}/risk`);
  await expect(page.getByRole('link', { name: 'Risk Rules' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('list', { name: 'Breadcrumb' })).toContainText('Risk Rules');
  await expect(page.getByRole('heading', { name: 'Risk Rules' })).toBeVisible();

  await nav.getByRole('link', { name: 'Dev Sandbox' }).click();
  await expect(page).toHaveURL(`${ADMIN}/sandbox`);
  await expect(page.getByRole('heading', { name: 'Dev Sandbox' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Merchant' }).or(page.getByText('No merchants yet'))).toBeVisible();

  await page.goto(`${ADMIN}/no-such-page`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('team: invite, edit role, suspend, resend and revoke an invite', async ({ page }) => {
  await adminSignIn(page);
  await page.getByRole('link', { name: 'Team & Roles' }).click();
  await expect(row(page, 'root@payvo.io')).toContainText('You');
  await expect(row(page, 'root@payvo.io').getByRole('button')).toHaveCount(0); // no self-edit

  // Invite.
  await page.getByRole('button', { name: '+ Invite Admin' }).click();
  const invite = page.getByRole('dialog', { name: 'Invite admin' });
  await invite.getByLabel('Work email').fill('not-an-email');
  await invite.getByRole('button', { name: 'Send invite' }).click();
  await expect(invite.getByRole('alert')).toBeVisible();
  await invite.getByLabel('Work email').fill('lee@payvo.io');
  await invite.getByLabel('Full name').fill('Lee Wong');
  await invite.getByLabel('Role').selectOption('FINANCE');
  await invite.getByRole('button', { name: 'Send invite' }).click();
  await expect(invite).toBeHidden();
  await expect(page.getByRole('status')).toHaveText('Invite sent to lee@payvo.io');
  await expect(row(page, 'lee@payvo.io')).toContainText('Finance');
  await expect(row(page, 'lee@payvo.io')).toContainText('Invited');
  const firstLink = setupPathOf(await waitForMail('lee@payvo.io', 'admin-invite'));

  // Status filter.
  await page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: 'Invited' }).click();
  await expect(page.locator('tbody tr').first()).toContainText('lee@payvo.io');
  await expect(row(page, 'root@payvo.io')).toHaveCount(0);
  await page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: 'All' }).click();

  // Resend issues a new link; the old one stops working.
  await row(page, 'lee@payvo.io').getByRole('button', { name: 'Resend' }).click();
  await expect(page.getByRole('status')).toHaveText('Invite re-sent to lee@payvo.io');
  await expect.poll(async () => setupPathOf(await waitForMail('lee@payvo.io', 'admin-invite'))).not.toBe(firstLink);

  // Revoke.
  await row(page, 'lee@payvo.io').getByRole('button', { name: 'Revoke' }).click();
  await page.getByRole('dialog', { name: 'Revoke invite?' }).getByRole('button', { name: 'Revoke invite' }).click();
  await expect(row(page, 'lee@payvo.io')).toHaveCount(0);

  // Edit an active member: change role, then suspend.
  await row(page, SUPPORT.email).getByRole('button', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit member' });
  await expect(edit.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await edit.getByLabel('Role').selectOption('COMPLIANCE');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(row(page, SUPPORT.email)).toContainText('Compliance');

  await row(page, SUPPORT.email).getByRole('button', { name: 'Edit' }).click();
  await edit.getByLabel('Role').selectOption('SUPPORT');
  await edit.getByLabel('Suspended').check();
  await expect(edit.getByText(/signs support@payvo.io out everywhere/)).toBeVisible();
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(row(page, SUPPORT.email)).toContainText('Suspended');

  // Reactivate for the following tests.
  await row(page, SUPPORT.email).getByRole('button', { name: 'Edit' }).click();
  await edit.getByLabel('Active').check();
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(row(page, SUPPORT.email)).toContainText('Active');

  // Read-only permission matrix.
  const matrix = page.getByRole('table', { name: 'Super Admin permissions' });
  const perm = (table: typeof matrix, module: string, col: 1 | 2) => table.getByRole('row', { name: new RegExp(`^${module}`) }).getByRole('cell').nth(col).getByRole('img');
  await expect(perm(matrix, 'API Keys', 2)).toHaveAccessibleName('Allowed');
  await page.getByRole('group', { name: 'Show permissions for role' }).getByRole('button', { name: 'Support' }).click();
  await expect(page.getByText('Support is a placeholder role')).toBeVisible();
  const support = page.getByRole('table', { name: 'Support permissions' });
  await expect(perm(support, 'API Keys', 1)).toHaveAccessibleName('Not allowed');
  await expect(perm(support, 'Merchants', 1)).toHaveAccessibleName('Allowed');
});

test('api keys: create shows the secret once, then rotate and revoke', async ({ page }) => {
  await adminSignIn(page);
  await page.getByRole('link', { name: 'API Keys' }).click();
  await expect(page.getByText('No API keys yet.')).toBeVisible();

  await page.getByRole('button', { name: '+ Create Key' }).click();
  const create = page.getByRole('dialog', { name: 'Create API key' });
  await create.getByRole('checkbox', { name: 'Read payments' }).uncheck();
  await create.getByRole('button', { name: 'Create key' }).click();
  await expect(create.getByText('Required')).toBeVisible();
  await expect(create.getByText('Choose at least one scope')).toBeVisible();
  await create.getByLabel('Label').fill('Ledger sync');
  await create.getByRole('radio', { name: 'Live' }).check();
  await expect(create.getByText(/can move real money/)).toBeVisible();
  await create.getByRole('checkbox', { name: 'Read payments' }).check();
  await create.getByRole('checkbox', { name: 'Read reports' }).check();
  await create.getByRole('button', { name: 'Create key' }).click();

  const reveal = page.getByRole('dialog', { name: 'API key created' });
  const secret = (await reveal.getByTestId('revealed-secret').textContent())!;
  expect(secret).toMatch(/^pvk_live_/);
  await page.keyboard.press('Escape'); // not dismissible until acknowledged
  await expect(reveal).toBeVisible();
  await reveal.getByRole('button', { name: "I've saved the secret" }).click();

  const keyRow = row(page, 'Ledger sync');
  await expect(keyRow).toContainText(`pvk_live_…${secret.slice(-4)}`);
  await expect(keyRow).toContainText('2 scopes');
  await expect(keyRow).toContainText('Active');
  await expect(page.locator('body')).not.toContainText(secret);

  // Rotate: new secret, old key revoked.
  await keyRow.getByRole('button', { name: 'Rotate' }).click();
  await page.getByRole('dialog', { name: 'Rotate API key?' }).getByRole('button', { name: 'Rotate key' }).click();
  const rotated = page.getByRole('dialog', { name: 'Key rotated' });
  const newSecret = (await rotated.getByTestId('revealed-secret').textContent())!;
  expect(newSecret).not.toBe(secret);
  await rotated.getByRole('button', { name: "I've saved the secret" }).click();
  await expect(row(page, `…${secret.slice(-4)}`)).toContainText('Revoked');
  await expect(row(page, `…${newSecret.slice(-4)}`)).toContainText('Active');

  // Revoke the new one.
  await row(page, `…${newSecret.slice(-4)}`).getByRole('button', { name: 'Revoke' }).click();
  await page.getByRole('dialog', { name: 'Revoke API key?' }).getByRole('button', { name: 'Revoke key' }).click();
  await expect(row(page, `…${newSecret.slice(-4)}`)).toContainText('Revoked');

  // Type filter.
  await page.getByRole('group', { name: 'Filter by type' }).getByRole('button', { name: 'Sandbox' }).click();
  await expect(page.getByText('No keys of this type.')).toBeVisible();
});

test('audit log lists recent actions, filters by area, and pages', async ({ page }) => {
  await adminSignIn(page);
  await page.getByRole('link', { name: 'Audit Log' }).click();
  await expect(row(page, 'api_key.revoked').first()).toContainText('root@payvo.io');
  await page.getByRole('group', { name: 'Filter by area' }).getByRole('button', { name: 'Team' }).click();
  await expect(page.getByRole('cell', { name: 'admin.invite_revoked' })).toBeVisible();
  await expect(page.getByRole('cell', { name: /^api_key\./ })).toHaveCount(0);
  await row(page, 'admin.update').first().getByText('View').click();
  await expect(row(page, 'admin.update').first().locator('pre')).toContainText('"before"');
  // Cursor paging itself is covered by the API integration tests.
});

test('support role: restricted navigation and no access to team or keys', async ({ page }) => {
  await adminSignIn(page, SUPPORT.email, SUPPORT.password);
  const nav = page.getByRole('navigation');
  await expect(nav.getByRole('link', { name: 'Merchants' })).toBeVisible();
  for (const hidden of ['Team & Roles', 'API Keys', 'Settlements', 'Audit Log', 'Settings']) {
    await expect(nav.getByRole('link', { name: hidden })).toHaveCount(0);
  }
  await page.goto(`${ADMIN}/team`);
  await expect(page.getByRole('heading', { name: "You don't have access to this page" })).toBeVisible();
  await page.goto(`${ADMIN}/api-keys`);
  await expect(page.getByRole('heading', { name: "You don't have access to this page" })).toBeVisible();
  // The API enforces it too.
  expect((await page.request.get(`${ADMIN}/api/admin/api-keys`)).status()).toBe(403);
  await adminSignOut(page);
});
