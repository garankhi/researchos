# ResearchOS API (NestJS).
#
# Built from the monorepo root so the pnpm workspace and the shared packages
# are available:
#   docker build -f apps/api/Dockerfile .
FROM node:24-bookworm-slim AS base
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl git \
    && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app

# Dependencies first, so the layer is cached while only sources change.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages ./packages
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter api... --filter @researchos/database...
# Prisma's postinstall downloads the query engine, and the CLI config imports
# @researchos/config, so that workspace package has to be compiled first.
COPY packages/database/prisma packages/database/prisma
RUN pnpm --filter @researchos/config build \
    && pnpm --filter @researchos/database exec prisma generate

# Build.
FROM deps AS build
COPY turbo.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN pnpm exec turbo run build --filter=api

# Runtime: only the built output and the production dependencies.
FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/packages ./packages
COPY package.json pnpm-workspace.yaml ./
USER node
EXPOSE 4000
WORKDIR /app/apps/api
CMD ["node", "dist/main.js"]
