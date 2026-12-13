# Payvo

Payment orchestration for Southeast Asia + India. Start with `CLAUDE.md`, then `docs/` (stack: `docs/ADR-001-tech-stack.md`).

## Layout
```
apps/api            NestJS (Fastify) API — Phase 1: auth, RBAC, audit, email
packages/db         Prisma schema, migrations, seed
packages/schemas    Zod schemas + shared types (password policy, OTP timings, roles/permissions)
packages/tokens     Design tokens -> CSS variables (Tailwind theme to come with the first web app)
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
cp .env.example .env                # set APP_SECRET (openssl rand -base64 48) and SEED_SUPER_ADMIN_EMAIL
set -a; . ./.env; set +a
pnpm --filter @payvo/db migrate:deploy
pnpm db:seed                        # prints a one-time setup link for the first Super Admin
pnpm --filter @payvo/api start      # http://localhost:4000/health
```
Emails (OTP codes, invite links) appear in Mailpit at http://localhost:8025.

API reference: `docs/api/phase-1-auth.md`.
