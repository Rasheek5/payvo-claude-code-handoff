# Phase 6 API — Merchant onboarding, KYC and application review

Conventions as in [phase-1-auth.md](phase-1-auth.md). The screens port `payvo-onboarding.html` (merchant.payvo.io/onboarding) and add an **Applications** tab to Confirmations in the admin panel (owner decision 2026-12-13; the flagged-payments tab arrives with Risk Rules in Phase 8).

## Lifecycle
`INVITED` / `EMAIL_OPENED` → (first autosave) `IN_PROGRESS` → (submit) `PENDING_REVIEW` → `APPROVED` | `REJECTED`.
A `REJECTED` application is editable again; submitting it returns it to `PENDING_REVIEW`. `PENDING_REVIEW` and `APPROVED` are read-only for the merchant (`409 INVALID_STATE`). There is **no payment step**: the chosen plan is billed after approval (Phase 7).

## Merchant routes — merchant session (`/merchant/onboarding`)
| Method | Path | Body | Result |
|---|---|---|---|
| GET | / | – | `OnboardingView` |
| PUT | /steps/:step | `{data}` (any JSON object ≤ 64 KB) | `OnboardingView` |
| POST | /documents/:type/files?name=… | raw file bytes, `Content-Type: application/pdf \| image/jpeg \| image/png` | 201 `KycFileView` |
| DELETE | /files/:id | – | 204 |
| POST | /website-check | `{url}` | `WebsiteVerification` · 429 within 20 s of the last run |
| POST | /submit | `{declaration: true}` | `OnboardingView` · 422 with `issues[{path: step}]` while steps are incomplete |

- **Steps** `business`, `directors`, `bank`, `plan`, `payments` are saved as **drafts**: autosave stores whatever the form holds (a half-typed email must save). A step is **complete** when its draft passes the strict schema in `@payvo/schemas` (`STEP_SCHEMAS`); `OnboardingView.steps[step]` gives `{complete, issues[{path, message}]}`. `documents` is complete when the six required document types have files; `website` when the checks have run (failures warn, they do not block).
- `OnboardingView`: `{merchant{id, legalName, country, status}, editable, drafts (unsaved steps omitted), steps, files, website, submittedAt, reference ("APP-2026-XXXXXX"), review{decision, reason, decidedAt}|null}`.
- Submit copies the business legal name and country onto the merchant and emails the owner (`application-received`).

### KYC files
- Types: `business_registration`, `memorandum`, `bank_statements`, `government_id`, `selfie`, `proof_of_address` (required); `financial_statements`, `business_license` (optional). Up to 12 files per type, 10 MB each.
- The declared type must match the file's signature (`%PDF-`, JPEG, PNG); otherwise `400`. Other types `415`; over 10 MB `413 FILE_TOO_LARGE`. Only this route accepts a non-JSON body.
- Bytes are **encrypted by Payvo** (AES-256-GCM, `SECRETS_ENCRYPTION_KEY`, bound to the file id) before they reach storage, then stored under an opaque key. The database keeps name, type, size and SHA-256.
- Storage driver: `STORAGE_DRIVER=s3` (any S3-compatible private bucket: AWS S3, Cloudflare R2, MinIO; credentials from the standard AWS environment or role) — required in production — or `local` (`STORAGE_DIR`) for development.

### Website checks
The API loads the site's home page and requires HTTPS, then looks for links to the privacy, terms, refund and contact pages (link text or URL) and checks each one loads. "Products / services clearly listed" is `manual`: the compliance reviewer confirms it. Requests to merchant URLs are SSRF-guarded: http(s) on ports 80/443 only, no credentials in URLs, no private, loopback, link-local or metadata addresses (checked at DNS-resolution time for every connection, including redirects), at most 5 redirects, 10 s timeout, 1 MB of HTML.

### Encryption at rest
Director details (ID numbers, dates of birth) and bank accounts are stored encrypted (`directorsSealed`, `bankSealed`, AES-256-GCM bound to `MerchantOnboarding:<merchantId>:<field>`).

## Admin routes — `confirmations` permission (`/admin/applications`)
| Method | Path | Permission | Result |
|---|---|---|---|
| GET | /?status=PENDING_REVIEW\|REJECTED\|APPROVED | view | `{stats{pending, approvedLast30Days, rejectedLast30Days}, data: ApplicationSummary[]}` (pending: oldest submission first) |
| GET | /:merchantId | **edit** | `ApplicationDetail` (decrypted directors and bank accounts, files, website results, decision history) · audited `merchant.application.viewed` |
| GET | /:merchantId/files/:fileId | **edit** | the decrypted file as an attachment (`Content-Disposition: attachment`, `nosniff`, `no-store`) · audited `merchant.kyc_file.downloaded` |
| POST | /:merchantId/decision | edit | `{decision: "APPROVED"}` or `{decision: "REJECTED", reason (≥ 10 chars)}` → `{merchantId, status}` · 409 unless `PENDING_REVIEW` |

Viewing an application needs `edit` because it shows identity documents and account numbers; roles with only `view` (e.g. Support) see the queue. A decision writes a `MerchantReview` row, changes the merchant status, audits `merchant.application.approved|rejected`, and emails active owners (`application-approved`, or `application-rejected` with the reason).

## Audit actions
`merchant.kyc_file.uploaded`, `merchant.kyc_file.removed`, `merchant.application.submitted`, `merchant.application.viewed`, `merchant.kyc_file.downloaded`, `merchant.application.approved`, `merchant.application.rejected`.
