/**
 * E2E-only API server. Boots the COMPILED API (apps/api/dist) against an in-process
 * Postgres (PGlite) with the real migrations. Emails are kept in memory and exposed on a
 * separate, test-only port so Playwright can read OTP codes and setup links.
 * Never used in production. Run `pnpm build` first.
 */
import 'reflect-metadata';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { Test } from '@nestjs/testing';

const API = new URL('../apps/api/dist/', import.meta.url);
const imp = (p) => import(new URL(p, API).href);
const [{ AppModule }, { configureApp, createAdapter }, { ENV, loadEnv }, { EmailTransport, MemoryEmailTransport }, { SessionStore, MemorySessionStore }, { PrismaService }, { CryptoService }, { VendorHttp }] =
  await Promise.all([
    imp('app.module.js'),
    imp('bootstrap.js'),
    imp('config/env.js'),
    imp('email/email.transport.js'),
    imp('session/session.store.js'),
    imp('prisma/prisma.service.js'),
    imp('crypto/crypto.service.js'),
    imp('vendors/adapters/vendor-http.js'),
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
});
const email = new MemoryEmailTransport();
let builder = Test.createTestingModule({ imports: [AppModule] })
  .overrideProvider(ENV).useValue(env)
  .overrideProvider(EmailTransport).useValue(email)
  .overrideProvider(SessionStore).useValue(new MemorySessionStore());
// E2E_FAKE_VENDORS=1: never call real vendors. Credentials whose secret contains "bad" get a 401.
if (process.env.E2E_FAKE_VENDORS === '1') {
  builder = builder.overrideProvider(VendorHttp).useValue({
    request: async (req) => ({ status: /bad/.test(req.headers.authorization ?? '') ? 401 : 200, body: '{}' }),
  });
}
const moduleRef = await builder.compile();
const app = moduleRef.createNestApplication(createAdapter(false), { logger: ['error', 'warn'] });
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

// Test-only mailbox: GET /emails?to=addr -> newest-last list.
createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const to = url.searchParams.get('to');
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(email.sent.filter((m) => !to || m.to === to)));
}).listen(MAIL_PORT, '127.0.0.1');

console.log(`e2e api on :${API_PORT}, mailbox on :${MAIL_PORT}`);
