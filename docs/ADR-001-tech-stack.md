# ADR-001: Tech stack and repository layout

- **Status:** Accepted by owner on 2026-12-13 (stack as proposed; placeholder roles; Inter on marketing too)
- **Date:** 2026-12-13
- **Scope:** All surfaces in CLAUDE.md (marketing, admin, auth, onboarding, hosted checkout, merchant dashboard) + the public payments API.

## Context
- Payvo is a payment orchestrator: it holds merchant API keys and vendor secrets (encrypted), and stores an immutable vendor fee on each transaction. It processes payments but never stores raw card data. Correctness, auditability and security matter more than raw speed.
- There are 5 web surfaces on separate hosts, plus one public API and an internal admin API.
- The prototypes are vanilla HTML/CSS with exact design tokens (docs/02). The real app must match them pixel for pixel, rebuilt as components.
- Team size is small. One language end to end lowers the cost of switching between front end and back end.
- Money must never be a float. Vendor fees must be stored at processing time and never recalculated.

## Decision

### Language and tooling
| Concern | Choice | Why |
|---|---|---|
| Language | **TypeScript** (strict) everywhere | One language; types shared between API and UI. |
| Monorepo | **pnpm workspaces + Turborepo** | Simple, fast, cached builds; one install. |
| Runtime | Node.js 22+ (tested on 24) | All packages are **ESM** (`"type":"module"`); NestJS 12 is ESM-only. |
| Lint/format | ESLint + Prettier | |
| Tests | **Vitest** (unit), **Supertest** (API), **Playwright** (E2E + visual diff against prototypes) | Visual snapshots compare each ported screen with its prototype. |

### Back end
| Concern | Choice | Why |
|---|---|---|
| API framework | **NestJS** (Fastify adapter) | Modules, guards (RBAC), interceptors (audit log) and DI suit a large, rule-heavy domain. One module per area: auth, admin-users, merchants, vendors, payments… |
| Database | **PostgreSQL 16** | ACID transactions for payments/ledger; JSONB for audit before/after and vendor payloads. |
| ORM / migrations | **Prisma 7.10** (pinned; v8 is still RC) with the `pg` driver adapter | Typed client, clear schema file, migrations reviewed in PRs. Money stored as `BIGINT` minor units + ISO currency; rates as `NUMERIC`. |
| Cache / queues | **Redis 7 + BullMQ** | OTP rate limits, resend cooldowns, sessions; jobs for emails, webhook delivery with retry/backoff, vendor status polling. |
| Validation | **Zod** schemas in a shared package | Same schema validates on the server and in forms on the client. |
| Auth (staff + merchant users) | Server-side sessions in Redis, `HttpOnly; Secure; SameSite=Lax` cookie, per-host | No JWTs in the browser; sessions can be revoked at once. Passwords hashed with **argon2id**. |
| 2FA | Email OTP only: 6 digits, stored hashed, 10 min expiry, 30 s resend cooldown, 5 attempts max | Per CLAUDE.md. |
| Public API auth | Merchant API keys (`pk_`/`sk_` + live/test) stored as hashed values; shown once | |
| Secrets at rest | Envelope encryption: AES-256-GCM data keys, wrapped by a KMS key (AWS KMS in prod, a local key in dev) | Vendor secrets and bank account numbers. Shown once. |
| Email | Provider behind an `EmailService` interface (Postmark or AWS SES); **Mailpit** locally | Templates are not designed yet (docs/06), so start with plain, simple templates. |
| Webhooks out | HMAC-SHA256 signed, with timestamp header; BullMQ retries | |
| Idempotency | `Idempotency-Key` header on POST /v1/* stored in Postgres | Required for payments. |

### Front end
| Concern | Choice | Why |
|---|---|---|
| Framework | **Next.js 16 (App Router)**, one app per host | marketing (SSG/SEO), admin, merchant (auth + onboarding + dashboard), checkout. Separate apps keep cookies, CSP and deploys isolated. |
| Styling | **Tailwind CSS v4** with theme built from a shared `@payvo/tokens` package that also emits CSS variables | Tokens in docs/02 become the single source; no ad-hoc colours. |
| Components | `@payvo/ui`: our own components (Button, Input, OTPInput, Modal, Table, Badge, Sidebar…) built to match the prototypes; Radix primitives underneath for accessibility | Not shadcn defaults: the prototype look must win. |
| Forms / data | React Hook Form + Zod; TanStack Query against the API | |
| Fonts | `next/font` self-hosted Inter + JetBrains Mono | Fixes the login prototype's wrong fonts. |
| Checkout | Small Next.js app with a strict CSP; card fields go through the vendor's hosted fields/tokenisation (Stripe Elements, Razorpay Checkout, etc.) | Keeps card data off our servers (PCI SAQ A-EP at most). |

### Repository layout
```
apps/
  api/          NestJS — /v1 (public), /admin, /auth, /merchant
  web-marketing/  payvo.io
  web-admin/      admin.payvo.io
  web-merchant/   merchant.payvo.io (auth, onboarding, dashboard)
  web-checkout/   pay.payvo.io
packages/
  tokens/       design tokens -> CSS vars + Tailwind theme
  ui/           shared React components
  schemas/      Zod schemas + shared types (API contracts)
  db/           Prisma schema, migrations, seed
  config/       eslint, tsconfig, prettier presets
infra/
  docker-compose.yml  Postgres, Redis, Mailpit
```

### Hosting (proposed, can be decided later)
AWS **ap-southeast-1 (Singapore)**: ECS Fargate (or Fly.io to start), RDS Postgres, ElastiCache Redis, KMS, SES. Data-residency rules (India RBI for payment data) need legal review before go-live; this is noted, not decided.

## Alternatives considered
- **Express/Fastify without Nest:** lighter, but RBAC, audit and module structure would be built by hand. Nest's guards and interceptors fit the "every admin action is audited" requirement.
- **Next.js API routes as the back end:** fewer moving parts, but a payments API needs long-running workers, queues and a clear trust boundary away from UI code.
- **Drizzle instead of Prisma:** closer to SQL and lighter. Prisma was chosen for easier onboarding and migrations. Drizzle is a reasonable swap if the owner prefers it.
- **Go/Java for the API:** strong for payments, but loses the shared types and the single-language team benefit.
- **One Next.js app for all hosts:** simpler deploys, but cookies and CSP get mixed between admin, merchant and checkout.

## Consequences
- Local dev needs Docker (Postgres, Redis, Mailpit).
- Visual parity is enforced by Playwright screenshots against the prototypes for each ported screen.
- Money handling rule: integer minor units + currency code everywhere; the vendor fee fields (`vendorFee`, `vendorFeeCurrency`, `vendorFeeRate`) are written once and protected by a DB trigger that rejects updates.
- Audit log is append-only (no UPDATE/DELETE grants for the app role).

## Open questions for the owner
1. ~~Confirm the stack~~ — **accepted as proposed.**
2. **Roles:** prototype names only Super Admin and Operations. **Decision:** use placeholders Finance, Compliance, Support (read-only) with a draft permission matrix in seed data; owner may revise.
3. ~~Landing font~~ — **Decision:** switch marketing to Inter (Sora dropped).
4. Email provider (Postmark vs SES) and hosting (AWS vs Fly.io to start).
5. Are admin staff created only by invite (first Super Admin via a seed script)? Assumed yes.

## Implementation notes (added during Phase 1, 2026-12-13)
- Versions in use: NestJS 12.6 (Fastify 5), Prisma 7.10.1, Zod 4, Vitest 4, Turborepo 2.11, pnpm 12 (via corepack).
- Integration tests run the real AppModule against **PGlite** (in-process Postgres over the wire protocol) with the real migrations, so no Docker is needed for `pnpm test`. Docker Compose is still the dev setup.
- Phase 1 sends email inline (not via BullMQ yet). Move it to a queue when Redis/BullMQ is introduced for webhooks (Phase 4).

## Implementation notes (added during Phase 2, 2026-12-13)
- **Styling: ported CSS instead of Tailwind (for now).** The admin screens are ported straight from the prototype CSS into `packages/ui/src/styles/*.css`, on top of the `@payvo/tokens` CSS variables. Class names match the prototypes (`.nav-item`, `.tbl`, `.fbtn`, `.rbadge`, `.modal`…), so prototype → app diffs stay easy to review and no colour or size is retyped. Tailwind can still be added later for new, undesigned screens (merchant dashboard); the tokens package is ready for it. **Owner: flag if you want Tailwind adopted now.**
- **Forms and data:** pages are React Server Components that fetch with the forwarded session cookie (`lib/server-api.ts`); mutations go through the same-origin proxy and then `router.refresh()` (`lib/use-api-action.ts`). That covers the current screens without React Hook Form or TanStack Query; both stay options for the larger merchant dashboard forms and live views.
- **Radix:** not added yet. `Modal` (focus trap, Esc, focus return) and `Menu` are small in-house components; revisit if we need comboboxes or popovers with complex positioning.
- **Permissions in the UI** are for navigation only (hidden nav items, "no access" pages); the API enforces every route.

## Implementation notes (added during Phase 3, 2026-12-13)
- **Mapper = routing** (owner decision). Vendor integrations are code adapters behind one `VendorAdapter` interface; the no-code field mapper from the prototype is deferred. See `docs/api/phase-3-vendors-routing.md`.
- **Secrets at rest:** vendor API secrets use AES-256-GCM with an app-level key (`SECRETS_ENCRYPTION_KEY`) and row-bound AAD. Production should hold the key in a secrets manager (AWS Secrets Manager / GCP Secret Manager); moving to KMS envelope encryption later only changes `SecretBox`. The key version prefix (`k1`) allows rotation by re-encrypting.
- **Vendor base URLs are fixed per adapter**, not admin-editable, so a compromised admin account can't redirect stored secrets to another host.
- **Health:** "Test connection" records checks that feed uptime/latency. Scheduled checks were added in Phase 4.

## Implementation notes (added during Phase 4, 2026-12-13)
- **Background jobs: Postgres outbox now, BullMQ later** (owner decision; deviates from the BullMQ + Redis plan above). Payment status changes write an `OutboxEvent` plus one `WebhookDelivery` per subscribed endpoint *in the same transaction*, so no event is lost or sent for a rolled-back change. An in-process worker claims due deliveries with `FOR UPDATE SKIP LOCKED` and a lease, so several API processes can run it. Swapping in BullMQ later only replaces the poller (`WebhookWorker`); the tables stay. Redis is still not needed.
- **Merchant API keys are admin-issued** (owner decision) until the merchant dashboard exists (Phase 9). Same scheme as platform keys: `pvsk_{test|live}_…`, SHA-256 at rest, shown once. Live keys only for `APPROVED` merchants, and stop working if approval is withdrawn.
- **Vendor fee immutability is enforced twice:** the app copies the fee once when the vendor accepts a payment, and a Postgres trigger rejects any later change to the fee columns.
- **Routing now requires a fee schedule** for the method (`VENDOR_NO_FEE`), so every payment's cost is known.
- **Scheduled vendor health checks** run on the same in-process job runner (`HealthCheckScheduler`, every `VENDOR_HEALTH_INTERVAL_MINUTES`).
- **Merchants and Webhooks screens:** no prototype exists for the Webhooks screen or for the merchant Payments/Webhooks tabs; they reuse the admin prototype's table, filter-pill and tab patterns. The Merchants list and detail header follow `payvo-admin-v3.html`; columns and tabs that need Phase 6–7 data (plan, volume, KYC, bank accounts) are left out until then.

## Implementation notes (added during Phase 5, 2026-12-13)
- **Hosted checkout is its own Next.js app** (`apps/web-checkout`, pay.payvo.io), with no login: the unguessable `cs_` session id is the capability. It talks to the API through the same same-origin `/api` proxy as the other apps.
- **Card data never reaches Payvo (PCI DSS SAQ A).** Cards are entered in the processor's own fields or window (Stripe Elements, with Stripe running 3-D Secure; Razorpay Checkout for UPI, cards and net banking), and bank logins happen on the bank's site (FPX redirect). The API schemas reject unknown fields, so card data can't be posted by mistake. The prototype's card form and 3-D Secure screen are used only with the Payvo Test Processor.
- **Payvo Test Processor** (`simulator` adapter): a built-in, test-mode-only vendor with no network calls, so sandboxes, previews and E2E can run end to end without vendor keys. It goes through the same routing, fee snapshot, state machine and outbox as a real vendor.
- **Each checkout attempt is a normal Payment** created through `PaymentsService.start` (shared with `POST /v1/payments`). The first success completes the session, in the same transaction as the payment's status change.
- **Prototype deviations**, honest copy over demo copy: no "PCI DSS Level 1" badge (Payvo has no such attestation yet), no fake UPI name verification, UPI app buttons or PayNow UEN block, no save-card option, eGIRO/NACH hidden until Phase 8, a test-mode strip in test sessions, and the demo bar and device switcher removed.


## Implementation notes (added during Phase 6, 2026-12-13)
- **Onboarding autosaves drafts; the API decides completeness.** Each step is stored as entered (blank values dropped) and checked against the strict schemas in `@payvo/schemas` on every save. Continue shows the step's issues; submit needs every step complete. A rejected application becomes editable again and is resubmitted through the same flow.
- **KYC storage (owner decision: S3-compatible).** Files are encrypted by Payvo with SecretBox (AES-256-GCM, file-id-bound) before upload, so the bucket only ever holds ciphertext. Admin downloads are **proxied through the API** (decrypt, audit, `Content-Disposition: attachment`) rather than presigned URLs, because a presigned URL would serve ciphertext and bypass the audit. `STORAGE_DRIVER=local` exists for development and is refused in production.
- **Website checks (owner decision: real fetch + manual).** An undici agent validates every resolved address at connect time (DNS-rebinding safe) and redirects are followed by hand, each hop re-checked. "Products listed" stays a manual reviewer check. Tests and E2E replace the fetcher (no internet).
- **Confirmations → Applications** (owner decision: two tabs). Opening an application or a KYC file needs `confirmations: edit` and is audited; `view` roles see only the queue. Decisions are made on the review page, not from the list card.
- **Prototype deviations:** select fields start empty (no preselected volumes or currencies a merchant could submit without reading); payment methods are the Payvo catalog (Cards, PayNow, UPI, FPX, Net Banking, eGIRO, NACH), not the prototype's wallet list, with methods outside the merchant's country labelled; the custom plan's "Timeline to Go Live" is dropped and its requirements text is optional; the "free policy generator at policies.payvo.io" note is replaced by a note that JavaScript-only sites are checked by hand; "Contact Sales" opens an email to sales@payvo.io; the declaration links point to payvo.io/legal pages that the owner still needs to publish. After submission, merchants see an "Application under review" status page (not designed in the prototypes) until the dashboard (Phase 9).

## Implementation notes (added during Phase 7, 2026-12-13)
- **Payvo bills through Payvo (owner decision: invoice + pay link).** Invoices are paid on Payvo's own hosted checkout under a platform billing account (`Merchant.isPlatform`, id `payvo_platform`), so subscription payments use the same routing, fee snapshot and state machine as merchant payments, and need no extra provider. `InvoiceSettlement` closes the invoice inside the payment-success transaction. `BILLING_CHECKOUT_MODE` must be `live` in production.
- **Local-currency plans (owner decision).** Plans moved from a code constant to the database (`Plan`, `PlanPrice` per currency). The seeded local prices are **placeholders** converted from the USD list (docs/01) for the owner to replace in Edit Plan. MRR is reported per currency; no FX conversion.
- **Subscriptions snapshot their price**, in the spirit of the stored vendor fee: plan price edits never change existing subscriptions; plan or cycle changes apply from the next invoice, without proration.
- **Overdue (owner decision: remind, then flag).** A billing poller (same pattern as the webhook worker) issues invoices, sends invoice/receipt emails and reminders at +3 and +7 days, and flags Past Due at +14 days. No automatic suspension.
- **Additions not in the prototypes:** the Invoices tab, the hosted invoice page (`pay.payvo.io/i/…`, checkout visual language), and the merchant's plan and invoices on the approved status screen. Per currency the plan cards show one currency at a time (picker); the merchants list gains the prototype's Plan column (Volume and Accounts wait for Phase 8). The prototype's Plan field in Invite Merchant is not used: merchants choose in onboarding.
- **Open for the owner:** real local prices, bank transfer details (`BILLING_BANK_TRANSFER`), tax on invoices, payment terms (7 days) and the reminder schedule.

## Implementation notes (added during Phase 8, 2026-12-13)
- **Money flows through Payvo (owner decision).** Vendors pay out to Payvo; a settlement job creates one payout per merchant, mode and currency each day for payments and refunds older than T+2, net of refunds and the **stored** vendor fees (at cost). Lines are claimed with a `settlementId` inside one transaction, the payout is unique per (merchant, mode, currency, cut-off day), and a DB check keeps `net > 0`, so replicas can't double-pay. The payout account is copied (sealed with SecretBox) onto the settlement so a later bank change can't redirect a payout Finance is about to send; full details are revealed per settlement and audited.
- **Refunds (owner decision: API + admin, no approval).** `amountRefunded` is reserved on the payment under `SELECT … FOR UPDATE` and a DB check keeps it ≤ the amount. Vendor calls happen outside the transaction with the refund id as the idempotency key; a lease on `nextAttemptAt` lets one worker own each retry. Refund state changes (`RefundTransitions`) and the risk engine live in `PaymentsModule` because vendor webhooks and payment creation need them.
- **Risk (owner decision: hold for review).** Rules are data (conditions as validated JSON), evaluated when a payment is created, before routing. Held payments use a new `in_review` status; the matched rules, score and decision are stored on the payment and never re-evaluated, in the spirit of the vendor fee. Approving dispatches the payment through the normal routing; hosted checkout waits on a review screen and resumes the same attempt (same idempotency key).
- **Mandates (owner decision: full flow on the test processor).** eGIRO/NACH mandates have their own lifecycle, hosted authorisation page (`pay.payvo.io/m/…`, ported from the prototype's eGIRO screen) and webhooks; charges are payments with a `mandateId`, pinned to the mandate's processor. Stripe and Razorpay adapters report mandates as unsupported until real eGIRO/NACH vendors are connected.
- **Insights without FX.** Dashboard, Live Activity, Analytics and Revenue & Costs show money in one currency at a time (picker); cross-country comparisons use transaction counts. Vendor health comes from the stored health checks. Reports are streamed as CSV in pages, capped at 100k rows, formula-injection safe and audited.
- **Prototype deviations:** the Confirmations "Auto-approve below $500" toggle and IP details are not built (no IP data is collected at checkout; a rule like "amount at least …" covers the intent); the eGIRO screen does not collect a first payment (the mandate is set up, the merchant charges it via the API); the dashboard's "Revenue by Country" shows transactions by country, each in its local currency; Live Activity gains a Revenue & Costs tab (docs/03 item 5) and a Live/Test switch. Refunds, Settlements, Mandates, Risk Rules and Reports have no prototype panels and follow the existing table pages.
- **Open for the owner:** a real eGIRO vendor (Singapore), and whether a vendor's fixed fee in another currency (e.g. a USD fixed fee on an SGD payment) should be deducted: it is stored on the payment but, with no FX source, not taken off the payout.

## Implementation notes (Phase 8 follow-ups, 2026-12-16)
- **NACH through Razorpay e-mandates (owner decision).** A mandate is a Razorpay registration link (`inv_…`, amount 0, `subscription_registration.method = emandate`); the hosted mandate page redirects to it. Its state is read from the recurring token on the authorising payment (`confirmed` = active, `rejected` = failed). Bank approval can take days, so a worker re-checks pending real mandates every 10 minutes (`Mandate.bankCheckedAt`). Charges are an auto-captured order plus `payments/create/recurring` on the token; the order id is the payment's reference, so the usual order webhooks settle it. Cancel deletes the token (or cancels an unused link). Needs recurring payments enabled on the Razorpay account. eGIRO stays on the test processor.
- **Payout providers (owner decision: Finance chooses).** Admin → Settlements → Payout providers holds providers like vendors: credentials sealed with SecretBox (only non-secret fields come back, as a hint), a webhook secret, a mode and currencies. A default per mode and currency is only *preselected*: Finance still presses Pay and picks "Send via X" or "Mark paid manually". No default = manual, as before. Sending moves the settlement to `processing`; the provider's signed webhook (`POST /webhooks/payouts/:providerId`) or a 5-minute background check makes it `paid` (the bank reference, e.g. UTR, becomes the paid reference; same audit, email and `settlement.paid` event as a manual payout) or `failed` (owed again; send or mark paid). **No double payouts:** each send attempt has one idempotency key (`<settlement>.<sentAt>`); a call with no answer (timeout, 5xx) stays `processing` and is re-sent with the same key, and only a call the provider certainly refused (401/403/429) returns the settlement to Finance. A processing settlement can't be marked paid or failed by hand.
- **Adapters:** RazorpayX (INR; composite payout call, IMPS up to INR 5,00,000 and NEFT above, IFSC from the bank account's branch code, reversals count as failed) and "Payvo Test Payouts" (test mode only; an account number ending 0000 bounces). Airwallex and Wise are not built yet: each needs its own adapter, chosen when Payvo has accounts with them.

## Phase 9: merchant app (owner decisions 2026-12-16)
- **Same panel as admin, scoped to one merchant.** merchant.payvo.io uses the admin layout and screens (no new design): Dashboard, Live Activity, Analytics, Confirmations, Refunds, Settlements, Mandates, Reports, API Keys, Webhooks, Dev Sandbox, Business Profile, Team & Roles, Audit Log, Settings. Payvo's own infrastructure (vendors, routing, pay methods, payout providers, staff) stays admin-only. The earlier separate prototype (`payvo-merchant-dashboard.html`) is superseded.
- **Shared components, not copies.** The panel shell lives in `@payvo/ui/panel` (`PanelShell`, nav from data, `NoAccess`, `ComingSoon`); both apps render it. Each later slice moves the admin screen it reuses into the shared package and has both apps pass their own API paths and permissions.
- **Custom merchant roles.** `MerchantRole` per merchant (name, permissions per `MerchantModule`: none/view/edit) replaces the OWNER/MEMBER enum. Each merchant has one locked Owner role (unique partial index) and starts with editable Admin, Developer, Finance and Viewer roles. Existing members moved to a "Member" role with their previous access. `@RequireMerchantPermission(module, access)` guards merchant routes; handlers still scope every query to the session's merchant. `/auth/merchant/me` returns the role, permissions and merchant status.
- **Access:** before approval merchants see onboarding and `/application` (status); approved merchants get the panel.
- **Confirmations:** merchants write their own risk rules and review what those rules hold, on top of Payvo's rules (Payvo-rule holds stay with Payvo staff).
- **Profile changes split by risk:** contact and support details and the logo apply at once; legal name, registration, address, directors, bank accounts and website are change requests reviewed by Payvo staff in admin Confirmations.
- **Dev Sandbox (built 2026-12-17):** test mode only. "Create a test checkout" calls the same `CheckoutService.create` as a test key (so routing and risk rules apply) and shows the equivalent `curl` request and JSON response. "Send a test webhook" sends one event type to one test-mode endpoint (whatever it subscribes to), built from the merchant's latest test object of that kind, so the payload has the real shape; with none, it asks the merchant to create one first. A testing guide lists the test-mode behaviours. The admin panel's Dev Sandbox is still "Coming soon".
- **Shared views (slice 2):** `@payvo/ui/views` holds the screens both panels render (Analytics, Live feed, Refunds, Settlements, Mandates, Reports, dashboard cards, status pills, formatters). Each takes `audience: 'admin' | 'merchant'`: the API prefix (`/admin/...` or `/merchant/...`), whether the merchant column shows, and wording. Admin-only actions are passed in (Settlements: Pay / Failed and bank details).
- **Merchant panel API:** `/merchant/insights/{dashboard,live,analytics}`, `/merchant/refunds`, `/merchant/settlements[/:id]`, `/merchant/mandates[/:id/cancel]`, `/merchant/reports/:type`. They call the admin services with the merchant pinned from the session (`@PanelMerchant()`); a `merchantId` in the query is ignored. Merchants see "Payvo support" instead of staff names, and settlements without the payout provider (as in the `settlement.paid` webhook). Panel routes need an approved merchant.
- **Self-service keys and webhooks (slice 3):** `/merchant/api-keys` (list, `accounts`, create, revoke) and `/merchant/webhooks/{endpoints,deliveries}` use the same services as the staff screens, so keys and endpoints issued either way look the same; secrets are still shown once. The staff tabs on a merchant's page and the merchant's own screens render the same `MerchantKeysCard`, `WebhookEndpointsCard` and `WebhookDeliveriesView`.
- **Merchant Audit Log:** `AuditLog.merchantId` names the merchant an entry concerns. It is set from the acting merchant user (`actorFor`), or passed by staff and system actions the merchant should see (keys, endpoints, refunds, mandates, settlements, invoices, subscription, application decision, payment reviews). Staff-only reads (viewing an application, downloading KYC files, reading bank details, exporting reports) leave it null. Existing entries were backfilled in the migration. `/merchant/audit-log` shows staff and system entries as "Payvo support" / "Payvo", without email, IP or payload.
- **Merchant Team & Roles (slice 4):** `/merchant/team` (invite, change role or access, resend and revoke invites) and `/merchant/roles` (custom roles CRUD), both under the `team` permission. Teammates join through a `member` invite link (password → email code → panel; 48 h). Guardrails, enforced by the API and mirrored in the UI: nobody changes their own role or access; only Owners grant, change or revoke the Owner role; the last active Owner can't be removed; the Owner role is locked; a role still held by someone can't be deleted. Suspending signs the person out at once; role changes apply on the next request. Admin and merchant render the same `TeamMembersView`.
- **Merchant Confirmations (slice 5):** merchants write their own risk rules (`/merchant/risk-rules`, `RiskRule.merchantId`; null = a Payvo rule) and see their held payments (`/merchant/risk-reviews`). The engine runs Payvo's rules plus the paying merchant's. A payment held only by the merchant's own rules (`Payment.reviewByMerchant`, shown as `risk.approvedBy`) is the merchant's to approve; any Payvo rule in the match makes it Payvo's, and the merchant may only decline it. Merchants see Payvo's rules as "Payvo risk check" and staff decisions as "Payvo support", without the internal note. Both apps render `PaymentReviewsView` and `RiskRulesView`.
- **Business Profile (slice 6):** `/merchant/profile` shows the onboarding record (business, directors, settlement accounts). Contact details (`CONTACT_FIELDS`) save at once. Verified details change through a `ProfileChange` (sealed, one pending per section, withdrawable) that staff approve or turn down with a note in admin → Confirmations → Profile changes (`/admin/profile-changes`). Approving writes the onboarding record, and `Merchant.legalName` for business changes, in the same transaction, so the next payout uses an approved bank account. View-only members see ID and account numbers masked. The country is fixed. The request form reuses the onboarding step components.
- **Auto-approve (prototype Confirmations toggle):** admin → Confirmations → Payments has an on/off switch and limits **per currency** (no FX), stored in `PlatformSetting` `risk.autoApprove`. A payment that only Payvo's review rules match goes straight to its vendor when it is below its currency's limit, recorded as approved by "Auto-approved". Block rules and merchants' own rules still apply. Seen by Confirmations viewers, changed by `risk` editors, and audited.
- **Logo:** merchants upload a PNG or JPG (≤ 200 KB, checked against its magic bytes; no SVG) on Business Profile. It applies at once, is stored on `Merchant`, and is served publicly at `/public/merchants/:id/logo` (versioned URL, `nosniff`). Hosted checkout shows it in place of the initials.
- **Profile change emails:** the team member who sent a change hears Payvo's decision by email (template `profile-change-decided`), with the reason when it is turned down.
- **No FX (owner decision 2026-12-17):** Payvo processes no payment that would need a currency conversion. Routing already skips a vendor without a fee in the payment's currency, and a payment with no such vendor is refused (`ROUTE_UNAVAILABLE`). Older payments holding a fixed fee in another currency keep it on record but not on the payout. Hosting and data residency: to discuss later.
- **Data fetching and state (owner request 2026-12-17):**
  - **Server data:** pages are Server Components and render their first data on the server, as before.
  - **API client:** one typed `fetch` client, `@payvo/ui/http` (`request`), shared by server helpers (`serverGet`, `panelGet`, checkout `publicGet`) and the browser (`api()` through each app's `/api` proxy). It returns `ApiResult<T>` (it never throws for HTTP or network errors), has a 15 s timeout, takes an AbortSignal, and retries GETs only (network errors, 429/502/503/504, backoff plus Retry-After). Writes are never retried: Idempotency-Key covers them. It sends Blobs as raw uploads. **Not axios:** it bypasses Next.js `fetch` handling and adds nothing this client lacks.
  - **Client server-state:** **TanStack Query v5** (`@payvo/ui/query`: `QueryProvider` in each app's root layout, `useApiQuery`, `useApiInfiniteQuery`, keys under `['api', …]`, devtools in development). It covers data loaded in the browser: payment and settlement details, Audit Log "Load more", and Live Activity polling (paused while the tab is hidden). `useApiAction` invalidates `['api']` and calls `router.refresh()` after every save, so client caches and server-rendered lists stay current.
  - **Not RTK Query or Redux:** they need a global store and would keep a second copy of server-rendered data.
  - **Client UI state:** local `useState` and URL search params (tabs, filters, mode). **Zustand** is the choice once there is shared client-only state; none exists yet.
  - Hosted checkout's payment state machine keeps its own polling: it's a timed flow, not cached data.
- **One version per dependency (owner rule 2026-12-17):** every external package's version lives once, in the pnpm **catalog** in `pnpm-workspace.yaml`. Each `package.json` says `"catalog:"` (workspace packages: `workspace:*`). To upgrade, change that one line and run `pnpm install`. `catalogMode: strict` makes `pnpm add` write new packages to the catalog, and `pnpm check:deps` (`scripts/check-deps.mjs`, run before `pnpm test`) fails on any version pinned outside it.
- **Slices:** (1) shell, roles, permissions, Settings → Plan & billing: done. (2) Dashboard, Live Activity, Analytics, Refunds, Settlements, Mandates, Reports: done. (3) API Keys, Webhooks, Audit Log: done. (4) Team & Roles: done. (5) Confirmations: merchant risk rules and review queue: done. (6) Business Profile and change requests: done. (6) Business Profile and change requests, with the admin review tab.
