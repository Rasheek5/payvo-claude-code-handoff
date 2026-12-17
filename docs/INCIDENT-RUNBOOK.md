# Payvo incident runbook

What to do when something has, or may have, leaked or been misused. Each section lists the steps in
order. Commands run against production use the API image's `migrate`-style one-off job (same image,
same secrets) unless stated otherwise. See docs/SECURITY.md for the controls these steps rely on.

**Before anything else:** open an incident channel, name one incident lead, and note the time. Write
down every action with its time as you go: notification deadlines (section 9) run from when Payvo
became aware.

**If money could be moving wrongly** (a vendor misbehaving, a payment bug, an attack in progress):
**Settings → Maintenance mode** pauses new payments, checkouts, mandates and refunds for every
merchant at once (a fresh email code is asked for; it raises a security alert). Payments already
under way still complete; payouts are not affected. Add a short message: merchants' API clients and
customers on the checkout see it.

## 1. Signs and where to look

| Sign | Where |
|---|---|
| Security alerts (failed sign-ins, codes locked, role refusals, live keys issued, bank changes, Super Admin granted, API key used from a blocked IP) | Email to `SECURITY_ALERT_EMAILS`; admin Audit Log → "Security alerts" |
| Who did what, from where | Admin Audit Log (immutable; IPs decrypted for staff) |
| Unusual API traffic or 429s | API logs (scrubbed of secrets and personal data) |
| Leaked secret in code | GitHub secret scanning and the gitleaks check |

## 2. A staff account is compromised

1. **Team & Roles** → the member → **Suspend**. Suspending signs them out of every session at once.
2. Check the Audit Log filtered by that actor for the period in question: what they viewed, changed,
   approved or paid out.
3. Reverse what they changed (bank details, payout providers, API keys, roles). Revoke any API keys
   they created (**API Keys** → Revoke).
4. If they had Super Admin: also do section 5 (platform API keys) and review every Super Admin.
5. Reinstate only with a new password (the reset flow) after the user's own device is clean.

## 3. A merchant user's account is compromised

1. The merchant owner (or staff, from the merchant's page) suspends the user under **Team & Roles**.
2. Review the merchant's Audit Log; reverse changes. Bank or director changes need Payvo approval,
   so check **Confirmations** for anything pending from that user and reject it.
3. If they could manage API keys or webhooks, revoke the keys and rotate the webhook endpoints
   (sections 4 and 6).

## 4. A merchant API key (`pvsk_…`) has leaked

1. **API Keys** → Revoke. Requests with it fail immediately (401).
2. Generate a replacement. Use **Restricted** permissions and **Allowed IP addresses** (the
   merchant's server addresses) so a future leak is less useful.
3. Review payments, refunds and mandates on the key's account and mode since the suspected leak.
   (Payments don't yet record which key created them: a planned follow-up.)
4. An alert "API key used from an address it is not allowed from" means an allowlisted key was
   tried from elsewhere: treat it as leaked.

## 5. A platform API key or vendor credential has leaked

- **Platform API keys:** **API Keys** → Rotate (a new key; the old one stops working) or Revoke.
- **Vendor credentials (Stripe, Razorpay, …):** roll the key in the vendor's own dashboard first,
  then **Vendors** → the vendor → add the new credential and revoke the old one. Check it with
  **Check**.
- **Payout providers:** roll the key at the provider, then update it in **Payout providers**.

## 6. A webhook signing secret has leaked

Delete the endpoint and add it again (a new secret is shown once); the merchant updates their
server. Deliveries signed with the old secret stop at once.

## 7. A data-encryption key may be exposed (env file, secrets manager, backup with keys)

Payvo's data keys encrypt vendor secrets, bank and KYC data and customer personal data. With
`SECRETS_KMS_KEY_ID` set, the env only holds KMS-wrapped keys: first **remove the exposed
principal's KMS access**, which makes the wrapped keys useless to anyone else.

Then rotate:

1. Make a new key: `pnpm --filter @payvo/api keys:new k2` (with `SECRETS_KMS_KEY_ID` set it prints
   only the wrapped key).
2. Put it **first** in `SECRETS_ENCRYPTION_KEYS`, keeping the old one after it:
   `SECRETS_ENCRYPTION_KEYS=k2:<new>,k1:<old>`. Deploy: new data uses k2, old data still reads.
3. Re-encrypt everything: `pnpm --filter @payvo/api keys:rotate`. It is safe to re-run and reports
   what it changed; run it until it reports nothing.
4. Remove the old key from the ring, **unless** the report lists audit-log IPs on older keys
   (audit entries are immutable): keep it then, read-only, and record why.
5. Keep `SECRETS_INDEX_KEY_VERSION` pointing at the key the blind index was made with (k1 by
   default). Changing it means every customer-email hash must be rebuilt.

Also rotate `APP_SECRET` if it was exposed (it keys email-code hashes): deploy a new value; codes
already sent stop working, so users request a new one.

## 8. Everyone must be signed out

Sessions live in Redis. Delete them all: `redis-cli --scan --pattern 'sess*' | xargs redis-cli del`.
Every staff and merchant user signs in again with password and email code.

## 9. Personal data was (or may have been) exposed: who to tell, and when

| Who | When | Notes |
|---|---|---|
| Affected merchants | Without delay | They are the controllers for their customers' data; give them what we know and the records affected |
| Singapore PDPC | Within 3 calendar days of assessing that the breach is notifiable | Notifiable: significant harm likely, or 500+ people |
| Affected individuals (Singapore) | At or after notifying the PDPC | Unless the PDPC says otherwise |
| India: Data Protection Board and affected individuals (DPDP Act) | Without delay; full report within 72 hours | |
| India: CERT-In | Within 6 hours of noticing the incident | Cyber incidents of the listed types |
| Card schemes and acquirer, via the vendor | As their agreements require | If card data could be involved (Payvo never stores it) |

Confirm these deadlines with counsel before go-live; record each notification in the incident log.

## 10. Afterwards

- Write a short post-incident review: timeline, cause, what worked, what changes (blameless).
- Add a test, alert or control so the same thing is caught sooner.

## Routine: quarterly access review

Each quarter the Super Admin:

1. **Team & Roles**: confirm every staff member still needs their role; suspend leavers (suspending
   ends their sessions) and lower roles nobody needs. Super Admins: as few as possible.
2. **API Keys**: revoke platform keys not used in 90 days (see "Last used").
3. **Vendors** and **Payout providers**: revoke credentials no longer used.
4. Note the review in the Audit Log's period (date, reviewer, changes) in the compliance folder.

Leavers: suspend on their last day, not at the next review.

## Routine: customer data requests

A customer asking to see or erase their data: **Settings → Customer data** (staff: every merchant;
a merchant's team: its own customers). Find shows what we hold; Erase removes the email and name
from payments, checkout sessions, ended mandates and stored webhook events. Payments themselves
stay as financial records. Open mandates must be cancelled first. Both actions are audited with a
pseudonymous customer reference, never the address. Respond within the legal period (PDPA: as soon
as reasonably possible, generally 30 days).
