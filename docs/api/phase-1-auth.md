# Phase 1 API — auth, RBAC, audit

All bodies are JSON (`application/json` is required, other types get 415). Browsers reach the API through each app's same-origin `/api/*` proxy (`apps/web-*/app/api/[...path]/route.ts`, `API_URL` read at runtime). Errors look like `{ code, message, ...extra }`; codes are listed in `apps/api/src/common/errors.ts`.
`:realm` is `admin` or `merchant`. Each realm has its own cookie (`payvo_admin_sid` / `payvo_merchant_sid`): `HttpOnly`, `SameSite=Lax`, `Secure` in prod, 12 h TTL. The front-end apps should proxy `/api/*` to the API so cookies stay first-party on each host.

## Login (password -> email OTP -> session)
| Method | Path | Body | Result |
|---|---|---|---|
| POST | /auth/:realm/login | `{email, password}` | 200 `{challengeId, expiresInSeconds:600, resendInSeconds:30}` · 401 `INVALID_CREDENTIALS` (same for unknown email, wrong password, suspended user) |
| POST | /auth/:realm/otp/resend | `{challengeId}` | 200 as above · 429 `OTP_RESEND_COOLDOWN {retryAfterSeconds}` / `OTP_RESEND_LIMIT` (5 sends) |
| POST | /auth/:realm/otp/verify | `{challengeId, code}` | 200 `{user}` + cookie · 400 `OTP_INVALID {attemptsRemaining}` · 410 `OTP_EXPIRED` · 429 `OTP_LOCKED` (5 tries) · 404 `OTP_NOT_FOUND` |
| POST | /auth/:realm/logout | – | 204 |
| GET | /auth/:realm/me | – | `{user, permissions?}` (admin includes the role's permission matrix) |
| POST | /auth/:realm/forgot | `{email}` | always 202; emails a 15-min reset link if the account is active |

## Setup page (`/setup/:token` on each app)
| Method | Path | Body | Result |
|---|---|---|---|
| GET | /auth/setup/:token | – | `{type, realm, email, fullName, role, invitedBy, merchant: {legalName, country} \| null, steps, currentStep, expiresAt}` · 404 `TOKEN_INVALID` · 410 `TOKEN_EXPIRED`/`TOKEN_USED` |
| POST | /auth/setup/:token/password | `{password, firstName?, lastName?}` (names required for invites) | reset: `{next:'ok'}` (all sessions revoked, "password changed" email sent) · invite: `{next:'2fa', challengeId, …}` |
| POST | /auth/setup/:token/otp/resend | `{challengeId}` | same as login resend |
| POST | /auth/setup/:token/otp/verify | `{challengeId, code}` | admin: `{next:'ok', user}` + cookie · merchant: `{next:'profile'}` |
| POST | /auth/setup/:token/profile | `{legalName, country, monthlyVolume, phone?, jobTitle?, referralSource?}` | merchant only: `{next:'ok', user}` + cookie |

Steps: admin `pw → 2fa → ok` (48 h link), merchant `pw → 2fa → profile → ok` (72 h), reset `pw → ok` (15 min). Out-of-order calls return 409 `SETUP_STEP_ORDER`.

## Admin (session + permission required)
| Method | Path | Permission | Body |
|---|---|---|---|
| POST | /admin/team/invites | team:edit | `{email, role, fullName?}` |
| POST | /admin/merchants/invites | merchants:edit | `{email, legalName, country}` (creates Merchant `INVITED` + owner user) |
| GET | /admin/audit-log | audit:view | query `limit, cursor, action, entityType, entityId, actorId` → `{data, nextCursor}` |

Roles and the draft permission matrix: `packages/schemas/src/rbac.ts` (Finance/Compliance/Support are placeholders).
