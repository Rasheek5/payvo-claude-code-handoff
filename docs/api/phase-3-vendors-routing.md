# Phase 3 API — Vendors, adapters, Mapper (routing), Pay Methods

Conventions as in [phase-1-auth.md](phase-1-auth.md). Every route needs an admin session and the listed permission; every change is audited in the same transaction (secrets never appear in audit entries).

**Decision (owner, 2026-12-13):** the admin "Mapper" is **routing** — `(country, method, currency) → primary vendor + optional fallback`. Vendors are integrated through **code adapters**. The prototype's no-code *field* mapper is deferred to a later phase.

## Catalog (`packages/schemas`)
- Methods: `cards`, `paynow`, `egiro`, `upi`, `nach`, `netbanking`, `fpx` (3DS is part of cards).
- Country → methods: SG cards/paynow/egiro · IN cards/upi/nach/netbanking · MY cards/fpx · ID, TH, PH, VN cards. **Draft — confirm with owner**; adding a method/country is a one-line change in `payment-methods.ts`.
- Currencies with minor-unit exponents (`money.ts`); fixed fees are stored as integer minor units.

## Vendors (`apps/api/src/vendors`) — permission `vendors`
| Method | Path | Access | Body | Result |
|---|---|---|---|---|
| GET | /admin/vendors | view | – | `VendorSummary[]` (stats: 30-day uptime and avg latency from connection tests, lowest fee %) |
| POST | /admin/vendors | edit | `{name, slug, adapter: 'stripe'\|'razorpay', countries[], methods[], notes?}` | 201 `VendorDetail` (status `DRAFT`) · 409 `SLUG_TAKEN` |
| GET | /admin/vendors/:id | view | – | `VendorDetail` (+ credentials, fees, recent checks, routing rules using it, webhook URL) |
| PATCH | /admin/vendors/:id | edit | `{name?, countries?, methods?, notes?, status?}` | `VendorDetail` |
| PUT | /admin/vendors/:id/fees | edit | `{fees: [{method, percent: "2.9", fixed: "0.30", currency}]}` | `VendorDetail` — replaces the whole schedule. One fee per **method and payment currency** (2026-12-13): a payment uses the fee in its own currency, so the fixed part is always deducted in full; routing skips a vendor with no fee in the payment currency (`VENDOR_NO_FEE`) |
| POST | /admin/vendors/:id/credentials | edit | `{label, type: live\|test\|sandbox, keyId, secret, webhookSecret?}` | 201 `VendorDetail` · 422 `CREDENTIAL_FORMAT` |
| POST | /admin/vendors/:id/credentials/:cid/revoke | edit | – | `VendorDetail` |
| POST | /admin/vendors/:id/credentials/:cid/check | edit | – | `HealthCheckView` — "Test connection" (recorded) |

Rules:
- Every method must exist in at least one of the vendor's countries (400 on `methods`).
- `slug` and `adapter` are fixed after creation. The adapter fixes the API base URL (`https://api.stripe.com`, `https://api.razorpay.com`), so stored secrets are only ever sent to the real vendor (no admin-editable URLs → no SSRF/exfiltration).
- Going `ACTIVE` needs an active credential; an `ACTIVE` vendor's last credential can't be revoked (pause first) — 409 `INVALID_STATE`.
- Removing a country/method still used by a routing rule → 409 `VENDOR_IN_USE`. Fees for removed methods are dropped.
- Fee edits only affect future payments: each payment copies its vendor fee when the vendor accepts it (see phase-4-payments.md).

### Credentials and encryption
- `secret` and `webhookSecret` are encrypted with **AES-256-GCM** (`SecretBox`) using `SECRETS_ENCRYPTION_KEY` (32 bytes, base64; keep it in a secrets manager, never in the DB). Ciphertext format `k1.<iv>.<tag>.<ct>`; the row id + field name is bound as AAD, so ciphertexts can't be swapped between rows/fields. `k1` is the key version for future rotation.
- The API never returns a secret, only `maskedSecret` (`••••` + last 4) and `hasWebhookSecret`.
- Adapters reject keys that don't match the credential type (e.g. `sk_test_` saved as live; `rzp_live_` required for live Razorpay).

### Adapters (`vendors/adapters`)
`VendorAdapter`: `validateFormat`, `checkCredentials`, `verifyWebhookSignature`. Phase 4 adds `createPayment`, `capture`, `refund`, `getStatus`, `parseWebhook`.
- Stripe: check = `GET /v1/balance` (Bearer). Webhooks: `Stripe-Signature` `t=…,v1=…`, HMAC-SHA256 of `t.body`, 5-minute tolerance.
- Razorpay: check = `GET /v1/payments?count=1` (Basic key_id:secret). Webhooks: `X-Razorpay-Signature` = HMAC-SHA256 hex of the body.
- Outbound HTTP goes through `VendorHttp` (10 s timeout, no redirects); tests replace it, so no test calls a real vendor. Errors are summarised (`Authentication failed (401)`, `Timed out`), never echoing vendor bodies.
- Webhook URL to register at the vendor: `${API_PUBLIC_URL}/webhooks/vendors/:slug` (the receiving endpoint ships with Phase 4).

## Mapper / routing (`apps/api/src/routing`) — permission `mapper`
| Method | Path | Access | Body / query | Result |
|---|---|---|---|---|
| GET | /admin/routing/rules | view | – | `RoutingRuleView[]` |
| POST | /admin/routing/rules | edit | `{country, method, currency, primaryVendorId, fallbackVendorId?, enabled?}` | 201 · 409 `RULE_EXISTS` · 422 `VENDOR_UNSUPPORTED` |
| PUT | /admin/routing/rules/:id | edit | same body (country/method/currency must match the rule) | `RoutingRuleView` |
| DELETE | /admin/routing/rules/:id | edit | – | 204 |
| GET | /admin/routing/resolve | view | `?country&method&currency` | `RouteResolution` — vendors to try in order, plus skipped ones with reasons |

`resolve` (used by the payments core in Phase 4): method must be enabled on Pay Methods (`METHOD_DISABLED`), a rule must exist and be on (`NO_RULE`, `RULE_DISABLED`); each vendor must be `ACTIVE` (`VENDOR_NOT_ACTIVE`) with an active credential (`VENDOR_NO_CREDENTIAL`). Primary first, then fallback. DRAFT/PAUSED vendors may be referenced by rules (to prepare routing) but are skipped.

## Pay Methods — permission `methods`
| Method | Path | Access | Body | Result |
|---|---|---|---|---|
| GET | /admin/payment-methods | view | – | `MethodSettingView[]`: every catalog (country, method) with `enabled`, active vendors supporting it, and whether an enabled rule covers it |
| PUT | /admin/payment-methods | edit | `{country, method, enabled}` | `MethodSettingView` |

Methods are **off until enabled**.
