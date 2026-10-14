# syntax=docker/dockerfile:1
# Images de production. Cibles : web (Next.js), realtime (Socket.IO), tools (migrations Prisma).

FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# ─── Dépendances (couche mise en cache tant que les package.json ne changent pas) ───
FROM base AS deps
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/realtime/package.json apps/realtime/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
# Le client Prisma est généré explicitement plus bas (le postinstall a besoin du schéma).
RUN npm ci --ignore-scripts

# ─── Build ───
FROM deps AS build
COPY . .
# Valeurs factices, utiles uniquement pendant le build (aucune n'est conservée dans les images finales).
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build \
    BETTER_AUTH_SECRET=build-only-placeholder-secret-not-used-at-runtime
RUN npm run generate -w @ygo/db
RUN cd apps/web && NEXT_OUTPUT=standalone npx next build

# ─── Migrations de la base (service ponctuel) ───
FROM deps AS tools
COPY packages/db packages/db
WORKDIR /app/packages/db
CMD ["npx", "prisma", "migrate", "deploy"]

# ─── Dépendances de production du serveur temps réel uniquement ───
FROM base AS realtime-deps
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/realtime/package.json apps/realtime/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
RUN npm ci --omit=dev --ignore-scripts --workspace realtime

# ─── Site Next.js ───
FROM base AS web
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

# ─── Serveur temps réel ───
FROM base AS realtime
ENV NODE_ENV=production REALTIME_PORT=4000
COPY --from=realtime-deps --chown=node:node /app/package.json ./
COPY --from=realtime-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/packages/shared ./packages/shared
COPY --from=build --chown=node:node /app/packages/db/package.json ./packages/db/
COPY --from=build --chown=node:node /app/packages/db/src ./packages/db/src
COPY --from=build --chown=node:node /app/packages/db/generated ./packages/db/generated
COPY --from=build --chown=node:node /app/apps/realtime/package.json /app/apps/realtime/tsconfig.json ./apps/realtime/
COPY --from=build --chown=node:node /app/apps/realtime/src ./apps/realtime/src
WORKDIR /app/apps/realtime
USER node
EXPOSE 4000
CMD ["node", "--import", "tsx", "src/index.ts"]
