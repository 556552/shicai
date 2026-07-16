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
DEPLOY_REF="${DEPLOY_REF:-HEAD}"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
GIT_SHA="$(git -C "${PROJECT_DIR}" rev-parse --verify "${DEPLOY_REF}^{commit}")"
SHORT_SHA="$(git -C "${PROJECT_DIR}" rev-parse --short=12 "${GIT_SHA}")"
RELEASE_ID="${TIMESTAMP}-${SHORT_SHA}"
STAGING_DIR="${REMOTE_ROOT}/deploy-${RELEASE_ID}"
ROLLBACK_DIR="${REMOTE_ROOT}/app.prev-${RELEASE_ID}"
APP_REPOSITORY="${COMPOSE_PROJECT}_app"
# 同一提交只对应同一个只读镜像标签，时间戳仅用于部署记录和回滚目录。
APP_IMAGE="${APP_REPOSITORY}:sha-${GIT_SHA}"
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

if ! git -C "${PROJECT_DIR}" diff --quiet || ! git -C "${PROJECT_DIR}" diff --cached --quiet || [[ -n "$(git -C "${PROJECT_DIR}" ls-files --others --exclude-standard)" ]]; then
  echo "工作区存在未提交修改；发布已停止，避免线上代码与提交记录不一致" >&2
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
    remote "set -e; ${REMOTE_COMPOSE} if [ ! -f '${ROLLBACK_DIR}/docker-compose.yml' ]; then echo '没有可用回滚点，跳过代码回滚' >&2; exit 0; fi; rsync -a --delete --exclude '.env' --exclude 'server-data/' '${ROLLBACK_DIR}/' '${APP_DIR}/'; cd '${APP_DIR}'; set -a; if [ -f .release.env ]; then . ./.release.env; fi; set +a; compose -p '${COMPOSE_PROJECT}' rm -sf app caddy; compose -p '${COMPOSE_PROJECT}' up -d --no-build app caddy"
  fi
  exit "${status}"
}

trap rollback ERR

echo "创建 staging：${STAGING_DIR}"
remote "set -e; rm -rf '${STAGING_DIR}'; mkdir -p '${STAGING_DIR}'"

echo "上传提交快照：${GIT_SHA}"
COPYFILE_DISABLE=1 git -C "${PROJECT_DIR}" archive --format=tar "${GIT_SHA}" \
  | gzip -c \
  | remote "tar -xzf - -C '${STAGING_DIR}'"
remote "set -e; printf '%s\n' 'APP_IMAGE=${APP_IMAGE}' 'APP_RELEASE_SHA=${GIT_SHA}' 'APP_RELEASE_ID=${RELEASE_ID}' > '${STAGING_DIR}/.release.env'"

echo "staging 构建验证"
BUILD_MEMORY_FLAG=""
if [[ -n "${BUILD_MEMORY}" ]]; then
  BUILD_MEMORY_FLAG="--memory '${BUILD_MEMORY}'"
fi
# compose 是 shell 函数，显式导出变量才能让 Compose 将构建参数传给 Docker。
remote "set -e; ${REMOTE_COMPOSE} if [ -f '${APP_DIR}/.env' ]; then cp '${APP_DIR}/.env' '${STAGING_DIR}/.env'; elif [ ! -f '${STAGING_DIR}/.env' ]; then echo '缺少 .env：首次部署请先在本地创建 .env 或在服务器 ${APP_DIR}/.env 放置配置' >&2; exit 1; fi; cd '${STAGING_DIR}'; set -a; . ./.release.env; set +a; export NPM_REGISTRY='${NPM_REGISTRY}'; export NODE_BUILD_MAX_OLD_SPACE_SIZE='${NODE_BUILD_MAX_OLD_SPACE_SIZE}'; export DOCKER_BUILDKIT='${DOCKER_BUILDKIT}'; compose -p '${COMPOSE_PROJECT}' config >/dev/null; if docker image inspect '${APP_IMAGE}' >/dev/null 2>&1; then revision=\$(docker image inspect --format '{{ index .Config.Labels \"org.opencontainers.image.revision\" }}' '${APP_IMAGE}'); test \"\${revision}\" = '${GIT_SHA}' || { echo '同名 SHA 镜像身份不一致，拒绝覆盖' >&2; exit 1; }; echo '复用不可变 SHA 镜像：${APP_IMAGE}'; else compose -p '${COMPOSE_PROJECT}' build ${BUILD_MEMORY_FLAG} app; fi"
APP_EXISTS="$(remote "if [ -d '${APP_DIR}' ]; then echo 1; else echo 0; fi")"

if [[ "${SKIP_BACKUP:-0}" != "1" && "${APP_EXISTS}" == "1" ]]; then
  echo "生成发布前完整备份"
  remote "set -a; if [ -f '${APP_DIR}/.env' ]; then . '${APP_DIR}/.env'; fi; set +a; cd '${APP_DIR}' && APP_DIR='${APP_DIR}' DB_NAME=\"\${DB_NAME:-random_token_studio}\" bash scripts/cloud-full-backup.sh"
else
  echo "跳过发布前完整备份"
fi

echo "保存代码回滚点：${ROLLBACK_DIR}"
if [[ "${APP_EXISTS}" == "1" ]]; then
  remote "set -e; ${REMOTE_COMPOSE} rm -rf '${ROLLBACK_DIR}'; mkdir -p '${ROLLBACK_DIR}'; rsync -a --delete --exclude 'server-data/' '${APP_DIR}/' '${ROLLBACK_DIR}/'; if [ ! -f '${ROLLBACK_DIR}/.release.env' ]; then cd '${APP_DIR}'; current_container=\$(compose -p '${COMPOSE_PROJECT}' ps -q app); current_image=\$(docker inspect --format '{{.Config.Image}}' \"\${current_container}\" 2>/dev/null || true); if [ -n \"\${current_image}\" ]; then printf 'APP_IMAGE=%s\nAPP_RELEASE_SHA=\nAPP_RELEASE_ID=legacy\n' \"\${current_image}\" > '${ROLLBACK_DIR}/.release.env'; fi; fi"
else
  remote "set -e; rm -rf '${ROLLBACK_DIR}'; mkdir -p '${ROLLBACK_DIR}'"
fi

echo "切换正式目录"
remote "set -e; ${REMOTE_COMPOSE} mkdir -p '${APP_DIR}'; rsync -a --delete --exclude '.env' --exclude 'server-data/' '${STAGING_DIR}/' '${APP_DIR}/'; if [ ! -f '${APP_DIR}/.env' ]; then cp '${STAGING_DIR}/.env' '${APP_DIR}/.env'; fi; cd '${APP_DIR}'; set -a; . ./.release.env; set +a; compose -p '${COMPOSE_PROJECT}' config >/dev/null"
SWITCHED=1

echo "重启 app 并健康检查"
remote "set -e; ${REMOTE_COMPOSE} cd '${APP_DIR}'; set -a; . ./.release.env; set +a; if ! compose -p '${COMPOSE_PROJECT}' up -d --no-build app; then compose -p '${COMPOSE_PROJECT}' rm -sf app; compose -p '${COMPOSE_PROJECT}' up -d --no-build app; fi; for i in \$(seq 1 '${HEALTH_RETRIES}'); do if compose -p '${COMPOSE_PROJECT}' exec -T app node -e 'require(\"http\").get(\"http://127.0.0.1:4174/api/health\", r => { let b=\"\"; r.on(\"data\", c => b += c); r.on(\"end\", () => { try { const h=JSON.parse(b); process.exit(r.statusCode === 200 && h.ok === true && h.release?.sha === \"${GIT_SHA}\" ? 0 : 1) } catch { process.exit(1) } }) }).on(\"error\", () => process.exit(1))'; then echo app-health-ok; exit 0; fi; sleep 2; done; echo app health check failed; exit 1"

echo "校验并重启 Caddy"
remote "set -e; ${REMOTE_COMPOSE} cd '${APP_DIR}'; set -a; . ./.release.env; set +a; compose -p '${COMPOSE_PROJECT}' run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile >/dev/null; compose -p '${COMPOSE_PROJECT}' rm -sf caddy; compose -p '${COMPOSE_PROJECT}' up -d --no-build caddy"

echo "最终状态"
remote "set -e; ${REMOTE_COMPOSE} cd '${APP_DIR}'; set -a; . ./.release.env; set +a; compose -p '${COMPOSE_PROJECT}' ps; printf '%s\t%s\t%s\t%s\n' '${RELEASE_ID}' '${GIT_SHA}' '${APP_IMAGE}' '${ROLLBACK_DIR}' >> '${REMOTE_ROOT}/release-history.log'"
cleanup_remote_images
echo "部署完成：${RELEASE_ID}"
