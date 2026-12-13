import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, startApp, type TestApp } from './harness.js';

let t: TestApp;
const PW = 'Correct-Horse9!';

beforeAll(async () => {
  t = await startApp();
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
  await t.createActiveAdmin('support@payvo.io', 'SUPPORT');
});
afterAll(() => t?.close());

describe('health', () => {
  it('is public', async () => {
    expect((await t.req('GET', '/health')).body).toEqual({ ok: true });
  });
});

describe('login: password + email OTP', () => {
  it('rejects a wrong password with a generic error and audits it', async () => {
    const r = await t.req('POST', '/auth/admin/login', { email: 'root@payvo.io', password: 'Wrong-Password9!' });
    expect(r.status).toBe(401);
    expect(r.body.code).toBe('INVALID_CREDENTIALS');
    const unknown = await t.req('POST', '/auth/admin/login', { email: 'nobody@payvo.io', password: PW });
    expect(unknown.status).toBe(401);
    expect(unknown.body.message).toBe(r.body.message);
    expect(await t.prisma.auditLog.count({ where: { action: 'auth.login_failed' } })).toBe(2);
  });

  it('emails a 6-digit code; correct code sets an httpOnly session cookie', async () => {
    const r1 = await t.req('POST', '/auth/admin/login', { email: 'root@payvo.io', password: PW });
    expect(r1.status).toBe(200);
    expect(r1.body).toMatchObject({ expiresInSeconds: 600, resendInSeconds: 30 });
    expect(r1.cookie).toBe('');
    const code = t.otpFor('root@payvo.io');
    expect(code).toMatch(/^\d{6}$/);

    const r2 = await t.req('POST', '/auth/admin/otp/verify', { challengeId: r1.body.challengeId, code });
    expect(r2.status).toBe(200);
    expect(r2.body.user).toMatchObject({ email: 'root@payvo.io', role: 'SUPER_ADMIN' });
    expect(r2.body.user.passwordHash).toBeUndefined();
    const set = r2.raw.cookies.find((c) => c.name === 'payvo_admin_sid')!;
    expect(set.httpOnly).toBe(true);
    expect(set.sameSite).toBe('Lax');

    const me = await t.req('GET', '/auth/admin/me', undefined, r2.cookie);
    expect(me.status).toBe(200);
    expect(me.body.permissions.team).toBe('edit');

    // The code is single-use.
    const again = await t.req('POST', '/auth/admin/otp/verify', { challengeId: r1.body.challengeId, code });
    expect(again.status).toBe(404);
  });

  it('expires the code after 10 minutes', async () => {
    const r1 = await t.req('POST', '/auth/admin/login', { email: 'root@payvo.io', password: PW });
    const code = t.otpFor('root@payvo.io');
    t.clock.advance(10 * 60 + 1);
    const r2 = await t.req('POST', '/auth/admin/otp/verify', { challengeId: r1.body.challengeId, code });
    expect(r2.status).toBe(410);
    expect(r2.body.code).toBe('OTP_EXPIRED');
  });

  it('enforces the 30 s resend cooldown and invalidates the old code', async () => {
    const r1 = await t.req('POST', '/auth/admin/login', { email: 'root@payvo.io', password: PW });
    const oldCode = t.otpFor('root@payvo.io');
    const early = await t.req('POST', '/auth/admin/otp/resend', { challengeId: r1.body.challengeId });
    expect(early.status).toBe(429);
    expect(early.body).toMatchObject({ code: 'OTP_RESEND_COOLDOWN', retryAfterSeconds: 30 });

    t.clock.advance(30);
    const ok = await t.req('POST', '/auth/admin/otp/resend', { challengeId: r1.body.challengeId });
    expect(ok.status).toBe(200);
    const newCode = t.otpFor('root@payvo.io');
    if (newCode !== oldCode) {
      const stale = await t.req('POST', '/auth/admin/otp/verify', { challengeId: r1.body.challengeId, code: oldCode });
      expect(stale.body.code).toBe('OTP_INVALID');
    }
    const good = await t.req('POST', '/auth/admin/otp/verify', { challengeId: r1.body.challengeId, code: newCode });
    expect(good.status).toBe(200);
  });

  it('locks the challenge after 5 wrong codes', async () => {
    const r1 = await t.req('POST', '/auth/admin/login', { email: 'root@payvo.io', password: PW });
    const real = t.otpFor('root@payvo.io');
    const wrong = real === '000000' ? '111111' : '000000';
    for (let i = 4; i >= 0; i--) {
      const r = await t.req('POST', '/auth/admin/otp/verify', { challengeId: r1.body.challengeId, code: wrong });
      expect(r.body).toMatchObject({ code: 'OTP_INVALID', attemptsRemaining: i });
    }
    const locked = await t.req('POST', '/auth/admin/otp/verify', { challengeId: r1.body.challengeId, code: real });
    expect(locked.status).toBe(429);
    expect(locked.body.code).toBe('OTP_LOCKED');
  });

  it('logout ends the session', async () => {
    const cookie = await login(t, 'admin', 'root@payvo.io');
    expect((await t.req('POST', '/auth/admin/logout', undefined, cookie)).status).toBe(204);
    expect((await t.req('GET', '/auth/admin/me', undefined, cookie)).status).toBe(401);
  });

  it('validates input with field-level issues', async () => {
    const r = await t.req('POST', '/auth/admin/login', { email: 'not-an-email', password: '' });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('VALIDATION_FAILED');
    expect(r.body.issues.map((i: { path: string }) => i.path)).toEqual(expect.arrayContaining(['email', 'password']));
    expect((await t.req('POST', '/auth/nope/login', { email: 'a@b.co', password: 'x' })).status).toBe(400);
  });
});

describe('RBAC and session isolation', () => {
  it('requires a session for admin routes', async () => {
    const r = await t.req('POST', '/admin/team/invites', { email: 'x@payvo.io', role: 'SUPPORT' });
    expect(r.status).toBe(401);
  });

  it('Support (read-only) cannot invite admins or merchants', async () => {
    const cookie = await login(t, 'admin', 'support@payvo.io');
    expect((await t.req('POST', '/admin/team/invites', { email: 'x@payvo.io', role: 'SUPPORT' }, cookie)).status).toBe(403);
    expect(
      (await t.req('POST', '/admin/merchants/invites', { email: 'm@shop.sg', legalName: 'Shop', country: 'SG' }, cookie)).status,
    ).toBe(403);
    expect((await t.req('GET', '/admin/audit-log', undefined, cookie)).status).toBe(403);
  });

  it('an admin cookie is not a merchant session', async () => {
    const cookie = await login(t, 'admin', 'root@payvo.io');
    expect((await t.req('GET', '/auth/merchant/me', undefined, cookie)).status).toBe(401);
  });

  it('suspension takes effect on the next request', async () => {
    const u = await t.createActiveAdmin('ops@payvo.io', 'OPERATIONS');
    const cookie = await login(t, 'admin', 'ops@payvo.io');
    expect((await t.req('GET', '/auth/admin/me', undefined, cookie)).status).toBe(200);
    await t.prisma.adminUser.update({ where: { id: u.id }, data: { status: 'SUSPENDED' } });
    expect((await t.req('GET', '/auth/admin/me', undefined, cookie)).status).toBe(401);
  });
});

describe('CSRF hardening', () => {
  it('rejects non-JSON request bodies with 415', async () => {
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
      const r = await t.app.inject({ method: 'POST', url: '/auth/admin/login', headers: { 'content-type': type }, payload: 'email=a' });
      expect(r.statusCode).toBe(415);
    }
  });
});
