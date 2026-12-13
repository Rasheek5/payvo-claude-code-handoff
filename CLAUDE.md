# Payvo — project instructions for Claude Code

Payvo is a **payment orchestration platform for Southeast Asia + India**. Merchants integrate ONE API; Payvo routes each payment to the best local vendor. Revenue model: **flat monthly subscription** (not per-transaction markup).

READ FIRST, in order:
1. docs/01-product.md — what we are building, plans, countries, vendors
2. docs/02-design-system.md — tokens, fonts, component rules (MUST match exactly)
3. docs/03-screens.md — every screen/modal per prototype file
4. docs/04-data-model-and-api.md — entities, statuses, API surface
5. docs/05-flows.md — auth, onboarding, checkout state machines
6. docs/06-build-order.md — recommended phases + known gaps

The HTML files in docs/design/prototypes/ are the **visual source of truth**. Open them in a browser and port them; do not redesign. They are single-file vanilla HTML/CSS/JS with fake demo data.

## Hard rules
- Theme: light, Inter (UI) + JetBrains Mono (numbers/ids/code), violet #6C47FF. Do not change fonts or colours.
- Buttons compact: `padding:.45rem .875rem; font-size:13px; font-weight:500`.
- 2FA = **email OTP only** (6 digits, 10 min expiry, 30 s resend cooldown). No authenticator app, no recovery codes.
- A vendor's fee is **stored per transaction at processing time** (vendorFee, vendorFeeCurrency, vendorFeeRate) and never recalculated.
- Merchant onboarding has NO payment step; billing starts after admin approval.
- Never store raw card data. Vendor API secrets are encrypted at rest and shown once.

## Surfaces to build
| Surface | Host | Prototype |
|---|---|---|
| Marketing site | payvo.io | payvo-landing.html |
| Admin panel (internal staff) | admin.payvo.io | payvo-admin-v3.html (+ login/setup) |
| Auth: login, forgot, setup | admin + merchant | payvo-login.html, payvo-setup.html |
| Merchant onboarding | merchant.payvo.io | payvo-onboarding.html |
| Hosted checkout | pay.payvo.io | payvo-checkout.html |
| Merchant dashboard | merchant.payvo.io | NOT DESIGNED YET |

Tech stack is not decided yet: propose one (suggest TypeScript, Next.js or React + Node/Nest, Postgres, Redis) in docs/ADR-001 before coding and ask the owner to confirm.
