import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TeamService } from '../src/team/team.service.js';
import { login, startApp, type TestApp } from './harness.js';

let t: TestApp;
let root: string;
let rootId: string;

beforeAll(async () => {
  t = await startApp();
  rootId = (await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN')).id;
  await t.createActiveAdmin('ops@payvo.io', 'OPERATIONS');
  root = await login(t, 'admin', 'root@payvo.io');
});
afterAll(() => t?.close());

const invite = (email: string, role = 'SUPPORT') => t.req('POST', '/admin/team/invites', { email, role }, root);

describe('GET /admin/team', () => {
  it('lists members with invite expiry for pending invites, filterable by role and status', async () => {
    await invite('new@payvo.io', 'FINANCE');
    const all = await t.req('GET', '/admin/team', undefined, root);
    expect(all.status).toBe(200);
    expect(all.body.map((m: { email: string }) => m.email)).toEqual(['root@payvo.io', 'ops@payvo.io', 'new@payvo.io']);
    const pending = all.body.find((m: { email: string }) => m.email === 'new@payvo.io');
    expect(pending).toMatchObject({ status: 'INVITED', role: 'FINANCE' });
    expect(new Date(pending.inviteExpiresAt).getTime() - t.clock.now().getTime()).toBe(48 * 3600 * 1000);
    expect(pending.passwordHash).toBeUndefined();

    expect((await t.req('GET', '/admin/team?status=INVITED', undefined, root)).body).toHaveLength(1);
    expect((await t.req('GET', '/admin/team?role=OPERATIONS', undefined, root)).body).toHaveLength(1);
    expect((await t.req('GET', '/admin/team?role=NOPE', undefined, root)).status).toBe(400);
  });

  it('requires team:view (Operations has none)', async () => {
    const ops = await login(t, 'admin', 'ops@payvo.io');
    expect((await t.req('GET', '/admin/team', undefined, ops)).status).toBe(403);
  });
});

describe('PATCH /admin/team/:id', () => {
  it('changes role and status, audits before/after, and suspension signs the user out', async () => {
    const target = await t.createActiveAdmin('fin@payvo.io', 'FINANCE');
    const session = await login(t, 'admin', 'fin@payvo.io');

    const r = await t.req('PATCH', `/admin/team/${target.id}`, { role: 'COMPLIANCE', status: 'SUSPENDED' }, root);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ role: 'COMPLIANCE', status: 'SUSPENDED' });
    expect((await t.req('GET', '/auth/admin/me', undefined, session)).status).toBe(401);

    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'admin.update', entityId: target.id } });
    expect(audit).toMatchObject({ before: { role: 'FINANCE', status: 'ACTIVE' }, after: { role: 'COMPLIANCE', status: 'SUSPENDED' } });

    // Reactivate.
    expect((await t.req('PATCH', `/admin/team/${target.id}`, { status: 'ACTIVE' }, root)).body.status).toBe('ACTIVE');
  });

  it('refuses self-changes, empty bodies, unknown ids, and status changes for pending invites', async () => {
    expect((await t.req('PATCH', `/admin/team/${rootId}`, { role: 'SUPPORT' }, root)).body.code).toBe('SELF_CHANGE_FORBIDDEN');
    const ops = await t.prisma.adminUser.findUniqueOrThrow({ where: { email: 'ops@payvo.io' } });
    expect((await t.req('PATCH', `/admin/team/${ops.id}`, {}, root)).status).toBe(400);
    expect((await t.req('PATCH', '/admin/team/nope', { role: 'SUPPORT' }, root)).status).toBe(404);
    const pending = await t.prisma.adminUser.findUniqueOrThrow({ where: { email: 'new@payvo.io' } });
    expect((await t.req('PATCH', `/admin/team/${pending.id}`, { status: 'SUSPENDED' }, root)).body.code).toBe('INVALID_STATE');
    // Role can still be corrected before acceptance.
    expect((await t.req('PATCH', `/admin/team/${pending.id}`, { role: 'SUPPORT' }, root)).body.role).toBe('SUPPORT');
  });

  it('keeps at least one active Super Admin', async () => {
    // Through the API the actor is always another active Super Admin (only they hold team:edit and
    // self-edits are refused), so the guard protects against future role-matrix changes. Exercise it
    // at the service level with a non-Super-Admin actor while root is the only active Super Admin.
    const ops = await t.prisma.adminUser.findUniqueOrThrow({ where: { email: 'ops@payvo.io' } });
    const service = t.app.get(TeamService);
    const actor = { type: 'ADMIN' as const, id: ops.id };
    await expect(service.update(actor, rootId, { role: 'SUPPORT' }, {})).rejects.toMatchObject({ response: { code: 'LAST_SUPER_ADMIN' } });
    await expect(service.update(actor, rootId, { status: 'SUSPENDED' }, {})).rejects.toMatchObject({ response: { code: 'LAST_SUPER_ADMIN' } });

    // With a second active Super Admin the change is allowed.
    const second = await t.createActiveAdmin('second@payvo.io', 'SUPER_ADMIN');
    const secondSession = await login(t, 'admin', 'second@payvo.io');
    expect((await t.req('PATCH', `/admin/team/${rootId}`, { role: 'OPERATIONS' }, secondSession)).status).toBe(200);
    expect((await t.req('PATCH', `/admin/team/${rootId}`, { role: 'SUPER_ADMIN' }, secondSession)).status).toBe(200);
    void second;
  });
});

describe('invites: resend and revoke', () => {
  it('resend issues a new link and invalidates the old one', async () => {
    await invite('resend@payvo.io');
    const first = t.tokenFor('resend@payvo.io');
    const user = await t.prisma.adminUser.findUniqueOrThrow({ where: { email: 'resend@payvo.io' } });
    t.clock.advance(60);
    const r = await t.req('POST', `/admin/team/${user.id}/invite/resend`, undefined, root);
    expect(r.status).toBe(200);
    const second = t.tokenFor('resend@payvo.io');
    expect(second).not.toBe(first);
    expect((await t.req('GET', `/auth/setup/${first}`)).body.code).toBe('TOKEN_USED');
    expect((await t.req('GET', `/auth/setup/${second}`)).status).toBe(200);
  });

  it('revoke removes the pending user so the email can be invited again', async () => {
    await invite('oops@payvo.io');
    const token = t.tokenFor('oops@payvo.io');
    const user = await t.prisma.adminUser.findUniqueOrThrow({ where: { email: 'oops@payvo.io' } });
    expect((await t.req('DELETE', `/admin/team/${user.id}/invite`, undefined, root)).status).toBe(204);
    expect(await t.prisma.adminUser.findUnique({ where: { id: user.id } })).toBeNull();
    expect((await t.req('GET', `/auth/setup/${token}`)).status).toBe(410);
    expect((await invite('oops@payvo.io')).status).toBe(201);
    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'admin.invite_revoked', entityId: user.id } });
    expect(audit.before).toMatchObject({ email: 'oops@payvo.io' });
  });

  it('refuses resend/revoke for members who already accepted', async () => {
    const ops = await t.prisma.adminUser.findUniqueOrThrow({ where: { email: 'ops@payvo.io' } });
    expect((await t.req('POST', `/admin/team/${ops.id}/invite/resend`, undefined, root)).body.code).toBe('INVALID_STATE');
    expect((await t.req('DELETE', `/admin/team/${ops.id}/invite`, undefined, root)).body.code).toBe('INVALID_STATE');
  });
});
