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

SSH_BASE=(ssh -i "${CLOUD_SSH_KEY}" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=no)

# 中文注释：是什么：远程 SSH 执行封装函数；为什么：部署脚本需要频繁在目标服务器执行命令，统一入口可复用连接参数；用处：用固定密钥、用户和主机执行传入的远程命令；目的：减少重复 SSH 参数并降低部署命令写错风险。
remote() {
  "${SSH_BASE[@]}" "${CLOUD_USER}@${CLOUD_HOST}" "$@"
}

# 中文注释：是什么：远程 Docker 镜像清理函数；为什么：持续部署会产生构建残留和历史回滚镜像，需要按配置保留有限数量；用处：清理 dangling 镜像并删除超出保留数量的 rollback 镜像；目的：控制服务器磁盘占用且保留必要回滚能力。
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

# 中文注释：是什么：部署失败回滚函数；为什么：正式目录切换或服务重启后失败会让线上处于不完整状态；用处：在 ERR trap 中恢复上一个代码目录和回滚镜像；目的：保证失败部署尽量自动恢复到可运行版本。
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
remote "set -e; ${REMOTE_COMPOSE} if [ -f '${APP_DIR}/.env' ]; then cp '${APP_DIR}/.env' '${STAGING_DIR}/.env'; elif [ ! -f '${STAGING_DIR}/.env' ]; then echo '缺少 .env：首次部署请先在本地创建 .env 或在服务器 ${APP_DIR}/.env 放置配置' >&2; exit 1; fi; cd '${STAGING_DIR}'; NPM_REGISTRY='${NPM_REGISTRY}' compose -p '${COMPOSE_PROJECT}' config >/dev/null; NPM_REGISTRY='${NPM_REGISTRY}' DOCKER_BUILDKIT='${DOCKER_BUILDKIT}' compose -p '${COMPOSE_PROJECT}' build app"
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
