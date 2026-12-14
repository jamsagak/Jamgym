# syntax=docker/dockerfile:1

# ---- deps: install all dependencies (dev deps are needed to build) ----
FROM node:22-alpine AS deps
WORKDIR /app
RUN apk add --no-cache libc6-compat
COPY package.json package-lock.json ./
RUN npm ci

# ---- builder: Next.js standalone build + bundled seed script ----
FROM node:22-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build \
 && npx esbuild src/db/seed.ts --bundle --platform=node --format=esm \
      --external:postgres --external:drizzle-orm --outfile=dist/seed.mjs

# ---- runner: minimal image ----
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs

# Next.js standalone server
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# Migrations + seed run on container start. drizzle-orm and postgres have no
# runtime dependencies, so copying their folders is enough.
COPY --from=builder --chown=nextjs:nodejs /app/drizzle ./drizzle
COPY --from=builder --chown=nextjs:nodejs /app/scripts/migrate.mjs ./migrator/migrate.mjs
COPY --from=builder --chown=nextjs:nodejs /app/dist/seed.mjs ./migrator/seed.mjs
COPY --from=deps --chown=nextjs:nodejs /app/node_modules/drizzle-orm ./migrator/node_modules/drizzle-orm
COPY --from=deps --chown=nextjs:nodejs /app/node_modules/postgres ./migrator/node_modules/postgres

# Exercise demo uploads (photos, GIFs, videos). Mount a persistent volume at /app/data and set
# MEDIA_DIR=/app/data/media; without MEDIA_DIR uploads stay off (this folder alone is wiped on
# every deploy). Created here owned by the runtime user so a fresh named volume inherits it.
RUN mkdir -p /app/data/media && chown -R nextjs:nodejs /app/data

USER nextjs
EXPOSE 3000

CMD ["sh", "-c", "node migrator/migrate.mjs && node migrator/seed.mjs && exec node server.js"]
