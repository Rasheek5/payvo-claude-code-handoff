import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().default(4000),
    DATABASE_URL: z.string().min(1),
    /** Max Postgres connections in this process's pool (pg default: 10). Tests use 1. */
    DATABASE_POOL_MAX: z.coerce.number().int().positive().optional(),
    REDIS_URL: z.string().default('redis://localhost:6379'),
    SMTP_URL: z.string().default('smtp://localhost:1025'),
    EMAIL_FROM: z.string().default('Payvo <no-reply@payvo.io>'),
    ADMIN_APP_URL: z.url().default('http://localhost:3001'),
    MERCHANT_APP_URL: z.url().default('http://localhost:3002'),
    /** Hosted checkout (pay.payvo.io); session URLs are built from it. */
    CHECKOUT_APP_URL: z.url().default('http://localhost:3003'),
    COOKIE_SECURE: bool.default(true),
    /**
     * How many proxies in front of the API append to X-Forwarded-For (load balancer, web app), so
     * req.ip is the real client. A hop count, never "trust all": with "true" a client could prepend
     * a fake address and dodge per-IP rate limits. 0 = use the socket address.
     */
    TRUST_PROXY: z
      .union([z.literal('false').transform(() => 0), z.coerce.number().int().min(0).max(5)])
      .default(0),
    /** Who gets security alert emails (comma-separated). Alerts are always in the audit log too. */
    SECURITY_ALERT_EMAILS: z
      .string()
      .default('')
      .transform((v) => v.split(',').map((e) => e.trim()).filter(Boolean)),
    /** Per-IP, per-account and per-key request limits (docs/SECURITY.md). Always on in production. */
    RATE_LIMIT_ENABLED: bool.default(true),
    /** Server secret used to HMAC OTP codes. At least 32 chars; rotate = invalidates live OTPs only. */
    APP_SECRET: z.string().min(32, 'APP_SECRET must be at least 32 characters'),
    SESSION_TTL_HOURS: z.coerce.number().positive().default(12),
    /** Signed out after this long without activity (background polling doesn't count). */
    SESSION_IDLE_MINUTES_ADMIN: z.coerce.number().int().positive().default(30),
    SESSION_IDLE_MINUTES_MERCHANT: z.coerce.number().int().positive().default(120),
    /** A step-up code (or signing in) covers sensitive actions for this long. */
    STEP_UP_WINDOW_SECONDS: z.coerce.number().int().positive().default(600),
    /** Public base URL of this API (vendor webhook URLs are built from it). */
    API_PUBLIC_URL: z.url().default('http://localhost:4000'),
    /** Run background jobs (webhook delivery, vendor health checks) in this process. */
    BACKGROUND_JOBS: bool.default(true),
    /** How often the webhook worker polls the outbox when idle. */
    WEBHOOK_POLL_MS: z.coerce.number().int().min(100).default(2000),
    /** Each active vendor credential is tested this often. */
    VENDOR_HEALTH_INTERVAL_MINUTES: z.coerce.number().int().min(1).default(5),
    /**
     * Where KYC files go (encrypted by Payvo before they are stored). `s3` = any S3-compatible
     * bucket (AWS S3, Cloudflare R2, MinIO), credentials from the standard AWS environment/role.
     * `local` = a directory on this server, for development only.
     */
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    STORAGE_DIR: z.string().default('.data/uploads'),
    S3_BUCKET: z.string().optional(),
    S3_REGION: z.string().default('us-east-1'),
    /** For non-AWS providers (R2, MinIO). */
    S3_ENDPOINT: z.url().optional(),
    S3_FORCE_PATH_STYLE: bool.default(false),
    /**
     * Mode of the checkout sessions that collect Payvo's own invoices: `live` charges real money
     * (required in production); `test` uses test routes such as the Payvo Test Processor.
     */
    BILLING_CHECKOUT_MODE: z.enum(['test', 'live']).default('test'),
    /** Bank transfer instructions shown on invoices (multi-line). Empty = online payment only. */
    BILLING_BANK_TRANSFER: z.string().max(2000).default(''),
    /** How often the billing job (renewals, invoice emails, reminders) runs. */
    BILLING_POLL_MS: z.coerce.number().int().min(1000).default(60_000),
    /** Refund retries, mandate expiry and daily settlements run on this interval. */
    MONEY_JOBS_POLL_MS: z.coerce.number().int().min(1000).default(60_000),
    /**
     * Data-encryption keys for secrets, KYC data and customer PII (AES-256-GCM). See
     * secrets/keyring.ts. Either one key (read as k1), or a versioned list "k2:<key>,k1:<key>"
     * whose first entry seals new data. Each key: 32 bytes, base64 (`openssl rand -base64 32`),
     * or its KMS ciphertext when SECRETS_KMS_KEY_ID is set (`pnpm --filter @payvo/api keys:new`).
     * Keep them in a secrets manager, separate from the database.
     */
    SECRETS_ENCRYPTION_KEY: z.string().min(1).optional(),
    SECRETS_ENCRYPTION_KEYS: z.string().min(1).optional(),
    /** KMS key (id or ARN) that wraps the keys above: envelope encryption. */
    SECRETS_KMS_KEY_ID: z.string().min(1).optional(),
    /**
     * Retention (docs/SECURITY.md, S5). After this many days customers' emails and names are
     * removed from payments, checkout sessions and ended mandates; the financial records stay.
     * Default 7 years: confirm against Singapore and India record-keeping rules before go-live.
     */
    CUSTOMER_DATA_RETENTION_DAYS: z.coerce.number().int().min(30).default(2555),
    /** Webhook events and delivery logs (which embed customer details) are deleted after this. */
    WEBHOOK_EVENT_RETENTION_DAYS: z.coerce.number().int().min(7).default(90),
    /** Which key the customer-email blind index is derived from. Keep it in the ring. */
    SECRETS_INDEX_KEY_VERSION: z.string().regex(/^k[1-9]$/).default('k1'),
  })
  .refine((e) => e.NODE_ENV !== 'production' || e.COOKIE_SECURE, {
    message: 'COOKIE_SECURE must be true in production',
  })
  .refine((e) => e.NODE_ENV !== 'production' || (e.SESSION_IDLE_MINUTES_ADMIN <= 60 && e.SESSION_IDLE_MINUTES_MERCHANT <= 240), {
    message: 'Production idle timeouts: at most 60 minutes (admin) and 240 (merchant)',
  })
  .refine((e) => e.NODE_ENV !== 'production' || e.STEP_UP_WINDOW_SECONDS <= 900, {
    message: 'STEP_UP_WINDOW_SECONDS must be at most 900 in production',
  })
  .refine((e) => e.WEBHOOK_EVENT_RETENTION_DAYS <= e.CUSTOMER_DATA_RETENTION_DAYS, {
    message: 'WEBHOOK_EVENT_RETENTION_DAYS must not exceed CUSTOMER_DATA_RETENTION_DAYS (events embed customer data)',
  })
  .refine((e) => e.SECRETS_ENCRYPTION_KEYS || e.SECRETS_ENCRYPTION_KEY, {
    message: 'Set SECRETS_ENCRYPTION_KEYS (or SECRETS_ENCRYPTION_KEY)',
  })
  .refine((e) => e.NODE_ENV !== 'production' || e.RATE_LIMIT_ENABLED, {
    message: 'RATE_LIMIT_ENABLED must be true in production',
  })
  .refine((e) => e.NODE_ENV !== 'production' || e.STORAGE_DRIVER === 's3', {
    message: 'STORAGE_DRIVER must be s3 in production (local disk is for development)',
  })
  .refine((e) => e.NODE_ENV !== 'production' || e.BILLING_CHECKOUT_MODE === 'live', {
    message: 'BILLING_CHECKOUT_MODE must be live in production',
  })
  .refine((e) => e.STORAGE_DRIVER !== 's3' || e.S3_BUCKET, { message: 'S3_BUCKET is required when STORAGE_DRIVER=s3' });

export type Env = z.infer<typeof envSchema>;
export const ENV = Symbol('ENV');

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
