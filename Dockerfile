FROM node:22-bookworm-slim AS builder
WORKDIR /app

ENV NODE_OPTIONS="--max-old-space-size=1536"

COPY package.json package-lock.json* .npmrc* ./
RUN if [ -f package-lock.json ]; then npm ci --legacy-peer-deps || npm install --legacy-peer-deps; else npm install --legacy-peer-deps; fi

COPY . .
RUN npm run build:standalone

FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV DATA_DIR=/app/data
ENV ENABLE_KEEP_ALIVE=false
ENV NODE_OPTIONS="--max-old-space-size=192"

COPY package.json package-lock.json* .npmrc* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev --legacy-peer-deps || npm install --omit=dev --legacy-peer-deps; else npm install --omit=dev --legacy-peer-deps; fi \
  && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server

RUN mkdir -p /app/data/uploads
VOLUME ["/app/data"]

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "--optimize-for-size", "dist-server/server.mjs"]
