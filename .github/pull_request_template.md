## What and why

<!-- One or two sentences. Link the issue if there is one. -->

## Security checklist (docs/SECURITY.md)

Tick what applies, or write "n/a". A change that touches auth, money or personal data needs a second reviewer.

- [ ] **Access:** new routes declare `@Public()`, a realm, or a permission; merchant queries are scoped by `merchantId`.
- [ ] **Sensitive actions** (money, bank details, secrets, keys, access changes) use `@RequireStepUp()` and are audited.
- [ ] **Personal data:** new customer PII fields are added to `prisma/pii.ts`; nothing personal or secret is logged.
- [ ] **Secrets** are encrypted at rest and shown once; none in code, tests use fake values.
- [ ] **Inputs** are validated with zod; files are checked by their bytes.
- [ ] **Frontend:** no `dangerouslySetInnerHTML` with user data; new external hosts are added to the CSP on purpose.
- [ ] **Dependencies:** added to the pnpm catalog; nothing unmaintained or with a copyleft licence.

## How it was tested

<!-- Unit, API, browser tests; manual checks. -->
