# syntax=docker/dockerfile:1.7
# Tego images, all from the repository root:
#   docker build -f docker/Dockerfile --target runner  -t tego-web .
#   docker build -f docker/Dockerfile --target tooling -t tego-tooling .   (migrations + seed)
#   docker build -f docker/Dockerfile --target cron    -t tego-cron .      (scheduler)

ARG NODE_IMAGE=node:26-alpine

FROM ${NODE_IMAGE} AS base
# Node 25+ no longer bundles corepack, so the pnpm version pinned in package.json is installed directly.
ARG PNPM_VERSION=11.28.12
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN npm install --global --no-fund --no-audit "pnpm@${PNPM_VERSION}"
WORKDIR /repo

# Dependencies first, for layer caching: only the lockfile and workspace manifest.
FROM base AS dependencies
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm fetch --frozen-lockfile

FROM dependencies AS build
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --offline
RUN pnpm --filter @tego/web build

# Migrations and reference-data seed. Runs once per deploy, then exits.
FROM build AS tooling
RUN chown -R node:node /repo
USER node
CMD ["sh", "-c", "pnpm db:migrate && pnpm db:seed"]

# The web app: standalone server only, no build tools, non-root.
FROM ${NODE_IMAGE} AS runner
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "apps/web/server.js"]

# Scheduler for self-hosting: calls the same /api/cron/* endpoints as the cloud scheduler.
FROM ${NODE_IMAGE} AS cron
WORKDIR /cron
COPY --chown=node:node docker/cron/scheduler.mjs ./
COPY --chown=node:node apps/web/vercel.json ./
USER node
CMD ["node", "scheduler.mjs"]
