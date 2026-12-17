import 'reflect-metadata';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { Test } from '@nestjs/testing';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { AdminRole } from '@payvo/schemas';
import { AppModule } from '../src/app.module.js';
import { APP_OPTIONS, configureApp, createAdapter } from '../src/bootstrap.js';
import { Clock } from '../src/common/clock.js';
import { ENV, loadEnv } from '../src/config/env.js';
import { CryptoService } from '../src/crypto/crypto.service.js';
import { EmailTransport, MemoryEmailTransport } from '../src/email/email.transport.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { MemorySessionStore, SessionStore } from '../src/session/session.store.js';
import { MemoryRateLimiter, RateLimiter } from '../src/rate-limit/rate-limiter.js';
import type { HttpRequest, HttpResponse } from '../src/common/http-client.js';
import { VendorHttp, type VendorHttpRequest, type VendorHttpResponse } from '../src/vendors/adapters/vendor-http.js';
import { HealthCheckScheduler } from '../src/vendors/health-check-scheduler.js';
import { BillingJobs } from '../src/billing/billing-jobs.js';
import { CheckoutService } from '../src/checkout/checkout.service.js';
import { MandatesService } from '../src/mandates/mandates.service.js';
import { WebsiteFetchError, WebsiteFetcher, type FetchedPage } from '../src/onboarding/website-fetcher.js';
import { RefundsService } from '../src/refunds/refunds.service.js';
import { SettlementJobs } from '../src/settlements/settlement-jobs.js';
import { FileStorage } from '../src/storage/file-storage.js';
import { WebhookDispatcher } from '../src/webhooks/webhook-dispatcher.js';
import { WebhookHttp } from '../src/webhooks/webhook-http.js';
import { defaultAccountData } from '../src/merchants/merchant-accounts.service.js';
import { defaultRolesData } from '../src/merchants/merchant-roles.js';

export class FakeClock extends Clock {
  private t = new Date('2026-12-13T09:00:00Z').getTime();
  now(): Date {
    return new Date(this.t);
  }
  advance(seconds: number): void {
    this.t += seconds * 1000;
  }
}

/** Vendor HTTP stub: records requests; `respond` decides the reply (default 200). Tests never reach real vendors. */
export class FakeVendorHttp extends VendorHttp {
  readonly requests: VendorHttpRequest[] = [];
  respond: (req: VendorHttpRequest) => VendorHttpResponse | Promise<VendorHttpResponse> = () => ({ status: 200, body: '{}' });
  async request(req: VendorHttpRequest): Promise<VendorHttpResponse> {
    this.requests.push(req);
    return this.respond(req);
  }
}

/** Merchant webhook endpoint stub: records sends; `respond` decides the reply (default 200). */
export class FakeWebhookHttp extends WebhookHttp {
  readonly requests: HttpRequest[] = [];
  respond: (req: HttpRequest) => HttpResponse | Promise<HttpResponse> = () => ({ status: 200, body: '' });
  async request(req: HttpRequest): Promise<HttpResponse> {
    this.requests.push(req);
    return this.respond(req);
  }
}

const MIGRATIONS = join(import.meta.dirname, '../../../packages/db/prisma/migrations');

/**
 * Boots the real AppModule against an in-process Postgres (PGlite over the wire protocol),
 * with the real migrations applied. Email, sessions and time are in-memory fakes.
 */
/** In-memory object storage: tests can inspect exactly what a provider would hold. */
export class MemoryFileStorage extends FileStorage {
  readonly objects = new Map<string, Buffer>();
  async put(key: string, body: Buffer) {
    this.objects.set(key, Buffer.from(body));
  }
  async get(key: string) {
    return this.objects.get(key) ?? null;
  }
  async delete(key: string) {
    this.objects.delete(key);
  }
}

/** Website stub: `pages` maps URL -> page; anything else throws like an unreachable host. */
export class FakeWebsiteFetcher extends WebsiteFetcher {
  readonly pages = new Map<string, FetchedPage>();
  readonly requested: string[] = [];
  async fetchPage(url: string): Promise<FetchedPage> {
    this.requested.push(url);
    const page = this.pages.get(url);
    if (!page) throw new WebsiteFetchError('Could not connect to the website');
    return page;
  }
}

/**
 * Suites sign in once and jump the clock by days, so rate limits, idle timeouts and the step-up
 * window are relaxed by default. `realLimits` runs the production values (security tests).
 */
export async function startApp(opts: { realLimits?: boolean; env?: Record<string, string> } = {}) {
  const pg = await PGlite.create();
  for (const dir of readdirSync(MIGRATIONS).filter((d) => /^\d+_/.test(d)).sort()) {
    await pg.exec(readFileSync(join(MIGRATIONS, dir, 'migration.sql'), 'utf8'));
  }
  const server = new PGLiteSocketServer({ db: pg, port: 0 });
  await server.start();
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: `postgresql://postgres:postgres@${server.getServerConn()}/postgres?sslmode=disable`,
    APP_SECRET: 'test-secret-test-secret-test-secret-123',
    SECRETS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    // PGlite is single-session: one pooled connection avoids cross-connection interleaving.
    DATABASE_POOL_MAX: '1',
    COOKIE_SECURE: 'false',
    // Tests call the jobs' runOnce() directly instead of the background pollers.
    BACKGROUND_JOBS: 'false',
    ...(opts.realLimits
      ? {}
      : { RATE_LIMIT_ENABLED: 'false', SESSION_IDLE_MINUTES_ADMIN: '5256000', SESSION_IDLE_MINUTES_MERCHANT: '5256000', STEP_UP_WINDOW_SECONDS: '315360000' }),
    ...opts.env,
  });
  const email = new MemoryEmailTransport();
  const clock = new FakeClock();
  const vendorHttp = new FakeVendorHttp();
  const webhookHttp = new FakeWebhookHttp();
  const storage = new MemoryFileStorage();
  const websites = new FakeWebsiteFetcher();

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ENV)
    .useValue(env)
    .overrideProvider(EmailTransport)
    .useValue(email)
    .overrideProvider(SessionStore)
    .useValue(new MemorySessionStore())
    .overrideProvider(RateLimiter)
    .useValue(new MemoryRateLimiter(clock))
    .overrideProvider(Clock)
    .useValue(clock)
    .overrideProvider(VendorHttp)
    .useValue(vendorHttp)
    .overrideProvider(WebhookHttp)
    .useValue(webhookHttp)
    .overrideProvider(FileStorage)
    .useValue(storage)
    .overrideProvider(WebsiteFetcher)
    .useValue(websites)
    .compile();

  const app = moduleRef.createNestApplication<NestFastifyApplication>(createAdapter(0), APP_OPTIONS);
  await configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  const prisma = app.get(PrismaService);
  const crypto = app.get(CryptoService);

  return {
    app,
    email,
    clock,
    prisma,
    vendorHttp,
    webhookHttp,
    dispatcher: app.get(WebhookDispatcher),
    healthChecks: app.get(HealthCheckScheduler),
    checkout: app.get(CheckoutService),
    billing: app.get(BillingJobs),
    refunds: app.get(RefundsService),
    settlements: app.get(SettlementJobs),
    mandates: app.get(MandatesService),
    storage,
    websites,
    /** JSON request helper; pass `cookie` to act as a signed-in user. */
    async req(
      method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      url: string,
      body?: unknown,
      cookie?: string,
      headers: Record<string, string> = {},
    ) {
      const res = await app.inject({
        method,
        url,
        ...(body !== undefined ? { payload: typeof body === 'string' || Buffer.isBuffer(body) ? body : (body as object) } : {}),
        headers: { ...(cookie ? { cookie } : {}), ...(typeof body === 'string' ? { 'content-type': 'application/json' } : {}), ...headers },
      });
      const setCookie = res.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
      const json = String(res.headers['content-type'] ?? '').includes('application/json');
      return { status: res.statusCode, body: res.body && json ? res.json() : undefined, cookie: setCookie, raw: res };
    },
    /** Creates an ACTIVE admin directly in the DB (bypasses invite) for test setup. */
    async createActiveAdmin(email: string, role: AdminRole, password = 'Correct-Horse9!') {
      return prisma.adminUser.create({
        data: { email, role, status: 'ACTIVE', emailVerifiedAt: clock.now(), passwordHash: await crypto.hashPassword(password) },
      });
    },
    /** Creates a merchant with an ACTIVE owner directly in the DB (bypasses invite) for test setup. */
    async createActiveMerchant(email: string, legalName = 'Acme Trading Pte Ltd', password = 'Correct-Horse9!') {
      const { ownerRoleId, roles } = defaultRolesData();
      const merchant = await prisma.merchant.create({ data: { legalName, country: 'SG', status: 'EMAIL_OPENED', accounts: defaultAccountData(), roles } });
      await prisma.merchantUser.create({
        data: { merchantId: merchant.id, email, fullName: 'Wei Lim', roleId: ownerRoleId, status: 'ACTIVE', emailVerifiedAt: clock.now(), passwordHash: await crypto.hashPassword(password) },
      });
      return merchant;
    },
    /** Pulls the 6-digit code from the newest OTP email to `to`. */
    otpFor(to: string): string {
      const m = email.lastTo(to);
      if (!m || m.template !== 'otp') throw new Error(`No OTP email for ${to}`);
      return /\b(\d{6})\b/.exec(m.text)![1]!;
    },
    /** Pulls the setup/reset token from the newest link email to `to`. */
    tokenFor(to: string): string {
      const m = email.lastTo(to);
      const match = m && /\/setup\/([A-Za-z0-9_-]+)/.exec(m.text);
      if (!match) throw new Error(`No setup link email for ${to}`);
      return match[1]!;
    },
    async close() {
      await app.close();
      await server.stop();
      await pg.close();
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof startApp>>;

/** Full login (password + OTP); returns the session cookie. */
export async function login(t: TestApp, realm: 'admin' | 'merchant', email: string, password = 'Correct-Horse9!') {
  const r1 = await t.req('POST', `/auth/${realm}/login`, { email, password });
  if (r1.status !== 200) throw new Error(`login failed: ${r1.status} ${JSON.stringify(r1.body)}`);
  const r2 = await t.req('POST', `/auth/${realm}/otp/verify`, { challengeId: r1.body.challengeId, code: t.otpFor(email) });
  if (r2.status !== 200) throw new Error(`otp failed: ${r2.status} ${JSON.stringify(r2.body)}`);
  return r2.cookie;
}
