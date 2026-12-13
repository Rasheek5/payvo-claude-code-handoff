# Data model (draft — confirm with owner)
- **Merchant**: id, legalName, country, status, planId, billingCycle, onboardingStep, createdAt
  - status: Invited -> Email Opened -> In Progress -> Pending Review -> Approved | Rejected
- **MerchantUser**, **AdminUser** (role, status, 2FA=email), **Invite/SetupToken** (type admin|merchant|reset, expiresAt, usedAt)
- **Director** (merchantId, name, role, id doc, ownership %, isPrimary)
- **KycDocument** (merchantId, type, files[], status)
- **BankAccount** (merchantId, bank, accountNo(enc), currency, isPrimary) ; linkedAccounts/bankId links bank accounts to merchant accounts
- **Plan** (name, priceMonthly, priceAnnual, features[], limits, isCustom), **Subscription** (merchantId, planId, cycle, status, period)
- **Vendor** (slug, country, methods[], status), **VendorCredential** (vendorId, label, type live|test|sandbox, encryptedSecret), **VendorFeeSchedule**
- **RoutingRule / Mapper** (country, method, currency -> vendor, fallback), **RiskRule**
- **Transaction** (merchantId, amount, currency, method, vendorId, status, **vendorFee, vendorFeeCurrency, vendorFeeRate — stored at processing time, immutable**), Refund, Settlement, Mandate (eGIRO/NACH), WebhookEndpoint/Delivery
- **ApiKey** (platform keys), **AuditLog** (actor, action, entity, before/after, ip)

# API surface (proposal)
Public (merchant-facing, one API): POST /v1/payments, GET /v1/payments/:id, POST /v1/refunds, POST /v1/mandates, webhooks (signed). Hosted checkout session: POST /v1/checkout/sessions.
Internal: /admin/* for every panel; /auth/{login,otp/send,otp/verify,forgot,setup/:token}.
Vendor adapter interface: createPayment, capture, refund, getStatus, parseWebhook, health — one adapter per vendor.
