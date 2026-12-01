# syntax=docker/dockerfile:1

# ---- build: install all deps and build Next.js ----
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
# Native modules (better-sqlite3, esbuild, SWC) ship prebuilt binaries; skip compile scripts.
RUN npm ci --ignore-scripts
COPY . .
# No secrets exist at build time; env vars are validated when the server starts.
ENV SKIP_ENV_VALIDATION=1 NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ---- runtime: production deps only (tsx included, for `npm run bls:import`) ----
FROM node:24-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY next.config.ts tsconfig.json ./
COPY drizzle ./drizzle
COPY scripts ./scripts
COPY src ./src
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start"]
