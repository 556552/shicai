ARG NODE_IMAGE=node:22-bookworm-slim
# 中文注释：编译走维护机本机架构。Apple Silicon 上用 qemu 跑 tsc 会偶发 SIGSEGV；
# 最终运行时仍由 docker build --platform linux/amd64 得到 amd64 镜像。
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
ARG NPM_REGISTRY=
ARG NODE_BUILD_MAX_OLD_SPACE_SIZE=
ARG VITE_OFFLINE_EDIT_QUEUE_LIMIT=
ARG VITE_OFFLINE_SNAPSHOT_LIMIT=
ARG VITE_PERFORMANCE_REPORT_URL=
ARG VITE_PERFORMANCE_SAMPLE_RATE=
ARG VITE_CHANGE_EVENTS_ENABLED=
ARG VITE_CHANGE_EVENTS_FALLBACK_POLL_MS=
ARG VITE_TIMER_READ_TIMEOUT_MS=18000
ARG VITE_TIMER_ACTION_TIMEOUT_MS=15000
ARG VITE_ICP_RECORD_NUMBER=
ARG VITE_ICP_RECORD_URL=
ARG VITE_POLICE_RECORD_NUMBER=
ARG VITE_POLICE_RECORD_CODE=
ARG VITE_POLICE_RECORD_URL=
ARG VITE_POLICE_RECORD_ICON_URL=
ARG APP_RELEASE_SHA=development
ENV VITE_OFFLINE_EDIT_QUEUE_LIMIT=${VITE_OFFLINE_EDIT_QUEUE_LIMIT}
ENV VITE_OFFLINE_SNAPSHOT_LIMIT=${VITE_OFFLINE_SNAPSHOT_LIMIT}
ENV VITE_PERFORMANCE_REPORT_URL=${VITE_PERFORMANCE_REPORT_URL}
ENV VITE_PERFORMANCE_SAMPLE_RATE=${VITE_PERFORMANCE_SAMPLE_RATE}
ENV VITE_CHANGE_EVENTS_ENABLED=${VITE_CHANGE_EVENTS_ENABLED}
ENV VITE_CHANGE_EVENTS_FALLBACK_POLL_MS=${VITE_CHANGE_EVENTS_FALLBACK_POLL_MS}
ENV VITE_TIMER_READ_TIMEOUT_MS=${VITE_TIMER_READ_TIMEOUT_MS}
ENV VITE_TIMER_ACTION_TIMEOUT_MS=${VITE_TIMER_ACTION_TIMEOUT_MS}
ENV APP_RELEASE_SHA=${APP_RELEASE_SHA}
ENV VITE_APP_RELEASE=${APP_RELEASE_SHA}
ENV VITE_ICP_RECORD_NUMBER=${VITE_ICP_RECORD_NUMBER}
ENV VITE_ICP_RECORD_URL=${VITE_ICP_RECORD_URL}
ENV VITE_POLICE_RECORD_NUMBER=${VITE_POLICE_RECORD_NUMBER}
ENV VITE_POLICE_RECORD_CODE=${VITE_POLICE_RECORD_CODE}
ENV VITE_POLICE_RECORD_URL=${VITE_POLICE_RECORD_URL}
ENV VITE_POLICE_RECORD_ICON_URL=${VITE_POLICE_RECORD_ICON_URL}
LABEL org.opencontainers.image.revision=${APP_RELEASE_SHA}
LABEL org.opencontainers.image.source="random-token-studio"

WORKDIR /app
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip

COPY package*.json ./
RUN npm_registry_arg=""; \
  if [ -n "$NPM_REGISTRY" ]; then npm_registry_arg="--registry=$NPM_REGISTRY"; fi; \
  npm ci $npm_registry_arg --no-audit --no-fund --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000

COPY . .
RUN if [ -n "$NODE_BUILD_MAX_OLD_SPACE_SIZE" ]; then NODE_OPTIONS="--max-old-space-size=$NODE_BUILD_MAX_OLD_SPACE_SIZE" npm run build; else npm run build; fi

FROM ${NODE_IMAGE}

ARG NPM_REGISTRY=
ARG APP_RELEASE_SHA=development
LABEL org.opencontainers.image.revision=${APP_RELEASE_SHA}
LABEL org.opencontainers.image.source="random-token-studio"

WORKDIR /app
ENV NODE_ENV=production
ENV MOBILE_PORT=4174
ENV APP_RELEASE_SHA=${APP_RELEASE_SHA}
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip

COPY package*.json ./
RUN npm_registry_arg=""; \
  if [ -n "$NPM_REGISTRY" ]; then npm_registry_arg="--registry=$NPM_REGISTRY"; fi; \
  npm ci $npm_registry_arg --omit=dev --no-audit --no-fund --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000
RUN if [ -d node_modules/onnxruntime-node/bin/napi-v3 ]; then \
      find node_modules/onnxruntime-node/bin/napi-v3 -mindepth 2 -maxdepth 2 -type d ! -path '*/linux/x64' -exec rm -rf {} +; \
    fi

COPY --chown=node:node --from=build /app/dist ./dist
COPY --chown=node:node --from=build /app/server ./server
COPY --chown=node:node --from=build /app/shared ./shared

RUN mkdir -p /app/server-data && chown node:node /app/server-data

EXPOSE 4174

USER node
CMD ["node", "server/lan-server.mjs"]
