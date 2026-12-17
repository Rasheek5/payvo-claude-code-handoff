import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, startApp, type TestApp } from './harness.js';

let t: TestApp;

beforeAll(async () => {
  // Production values: 30 min admin idle, 2 h merchant idle, 10 min step-up window.
  t = await startApp({ realLimits: true, env: { SECURITY_ALERT_EMAILS: 'security@payvo.io' } });
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
  await t.createActiveAdmin('ops@payvo.io', 'SUPER_ADMIN');
  await t.createActiveAdmin('support@payvo.io', 'SUPPORT');
  const merchant = await t.createActiveMerchant('owner@shop.test');
  await t.prisma.merchant.update({ where: { id: merchant.id }, data: { status: 'APPROVED' } });
});
afterAll(() => t?.close());

const newKey = (cookie: string) =>
  t.req('POST', '/admin/api-keys', { label: 'Job', type: 'live', scopes: ['payments:read'], expiresInDays: 90 }, cookie);
const stepUpCode = (to: string) => /\b(\d{6})\b/.exec(t.email.lastTo(to)!.text)![1]!;

describe('step-up before sensitive actions', () => {
  it('signing in counts; after the window the action needs a fresh code, then works', async () => {
    const root = await login(t, 'admin', 'root@payvo.io');
    expect((await newKey(root)).status).toBe(201);

    t.clock.advance(11 * 60);
    expect((await t.req('GET', '/auth/admin/me', undefined, root)).status).toBe(200); // still signed in
    const refused = await newKey(root);
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('STEP_UP_REQUIRED');

    const challenge = (await t.req('POST', '/auth/admin/step-up', {}, root)).body;
    expect(challenge).toMatchObject({ expiresInSeconds: 600, resendInSeconds: 30 });
    const mail = t.email.lastTo('root@payvo.io')!;
    expect(mail.template).toBe('step-up');
    expect(mail.subject).toContain('confirmation code');

    expect((await t.req('POST', '/auth/admin/step-up/verify', { challengeId: challenge.challengeId, code: '000000' }, root)).body.code).toBe('OTP_INVALID');
    const ok = await t.req('POST', '/auth/admin/step-up/verify', { challengeId: challenge.challengeId, code: stepUpCode('root@payvo.io') }, root);
    expect(ok.body).toEqual({ validForSeconds: 600 });
    expect((await newKey(root)).status).toBe(201);
    expect(await t.prisma.auditLog.count({ where: { action: 'auth.step_up' } })).toBe(1);
  });

  it("a code emailed to someone else can't step up this session", async () => {
    const root = await login(t, 'admin', 'root@payvo.io');
    const ops = await login(t, 'admin', 'ops@payvo.io');
    t.clock.advance(11 * 60);
    const theirs = (await t.req('POST', '/auth/admin/step-up', {}, ops)).body;
    const r = await t.req('POST', '/auth/admin/step-up/verify', { challengeId: theirs.challengeId, code: stepUpCode('ops@payvo.io') }, root);
    expect(r.status).toBe(404);
    expect((await newKey(root)).status).toBe(403);
  });

  it('covers merchant users too (a bank change request)', async () => {
    const owner = await login(t, 'merchant', 'owner@shop.test');
    t.clock.advance(11 * 60);
    const r = await t.req('POST', '/merchant/profile/changes', { section: 'bank', data: {} }, owner);
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('STEP_UP_REQUIRED');
  });
});

describe('idle timeout', () => {
  it('ends an admin session after 30 idle minutes; activity keeps it alive', async () => {
    const root = await login(t, 'admin', 'root@payvo.io');
    t.clock.advance(25 * 60);
    expect((await t.req('GET', '/auth/admin/me', undefined, root)).status).toBe(200);
    t.clock.advance(25 * 60);
    expect((await t.req('GET', '/auth/admin/me', undefined, root)).status).toBe(200);
    t.clock.advance(31 * 60);
    expect((await t.req('GET', '/auth/admin/me', undefined, root)).status).toBe(401);
  });

  it("background polling doesn't keep a session alive", async () => {
    const root = await login(t, 'admin', 'root@payvo.io');
    // Polls at 10, 20 and 30 minutes still see the session, but don't count as activity…
    for (let i = 0; i < 3; i++) {
      t.clock.advance(10 * 60);
      expect((await t.req('GET', '/auth/admin/me', undefined, root, { 'x-payvo-background': '1' })).status).toBe(200);
    }
    // …so 31 minutes after the last real use, it has ended.
    t.clock.advance(60);
    expect((await t.req('GET', '/auth/admin/me', undefined, root)).status).toBe(401);
  });

  it('gives merchant users two hours', async () => {
    const owner = await login(t, 'merchant', 'owner@shop.test');
    t.clock.advance(90 * 60);
    expect((await t.req('GET', '/auth/merchant/me', undefined, owner)).status).toBe(200);
  });
});

describe('your sessions', () => {
  it('lists sessions with the current one first, signs out one, then all others', async () => {
    const ua = (name: string) => ({ 'user-agent': name });
    const laptop = await login(t, 'admin', 'ops@payvo.io');
    const phone = await login(t, 'admin', 'ops@payvo.io');
    const tablet = await login(t, 'admin', 'ops@payvo.io');
    await t.req('GET', '/auth/admin/me', undefined, phone, ua('Phone'));

    const list = (await t.req('GET', '/auth/admin/sessions', undefined, laptop)).body as { id: string; current: boolean }[];
    expect(list.length).toBeGreaterThanOrEqual(3);
    expect(list[0]!.current).toBe(true);
    expect(list.filter((s) => s.current)).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(laptop.split('=')[1]!);

    // Ending one by id: that browser is signed out, the others stay.
    const phoneId = (await t.req('GET', '/auth/admin/sessions', undefined, phone)).body.find((s: { current: boolean }) => s.current).id;
    expect((await t.req('DELETE', `/auth/admin/sessions/${phoneId}`, undefined, laptop)).status).toBe(204);
    expect((await t.req('GET', '/auth/admin/me', undefined, phone)).status).toBe(401);
    expect((await t.req('GET', '/auth/admin/me', undefined, tablet)).status).toBe(200);

    // Someone else's session can't be ended.
    const root = await login(t, 'admin', 'root@payvo.io');
    const rootId = (await t.req('GET', '/auth/admin/sessions', undefined, root)).body[0].id;
    expect((await t.req('DELETE', `/auth/admin/sessions/${rootId}`, undefined, laptop)).status).toBe(404);
    expect((await t.req('GET', '/auth/admin/me', undefined, root)).status).toBe(200);

    const r = await t.req('POST', '/auth/admin/sessions/revoke-others', {}, laptop);
    expect(r.body.revoked).toBeGreaterThanOrEqual(1);
    expect((await t.req('GET', '/auth/admin/me', undefined, tablet)).status).toBe(401);
    expect((await t.req('GET', '/auth/admin/me', undefined, laptop)).status).toBe(200);
    expect(await t.prisma.auditLog.count({ where: { action: { in: ['auth.session_revoked', 'auth.sessions_revoked'] } } })).toBe(2);
  });
});

describe('security alerts (docs/SECURITY.md, S3)', () => {
  const alerts = (action: string) => t.prisma.auditLog.findMany({ where: { action } });
  const alertMails = () => t.email.sent.filter((m) => m.to === 'security@payvo.io' && m.template === 'security-alert');

  it('raises one alert for repeated failed sign-ins on an account, with no email address in it', async () => {
    const before = alertMails().length;
    for (let i = 0; i < 8; i++) await t.req('POST', '/auth/admin/login', { email: 'ops@payvo.io', password: 'Wrong-Password9!' });
    const [alert, ...more] = await alerts('security.login_failures');
    expect(more).toHaveLength(0); // one alert for the burst, not one per attempt
    expect(alert!.after).toMatchObject({ realm: 'admin', account: '[email]@payvo.io', events: 5, withinMinutes: 15 });
    expect(alert!.actorType).toBe('SYSTEM');

    const mails = alertMails().slice(before);
    expect(mails).toHaveLength(1);
    expect(mails[0]!.subject).toBe('[Payvo security] Repeated failed sign-ins on one account');
    expect(mails[0]!.text).not.toContain('ops@payvo.io');
    expect(mails[0]!.text).toContain('/audit-log');
  });

  it('raises an alert when an email code is locked after wrong tries', async () => {
    const challenge = (await t.req('POST', '/auth/admin/login', { email: 'root@payvo.io', password: 'Correct-Horse9!' })).body;
    for (let i = 0; i < 6; i++) await t.req('POST', '/auth/admin/otp/verify', { challengeId: challenge.challengeId, code: '000000' });
    expect(await alerts('security.code_locked')).toHaveLength(1);
  });

  it('raises an alert when a user keeps hitting pages their role does not allow', async () => {
    const support = await login(t, 'admin', 'support@payvo.io');
    for (let i = 0; i < 10; i++) expect((await t.req('GET', '/admin/team', undefined, support)).status).toBe(403);
    const [alert] = await alerts('security.access_denied');
    expect(alert!.after).toMatchObject({ realm: 'admin', lastPath: 'GET /admin/team', events: 10 });
  });

  it('raises an alert for a live API key and for a new Super Admin', async () => {
    // The step-up test above already issued live keys: one alert per key.
    expect((await alerts('security.live_key_issued')).length).toBeGreaterThanOrEqual(1);
    const root = await login(t, 'admin', 'root@payvo.io');
    await t.req('POST', '/admin/team/invites', { email: 'new-boss@payvo.io', fullName: 'New Boss', role: 'SUPER_ADMIN' }, root);
    const [alert] = await alerts('security.super_admin_granted');
    expect(alert!.after).toMatchObject({ how: 'Invited as Super Admin' });
  });
});
