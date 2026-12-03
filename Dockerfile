# One build, two images: `web` (Next.js standalone server) and `collector` (bundled Node script).

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx next build && node scripts/build-collector.mjs

FROM node:22-alpine AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "server.js"]

FROM node:22-alpine AS collector
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S app && adduser -S app -G app
# The bundle is self-contained except sharp (native), installed here at the lockfile's version.
COPY package-lock.json /tmp/package-lock.json
RUN SHARP=$(node -p "require('/tmp/package-lock.json').packages['node_modules/sharp'].version") \
  && echo '{"name":"innate-collector","private":true,"type":"module"}' > package.json \
  && npm install --omit=dev --no-audit --no-fund "sharp@$SHARP" \
  && rm /tmp/package-lock.json && npm cache clean --force
COPY --from=build --chown=app:app /app/dist ./dist
COPY --from=build --chown=app:app /app/db ./db
USER app
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD test -f /tmp/collector-ready || exit 1
CMD ["node", "--enable-source-maps", "dist/collector.mjs"]
