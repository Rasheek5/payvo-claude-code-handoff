/**
 * E2E-only API server. Boots the COMPILED API (apps/api/dist) against an in-process
 * Postgres (PGlite) with the real migrations. Emails are kept in memory and exposed on a
 * separate, test-only port so Playwright can read OTP codes and setup links.
 * Never used in production. Run `pnpm build` first.
 */
import 'reflect-metadata';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { Test } from '@nestjs/testing';

const API = new URL('../apps/api/dist/', import.meta.url);
const imp = (p) => import(new URL(p, API).href);
const [{ AppModule }, { APP_OPTIONS, configureApp, createAdapter }, { ENV, loadEnv }, { EmailTransport, MemoryEmailTransport }, { SessionStore, MemorySessionStore }, { RateLimiter, MemoryRateLimiter }, { PrismaService }, { CryptoService }, { VendorHttp }, { WebsiteFetcher, WebsiteFetchError }] =
  await Promise.all([
    imp('app.module.js'),
    imp('bootstrap.js'),
    imp('config/env.js'),
    imp('email/email.transport.js'),
    imp('session/session.store.js'),
    imp('rate-limit/rate-limiter.js'),
    imp('prisma/prisma.service.js'),
    imp('crypto/crypto.service.js'),
    imp('vendors/adapters/vendor-http.js'),
    imp('onboarding/website-fetcher.js'),
  ]);

const API_PORT = Number(process.env.E2E_API_PORT ?? 4100);
const MAIL_PORT = Number(process.env.E2E_MAIL_PORT ?? 4199);
const MIGRATIONS = new URL('../packages/db/prisma/migrations/', import.meta.url).pathname;

const pg = await PGlite.create();
for (const dir of readdirSync(MIGRATIONS).filter((d) => /^\d+_/.test(d)).sort()) {
  await pg.exec(readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8'));
}
const db = new PGLiteSocketServer({ db: pg, port: 0 });
await db.start();

const env = loadEnv({
  NODE_ENV: 'test',
  DATABASE_URL: `postgresql://postgres:postgres@${db.getServerConn()}/postgres?sslmode=disable`,
  APP_SECRET: 'e2e-secret-e2e-secret-e2e-secret-e2e',
  SECRETS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  // PGlite is single-session: one pooled connection avoids cross-connection interleaving.
  DATABASE_POOL_MAX: '1',
  COOKIE_SECURE: 'false',
  ADMIN_APP_URL: process.env.ADMIN_APP_URL ?? 'http://localhost:3101',
  MERCHANT_APP_URL: process.env.MERCHANT_APP_URL ?? 'http://localhost:3102',
  CHECKOUT_APP_URL: process.env.CHECKOUT_APP_URL ?? 'http://localhost:3103',
  // Deliver merchant webhooks quickly so specs don't wait.
  WEBHOOK_POLL_MS: '300',
  // KYC files (encrypted) in a throwaway directory.
  STORAGE_DRIVER: 'local',
  STORAGE_DIR: mkdtempSync(join(tmpdir(), 'payvo-e2e-kyc-')),
  // Every browser request reaches the API from one local IP, and specs sign in dozens of times.
  // Limits are covered by apps/api/test/rate-limit.test.ts.
  RATE_LIMIT_ENABLED: 'false',
});
const email = new MemoryEmailTransport();
const sessions = new MemorySessionStore();
let builder = Test.createTestingModule({ imports: [AppModule] })
  .overrideProvider(ENV).useValue(env)
  .overrideProvider(EmailTransport).useValue(email)
  .overrideProvider(SessionStore).useValue(sessions)
  .overrideProvider(RateLimiter).useValue(new MemoryRateLimiter({ now: () => new Date() }))
  // No internet: any *.e2e.test site has every policy page linked from its home page.
  .overrideProvider(WebsiteFetcher).useValue({
    fetchPage: async (url) => {
      const u = new URL(url);
      if (!u.hostname.endsWith('.e2e.test')) throw new WebsiteFetchError('Could not connect to the website');
      const links = '<a href="/privacy">Privacy Policy</a><a href="/terms">Terms of Service</a><a href="/refunds">Refund Policy</a><a href="/contact">Contact us</a>';
      return { url, status: 200, html: u.pathname === '/' ? `<html><body>${links}</body></html>` : '<html></html>' };
    },
  });
// E2E_FAKE_VENDORS=1: never call real vendors. Credentials whose secret contains "bad" get a 401;
// creating a Stripe PaymentIntent or a Razorpay Order returns a fresh id.
if (process.env.E2E_FAKE_VENDORS === '1') {
  let seq = 0;
  const json = (body) => ({ status: 200, body: JSON.stringify(body) });
  builder = builder.overrideProvider(VendorHttp).useValue({
    request: async (req) => {
      if (/bad/.test(req.headers.authorization ?? '')) return { status: 401, body: '{}' };
      const id = `e2e_${++seq}`;
      if (req.method === 'POST' && req.url.endsWith('/v1/payment_intents')) return json({ id: `pi_${id}`, status: 'requires_payment_method', client_secret: `pi_${id}_secret` });
      if (req.method === 'POST' && req.url.endsWith('/v1/orders')) return json({ id: `order_${id}`, status: 'created' });
      return json({});
    },
  });
}
const moduleRef = await builder.compile();
const app = moduleRef.createNestApplication(createAdapter(0), { ...APP_OPTIONS, logger: ['error', 'warn'] });
await configureApp(app);
await app.listen(API_PORT, '127.0.0.1');

// Seed: an active Super Admin and an active Support agent (same password).
const prisma = app.get(PrismaService);
const crypto = app.get(CryptoService);
const passwordHash = await crypto.hashPassword('Correct-Horse9!');
for (const [email, fullName, role] of [
  ['root@payvo.io', 'Arjun Mehta', 'SUPER_ADMIN'],
  ['support@payvo.io', 'Nur Aisyah', 'SUPPORT'],
]) {
  await prisma.adminUser.create({ data: { email, fullName, role, status: 'ACTIVE', emailVerifiedAt: new Date(), passwordHash } });
}

// Test-only side server:
//   GET /emails?to=addr -> sent emails, newest last
//   POST /hooks         -> a merchant webhook endpoint; GET /hooks lists what it received
//   POST /expire-step-up?sid=cookie -> that session needs a fresh code again (as if 10 minutes
//                          passed), so specs can see the step-up prompt
const hooks = [];
createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  res.setHeader('content-type', 'application/json');
  if (url.pathname === '/hooks' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      hooks.push({ headers: req.headers, body });
      res.end('{}');
    });
    return;
  }
  if (url.pathname === '/hooks') return res.end(JSON.stringify(hooks));
  if (url.pathname === '/expire-step-up' && req.method === 'POST') {
    // One browser's session only (its cookie value), so parallel specs are untouched.
    void sessions.get(url.searchParams.get('sid') ?? '').then((data) => {
      if (data) delete data.stepUpAt;
      res.end(JSON.stringify({ expired: !!data }));
    });
    return;
  }
  const to = url.searchParams.get('to');
  res.end(JSON.stringify(email.sent.filter((m) => !to || m.to === to)));
}).listen(MAIL_PORT, '127.0.0.1');

console.log(`e2e api on :${API_PORT}, mailbox on :${MAIL_PORT}`);
