# Phase 4 API — Payments core, vendor webhooks, merchant webhooks

Conventions as in [phase-1-auth.md](phase-1-auth.md): JSON only, errors are `{ code, message, issues? }`. Admin routes need a session and the listed permission and are audited.

**Owner decisions (2026-12-13):** merchant API keys are issued by Payvo staff until the merchant dashboard exists. Background work uses a Postgres outbox and an in-process worker (BullMQ later).

The `Transaction` entity in docs/04 is the `Payment` model.

## Merchant API (`/v1`) — `Authorization: Bearer pvsk_test_…` / `pvsk_live_…`
The key decides the merchant and the **mode**: test keys only use vendors' `test`/`sandbox` credentials, live keys only `live` ones. Each mode sees only its own payments. Session cookies are not accepted here.

| Method | Path | Body / query | Result |
|---|---|---|---|
| POST | /v1/payments | header `Idempotency-Key` (required, 1–255 chars) · `{amount, currency, country, method, reference, description?, customerEmail?, returnUrl?, metadata?}` | 201 `Payment` · 200 on replay |
| GET | /v1/payments/:id | – | `Payment` · 404 for other merchants'/modes' payments |
| GET | /v1/payments | `limit` (1–100, default 25), `startingAfter=<id>`, `status` | `{object:'list', data, hasMore}` newest first |

- `amount` is an integer in **minor units** (`1050` = SGD 10.50; VND has no minor unit).
- `method` must be offered in `country` (catalog in `payment-methods.ts`); unknown fields are rejected, so card data can't be sent by mistake.
- `metadata`: up to 20 string pairs.
- **Idempotency:** same key + same body returns the stored payment (`Idempotent-Replayed: true`) without calling a vendor again. Same key + a different body → 422 `IDEMPOTENCY_MISMATCH`. Keys are scoped per merchant and mode.
- 422 `ROUTE_UNAVAILABLE`: no usable route (method switched off, no rule, or no active vendor with a credential for this mode and a fee schedule). Nothing is stored.
- 401 `INVALID_API_KEY`: missing, unknown or revoked key, or a live key of a merchant that isn't approved.

`Payment` object: `{id: "pay_…", object: "payment", mode, amount, currency, country, method, status, reference, description, customerEmail, returnUrl, metadata, processor: "stripe"|"razorpay"|"simulator"|null, failure: {code, message}|null, checkoutSessionId, createdAt, updatedAt}`. Vendor costs, vendor ids and client secrets are never in it.

### Status machine (`packages/schemas/src/payments.ts`)
`created → pending | processing | succeeded | failed` · `pending → processing | succeeded | failed | canceled` · `processing → succeeded | failed`. `succeeded`, `failed` and `canceled` are final. All changes go through `PaymentTransitions`, which compares-and-sets the current status, so a late or out-of-order vendor event can't move a payment backwards.

### Routing and fallback
1. `RoutingService.resolve({country, method, currency, mode})` gives the primary vendor, then the fallback.
2. For each vendor: decrypt the newest usable credential in memory and call `adapter.createPayment` (Stripe: PaymentIntent with `Idempotency-Key = payment id`; Razorpay: Order).
3. **Network errors, timeouts, 5xx, 429, 401/403 (our credentials) or an unsupported method → try the next vendor.** A 4xx rejection of the payment itself fails it right away (`processor_declined`). If no vendor accepts it: `failed` / `processor_unavailable`.
4. Every try is stored as a `PaymentAttempt` (outcome, HTTP status, latency, error) and shown to staff.

Vendor calls run outside database transactions; each outcome is saved in its own short transaction.

### Vendor fee (CLAUDE.md hard rule)
When a vendor accepts a payment, Payvo copies its fee schedule for the method onto the payment, once:
- `vendorFeeRate`: the percent, e.g. `2.9000`.
- `vendorFee`: the total in the payment currency (percent part, rounded half-up in minor units, plus the fixed part if it's in the same currency).
- `vendorFeeCurrency`: the payment currency.
- `vendorFeeFixed` and `vendorFeeFixedCurrency`: the fixed part in its own currency, so a fixed fee in another currency is never lost.

Integer math only (`payments/vendor-fee.ts`). A database trigger (`payment_fee_immutable`) rejects any later change to these columns or to the vendor. Changing a vendor's fees only affects new payments.

## Inbound vendor webhooks — `POST /webhooks/vendors/:slug` (public)
This is the URL shown on the vendor's Overview tab; configure it at the vendor with the credential's webhook secret.
- The signature is checked over the **raw body** against the webhook secret of each active credential. Stripe uses `Stripe-Signature` with a 5-minute tolerance; Razorpay uses `X-Razorpay-Signature`. A bad signature gets 400 `WEBHOOK_SIGNATURE_INVALID`.
- Events are stored once per vendor event id (Stripe `id`, Razorpay `X-Razorpay-Event-Id`). Duplicates get 200 `{result: 'duplicate'}`, so vendor retries are safe.
- Handled events:
  - Stripe: `payment_intent.processing`, `.succeeded`, `.canceled` and `.payment_failed`.
  - Razorpay: `payment.authorized`, `payment.captured`, `order.paid` and `payment.failed`.
- Payments are matched by the vendor reference (PaymentIntent or Order id).
- A failed *attempt* (`payment_failed`, `payment.failed`) records the reason but leaves the payment `pending`, because the customer can retry in checkout.
- Response: `200 {received: true, result}`, where `result` is `applied`, `ignored_transition`, `failure_recorded`, `unknown_payment`, `no_change`, `duplicate` or `unhandled_type`.

## Merchant webhooks (outbound)
Events: `payment.processing`, `payment.succeeded`, `payment.failed`, `payment.canceled`. A payment's first state, `pending`, sends no event.

**Delivery**
- Payvo POSTs `{id: "evt_…", object: "event", type, mode, createdAt, data: Payment}` to each enabled endpoint of the same merchant and mode that subscribes to the type.
- Headers: `Payvo-Event-Id` and `Payvo-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`. Merchants should check the signature, reject old `t` values, and dedupe on the event id, because delivery is at-least-once.
- Any 2xx response means delivered. Otherwise Payvo retries after 1 min, 5 min, 30 min, 2 h, 6 h, 12 h and 24 h, then marks the delivery `failed`. Response bodies are never stored.

**Outbox**
- The event and its deliveries are written in the same transaction as the status change.
- `WebhookWorker` polls every `WEBHOOK_POLL_MS`.
- Deliveries are claimed with `FOR UPDATE SKIP LOCKED` and a 60-second lease.
- `BACKGROUND_JOBS=false` turns the worker off in a process.

**Endpoint URLs:** credentials in the URL are refused. In production the URL must be public `https://`; localhost, private IP literals and `.internal` hosts are refused. **Follow-up:** hostnames that *resolve* to private addresses need a DNS-level check at send time, via an egress proxy.

## Admin routes
| Method | Path | Permission | Body / query | Result |
|---|---|---|---|---|
| GET | /admin/merchants | merchants view | `status?` | `MerchantSummary[]` |
| GET | /admin/merchants/:id | merchants view | – | `MerchantDetail` (owner, payment counts) |
| GET | /admin/merchants/:id/api-keys | apiKeys view | – | `MerchantApiKeyView[]` |
| POST | /admin/merchants/:id/api-keys | apiKeys edit | `{label, mode}` | 201 `{key, secret}` (secret shown once) · 409 `MERCHANT_NOT_APPROVED` for live |
| DELETE | /admin/merchants/:id/api-keys/:keyId | apiKeys edit | – | revoked `MerchantApiKeyView` |
| GET | /admin/merchants/:id/webhook-endpoints | webhooks view | – | `WebhookEndpointView[]` |
| POST | /admin/merchants/:id/webhook-endpoints | webhooks edit | `{url, mode, events[], description?}` | 201 `{endpoint, secret}` (`whsec_…`, shown once, encrypted at rest) |
| PATCH | /admin/merchants/:id/webhook-endpoints/:eid | webhooks edit | `{enabled}` | `WebhookEndpointView` |
| DELETE | /admin/merchants/:id/webhook-endpoints/:eid | webhooks edit | – | 204 (deletes its delivery history) |
| GET | /admin/webhooks/deliveries | webhooks view | `status?, merchantId?, limit?, cursor?` | `{data: DeliveryView[], nextCursor}` |
| POST | /admin/webhooks/deliveries/:id/retry | webhooks edit | – | re-queues a `failed` delivery with a fresh schedule · 409 otherwise |
| GET | /admin/payments | merchants view | `merchantId?, mode?, status?, limit?, cursor?` | `{data: AdminPaymentView[], nextCursor}` (adds vendor, vendor reference, fee) |
| GET | /admin/payments/:id | merchants view | – | `AdminPaymentDetail` (+ routing attempts) |

## Background jobs
| Job | Interval | What |
|---|---|---|
| `WebhookWorker` | `WEBHOOK_POLL_MS` (2 s) | sends due webhook deliveries |
| `HealthCheckScheduler` | every minute | tests active credentials of ACTIVE vendors not checked in the last `VENDOR_HEALTH_INTERVAL_MINUTES` (5) |

## Not in Phase 4
- Hosted checkout: completing the payment at the vendor with the stored, encrypted client secret. That is Phase 5.
- Capture, refunds and `getStatus` reconciliation for payments stuck in `created`. A retry is safe, because the vendor idempotency key is the payment id.
- Rate limiting on `/v1`.
- Merchant self-service for keys and endpoints. That arrives with the merchant dashboard.
