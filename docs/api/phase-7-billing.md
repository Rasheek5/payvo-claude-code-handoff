# Phase 7 API — Plans, subscriptions and billing

Conventions as in [phase-1-auth.md](phase-1-auth.md). Owner decisions (2026-12-13):
- **Collection:** Payvo issues an invoice each period and emails it with a pay link. The merchant pays online through Payvo's own hosted checkout (pay.payvo.io) or by bank transfer; admins can mark invoices paid by hand. No third-party billing provider.
- **Currency:** plans are priced and billed in the merchant's **local currency** (SG → SGD, IN → INR, MY → MYR, ID → IDR, TH → THB, PH → PHP, VN → VND).
- **Overdue:** reminder emails 3 and 7 days after the due date; after 14 days the subscription is flagged **Past Due** for admins. Nothing is suspended automatically; payments keep working.

Onboarding still has no payment step: approval starts the plan the merchant chose (docs/05).

## Lifecycle
- **Approval** (Confirmations → Approve) creates the subscription with the onboarding plan and cycle, starting that day, at the plan's current price in the merchant's currency. Custom-plan requests ("Let's talk"), or a plan no longer offered, start nothing: the merchant appears under *Add Subscription*.
- **Each period** (monthly or annual, on the start date's day of month, clamped to short months) the billing job issues an invoice: due **7 days** after issue, emailed (`invoice-issued`) to the merchant's active owners.
- **Paid** online (checkout session completes) or marked paid by an admin → `invoice-paid` receipt email. Paying the late invoice lifts Past Due.
- **Reminders** (`invoice-reminder`) at due + 3 and due + 7 days; **Past Due** at due + 14 days (audited `subscription.past_due`).
- **Price snapshot:** a subscription keeps the price it had when its plan or cycle was set. Plan price edits apply to new subscriptions only. Plan or cycle changes apply from the next invoice (no proration).
- **Cancel** stops billing immediately; open invoices stay open until paid or voided. Re-activating starts a new period that day.

The billing job runs in the API process every `BILLING_POLL_MS` (default 60 s; off with `BACKGROUND_JOBS=false`). Every step is a compare-and-set, so replicas never double-bill or double-send.

## Admin routes — `subscriptions` permission
| Method | Path | Access | Body / query | Result |
|---|---|---|---|---|
| GET | /admin/plans | view | – | `PlanView[]` (standard first, then custom) |
| POST | /admin/plans | edit | `PlanInput` | 201 `PlanView` (custom plan, id `plan_…`) |
| PUT | /admin/plans/:id | edit | `PlanInput` | `PlanView` |
| GET | /admin/subscriptions | view | `?status=active\|past_due\|canceled` | `{stats, data: SubscriptionView[]}` |
| GET | /admin/subscriptions/billable-merchants | edit | – | approved merchants without a subscription |
| POST | /admin/subscriptions | edit | `{merchantId, planId, cycle, startDate}` | 201 `SubscriptionView` · 409 `SUBSCRIPTION_EXISTS` · 422 `PLAN_UNAVAILABLE` |
| PATCH | /admin/subscriptions/:id | edit | any of `{planId, cycle, startDate, status: active\|canceled}` | `SubscriptionView` |
| GET | /admin/invoices | view | `?status=open\|overdue\|paid\|void&merchantId=` | `InvoiceView[]` |
| POST | /admin/invoices/:id/mark-paid | edit | `{via: bank_transfer\|other, reference, paidOn}` | `InvoiceView` · 409 unless open |
| POST | /admin/invoices/:id/void | edit | `{reason}` | `InvoiceView` · 409 unless open |

- `PlanInput`: `{name, features: [{text, included}], monthlyTransactionLimit|null, prices: [{currency, monthly, annual}], active}`; amounts in minor units, one price per currency. A plan without a price in a merchant's currency is not offered to that merchant. The transaction limit is shown, not enforced yet.
- `startDate` cannot be in the past, and cannot change after the first invoice.
- `stats`: `mrr` per currency (annual = 1/12; currencies are never added together), `active` (active + past due), `newThisMonth`, `churnedThisMonth`, `renewalsThisWeek`, `pastDue`.
- Roles (draft matrix): Super Admin and Finance edit; others view, Support included.

## Hosted invoice page (public; the unguessable `inv_` id is the credential)
| Method | Path | Result |
|---|---|---|
| GET | /billing/invoices/:id | `PublicInvoiceView` (no internal ids) |
| POST | /billing/invoices/:id/pay | `{url}`: a hosted checkout session for the invoice (reused while it has 5+ minutes left) · 409 if paid or void |

`pay.payvo.io/i/<id>` shows the invoice, "Pay now" (when a route exists for the merchant's country and currency in `BILLING_CHECKOUT_MODE`) and the bank transfer instructions from `BILLING_BANK_TRANSFER`.

Invoice checkout sessions belong to **Payvo's billing account** (merchant `payvo_platform`, `isPlatform`, created by the migration, hidden from merchant lists and applications). They go through the normal routing, fee snapshot and payment state machine; the session's `invoiceId` marks the invoice paid in the same transaction as the payment's success.

## Merchant route — merchant session
| Method | Path | Result |
|---|---|---|
| GET | /merchant/billing | `{subscription, invoices}` (latest 24, void excluded) |

## Audit actions
`plan.created`, `plan.updated`, `subscription.created`, `subscription.updated`, `subscription.past_due`, `subscription.reactivated`, `invoice.issued`, `invoice.paid`, `invoice.voided`.

## Not yet
Tax (GST/VAT) on invoices, invoice PDFs, proration, automatic suspension (owner decision: not wanted), card-on-file auto-charge.
