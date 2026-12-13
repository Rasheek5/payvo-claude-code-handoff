# Screen inventory

## payvo-admin-v3.html (admin panel)
Nav groups:
- OVERVIEW: Dashboard, Live Activity, Analytics
- MANAGEMENT: Merchants, Confirmations, Refunds, Settlements, Mandates, Webhooks, Subscriptions
- INFRASTRUCTURE: Vendors, Mapper, Pay Methods, Risk Rules, Reports, Dev Sandbox
- SYSTEM: API Keys, Team & Roles, Audit Log, Settings

### !! GAP — the prototype file is an OLDER version
The file shipped here only contains panels: dashboard, live, analytics, merchants, confirmations, subscriptions, vendors, mapper, methods, team, settings, and only the invite modal. The following were designed later but are NOT in the HTML. Build them from this spec (follow the visual language of existing panels):

1. **Subscriptions**: 4 plan cards; monthly/annual toggle; "Add Subscription" modal and "Edit Subscription" modal (merchant, plan, cycle, start date, status); "Edit Plan" modal (name, price monthly/annual, feature list one per line, limits, active toggle); dashed "+ Add Custom Plan" card opening the same modal in add mode.
2. **Vendors**: list + detail view (switch list/detail). Add/Edit Vendor modal: name, slug, country, supported methods, base URL, status, credentials, fee schedule (percent + fixed, per method), webhook URL, notes. Detail tabs (6): Overview, Credentials/API keys, Fees, Methods/Countries, Health/Logs, Merchants using it. Vendor can hold MANY API keys: each with label, type (live/test/sandbox), key id, masked secret, created, status.
3. **API Keys** (SYSTEM): list of Payvo platform keys; add via modal (label, type live/test/sandbox radio, scopes, expiry); filter by type; reveal-once secret; revoke/rotate.
4. **Team & Roles**: table of staff; Invite modal (email, role) and Edit modal (role, status); 5 roles with a permission matrix (rolePerms) rendered as checkboxes per module; filter by role/status. Invite sends email -> setup flow (docs/05).
5. Live Activity (see screenshot-style content): Total revenue by currency, Transaction volume chart (hourly/daily/weekly), Vendor Health (latency + uptime), Revenue by Vendor with "vendor fees" vs "your subscription fee", and **Vendor Processing Costs** table from stored per-transaction vendor fees.

## payvo-login.html
6 screens: Sign in -> 2FA (6 OTP boxes) -> Forgot email -> Check inbox -> New password (strength meter) -> Success. Demo rules (remove in prod): password "wrong" errors; OTP 000000 fails. Redirects to admin after 2FA. NOTE: still uses Syne/DM Sans — re-theme to Inter.

## payvo-setup.html (token-driven set-up page)
Contexts: admin invite ['pw','2fa','ok'], merchant invite ['pw','2fa','profile','ok'], password reset ['pw','ok']. Email OTP 2FA. Token expiry: admin 48h, merchant 72h, reset 15 min.

## payvo-onboarding.html (merchant, 8 steps)
1 Business details · 2 Directors/UBO (multiple, add/edit/remove, one primary) · 3 KYC docs (multi-file per document, 10MB each; required: BRC, MAA, bank statement, gov ID, selfie, proof of address; optional: financials, licence) · 4 Bank accounts (multiple, one primary star) · 5 Choose plan (3 plans + Custom with requirements textarea, monthly/annual; NO payment) · 6 Website verification (6 automated checks) · 7 Payment config · 8 Review & submit. Autosave, sticky action bar, success overlay.

## payvo-checkout.html (11 screens)
method-select, upi, card, 3ds, paynow QR (timer -> expired), bank-picker (FPX/Net Banking, searchable), egiro/NACH, processing, success, failure, expired. Device switcher is demo-only.

## payvo-landing.html
Marketing page.
