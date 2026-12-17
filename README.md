# Payvo

Payment orchestration for Southeast Asia + India. Start with `CLAUDE.md`, then `docs/` (stack: `docs/ADR-001-tech-stack.md`).

## Layout
```
apps/api            NestJS (Fastify) API — Phase 1: auth, RBAC, audit, email
apps/web-admin      admin.payvo.io (Next.js) — /login, /setup/:token     (dev :3001)
apps/web-merchant   merchant.payvo.io (Next.js) — /login, /setup/:token  (dev :3002)
apps/web-checkout   pay.payvo.io (Next.js) — hosted checkout /c/:sessionId (dev :3003)
apps/web-docs       docs.payvo.io (Next.js) — developer docs, API reference, /openapi.json (dev :3004)
e2e/                Playwright: real apps + compiled API on an in-process Postgres
packages/db         Prisma schema, migrations, seed
packages/schemas    Zod schemas + shared types (password policy, OTP timings, roles/permissions)
packages/ui         Shared React components + ported prototype CSS (auth flows: LoginFlow, SetupFlow)
packages/tokens     Design tokens -> CSS variables (Tailwind theme to come with the admin shell, Phase 2)
packages/config     Shared tsconfig
infra/              docker-compose: Postgres 16, Redis 7, Mailpit
```

## Setup
```sh
corepack enable                     # provides pnpm 12 (pinned in package.json)
pnpm install
pnpm build && pnpm test             # tests use an in-process Postgres; no Docker needed
```

## Run the API locally
```sh
docker compose -f infra/docker-compose.yml up -d
cp .env.example .env                # set APP_SECRET (openssl rand -base64 48), SECRETS_ENCRYPTION_KEY (openssl rand -base64 32), SEED_SUPER_ADMIN_EMAIL
set -a; . ./.env; set +a
pnpm --filter @payvo/db migrate:deploy
pnpm db:seed                        # prints a one-time setup link for the first Super Admin
pnpm --filter @payvo/api start      # http://localhost:4000/health
```
Emails (OTP codes, invite links) appear in Mailpit at http://localhost:8025.

## Run the web apps
```sh
pnpm --filter @payvo/web-admin dev      # http://localhost:3001  (API_URL defaults to http://localhost:4000)
pnpm --filter @payvo/web-merchant dev   # http://localhost:3002
pnpm --filter @payvo/web-checkout dev   # http://localhost:3003
pnpm --filter @payvo/web-docs dev       # http://localhost:3004  (no API needed)
```

## End-to-end tests
```sh
pnpm --filter @payvo/e2e exec playwright install chromium   # once
pnpm build && pnpm e2e          # login, invites, setup, reset — no Docker needed
pnpm e2e:visual                 # prototype vs app screenshots -> e2e/screenshots/
```

API reference: `docs/api/phase-1-auth.md` (auth, setup), `docs/api/phase-2-admin.md` (team, API keys, audit log), `docs/api/phase-3-vendors-routing.md` (vendors, adapters, Mapper, Pay Methods) `docs/api/phase-4-payments.md` (merchant API, payments, vendor and merchant webhooks) `docs/api/phase-5-checkout.md` (hosted checkout, Payvo Test Processor) `docs/api/phase-6-onboarding.md` (merchant onboarding, KYC files, website checks, application review) `docs/api/phase-7-billing.md` (plans, subscriptions, invoices) and `docs/api/phase-8-money-ops.md` (risk rules, refunds, mandates, settlements, dashboard, live activity, analytics, reports).
