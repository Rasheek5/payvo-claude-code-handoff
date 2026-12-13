# Recommended build order
0. ADR-001: stack decision; monorepo; shared tokens package.
1. Foundations: auth (invite/setup/login/OTP/reset), RBAC, audit log, email service.
2. Admin shell + Team & Roles + API Keys.
3. Vendors + adapters (start Stripe SG + Razorpay IN) + Mapper + Pay Methods.
4. Payments core: POST /v1/payments, routing, transactions with stored vendor fee, webhooks.
5. Hosted checkout (port payvo-checkout.html).
6. Merchant onboarding + KYC + admin Confirmations review.
7. Subscriptions/plans + billing.
8. Refunds, Settlements, Mandates, Risk Rules, Reports, Live Activity/Analytics.
9. Merchant dashboard (needs design), developer docs, email templates, SDKs.

# Not designed yet
Merchant dashboard, developer docs, email templates (invite, reset, OTP, KYC outcomes, settlement, refund), mobile SDKs, payment links, receipts.

# Known prototype pitfalls (don't copy these)
Prototype JS uses inline onclick + string-built HTML; rebuild as components. Login page uses wrong fonts. Demo credentials (wrong / 000000) must not ship.
