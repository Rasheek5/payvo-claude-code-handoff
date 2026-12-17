# Payvo security plan

Payvo holds merchants' business, director and bank details and their customers' payment data,
and it moves money. Security is a first-class requirement on every layer: frontend, backend,
data, architecture, infrastructure and process. This document lists each control, its status
and the phase that delivers it. Update it in the same commit as the change.

Status: ✅ in place · 🔨 planned (phase) · ⏳ with hosting / go-live

## What we protect, from whom

| Asset | Main threats |
|---|---|
| Card data | Skimming scripts on checkout, card data reaching our servers or logs |
| Customer PII (email, name, IP) | DB or backup leak, over-broad staff access, logs |
| Merchant KYC, directors, bank accounts | DB or storage leak, payout redirection via account change |
| Money movement (payouts, refunds, approvals) | Account takeover of staff or merchants, insider abuse, replayed or forged requests |
| Credentials (passwords, sessions, API keys, vendor secrets) | Brute force, credential stuffing, session theft, leaked keys |
| Availability | Abuse of public endpoints, DDoS |

Trust boundaries: browser ↔ app (Next.js) ↔ API (NestJS) ↔ Postgres / Redis / object storage ↔
vendors, banks and payout providers. Each app proxies `/api/*` to the API, so session cookies stay
first-party and host-only per app.

## 1. Frontend (admin, merchant, checkout apps)

| Control | Status |
|---|---|
| Card fields are vendor iframes (Stripe Elements); card numbers never touch Payvo (PCI SAQ-A scope) | ✅ |
| Test card form keeps the number in the page; only the outcome is sent | ✅ |
| Session cookies are httpOnly, Secure, SameSite=Lax, host-only, and never readable by JS | ✅ |
| No secrets in client bundles; server-only modules marked `server-only` | ✅ |
| Strict Content-Security-Policy with per-request nonces (`strict-dynamic`); checkout allows only Stripe and Razorpay hosts; every page, 404 included, renders per request so each gets a nonce (`@payvo/ui/security`, each app's `proxy.ts`) | ✅ |
| HSTS (2 years, preload, over HTTPS), `frame-ancestors 'none'` + X-Frame-Options, nosniff, Referrer-Policy (`no-referrer` on checkout), Permissions-Policy, COOP | ✅ |
| React escaping only; no `dangerouslySetInnerHTML` with user data | ✅ |
| Client SDKs (web, Android, iOS, React Native, Flutter; `sdks/PROTOCOL.md`): apps hold only a session id, never a key. The page's "done" signal is a hint only; every SDK reads the outcome from Payvo (`GET /sdk/v1/sessions/:id`, CORS `*`, no cookies, reveals only status and payment id). Web: `postMessage` only to the opener on the session's own successUrl/cancelUrl origin, and the SDK checks origin, source window and session id. COOP is `unsafe-none` on `/c/*` and `/sdk/start` only, so the payment window can reach its opener. Native: hardened web view (no JS bridge, no file or content access, no mixed content, Safe Browsing, https-only navigation with a scheme allowlist for UPI apps, FLAG_SECURE, non-persistent store on iOS, non-exported activity) | ✅ |
| Logo uploads PNG/JPEG only (no SVG), served with `nosniff` and `default-src 'none'` | ✅ |
| Subresource checks: vendor SDKs loaded only from their official hosts | ✅ |

## 2. Backend (API)

| Control | Status |
|---|---|
| Default-deny guards; admin RBAC; merchant role permissions; every merchant query scoped by `merchantId` | ✅ |
| JSON-only bodies (blocks cross-site form CSRF), except named upload routes with content-type allowlist | ✅ |
| Input validation with zod on every body and query | ✅ |
| Passwords: argon2id; email OTP 2FA (6 digits, 10 min, attempt and resend limits) | ✅ |
| Merchant API keys: SHA-256 hashed, shown once; idempotency keys on writes | ✅ |
| Webhooks: outbound HMAC-signed; inbound vendor webhooks signature-verified over raw bytes | ✅ |
| SSRF guard on the website checker; magic-byte checks on uploads | ✅ |
| Immutable audit log (DB trigger); vendor fee immutability (DB trigger) | ✅ |
| Rate limits (Redis, fixed window, 429 + Retry-After, subjects hashed): every IP 1200/min; login 10 per account and 50 per IP per 15 min; OTP 30 per IP per 15 min; reset emails 5 per inbox and 20 per IP an hour; setup links 30 per link per 15 min; public pages 120 per IP per min; uploads 60 per IP per 15 min; merchant API 1200 per key per min. Signed vendor webhooks and health exempt. `RATE_LIMIT_ENABLED` must be true in production | ✅ |
| API security headers on every response: nosniff, X-Frame-Options, `default-src 'none'` CSP, `no-store` unless a route sets caching, HSTS over HTTPS | ✅ |
| Step-up: a fresh email code (valid 10 min; signing in counts) before 25 sensitive actions — revealing settlement bank details, sending or marking payouts paid, refunds by staff, creating or rotating API keys, vendor and payout-provider credentials, approving profile changes, merchant bank/director change requests, team invites and role changes, merchant roles, webhook endpoints, auto-approve limits. The panels prompt for the code and retry the action; `@RequireStepUp()` on the route | ✅ |
| Idle timeout (admin 30 min, merchant 2 h; automatic polling doesn't count) on top of the 12 h absolute lifetime; production refuses longer. "Your sessions" in the account menu: device, IP, last active; sign out one or all others (audited) | ✅ |
| Security alerts: 5 failed sign-ins on an account or 20 from an IP in 15 min, an email code locked, 10 role refusals in 10 min, a live API key issued, a payout bank account changed, Super Admin granted. Each is a `security.*` Audit Log entry ("Security alerts" filter; a merchant's own show in its log), a log line and an email to `SECURITY_ALERT_EMAILS`; at most once an hour per subject | ✅ |
| Logs scrubbed at the logger (`RedactingLogger`): API keys, vendor secrets, bearer tokens, session cookies, passwords and codes, ciphertext, email local parts, and long digit runs (card, bank, ID numbers, last 4 kept). Stack traces too | ✅ |
| Merchant API keys: least-privilege scopes (read or write per resource: payments, refunds, checkout, mandates; full access by default) and an optional IP/CIDR allowlist, both fixed for the key's life. Wrong scope → 403 `API_KEY_SCOPE`; wrong address → 403 `IP_NOT_ALLOWED` and a security alert | ✅ |

## 3. Data

| Control | Status |
|---|---|
| Vendor and payout-provider secrets: AES-256-GCM (SecretBox), row-bound context, shown once | ✅ |
| Directors, bank accounts, settlement payout account, profile change proposals: sealed | ✅ |
| KYC files encrypted by Payvo before upload; short-lived admin links | ✅ |
| Customer email (payments, checkout sessions, mandates), customer name and audit-log IPs encrypted (AES-256-GCM) by the Prisma client on write and opened on read, nested includes too; `customerEmailHash` blind indexes (HMAC, key derived by HKDF) on payments, checkout sessions and mandates; customer fields inside stored webhook event payloads sealed too; filtering on an encrypted field throws. Older rows readable; `keys:rotate` seals them (audit rows are immutable, so pre-S3 IPs stay) | ✅ |
| Masking by role (ID and account numbers masked for view-only members) | ✅ |
| Key management: versioned keys (`SECRETS_ENCRYPTION_KEYS=k2:…,k1:…`, first seals, all open); optional KMS envelope encryption (`SECRETS_KMS_KEY_ID`: the env holds only wrapped keys, unwrapped in memory at startup); `keys:new` makes a key, `keys:rotate` re-encrypts every secret, KYC file and PII field (resumable). Blind-index key independent of rotation | ✅ |
| Retention: customer email and name removed after `CUSTOMER_DATA_RETENTION_DAYS` (default 7 years, to confirm with counsel), webhook events after `WEBHOOK_EVENT_RETENTION_DAYS` (90); a background job every 6 h. Data requests (Singapore PDPA, India DPDP): Settings → Customer data finds and erases a customer by email (staff: all merchants; merchants: their own); payments stay as financial records; refused while a mandate is open; audited with a pseudonymous reference | ✅ |
| Encrypted backups, point-in-time recovery, restore drills | ⏳ |

## 4. Architecture

| Control | Status |
|---|---|
| Money moves only through server-side state machines with idempotency and DB constraints (no double payout) | ✅ |
| Holds: risk rules and change requests before money or payout details change | ✅ |
| Least privilege between services: API is the only DB client; web apps hold no DB or vendor secrets | ✅ |
| Separate host-only cookies per app (admin, merchant); admin never reachable from merchant origin | ✅ |
| Client IP can't be faked: web apps forward only the last X-Forwarded-For hop (also from server-rendered pages); the API trusts exactly `TRUST_PROXY` hops, never "all" | ✅ |
| Outbox pattern: no event lost or sent for a rolled-back change | ✅ |
| Production config refuses unsafe settings (COOKIE_SECURE, S3 storage, live billing) | ✅ |
| Dependency versions in one catalog; lockfile supply-chain policy | ✅ |

## 5. Infrastructure

| Control | Status |
|---|---|
| Container images (`Dockerfile`): multi-stage; base pinned by digest; production dependencies only; npm, npx, yarn and corepack removed; app files root-owned and read-only to the app; non-root `node` user; health checks (`/health`, `/healthz`); built and scanned (Trivy, fixable high/critical fail) in CI | ✅ |
| CI (`.github/workflows`): typecheck, dependency rule, build, unit, API and browser tests; CodeQL security-extended; `pnpm audit`; dependency review with licence policy on PRs; gitleaks over full history; Trivy on Dockerfiles and images; weekly re-scan. Actions pinned to commit SHAs, read-only token. Dependabot for npm (catalog), actions and the base image | ✅ |
| Private network: DB, Redis and storage in private subnets; only the load balancer is public; the API is reachable only from the web apps and the LB | ⏳ |
| Load balancer appends the client IP to X-Forwarded-For (web apps take the last hop; API `TRUST_PROXY=1`) | ⏳ |
| TLS 1.2+ everywhere, including to Postgres and Redis | ⏳ |
| WAF and DDoS protection in front of every host; bot rules on checkout and login | ⏳ |
| Secrets in a secrets manager, never in env files committed or baked into images | ⏳ |
| Least-privilege IAM; MFA on cloud accounts; no long-lived access keys | ⏳ |
| Central logs and metrics with alerting; audit trail of infrastructure changes (IaC) | ⏳ |
| Region and data residency (India RBI rules) | ⏳ owner to decide |

### Running the images

- Run each container with a read-only root filesystem, no added capabilities and no privilege
  escalation (Kubernetes: `readOnlyRootFilesystem: true`, `allowPrivilegeEscalation: false`,
  `capabilities: { drop: [ALL] }`, `runAsNonRoot: true`). Web apps need a small writable `tmpfs`
  at `/app/apps/<app>/.next/cache`; the API needs none.
- Secrets (`APP_SECRET`, `SECRETS_ENCRYPTION_KEY`, `DATABASE_URL`, vendor keys) come from the
  secrets manager as environment variables at runtime, never at build time: the build context
  excludes `.env*` (`.dockerignore`).
- Run the `migrate` target as a one-off job before each release.
- Production env: `TRUST_PROXY=1` (the web apps are the one hop in front of the API), and the
  load balancer appends the client IP to `X-Forwarded-For`.

## 6. Process and compliance

| Control | Status |
|---|---|
| PCI DSS SAQ-A (hosted card fields), quarterly external scans | ⏳ |
| Independent penetration test before go-live and yearly | ⏳ |
| Incident response runbook (docs/INCIDENT-RUNBOOK.md): compromised accounts, leaked keys and secrets, key rotation, signing everyone out, breach notification deadlines (PDPC, DPDP Board, CERT-In) | ✅ |
| Quarterly access reviews of staff roles, keys and credentials (runbook procedure); offboarding: suspend revokes sessions | ✅ (owner to run each quarter) |
| PR template with a security checklist (access, step-up, PII, secrets, inputs, CSP, dependencies); second reviewer for auth, money or personal data | ✅ (branch protection: owner to enable) |

## Phases

- **S1 ✅:** frontend security headers with nonce CSP; API security headers; rate limiting; unspoofable client IP.
- **S2 ✅:** step-up codes for sensitive actions; idle timeouts; "Your sessions".
- **S3 ✅:** customer PII encrypted with a blind index; log scrubbing; security alerts.
- **S4 ✅:** CI and security pipelines; hardened images; dependency updates; PR checklist.
- **S5 ✅:** versioned keys with KMS envelope option and rotation; API key scopes and IP allowlist; retention and customer data requests; incident runbook.
- **Go-live:** infrastructure controls, PCI SAQ-A, penetration test.
