# ResearchOS web (Next.js).
#
# NEXT_PUBLIC_* values are inlined at build time, so they are build args here
# rather than runtime environment variables.
#   docker build -f apps/web/Dockerfile \
#     --build-arg NEXT_PUBLIC_FCM_API_KEY=... .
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
    pnpm install --frozen-lockfile --filter web...

FROM deps AS build
ARG NEXT_PUBLIC_FCM_API_KEY
ARG NEXT_PUBLIC_FCM_PROJECT_ID
ARG NEXT_PUBLIC_FCM_SENDER_ID
ARG NEXT_PUBLIC_FCM_APP_ID
ARG NEXT_PUBLIC_FCM_VAPID_KEY
ENV NEXT_PUBLIC_FCM_API_KEY=$NEXT_PUBLIC_FCM_API_KEY \
    NEXT_PUBLIC_FCM_PROJECT_ID=$NEXT_PUBLIC_FCM_PROJECT_ID \
    NEXT_PUBLIC_FCM_SENDER_ID=$NEXT_PUBLIC_FCM_SENDER_ID \
    NEXT_PUBLIC_FCM_APP_ID=$NEXT_PUBLIC_FCM_APP_ID \
    NEXT_PUBLIC_FCM_VAPID_KEY=$NEXT_PUBLIC_FCM_VAPID_KEY \
    NEXT_TELEMETRY_DISABLED=1
COPY turbo.json ./
COPY packages ./packages
COPY apps/web ./apps/web
RUN pnpm exec turbo run build --filter=web

FROM base AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/web/node_modules ./apps/web/node_modules
COPY --from=build /app/apps/web/.next ./apps/web/.next
COPY --from=build /app/apps/web/public ./apps/web/public
COPY --from=build /app/apps/web/package.json ./apps/web/package.json
COPY --from=build /app/apps/web/next.config.ts ./apps/web/next.config.ts
COPY --from=build /app/packages ./packages
COPY package.json pnpm-workspace.yaml ./
USER node
EXPOSE 3000
WORKDIR /app/apps/web
# Run Next directly: the runtime stage has no writable corepack cache for pnpm.
CMD ["node", "node_modules/next/dist/bin/next", "start", "-p", "3000"]
