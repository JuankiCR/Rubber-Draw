# ---- Stage 1: Build all workspaces (frontend SPA + backend BFF/WS) ----
FROM node:24-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/domain/package.json ./packages/domain/package.json
COPY packages/components/package.json ./packages/components/package.json
COPY packages/adapter-contracts/package.json ./packages/adapter-contracts/package.json
COPY packages/adapter-local/package.json ./packages/adapter-local/package.json
COPY packages/adapter-appwrite/package.json ./packages/adapter-appwrite/package.json
COPY apps/server/package.json ./apps/server/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm ci

COPY packages ./packages
COPY apps ./apps

RUN npm run build

# ---- Stage 2: Minimal single-container runtime ----
FROM node:24-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    STATIC_WEB_DIR=/app/apps/web/dist \
    LOCAL_DATA_DIR=/data \
    COOKIE_SECURE=auto

COPY package.json package-lock.json ./
COPY packages/domain/package.json ./packages/domain/package.json
COPY packages/components/package.json ./packages/components/package.json
COPY packages/adapter-contracts/package.json ./packages/adapter-contracts/package.json
COPY packages/adapter-local/package.json ./packages/adapter-local/package.json
COPY packages/adapter-appwrite/package.json ./packages/adapter-appwrite/package.json
COPY apps/server/package.json ./apps/server/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm ci --omit=dev \
  --workspace=@rubber-draw/domain \
  --workspace=@rubber-draw/adapter-local \
  --workspace=@rubber-draw/adapter-appwrite \
  --workspace=@rubber-draw/server \
  --include-workspace-root

COPY --from=builder /app/packages/domain/dist ./packages/domain/dist
COPY --from=builder /app/packages/adapter-local/dist ./packages/adapter-local/dist
COPY --from=builder /app/packages/adapter-appwrite/dist ./packages/adapter-appwrite/dist
COPY --from=builder /app/apps/server/dist ./apps/server/dist
COPY --from=builder /app/apps/web/dist ./apps/web/dist

RUN mkdir -p /data && chown -R node:node /app /data
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/server/dist/main.js"]
