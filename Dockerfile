ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE} AS build
ARG NPM_REGISTRY=
ARG NODE_BUILD_MAX_OLD_SPACE_SIZE=
ARG VITE_DOCUMENT_IMPORT_MAX_ITEMS=
ARG VITE_DOCUMENT_IMPORT_MAX_FILE_BYTES=
ARG VITE_DOCUMENT_IMPORT_MAX_TOTAL_BYTES=
ARG VITE_OFFLINE_EDIT_QUEUE_LIMIT=
ENV VITE_DOCUMENT_IMPORT_MAX_ITEMS=${VITE_DOCUMENT_IMPORT_MAX_ITEMS}
ENV VITE_DOCUMENT_IMPORT_MAX_FILE_BYTES=${VITE_DOCUMENT_IMPORT_MAX_FILE_BYTES}
ENV VITE_DOCUMENT_IMPORT_MAX_TOTAL_BYTES=${VITE_DOCUMENT_IMPORT_MAX_TOTAL_BYTES}
ENV VITE_OFFLINE_EDIT_QUEUE_LIMIT=${VITE_OFFLINE_EDIT_QUEUE_LIMIT}

WORKDIR /app

COPY package*.json ./
RUN npm_registry_arg=""; \
  if [ -n "$NPM_REGISTRY" ]; then npm_registry_arg="--registry=$NPM_REGISTRY"; fi; \
  npm ci $npm_registry_arg --no-audit --no-fund --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000

COPY . .
RUN if [ -n "$NODE_BUILD_MAX_OLD_SPACE_SIZE" ]; then NODE_OPTIONS="--max-old-space-size=$NODE_BUILD_MAX_OLD_SPACE_SIZE" npm run build; else npm run build; fi
RUN npm prune --omit=dev

FROM ${NODE_IMAGE}

WORKDIR /app
ENV NODE_ENV=production
ENV MOBILE_PORT=4174

COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/shared ./shared
COPY --from=build /app/package*.json ./
COPY --from=build /app/node_modules ./node_modules

EXPOSE 4174

CMD ["node", "server/lan-server.mjs"]
