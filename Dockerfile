ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE} AS build
ARG NPM_REGISTRY=
ARG NODE_BUILD_MAX_OLD_SPACE_SIZE=
ARG VITE_OFFLINE_EDIT_QUEUE_LIMIT=
ARG VITE_PERFORMANCE_REPORT_URL=
ARG VITE_PERFORMANCE_SAMPLE_RATE=
ARG VITE_ICP_RECORD_NUMBER=
ARG VITE_ICP_RECORD_URL=
ARG VITE_POLICE_RECORD_NUMBER=
ARG VITE_POLICE_RECORD_CODE=
ARG VITE_POLICE_RECORD_URL=
ARG VITE_POLICE_RECORD_ICON_URL=
ARG APP_RELEASE_SHA=development
ENV VITE_OFFLINE_EDIT_QUEUE_LIMIT=${VITE_OFFLINE_EDIT_QUEUE_LIMIT}
ENV VITE_PERFORMANCE_REPORT_URL=${VITE_PERFORMANCE_REPORT_URL}
ENV VITE_PERFORMANCE_SAMPLE_RATE=${VITE_PERFORMANCE_SAMPLE_RATE}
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

COPY package*.json ./
RUN npm_registry_arg=""; \
  if [ -n "$NPM_REGISTRY" ]; then npm_registry_arg="--registry=$NPM_REGISTRY"; fi; \
  npm ci $npm_registry_arg --no-audit --no-fund --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000

COPY . .
RUN if [ -n "$NODE_BUILD_MAX_OLD_SPACE_SIZE" ]; then NODE_OPTIONS="--max-old-space-size=$NODE_BUILD_MAX_OLD_SPACE_SIZE" npm run build; else npm run build; fi
RUN npm prune --omit=dev

FROM ${NODE_IMAGE}

ARG APP_RELEASE_SHA=development
LABEL org.opencontainers.image.revision=${APP_RELEASE_SHA}
LABEL org.opencontainers.image.source="random-token-studio"

WORKDIR /app
ENV NODE_ENV=production
ENV MOBILE_PORT=4174

COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/shared ./shared
COPY --from=build /app/package*.json ./
COPY --from=build /app/node_modules ./node_modules

# 安装 gosu：入口脚本以 root 修正数据目录属主后再降权到非 root 的 node 用户运行。
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends gosu; \
    rm -rf /var/lib/apt/lists/*; \
    gosu nobody true

# 入口脚本内联生成，避免额外 COPY 与 .dockerignore 依赖。
RUN printf '%s\n' \
    '#!/bin/sh' \
    'set -e' \
    '# server-data 通常为 bind mount：运行时以 root 修正属主，再降权到 node。' \
    'mkdir -p /app/server-data' \
    'chown -R node:node /app/server-data 2>/dev/null || true' \
    'exec gosu node "$@"' \
    > /usr/local/bin/docker-entrypoint.sh \
 && chmod +x /usr/local/bin/docker-entrypoint.sh

RUN mkdir -p /app/server-data && chown node:node /app/server-data

EXPOSE 4174

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server/lan-server.mjs"]
