# RCMS production/staging image.
# Build:  docker build -t rcms-staging:<tag> .
# Run:    see deploy/staging/docker-compose.staging.yml (external PostgreSQL required).

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json ./shared/package.json
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
RUN npm ci

FROM deps AS build
COPY tsconfig.base.json ./
COPY shared ./shared
COPY server ./server
COPY client ./client
COPY e2e ./e2e
COPY scripts ./scripts
COPY deploy ./deploy
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    RCMS_STORAGE_DIR=/var/lib/rcms/storage \
    RCMS_DOCUMENTS_DIR=/var/lib/rcms/storage/documents \
    RCMS_BACKUPS_DIR=/var/lib/rcms/storage/backups
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /var/lib/rcms/storage/documents /var/lib/rcms/storage/backups /var/lib/rcms/offhost \
 && chown -R node:node /var/lib/rcms
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/shared/package.json ./shared/package.json
COPY --from=build --chown=node:node /app/shared/dist ./shared/dist
COPY --from=build --chown=node:node /app/server/package.json ./server/package.json
COPY --from=build --chown=node:node /app/server/dist ./server/dist
COPY --from=build --chown=node:node /app/client/dist ./client/dist
COPY --chown=node:node deploy/staging/bin ./deploy/staging/bin
COPY --chown=node:node deploy/staging/backup ./deploy/staging/backup
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>r.json()).then(j=>process.exit(j.status==='ok'?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server/dist/index.js"]
