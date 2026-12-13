# Phase 8 API — Risk, refunds, mandates, settlements and insights

Conventions as in [phase-1-auth.md](phase-1-auth.md); the merchant API (`/v1/*`, `Authorization: Bearer pvsk_…`, `Idempotency-Key` on POST) as in [phase-4-payments.md](phase-4-payments.md). Amounts are integers in minor units and are never added across currencies (there is no FX source).

Owner decisions (2026-12-13):
- **Money flows through Payvo.** Payments are collected on Payvo's vendor accounts. Payvo pays each merchant's bank account **daily, T+2**, one payout per merchant and currency, **net of refunds and the stored vendor fees (at cost, no markup)**. Finance sends the bank transfer and marks it paid.
- **Refunds:** from the merchant API and from the admin panel, with **no approval step**. Each is sent to the payment's vendor at once.
- **Risk:** a rule either **holds a payment for review** before it reaches a vendor (staff approve or decline it in Confirmations → Payments) or **blocks** it outright.
- **Mandates:** the full flow (API, hosted authorisation page, charges, admin page, webhooks) runs on the **Payvo Test Processor**. Real eGIRO / NACH vendors come later.

## Risk rules
A rule matches a new payment when **all** its conditions match. Its `score` (1–100) is added to the payment's risk score; held payments scoring **70+** show as High Risk. If any matching rule blocks, the payment fails at once with `risk_blocked` ("This payment was declined."); otherwise, if any matching rule reviews, it becomes `in_review` (webhook `payment.in_review`) and waits.

| Condition `type` | Fields | Matches when |
|---|---|---|
| `amount_at_least` | `currency`, `amount` | same currency and amount ≥ `amount` |
| `country_in` | `countries[]` | payment country is listed |
| `method_in` | `methods[]` | payment method is listed |
| `email_domain_in` | `domains[]` | customer email domain is listed (case-insensitive) |
| `new_customer` | – | no earlier succeeded payment from this email at this merchant (or no email) |
| `velocity` | `count` 2–100, `minutes` 1–1440 | this email made ≥ `count` payments (this one included, any merchant) in the window |

| Method | Path | Access | Body / query | Result |
|---|---|---|---|---|
| GET | /admin/risk-rules | risk view | – | `RiskRuleView[]` (with `matches30d`) |
| POST | /admin/risk-rules | risk edit | `{name, action: review\|block, score, conditions[1–6], active}` | 201 `RiskRuleView` |
| PUT | /admin/risk-rules/:id | risk edit | same | `RiskRuleView` |
| DELETE | /admin/risk-rules/:id | risk edit | – | 204 |
| GET | /admin/risk-reviews | confirmations view | `?filter=pending\|high_risk\|approved\|declined` | `{stats, data: AdminPaymentView[]}` |
| POST | /admin/risk-reviews/:paymentId | confirmations edit | `{decision: approve\|decline, note?}` | `AdminPaymentView` · 409 unless pending review |

Approving sends the payment to its vendor (routing as usual); declining fails it with `risk_declined`. Each condition type may appear once per rule. Rule changes and decisions are audited. A payment's matched rules, score and review are stored on it (`risk` in `AdminPaymentView`), like the vendor fee: later rule edits don't change them.

Hosted checkout shows a "Confirming your payment…" screen while a payment is held and carries on with the same attempt once it's approved.

## Refunds
| Method | Path | Access | Body / query | Result |
|---|---|---|---|---|
| POST | /v1/refunds | merchant key | `{paymentId, amount?, reason?, note?, metadata?}` | 201 `RefundView` (200 on idempotent replay) |
| GET | /v1/refunds | merchant key | `?paymentId=&limit=&startingAfter=` | `{object: 'list', data, hasMore}` |
| GET | /v1/refunds/:id | merchant key | – | `RefundView` |
| GET | /admin/refunds | refunds view | `?status=&merchantId=&paymentId=&limit=&cursor=` | `{stats, data: AdminRefundView[], nextCursor}` |
| POST | /admin/payments/:id/refunds | refunds edit | `{amount?, reason?, note?}` | 201 `AdminRefundView` (audited `refund.created`) |

- `amount` omitted = everything not yet refunded. `reason`: `requested_by_customer` (default), `duplicate`, `fraudulent`, `other`.
- Only **succeeded** payments can be refunded (422 `REFUND_NOT_ALLOWED`); at most the amount left (422 `REFUND_TOO_LARGE`, "At most SGD 40.00 can still be refunded"). The payment's `amountRefunded` is reserved under a row lock, so concurrent refunds can never exceed the payment.
- Statuses `pending → succeeded | failed`. The vendor is called straight away (its idempotency key is the refund id); temporary errors are retried at 1, 5, 30 and 120 minutes, then the refund fails with `processor_unavailable`. A refund the vendor reports as pending is re-checked every 15 minutes and also finished by the vendor's webhook. A failed refund gives the amount back to the payment.
- Webhooks: `refund.created`, `refund.succeeded`, `refund.failed` (data = `RefundView`).
- Vendors: Stripe (`POST /v1/refunds`), Razorpay (refund of the order's captured payment), the Test Processor (succeeds at once).

## Mandates (eGIRO in SG / SGD, NACH in IN / INR)
| Method | Path | Access | Body / query | Result |
|---|---|---|---|---|
| POST | /v1/mandates | merchant key | `{method, currency, maxAmount, frequency?, reference, description?, customerEmail, customerName?, validUntil?, returnUrl?, metadata?}` | 201 `MandateView` with `url` |
| GET | /v1/mandates | merchant key | `?status=&limit=&startingAfter=` | list |
| GET | /v1/mandates/:id | merchant key | – | `MandateView` |
| POST | /v1/mandates/:id/cancel | merchant key | – | `MandateView` |
| GET | /admin/mandates | mandates view | `?status=&method=&merchantId=&mode=` | `{stats, data: AdminMandateView[]}` |
| POST | /admin/mandates/:id/cancel | mandates edit | `{reason?}` | `AdminMandateView` (audited) |

- The merchant sends the customer to `url` (`pay.payvo.io/m/<id>`), who picks their bank and authorises there. Statuses: `pending → active | failed`; `active → canceled | expired` (at `validUntil`). An unauthorised mandate fails with `authorisation_expired` after **7 days**. `validUntil` is at most 10 years ahead. `frequency` (`as_presented`, `weekly`, `monthly`, `yearly`) is shown to the customer; Payvo does not schedule charges.
- **Charge** with `POST /v1/payments {method: 'egiro'|'nach', mandateId, amount, …}`: routed to the mandate's own processor, no customer action. 422 `MANDATE_UNUSABLE` when the mandate isn't active, belongs to another merchant or mode, or the amount is above `maxAmount`. Mandate methods require `mandateId`; other methods must not send one.
- Webhooks: `mandate.active`, `mandate.failed`, `mandate.canceled`, `mandate.expired` (data = `MandateView`).

Hosted page (public; the unguessable `mdt_` id is the credential): `GET /mandates/:id` → `PublicMandateView` (no customer email or vendor ids), `POST /mandates/:id/authorise {bank}` → `{mandate, action: redirect|simulator}`, `POST /mandates/:id/sync`, and test mode only `POST /mandates/:id/simulate {outcome: approve|decline}`.

## Settlements
The settlement job (every `MONEY_JOBS_POLL_MS`) creates, per merchant, mode and currency, one payout covering every **succeeded payment and succeeded refund before the cut-off day** (today − 1 UTC day, i.e. T+2) that is not in an earlier payout. `net = gross − refunds − vendor fees`. When the net is zero or negative nothing is created and the lines roll over to the next day. The platform billing account is never settled.

| Method | Path | Access | Body / query | Result |
|---|---|---|---|---|
| GET | /admin/settlements | settlements view | `?status=pending\|paid\|failed&merchantId=&mode=` (default live) | `{stats, data: SettlementView[]}` |
| GET | /admin/settlements/:id | settlements view | – | `SettlementDetail` (payment and refund lines) |
| GET | /admin/settlements/:id/bank-details | settlements edit | – | full account details (audited `settlement.bank_details_viewed`) |
| POST | /admin/settlements/:id/mark-paid | settlements edit | `{reference, paidOn}` | `SettlementView` · 409 if already paid |
| POST | /admin/settlements/:id/mark-failed | settlements edit | `{reason}` | `SettlementView` · 409 unless pending |

- The payout account is the merchant's onboarding bank account in that currency (primary first), copied encrypted onto the settlement when it's created; lists show only bank, holder and last 4.
- Marking paid emails the merchant's owners (`settlement-paid`) and sends `settlement.paid` (no account numbers). A failed payout stays owed and can be marked paid later.

## Dashboard, Live Activity, Analytics
All take `?mode=live|test` (default live) and, for money figures, `?currency=` (default: the busiest currency of the last 30 days).

| Method | Path | Access | Result |
|---|---|---|---|
| GET | /admin/insights/dashboard | dashboard view | `DashboardView`: approved merchants, volume today vs yesterday, pending confirmations, MRR, 7-day volume, quick stats, vendor health (24 h of health checks), top merchants, transactions by country |
| GET | /admin/insights/live | live view | `LiveFeed`: payment, refund and mandate events, newest first. `?filter=all\|succeeded\|pending\|failed\|recurring&country=&before=&after=&limit=` (`before` pages back, `after` polls for new) |
| GET | /admin/insights/revenue | live view | `RevenueView`: volume, vendor fees and refunds per currency, series `?granularity=hourly\|daily\|weekly`, per vendor, subscription revenue, vendor processing costs |
| GET | /admin/insights/analytics | analytics view | `AnalyticsView` for `?month=YYYY-MM` (last 12 months) against the same days of the month before |

## Reports (CSV)
`GET /admin/reports/:type?from=YYYY-MM-DD&to=YYYY-MM-DD&mode=&merchantId=` (reports view) with `type` one of `payments`, `refunds`, `settlements`, `vendor_costs`, `invoices`, `mandates`. UTC days, at most 366, at most 100,000 rows (`x-report-truncated: true` when cut; `x-report-rows` gives the count). Cells that a spreadsheet would read as a formula are prefixed with `'`. Each export is audited (`report.exported`).

## Merchant accounts (sub-accounts)

Added after Phase 8 (owner decision 2026-12-13). Each merchant has one or more accounts (`acc_…`), e.g. one per store or brand. Every merchant starts with a **Default** account, which took over all existing keys and payments.

- A merchant API key belongs to one account. Everything it creates (payments, checkout sessions, mandates, refunds) belongs to that account, and it can only read that account's objects (other accounts' ids are 404). Idempotency keys are per account. Public objects carry `accountId`.
- Payouts are per account, mode and currency, and go to the account's linked onboarding bank account when it has one (else the currency rule above).

| Method | Path | Permission | Body / query | Returns |
|---|---|---|---|---|
| GET | /admin/merchants/:id/accounts | merchants view | – | `MerchantAccountList`: `data` (name, default, linked bank, active keys, payment counts, volume per mode and currency) and `bankAccounts` to link |
| POST | /admin/merchants/:id/accounts | merchants edit | `{name, bankAccountId?}` | `MerchantAccountView` (409 `NAME_TAKEN`; max 50) |
| PATCH | /admin/merchants/:id/accounts/:accountId | merchants edit | `{name?, bankAccountId?}` (null = by currency) | `MerchantAccountView` |
| POST | /admin/merchants/:id/api-keys | apiKeys edit | `{label, mode, accountId?}` (default account when omitted) | key + secret, now with `account` |

`GET /admin/merchants` also returns `volume` (succeeded payments per mode and currency, never summed across currencies) and `accountCount`; `GET /admin/payments` takes `accountId`.

## Configuration
| Variable | Default | Meaning |
|---|---|---|
| `MONEY_JOBS_POLL_MS` | 60000 | How often the refund, mandate and settlement workers run (off with `BACKGROUND_JOBS=false`) |
