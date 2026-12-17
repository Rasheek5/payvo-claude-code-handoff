# syntax=docker/dockerfile:1.7
#
# Payvo images (docs/SECURITY.md, infrastructure). One build, five services:
#   docker build --target api .                                  -> NestJS API (:4000)
#   docker build --target web --build-arg APP=web-admin .        -> admin.payvo.io (:3001)
#   docker build --target web --build-arg APP=web-merchant .     -> merchant.payvo.io (:3002)
#   docker build --target web --build-arg APP=web-checkout .     -> pay.payvo.io (:3003)
#   docker build --target web --build-arg APP=web-docs .         -> docs.payvo.io (:3004)
#   docker build --target migrate .                              -> one-off: prisma migrate deploy
#
# Hardening: base pinned by digest (Dependabot bumps it); production dependencies only; npm,
# npx, yarn and corepack removed from runtime images; app files owned by root and read-only to
# the app; runs as the unprivileged `node` user; runs with a read-only root filesystem.

ARG NODE_IMAGE=node:24.24.0-alpine3.25@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f

# ---- Build: install, generate, compile everything once ----
FROM ${NODE_IMAGE} AS build
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_OUTPUT=standalone
WORKDIR /repo
RUN npm install --global --no-fund --no-audit pnpm@12.29.0
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile
RUN pnpm build
# The API with its production dependencies only (workspace packages copied in).
RUN pnpm --filter @payvo/api deploy --prod /out/api

# ---- Runtime base: Node and nothing else ----
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg

# ---- API ----
FROM runtime AS api
WORKDIR /app
COPY --from=build /out/api/package.json ./package.json
COPY --from=build /out/api/dist ./dist
COPY --from=build /out/api/node_modules ./node_modules
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:4000/health || exit 1
CMD ["node", "--enable-source-maps", "dist/main.js"]

# ---- Web apps (Next.js standalone server) ----
FROM runtime AS web
ARG APP
WORKDIR /app
COPY --from=build /repo/apps/${APP}/.next/standalone ./
COPY --from=build /repo/apps/${APP}/.next/static ./apps/${APP}/.next/static
WORKDIR /app/apps/${APP}
USER node
ENV HOSTNAME=0.0.0.0 \
    PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/healthz || exit 1
CMD ["node", "server.js"]

# ---- Migrations (one-off job before a release; needs DATABASE_URL) ----
FROM build AS migrate
USER node
CMD ["pnpm", "--filter", "@payvo/db", "migrate:deploy"]
