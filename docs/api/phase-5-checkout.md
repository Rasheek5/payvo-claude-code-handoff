# Phase 5 API — Hosted checkout (pay.payvo.io)

Conventions as in [phase-1-auth.md](phase-1-auth.md). Builds on the payments core in [phase-4-payments.md](phase-4-payments.md): every checkout attempt is an ordinary `Payment`, routed, fee-snapshotted and reported through merchant webhooks exactly like `POST /v1/payments`.

## Flow
1. The merchant's server creates a session: `POST /v1/checkout/sessions` → `{id: "cs_…", url}`.
2. It sends the customer to `url` (`https://pay.payvo.io/c/cs_…`).
3. The customer picks a method; the page starts a payment and completes it with the processor that accepted it (see *Client actions*).
4. The first payment that succeeds **completes** the session. The customer is sent back to `successUrl`; the merchant gets `payment.succeeded` and `checkout.session.completed`.
5. Open sessions past `expiresAt` become `expired` (`checkout.session.expired`). Cancelling sends the customer to `cancelUrl`.

Screens follow docs/05: select method → method screen (card → 3-D Secure | UPI | PayNow QR | bank picker) → processing → success | failure | expired. Failure offers another method; each retry is a new payment in the same session.

## Merchant API — `Authorization: Bearer pvsk_…`
| Method | Path | Body | Result |
|---|---|---|---|
| POST | /v1/checkout/sessions | header `Idempotency-Key` · `{amount, currency, country, reference, successUrl, cancelUrl, description?, customerEmail?, methods?, expiresInMinutes?, metadata?}` | 201 `CheckoutSession` · 200 on replay |
| GET | /v1/checkout/sessions/:id | – | `CheckoutSession` · 404 for other merchants'/modes' sessions |

- `amount` in minor units; `methods` (optional) limits the page to some of `cards, paynow, upi, fpx, netbanking`, each offered in `country`. Mandates (eGIRO, NACH) arrive in Phase 8.
- `successUrl` / `cancelUrl`: http(s) only. `expiresInMinutes`: 5–1440, default 30.
- Idempotency as for payments (422 `IDEMPOTENCY_MISMATCH` for a reused key with a different body).

`CheckoutSession`: `{id, object: "checkout_session", mode, status: "open"|"complete"|"expired", url, amount, currency, country, reference, description, customerEmail, methods|null, successUrl, cancelUrl, metadata, paymentId, expiresAt, completedAt, createdAt}`. Payments made in a session carry `checkoutSessionId`.

**Webhook events** (subscribe on the endpoint as usual): `checkout.session.completed`, `checkout.session.expired`; `data` is the `CheckoutSession`.

> A customer can, rarely, pay twice in one session (for example a bank confirmation arriving after they paid with another method). The session keeps the first successful payment; each success still sends `payment.succeeded`, so refund the extra one.

## Hosted page API (`/checkout/sessions`, public)
No login: the unguessable session id (`cs_` + 120 random bits) is the credential, as with any hosted payment link. Responses carry no merchant ids, vendor ids, keys or idempotency data.

| Method | Path | Body | Result |
|---|---|---|---|
| GET | /checkout/sessions/:id | – | `PublicCheckoutView` (expires the session lazily if due) |
| POST | /checkout/sessions/:id/payments | `{method, attemptKey, bank?}` | `{session, action}` |
| POST | /checkout/sessions/:id/payments/:paymentId/sync | – | `PublicCheckoutView` |
| POST | /checkout/sessions/:id/payments/:paymentId/simulate | `{outcome: "succeed"|"fail", failureCode?}` | `PublicCheckoutView` (test processor only) |

- `PublicCheckoutView.methods` = allowed by the merchant ∩ offered in the country ∩ **routable right now** for the session's mode.
- `attemptKey` (8–64 chars, client-generated) makes a start idempotent: a refresh or double click returns the same payment.
- `bank` is required for `fpx` / `netbanking`, from `CHECKOUT_BANKS` (Payvo ids; adapters map them to vendor codes).
- Errors: 409 `CHECKOUT_CLOSED` (paid or expired), 422 `METHOD_UNAVAILABLE`, 422 `ROUTE_UNAVAILABLE`, 429 `TOO_MANY_ATTEMPTS` (20 payments per session), 503 `PROCESSOR_UNAVAILABLE`.
- `sync` asks the vendor for the payment's status (Stripe `GET /v1/payment_intents/:id`, Razorpay `GET /v1/orders/:id/payments`) at most once every 5 s per payment, however often the page polls. Vendor webhooks remain the main signal.

## Client actions — card data never touches Payvo (PCI DSS SAQ A)
| `action.type` | Processor | What the page does |
|---|---|---|
| `stripe_card` | Stripe, cards | Mounts **Stripe Elements** (card fields are Stripe iframes) and calls `confirmCardPayment(clientSecret)`; Stripe runs 3-D Secure. Then waits (sync). |
| `qr` | Stripe, PayNow | Shows Stripe's QR image; polls sync until paid. The intent is confirmed server side once and reused on refresh. |
| `redirect` | Stripe, FPX | Sends the customer to their bank; they return to `/c/<id>?payment=<pay_id>` and the page waits (sync). |
| `razorpay` | Razorpay, UPI / cards / net banking | Opens **Razorpay Checkout** for the order (Razorpay collects the UPI id, card or bank login). |
| `simulator` | Payvo Test Processor | Prototype screens; the page reports only the chosen outcome to `simulate`. |

If a vendor refuses to confirm (4xx), the payment fails with `processor_declined` and the page shows the failure screen.

## Payvo Test Processor (`adapter: "simulator"`)
A built-in vendor adapter for sandboxes, demos and E2E: **test/sandbox credentials only** (live credentials are rejected, and the admin form disables Live), no network calls, every payment accepted as `pending`. Add it like any vendor (Vendors → Add Vendor → adapter *Payvo Test Processor*), give it a credential, fees and Mapper rules.

On the hosted page it shows the prototype's own screens, with test hints:
- Cards: only these numbers are accepted, and they never leave the browser: `4242 4242 4242 4242` succeeds · `4000 0027 6000 3184` asks for 3-D Secure (any 6 digits), then succeeds · `4000 0000 0000 0002` is declined · `4000 0000 0000 9995` has insufficient funds.
- UPI: any id succeeds; one starting with `fail` is declined.
- PayNow / FPX / Net Banking: always succeed.

## Not in this phase
- eGIRO / NACH mandates (Phase 8); prototype's QRIS/GoPay/OVO row (no method in the catalog yet).
- UPI app deep links / intent flow and "verified name" lookup (needs the vendor's UPI intent APIs); saved cards.
- Real Stripe/Razorpay browser flows are implemented against their documented APIs but **not yet exercised with sandbox keys** (none in this environment). Test them with sandbox credentials before going live.
- Rate limiting of the public routes beyond the per-session attempt cap; Content-Security-Policy for pay.payvo.io.
