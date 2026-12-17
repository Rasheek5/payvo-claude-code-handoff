import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_KEY_LIMIT, bucketKey, GLOBAL_IP_LIMIT } from '../src/rate-limit/rate-limit.js';
import { RateLimiter } from '../src/rate-limit/rate-limiter.js';
import { login, startApp, type TestApp } from './harness.js';

let t: TestApp;
const PW = 'Correct-Horse9!';

beforeAll(async () => {
  t = await startApp({ rateLimits: true });
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
});
afterAll(() => t?.close());

/** Each call from a fresh client IP unless one is given, so only the limit under test applies. */
let ipSeq = 0;
const post = (url: string, body: unknown, ip = `10.0.0.${++ipSeq}`) =>
  t.app.inject({ method: 'POST', url, payload: body as object, remoteAddress: ip });

describe('rate limits', () => {
  it('locks one account after 10 sign-in attempts in 15 minutes, from any IP', async () => {
    for (let i = 0; i < 10; i++) {
      expect((await post('/auth/admin/login', { email: 'victim@payvo.io', password: 'Wrong-Password9!' })).statusCode).toBe(401);
    }
    const blocked = await post('/auth/admin/login', { email: 'Victim@Payvo.io ', password: 'Wrong-Password9!' });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    // Another account is unaffected; the window resets.
    expect((await post('/auth/admin/login', { email: 'other@payvo.io', password: 'Wrong-Password9!' })).statusCode).toBe(401);
    t.clock.advance(15 * 60);
    expect((await post('/auth/admin/login', { email: 'victim@payvo.io', password: 'Wrong-Password9!' })).statusCode).toBe(401);
  });

  it('caps sign-in attempts per IP across many accounts (credential stuffing)', async () => {
    const ip = '10.9.9.9';
    for (let i = 0; i < 50; i++) await post('/auth/merchant/login', { email: `user${i}@shop.test`, password: 'Wrong-Password9!' }, ip);
    expect((await post('/auth/merchant/login', { email: 'fresh@shop.test', password: 'Wrong-Password9!' }, ip)).statusCode).toBe(429);
  });

  it('sends at most 5 reset emails to one inbox an hour', async () => {
    for (let i = 0; i < 5; i++) expect((await post('/auth/admin/forgot', { email: 'root@payvo.io' })).statusCode).toBe(202);
    expect((await post('/auth/admin/forgot', { email: 'root@payvo.io' })).statusCode).toBe(429);
  });

  it('limits guesses at one setup link', async () => {
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await t.app.inject({ method: 'GET', url: '/auth/setup/not-a-real-token', remoteAddress: `10.1.${i}.1` })).statusCode;
    expect(last).toBe(429);
  });

  it('caps each merchant API key per minute', async () => {
    t.clock.advance(60 * 60);
    const merchant = await t.createActiveMerchant('owner@shop.test');
    const root = await login(t, 'admin', 'root@payvo.io', PW);
    const { secret } = (await t.req('POST', `/admin/merchants/${merchant.id}/api-keys`, { label: 'Server', mode: 'test' }, root)).body;
    const key = await t.prisma.merchantApiKey.findFirstOrThrow({ where: { merchantId: merchant.id } });
    const auth = { authorization: `Bearer ${secret}` };
    expect((await t.req('GET', '/v1/payments', undefined, undefined, auth)).status).toBe(200);

    // Spend the rest of this minute's allowance directly, then one more call is refused.
    const limiter = t.app.get(RateLimiter);
    for (let i = 1; i < API_KEY_LIMIT.limit; i++) await limiter.hit(bucketKey(API_KEY_LIMIT, key.id), API_KEY_LIMIT.windowSec);
    const blocked = await t.req('GET', '/v1/payments', undefined, undefined, auth);
    expect(blocked.status).toBe(429);
    expect(blocked.raw.headers['retry-after']).toBeDefined();
  });

  it('caps every IP, but never signed vendor webhooks or the health check', async () => {
    const ip = '10.7.7.7';
    const limiter = t.app.get(RateLimiter);
    for (let i = 0; i < GLOBAL_IP_LIMIT.limit; i++) await limiter.hit(bucketKey(GLOBAL_IP_LIMIT, ip), GLOBAL_IP_LIMIT.windowSec);
    const get = (url: string) => t.app.inject({ method: 'GET', url, remoteAddress: ip });
    expect((await get('/auth/admin/me')).statusCode).toBe(429);
    expect((await get('/health')).statusCode).toBe(200);
    const webhook = await t.app.inject({ method: 'POST', url: '/webhooks/vendors/stripe', payload: { id: 'evt_1' }, remoteAddress: ip });
    expect(webhook.statusCode).not.toBe(429);
  });
});

describe('API security headers', () => {
  it('marks every JSON response as never cached, framed or sniffed', async () => {
    const r = (await t.req('GET', '/health')).raw;
    expect(r.headers).toMatchObject({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    });
  });
});
