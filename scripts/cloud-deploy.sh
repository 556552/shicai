#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CLOUD_HOST="${CLOUD_HOST:?请设置 CLOUD_HOST}"
CLOUD_USER="${CLOUD_USER:-root}"
CLOUD_SSH_KEY="${CLOUD_SSH_KEY:?请设置 CLOUD_SSH_KEY}"
REMOTE_ROOT="${REMOTE_ROOT:-/opt/random-token-studio}"
APP_DIR="${APP_DIR:-${REMOTE_ROOT}/app}"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-app}"
HEALTH_RETRIES="${HEALTH_RETRIES:-30}"
CLEANUP_DOCKER_IMAGES="${CLEANUP_DOCKER_IMAGES:-1}"
ROLLBACK_IMAGE_KEEP="${ROLLBACK_IMAGE_KEEP:-2}"
DOCKER_BUILDKIT="${DOCKER_BUILDKIT:-0}"
NPM_REGISTRY="${NPM_REGISTRY:-}"
BUILD_MEMORY="${BUILD_MEMORY:-}"
NODE_BUILD_MAX_OLD_SPACE_SIZE="${NODE_BUILD_MAX_OLD_SPACE_SIZE:-}"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
STAGING_DIR="${REMOTE_ROOT}/deploy-${TIMESTAMP}"
ROLLBACK_DIR="${REMOTE_ROOT}/app.prev-${TIMESTAMP}"
APP_REPOSITORY="${COMPOSE_PROJECT}_app"
APP_IMAGE="${APP_REPOSITORY}:latest"
ROLLBACK_IMAGE="${COMPOSE_PROJECT}_app:rollback-${TIMESTAMP}"
SWITCHED=0
REMOTE_COMPOSE='compose() { if docker compose version >/dev/null 2>&1; then docker compose "$@"; elif command -v docker-compose >/dev/null 2>&1; then docker-compose "$@"; else echo "缺少 Docker Compose" >&2; return 1; fi; };'

if [[ "${CLEANUP_DOCKER_IMAGES}" == "1" && ! "${ROLLBACK_IMAGE_KEEP}" =~ ^[0-9]+$ ]]; then
  echo "ROLLBACK_IMAGE_KEEP 必须是非负整数" >&2
  exit 1
fi

if [[ -n "${BUILD_MEMORY}" && ! "${BUILD_MEMORY}" =~ ^[1-9][0-9]*([kKmMgG][bB]?)?$ ]]; then
  echo "BUILD_MEMORY 必须是 Docker 支持的内存值，例如 1g 或 768m" >&2
  exit 1
fi

if [[ -n "${BUILD_MEMORY}" && "${DOCKER_BUILDKIT}" != "0" ]]; then
  echo "BUILD_MEMORY 仅支持 DOCKER_BUILDKIT=0 的 legacy builder" >&2
  exit 1
fi

if [[ -n "${NODE_BUILD_MAX_OLD_SPACE_SIZE}" && ! "${NODE_BUILD_MAX_OLD_SPACE_SIZE}" =~ ^[1-9][0-9]*$ ]]; then
  echo "NODE_BUILD_MAX_OLD_SPACE_SIZE 必须是正整数（MiB）" >&2
  exit 1
fi

SSH_BASE=(ssh -i "${CLOUD_SSH_KEY}" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=no)

remote() {
  "${SSH_BASE[@]}" "${CLOUD_USER}@${CLOUD_HOST}" "$@"
}

cleanup_remote_images() {
  if [[ "${CLEANUP_DOCKER_IMAGES}" != "1" ]]; then
    echo "跳过 Docker 镜像清理"
    return
  fi

  echo "清理 Docker 构建残留"
  if ! remote "set -e; docker image prune -f; docker images '${APP_REPOSITORY}' --format '{{.Repository}}:{{.Tag}}' | grep '^${APP_REPOSITORY}:rollback-' | sort -r | tail -n +$((ROLLBACK_IMAGE_KEEP + 1)) | xargs -r docker rmi"; then
    echo "Docker 镜像清理失败，已跳过" >&2
  fi
}

rollback() {
  status=$?
  if [[ "${SWITCHED}" == "1" ]]; then
    echo "部署失败，开始回滚：${ROLLBACK_DIR}" >&2
    set +e
    remote "set -e; ${REMOTE_COMPOSE} if [ ! -f '${ROLLBACK_DIR}/docker-compose.yml' ]; then echo '没有可用回滚点，跳过代码回滚' >&2; exit 0; fi; if docker image inspect '${ROLLBACK_IMAGE}' >/dev/null 2>&1; then docker tag '${ROLLBACK_IMAGE}' '${APP_IMAGE}'; fi; rsync -a --delete --exclude '.env' --exclude 'server-data/' '${ROLLBACK_DIR}/' '${APP_DIR}/'; cd '${APP_DIR}'; compose -p '${COMPOSE_PROJECT}' rm -sf app caddy; compose -p '${COMPOSE_PROJECT}' up -d --no-build app caddy"
  fi
  exit "${status}"
}

trap rollback ERR

echo "创建 staging：${STAGING_DIR}"
remote "set -e; rm -rf '${STAGING_DIR}'; mkdir -p '${STAGING_DIR}'"

echo "上传干净源码"
COPYFILE_DISABLE=1 tar \
  --exclude='./.git' \
  --exclude='./node_modules' \
  --exclude='./dist' \
  --exclude='./src-tauri/target' \
  --exclude='./server-data' \
  --exclude='./test-results' \
  --exclude='./playwright-report' \
  --exclude='./coverage' \
  --exclude='./.DS_Store' \
  --exclude='./._*' \
  --exclude='*.log' \
  -czf - -C "${PROJECT_DIR}" . \
  | remote "tar -xzf - -C '${STAGING_DIR}'"

echo "staging 构建验证"
remote "if docker image inspect '${APP_IMAGE}' >/dev/null 2>&1; then docker tag '${APP_IMAGE}' '${ROLLBACK_IMAGE}'; fi"
BUILD_MEMORY_FLAG=""
if [[ -n "${BUILD_MEMORY}" ]]; then
  BUILD_MEMORY_FLAG="--memory '${BUILD_MEMORY}'"
fi
remote "set -e; ${REMOTE_COMPOSE} if [ -f '${APP_DIR}/.env' ]; then cp '${APP_DIR}/.env' '${STAGING_DIR}/.env'; elif [ ! -f '${STAGING_DIR}/.env' ]; then echo '缺少 .env：首次部署请先在本地创建 .env 或在服务器 ${APP_DIR}/.env 放置配置' >&2; exit 1; fi; cd '${STAGING_DIR}'; NPM_REGISTRY='${NPM_REGISTRY}' NODE_BUILD_MAX_OLD_SPACE_SIZE='${NODE_BUILD_MAX_OLD_SPACE_SIZE}' compose -p '${COMPOSE_PROJECT}' config >/dev/null; NPM_REGISTRY='${NPM_REGISTRY}' NODE_BUILD_MAX_OLD_SPACE_SIZE='${NODE_BUILD_MAX_OLD_SPACE_SIZE}' DOCKER_BUILDKIT='${DOCKER_BUILDKIT}' compose -p '${COMPOSE_PROJECT}' build ${BUILD_MEMORY_FLAG} app"
APP_EXISTS="$(remote "if [ -d '${APP_DIR}' ]; then echo 1; else echo 0; fi")"

if [[ "${SKIP_BACKUP:-0}" != "1" && "${APP_EXISTS}" == "1" ]]; then
  echo "生成发布前完整备份"
  remote "set -a; if [ -f '${APP_DIR}/.env' ]; then . '${APP_DIR}/.env'; fi; set +a; cd '${APP_DIR}' && APP_DIR='${APP_DIR}' DB_NAME=\"\${DB_NAME:-random_token_studio}\" bash scripts/cloud-full-backup.sh"
else
  echo "跳过发布前完整备份"
fi

echo "保存代码回滚点：${ROLLBACK_DIR}"
if [[ "${APP_EXISTS}" == "1" ]]; then
  remote "set -e; rm -rf '${ROLLBACK_DIR}'; mkdir -p '${ROLLBACK_DIR}'; rsync -a --delete --exclude 'server-data/' '${APP_DIR}/' '${ROLLBACK_DIR}/'"
else
  remote "set -e; rm -rf '${ROLLBACK_DIR}'; mkdir -p '${ROLLBACK_DIR}'"
fi

echo "切换正式目录"
remote "set -e; ${REMOTE_COMPOSE} mkdir -p '${APP_DIR}'; rsync -a --delete --exclude '.env' --exclude 'server-data/' '${STAGING_DIR}/' '${APP_DIR}/'; if [ ! -f '${APP_DIR}/.env' ]; then cp '${STAGING_DIR}/.env' '${APP_DIR}/.env'; fi; cd '${APP_DIR}'; compose -p '${COMPOSE_PROJECT}' config >/dev/null"
SWITCHED=1

echo "重启 app 并健康检查"
remote "set -e; ${REMOTE_COMPOSE} cd '${APP_DIR}'; if ! compose -p '${COMPOSE_PROJECT}' up -d --no-build app; then compose -p '${COMPOSE_PROJECT}' rm -sf app; compose -p '${COMPOSE_PROJECT}' up -d --no-build app; fi; for i in \$(seq 1 '${HEALTH_RETRIES}'); do if compose -p '${COMPOSE_PROJECT}' exec -T app node -e 'require(\"http\").get(\"http://127.0.0.1:4174/api/health\", r => { let b=\"\"; r.on(\"data\", c => b += c); r.on(\"end\", () => { try { process.exit(r.statusCode === 200 && JSON.parse(b).ok === true ? 0 : 1) } catch { process.exit(1) } }) }).on(\"error\", () => process.exit(1))'; then echo app-health-ok; exit 0; fi; sleep 2; done; echo app health check failed; exit 1"

echo "校验并重启 Caddy"
remote "set -e; ${REMOTE_COMPOSE} cd '${APP_DIR}'; compose -p '${COMPOSE_PROJECT}' run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile >/dev/null; compose -p '${COMPOSE_PROJECT}' rm -sf caddy; compose -p '${COMPOSE_PROJECT}' up -d --no-build caddy"

echo "最终状态"
remote "set -e; ${REMOTE_COMPOSE} cd '${APP_DIR}'; compose -p '${COMPOSE_PROJECT}' ps"
cleanup_remote_images
echo "部署完成"
