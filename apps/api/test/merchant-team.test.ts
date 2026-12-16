import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OWNER_PERMISSIONS } from '@payvo/schemas';
import { login, startApp, type TestApp } from './harness.js';

/** Merchant panel → Team & Roles: teammates, custom roles, and the Owner guardrails. */
let t: TestApp;
let owner: string;
let admin: string;
let merchantId: string;
const PW = 'Correct-Horse9!';
const roles: Record<string, string> = {};

const viewOnly = Object.fromEntries(Object.keys(OWNER_PERMISSIONS).map((m) => [m, 'view']));

/** Accepts a teammate invite through the set-up page and signs them in. */
async function accept(email: string): Promise<string> {
  const token = t.tokenFor(email);
  const info = (await t.req('GET', `/auth/setup/${token}`)).body;
  expect(info).toMatchObject({ type: 'member', realm: 'merchant', steps: ['pw', '2fa', 'ok'], invitedBy: 'Wei Lim', merchant: { legalName: 'Lumen Goods Pte Ltd' } });
  const pw = await t.req('POST', `/auth/setup/${token}/password`, { password: PW, firstName: 'Ana', lastName: 'Cruz' });
  const ok = await t.req('POST', `/auth/setup/${token}/otp/verify`, { challengeId: pw.body.challengeId, code: t.otpFor(email) });
  expect(ok.body).toMatchObject({ next: 'ok', user: { status: 'ACTIVE' } });
  return login(t, 'merchant', email);
}

beforeAll(async () => {
  t = await startApp();
  const m = await t.createActiveMerchant('owner@lumen.sg', 'Lumen Goods Pte Ltd');
  merchantId = m.id;
  await t.prisma.merchant.update({ where: { id: merchantId }, data: { status: 'APPROVED' } });
  owner = await login(t, 'merchant', 'owner@lumen.sg');
  for (const r of (await t.req('GET', '/merchant/roles', undefined, owner)).body) roles[r.name] = r.id;
});
afterAll(() => t?.close());

describe('teammates', () => {
  it('an Owner invites a teammate, who sets up an account with that role', async () => {
    const res = await t.req('POST', '/merchant/team/invites', { email: 'admin@lumen.sg', role: roles.Admin }, owner);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ email: 'admin@lumen.sg', role: roles.Admin, status: 'INVITED', inviteExpiresAt: expect.any(String) });
    expect(t.email.lastTo('admin@lumen.sg')?.template).toBe('member-invite');

    admin = await accept('admin@lumen.sg');
    const me = (await t.req('GET', '/auth/merchant/me', undefined, admin)).body;
    expect(me.role).toMatchObject({ name: 'Admin', isOwner: false });
    expect(await t.prisma.auditLog.count({ where: { action: 'merchant_user.invited', merchantId } })).toBe(1);
  });

  it('the same email can’t be invited twice', async () => {
    const res = await t.req('POST', '/merchant/team/invites', { email: 'admin@lumen.sg', role: roles.Viewer }, owner);
    expect(res.body.code).toBe('EMAIL_TAKEN');
  });

  it('only Owners grant or touch the Owner role', async () => {
    const grant = await t.req('POST', '/merchant/team/invites', { email: 'co@lumen.sg', role: roles.Owner }, admin);
    expect(grant.status).toBe(403);
    const ownerId = (await t.prisma.merchantUser.findUniqueOrThrow({ where: { email: 'owner@lumen.sg' } })).id;
    expect((await t.req('PATCH', `/merchant/team/${ownerId}`, { status: 'SUSPENDED' }, admin)).status).toBe(403);
    expect((await t.req('POST', '/merchant/team/invites', { email: 'co@lumen.sg', role: roles.Owner }, owner)).status).toBe(201);
  });

  it('nobody changes themselves; an Owner can step another Owner down', async () => {
    const ownerId = (await t.prisma.merchantUser.findUniqueOrThrow({ where: { email: 'owner@lumen.sg' } })).id;
    expect((await t.req('PATCH', `/merchant/team/${ownerId}`, { role: roles.Viewer }, owner)).body.code).toBe('SELF_CHANGE_FORBIDDEN');

    // Since the acting Owner is always active, the last Owner can only be lost by changing yourself.
    await accept('co@lumen.sg');
    const coId = (await t.prisma.merchantUser.findUniqueOrThrow({ where: { email: 'co@lumen.sg' } })).id;
    expect((await t.req('PATCH', `/merchant/team/${coId}`, { role: roles.Viewer }, owner)).body.role).toBe(roles.Viewer);
  });

  it('suspending signs the teammate out at once', async () => {
    const adminId = (await t.prisma.merchantUser.findUniqueOrThrow({ where: { email: 'admin@lumen.sg' } })).id;
    expect((await t.req('PATCH', `/merchant/team/${adminId}`, { status: 'SUSPENDED' }, owner)).body.status).toBe('SUSPENDED');
    expect((await t.req('GET', '/merchant/team', undefined, admin)).status).toBe(401);
  });

  it('invites can be resent and revoked; the revoked email can be invited again', async () => {
    const inv = (await t.req('POST', '/merchant/team/invites', { email: 'temp@lumen.sg', role: roles.Viewer }, owner)).body;
    expect((await t.req('POST', `/merchant/team/${inv.id}/invite/resend`, undefined, owner)).status).toBe(200);
    expect((await t.req('DELETE', `/merchant/team/${inv.id}/invite`, undefined, owner)).status).toBe(204);
    expect((await t.req('POST', '/merchant/team/invites', { email: 'temp@lumen.sg', role: roles.Viewer }, owner)).status).toBe(201);
  });

  it('one merchant can’t see or change another’s team', async () => {
    const other = await t.createActiveMerchant('owner@other.sg', 'Other Shop Pte Ltd');
    await t.prisma.merchant.update({ where: { id: other.id }, data: { status: 'APPROVED' } });
    const otherOwner = await login(t, 'merchant', 'owner@other.sg');
    const emails = (await t.req('GET', '/merchant/team', undefined, otherOwner)).body.map((m: { email: string }) => m.email);
    expect(emails).toEqual(['owner@other.sg']);
    const adminId = (await t.prisma.merchantUser.findUniqueOrThrow({ where: { email: 'admin@lumen.sg' } })).id;
    expect((await t.req('PATCH', `/merchant/team/${adminId}`, { status: 'ACTIVE' }, otherOwner)).status).toBe(404);
    // Nor give someone a role from another merchant.
    expect((await t.req('POST', '/merchant/team/invites', { email: 'x@other.sg', role: roles.Viewer }, otherOwner)).body.code).toBe('VALIDATION_FAILED');
  });
});

describe('custom roles', () => {
  it('creates, renames and deletes a role; changes apply to its holders at once', async () => {
    const created = await t.req('POST', '/merchant/roles', { name: 'Support desk', permissions: viewOnly }, owner);
    expect(created.status).toBe(201);
    expect((await t.req('POST', '/merchant/roles', { name: 'Support desk', permissions: viewOnly }, owner)).body.code).toBe('NAME_TAKEN');

    await t.req('POST', '/merchant/team/invites', { email: 'desk@lumen.sg', role: created.body.id }, owner);
    const desk = await accept('desk@lumen.sg');
    expect((await t.req('GET', '/merchant/refunds', undefined, desk)).status).toBe(200);
    await t.req('PATCH', `/merchant/roles/${created.body.id}`, { name: 'Support desk', permissions: { ...viewOnly, refunds: 'none' } }, owner);
    expect((await t.req('GET', '/merchant/refunds', undefined, desk)).status).toBe(403);

    const inUse = await t.req('DELETE', `/merchant/roles/${created.body.id}`, undefined, owner);
    expect(inUse.body.code).toBe('ROLE_IN_USE');
    const deskId = (await t.prisma.merchantUser.findUniqueOrThrow({ where: { email: 'desk@lumen.sg' } })).id;
    await t.req('PATCH', `/merchant/team/${deskId}`, { role: roles.Viewer }, owner);
    expect((await t.req('DELETE', `/merchant/roles/${created.body.id}`, undefined, owner)).status).toBe(204);
  });

  it('the Owner role is locked and roles need every module', async () => {
    expect((await t.req('PATCH', `/merchant/roles/${roles.Owner}`, { name: 'Boss', permissions: viewOnly }, owner)).body.code).toBe('INVALID_STATE');
    expect((await t.req('DELETE', `/merchant/roles/${roles.Owner}`, undefined, owner)).body.code).toBe('INVALID_STATE');
    expect((await t.req('POST', '/merchant/roles', { name: 'Partial', permissions: { dashboard: 'view' } }, owner)).status).toBe(400);
  });

  it('roles without Team access can’t see or change the team', async () => {
    const viewer = await login(t, 'merchant', 'desk@lumen.sg');
    expect((await t.req('GET', '/merchant/team', undefined, viewer)).status).toBe(403);
    expect((await t.req('POST', '/merchant/roles', { name: 'Nope', permissions: viewOnly }, viewer)).status).toBe(403);
  });
});
