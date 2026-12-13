# Phase 2 API — Team & Roles, API Keys, Audit Log

Same conventions as [phase-1-auth.md](phase-1-auth.md): JSON only, admin session cookie, errors `{ code, message, ...extra }`.
Every route below needs an admin session **and** the listed permission (`ROLE_PERMISSIONS` in `packages/schemas/src/rbac.ts`); otherwise 401 `UNAUTHENTICATED` / 403 `FORBIDDEN`. Every change is written to the audit log in the same transaction.

## Team (`apps/api/src/team`)
| Method | Path | Permission | Body / query | Result |
|---|---|---|---|---|
| GET | /admin/team | team:view | `?role=&status=` | `TeamMember[]` (oldest first; `inviteExpiresAt` set for pending invites) |
| POST | /admin/team/invites | team:edit | `{email, role, fullName?}` | 201 `TeamMember` · 409 `EMAIL_TAKEN` — emails a 48 h setup link |
| PATCH | /admin/team/:id | team:edit | `{role?, status?: 'ACTIVE'\|'SUSPENDED'}` (at least one) | `TeamMember` |
| POST | /admin/team/:id/invite/resend | team:edit | – | `TeamMember` — new 48 h link; previous link stops working |
| DELETE | /admin/team/:id/invite | team:edit | – | 204 — removes the never-activated user so the email can be re-invited |

Guardrails on PATCH:
- 409 `SELF_CHANGE_FORBIDDEN`: nobody changes their own role or status (prevents self-lockout).
- 409 `INVALID_STATE`: a pending invite has no status to change (revoke it instead); resend/revoke on an accepted member.
- 409 `LAST_SUPER_ADMIN`: the last active Super Admin can't be demoted or suspended (checked in a serializable transaction).
- 404 `NOT_FOUND`: unknown id.
- Suspending revokes all of the member's sessions immediately.

## Platform API keys (`apps/api/src/api-keys`)
| Method | Path | Permission | Body / query | Result |
|---|---|---|---|---|
| GET | /admin/api-keys | apiKeys:view | `?type=live\|test\|sandbox` | `ApiKeySummary[]` (newest first) |
| POST | /admin/api-keys | apiKeys:edit | `{label, type, scopes[], expiresInDays: 30\|90\|365\|null}` | 201 `{key, secret}` |
| POST | /admin/api-keys/:id/revoke | apiKeys:edit | – | `ApiKeySummary` · 409 `INVALID_STATE` if already revoked/expired |
| POST | /admin/api-keys/:id/rotate | apiKeys:edit | – | `{key, secret}` — same label/type/scopes and lifetime; the old key is revoked in the same transaction (`rotatedFromId` links them). Expired keys can be rotated. |

- Secret format: `pvk_<type>_<43 chars base64url>` (256 bits). Only `sha256(secret)` and the last 4 characters are stored; **the secret is returned once**, by create/rotate, and never logged or audited.
- `status` is derived: `revoked` (revokedAt set) › `expired` (expiresAt ≤ now) › `active`.
- Scopes: `payments:read`, `payments:write`, `refunds:write`, `mandates:write`, `checkout:write`, `webhooks:read`, `reports:read`. Enforcing them on the public `/v1` API arrives with that API (Phase 4).

## Audit log (`apps/api/src/audit`)
| Method | Path | Permission | Query | Result |
|---|---|---|---|---|
| GET | /admin/audit-log | audit:view | `limit (≤200, default 50)`, `cursor`, `action` or `actionPrefix` (e.g. `auth.`), `entityType`, `entityId`, `actorId` | `{data: AuditEntryView[], nextCursor}` newest first; `actorEmail` resolved for admins and merchant users |

Action names in use: `auth.*` (login, OTP, setup, reset), `admin.invite`, `admin.invite_resent`, `admin.invite_revoked`, `admin.update`, `merchant.invite`, `api_key.created`, `api_key.revoked`, `api_key.rotated`.

## API structure after Phase 2
```
apps/api/src/
  core/        CoreModule (@Global): env, clock, Prisma, crypto, email, sessions, users, audit service
  auth/        AuthModule: login/OTP/setup controllers, SessionGuard (APP_GUARD), SetupTokenService (exported)
  team/        TeamModule        /admin/team
  merchants/   MerchantsModule   /admin/merchants/invites
  api-keys/    ApiKeysModule     /admin/api-keys
  audit/       AuditModule       /admin/audit-log
```
`SetupTokenService.issue()` is the single place that creates invite/reset links (it revokes the subject's open links of the same type first).
