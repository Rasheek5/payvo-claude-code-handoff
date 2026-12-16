import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, startApp, type TestApp } from './harness.js';

let t: TestApp;
let root: string;
const PW = 'Correct-Horse9!';

beforeAll(async () => {
  t = await startApp();
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
  root = await login(t, 'admin', 'root@payvo.io');
});
afterAll(() => t?.close());

describe('admin invite -> setup (pw -> 2fa -> ok)', () => {
  it('runs the full flow and lands signed in', async () => {
    const inv = await t.req('POST', '/admin/team/invites', { email: 'Finance@Payvo.io', role: 'FINANCE' }, root);
    expect(inv.status).toBe(201);
    expect(inv.body).toMatchObject({ email: 'finance@payvo.io', role: 'FINANCE', status: 'INVITED' });
    expect((await t.req('POST', '/admin/team/invites', { email: 'finance@payvo.io', role: 'SUPPORT' }, root)).body.code).toBe('EMAIL_TAKEN');

    const token = t.tokenFor('finance@payvo.io');
    expect(t.email.lastTo('finance@payvo.io')!.text).toContain('48 hours');

    const info = await t.req('GET', `/auth/setup/${token}`);
    expect(info.body).toMatchObject({
      type: 'admin',
      realm: 'admin',
      role: 'Finance',
      invitedBy: 'root@payvo.io',
      merchant: null,
      steps: ['pw', '2fa', 'ok'],
      currentStep: 'pw',
    });

    // Cannot log in yet.
    expect((await t.req('POST', '/auth/admin/login', { email: 'finance@payvo.io', password: PW })).status).toBe(401);
    // Cannot skip the password step.
    expect((await t.req('POST', `/auth/setup/${token}/otp/verify`, { challengeId: 'x', code: '123456' })).body.code).toBe('SETUP_STEP_ORDER');

    const weak = await t.req('POST', `/auth/setup/${token}/password`, { password: 'short' });
    expect(weak.status).toBe(400);
    expect(weak.body.issues.length).toBeGreaterThanOrEqual(3);

    // Invites need a name.
    const noName = await t.req('POST', `/auth/setup/${token}/password`, { password: PW });
    expect(noName.body.issues.map((i: { path: string }) => i.path)).toEqual(['firstName', 'lastName']);

    const pw = await t.req('POST', `/auth/setup/${token}/password`, { password: PW, firstName: 'Mei', lastName: 'Lim' });
    expect(pw.body).toMatchObject({ next: '2fa', resendInSeconds: 30 });
    expect((await t.req('GET', `/auth/setup/${token}`)).body.currentStep).toBe('2fa');

    // A login OTP challenge cannot be used against a setup token.
    const loginChallenge = await t.req('POST', '/auth/admin/login', { email: 'root@payvo.io', password: PW });
    const cross = await t.req('POST', `/auth/setup/${token}/otp/verify`, { challengeId: loginChallenge.body.challengeId, code: t.otpFor('root@payvo.io') });
    expect(cross.body.code).toBe('OTP_NOT_FOUND');

    const ok = await t.req('POST', `/auth/setup/${token}/otp/verify`, { challengeId: pw.body.challengeId, code: t.otpFor('finance@payvo.io') });
    expect(ok.status).toBe(200);
    expect(ok.body.next).toBe('ok');
    expect(ok.body.user).toMatchObject({ role: 'FINANCE', status: 'ACTIVE', fullName: 'Mei Lim' });

    const me = await t.req('GET', '/auth/admin/me', undefined, ok.cookie);
    expect(me.body.permissions.team).toBe('none');
    expect((await t.req('GET', `/auth/setup/${token}`)).body.code).toBe('TOKEN_USED');

    // Normal login now works.
    await login(t, 'admin', 'finance@payvo.io');
  });

  it('invite links expire after 48 h', async () => {
    await t.req('POST', '/admin/team/invites', { email: 'late@payvo.io', role: 'SUPPORT' }, root);
    const token = t.tokenFor('late@payvo.io');
    t.clock.advance(48 * 3600 + 1);
    const r = await t.req('GET', `/auth/setup/${token}`);
    expect(r.status).toBe(410);
    expect(r.body.code).toBe('TOKEN_EXPIRED');
    root = await login(t, 'admin', 'root@payvo.io'); // keep a fresh admin session
  });

  it('rejects unknown tokens', async () => {
    expect((await t.req('GET', '/auth/setup/not-a-real-token')).body.code).toBe('TOKEN_INVALID');
  });
});

describe('merchant invite -> setup (pw -> 2fa -> profile -> ok)', () => {
  it('runs the full flow, marks Email Opened, then lands signed in to merchant', async () => {
    const inv = await t.req('POST', '/admin/merchants/invites', { email: 'owner@kopi.sg', legalName: 'Kopi Pte Ltd', country: 'SG' }, root);
    expect(inv.status).toBe(201);
    const token = t.tokenFor('owner@kopi.sg');
    expect(t.email.lastTo('owner@kopi.sg')!.text).toContain('72 hours');

    const info = await t.req('GET', `/auth/setup/${token}`);
    expect(info.body).toMatchObject({
      type: 'merchant',
      role: 'Account Owner',
      merchant: { legalName: 'Kopi Pte Ltd', country: 'SG' },
      steps: ['pw', '2fa', 'profile', 'ok'],
    });
    expect((await t.prisma.merchant.findUniqueOrThrow({ where: { id: inv.body.merchantId } })).status).toBe('EMAIL_OPENED');

    const pw = await t.req('POST', `/auth/setup/${token}/password`, { password: PW, firstName: 'Ann', lastName: 'Tan' });
    const profile = { legalName: 'Kopi Holdings Pte Ltd', country: 'SG', monthlyVolume: '100K_500K', jobTitle: 'Director', phone: '' };
    // Profile before 2FA is refused.
    expect((await t.req('POST', `/auth/setup/${token}/profile`, profile)).body.code).toBe('SETUP_STEP_ORDER');

    const v = await t.req('POST', `/auth/setup/${token}/otp/verify`, { challengeId: pw.body.challengeId, code: t.otpFor('owner@kopi.sg') });
    expect(v.body).toEqual({ next: 'profile' });
    expect(v.cookie).toBe('');

    const done = await t.req('POST', `/auth/setup/${token}/profile`, profile);
    expect(done.body).toMatchObject({ next: 'ok', user: { fullName: 'Ann Tan', status: 'ACTIVE', merchantId: inv.body.merchantId } });
    expect(await t.prisma.merchant.findUniqueOrThrow({ where: { id: inv.body.merchantId } })).toMatchObject({
      legalName: 'Kopi Holdings Pte Ltd',
      expectedMonthlyVolume: '100K_500K',
      referralSource: null,
    });
    expect(await t.prisma.merchantUser.findUniqueOrThrow({ where: { id: inv.body.userId } })).toMatchObject({ jobTitle: 'Director', phone: null });
    const me = await t.req('GET', '/auth/merchant/me', undefined, done.cookie);
    expect(me.status).toBe(200);
    // The invited user holds the merchant's locked Owner role: full access to the merchant app.
    expect(me.body).toMatchObject({ role: { name: 'Owner', isOwner: true }, permissions: { team: 'edit', apiKeys: 'edit' }, merchant: { id: inv.body.merchantId } });
    const roles = await t.prisma.merchantRole.findMany({ where: { merchantId: inv.body.merchantId }, orderBy: { name: 'asc' } });
    expect(roles.map((r) => r.name)).toEqual(['Admin', 'Developer', 'Finance', 'Owner', 'Viewer']);
    // A merchant session never opens admin routes.
    expect((await t.req('GET', '/admin/audit-log', undefined, done.cookie)).status).toBe(401);
  });
});

describe('forgot password -> reset (pw -> ok)', () => {
  it('does not reveal unknown emails', async () => {
    const before = t.email.sent.length;
    const r = await t.req('POST', '/auth/admin/forgot', { email: 'ghost@payvo.io' });
    expect(r.status).toBe(202);
    expect(t.email.sent.length).toBe(before);
  });

  it('resets the password, revokes sessions, and is single-use', async () => {
    await t.createActiveAdmin('reset@payvo.io', 'OPERATIONS');
    const session = await login(t, 'admin', 'reset@payvo.io');

    await t.req('POST', '/auth/admin/forgot', { email: 'reset@payvo.io' });
    const first = t.tokenFor('reset@payvo.io');
    t.clock.advance(1);
    await t.req('POST', '/auth/admin/forgot', { email: 'reset@payvo.io' });
    const token = t.tokenFor('reset@payvo.io');
    expect(first).not.toBe(token);
    // Only the newest link works.
    expect((await t.req('GET', `/auth/setup/${first}`)).body.code).toBe('TOKEN_USED');

    expect((await t.req('GET', `/auth/setup/${token}`)).body).toMatchObject({ type: 'reset', invitedBy: 'Self-service reset', steps: ['pw', 'ok'] });
    const r = await t.req('POST', `/auth/setup/${token}/password`, { password: 'Brand-New-Pass7' });
    expect(r.body).toEqual({ next: 'ok' });
    expect(t.email.lastTo('reset@payvo.io')!.template).toBe('password-changed');

    expect((await t.req('GET', '/auth/admin/me', undefined, session)).status).toBe(401);
    expect((await t.req('POST', `/auth/setup/${token}/password`, { password: 'Another-Pass77!' })).body.code).toBe('TOKEN_USED');
    expect((await t.req('POST', '/auth/admin/login', { email: 'reset@payvo.io', password: PW })).status).toBe(401);
    await login(t, 'admin', 'reset@payvo.io', 'Brand-New-Pass7');
  });

  it('reset links expire after 15 minutes', async () => {
    await t.req('POST', '/auth/admin/forgot', { email: 'root@payvo.io' });
    const token = t.tokenFor('root@payvo.io');
    t.clock.advance(15 * 60 + 1);
    expect((await t.req('GET', `/auth/setup/${token}`)).body.code).toBe('TOKEN_EXPIRED');
  });
});

describe('audit log', () => {
  it('records actions with actor and IP, and pages newest first', async () => {
    const r = await t.req('GET', '/admin/audit-log?limit=5', undefined, root);
    expect(r.status).toBe(200);
    expect(r.body.data).toHaveLength(5);
    expect(r.body.nextCursor).toBeTypeOf('string');
    const ids = r.body.data.map((e: { id: string }) => BigInt(e.id));
    expect([...ids].sort((a, b) => (b > a ? 1 : -1))).toEqual(ids);

    const invites = await t.req('GET', '/admin/audit-log?action=admin.invite', undefined, root);
    expect(invites.body.data[0]).toMatchObject({ actorType: 'ADMIN', entityType: 'AdminUser', ip: '127.0.0.1' });

    const auth = await t.req('GET', '/admin/audit-log?actionPrefix=auth.&limit=200', undefined, root);
    expect(auth.body.data.length).toBeGreaterThan(0);
    expect(auth.body.data.every((e: { action: string }) => e.action.startsWith('auth.'))).toBe(true);
    const loginEmails = auth.body.data.filter((e: { action: string }) => e.action === 'auth.login').map((e: { actorEmail: string }) => e.actorEmail);
    expect(loginEmails).toEqual(expect.arrayContaining(['root@payvo.io', 'reset@payvo.io']));

    const all = JSON.stringify((await t.prisma.auditLog.findMany()).map((e) => [e.before, e.after]));
    expect(all).not.toMatch(/passwordHash|Correct-Horse/);
  });

  it('is append-only at the database level', async () => {
    const e = await t.prisma.auditLog.findFirstOrThrow();
    await expect(t.prisma.auditLog.update({ where: { id: e.id }, data: { action: 'tampered' } })).rejects.toThrow(/append-only/);
    await expect(t.prisma.auditLog.delete({ where: { id: e.id } })).rejects.toThrow(/append-only/);
  });
});
