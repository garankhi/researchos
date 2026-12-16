# ResearchOS worker (NestJS + BullMQ).
#
# Same build shape as the API, but it runs an application context: no HTTP
# port is exposed.
#   docker build -f apps/worker/Dockerfile .
FROM node:24-bookworm-slim AS base
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl git \
    && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages ./packages
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter worker... --filter @researchos/database...
COPY packages/database/prisma packages/database/prisma
RUN pnpm --filter @researchos/config build \
    && pnpm --filter @researchos/database exec prisma generate

FROM deps AS build
COPY turbo.json ./
COPY packages ./packages
COPY apps/worker ./apps/worker
RUN pnpm exec turbo run build --filter=worker

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/worker/node_modules ./apps/worker/node_modules
COPY --from=build /app/apps/worker/dist ./apps/worker/dist
COPY --from=build /app/apps/worker/package.json ./apps/worker/package.json
COPY --from=build /app/packages ./packages
COPY package.json pnpm-workspace.yaml ./
USER node
WORKDIR /app/apps/worker
CMD ["node", "dist/main.js"]
