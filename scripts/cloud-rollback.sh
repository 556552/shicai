#!/usr/bin/env bash
set -euo pipefail

# 新版匿名探活隐藏 SHA，回滚校验兼容旧响应或容器环境与构建产物的双重身份。

CLOUD_HOST="${CLOUD_HOST:?请设置 CLOUD_HOST}"
CLOUD_USER="${CLOUD_USER:?请设置 CLOUD_USER}"
CLOUD_SSH_KEY="${CLOUD_SSH_KEY:?请设置 CLOUD_SSH_KEY}"
CLOUD_KNOWN_HOSTS_FILE="${CLOUD_KNOWN_HOSTS_FILE:-${HOME}/.ssh/known_hosts}"
CLOUD_STRICT_HOST_KEY_CHECKING="${CLOUD_STRICT_HOST_KEY_CHECKING:-yes}"
REMOTE_ROOT="${REMOTE_ROOT:-/opt/random-token-studio}"
APP_DIR="${APP_DIR:-${REMOTE_ROOT}/app}"
OPS_LOCK_FILE="${OPS_LOCK_FILE:-}"
REMOTE_OPS_LOCK_SUPPORT="$(cat "$(dirname "$0")/cloud-ops-lock.sh")"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-app}"
HEALTH_RETRIES="${HEALTH_RETRIES:-30}"
HEALTH_REQUEST_TIMEOUT_MS="${HEALTH_REQUEST_TIMEOUT_MS:-8000}"
HEALTH_CHECK_MAX_SECONDS="${HEALTH_CHECK_MAX_SECONDS:-90}"
ROLLBACK_RELEASE="${ROLLBACK_RELEASE:-}"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
UNDO_DIR="${REMOTE_ROOT}/app.prev-manual-${TIMESTAMP}"
REMOTE_COMPOSE='compose() { if docker compose version >/dev/null 2>&1; then docker compose "$@"; elif command -v docker-compose >/dev/null 2>&1; then docker-compose "$@"; else echo "缺少 Docker Compose" >&2; return 1; fi; };'
if [[ "${CLOUD_STRICT_HOST_KEY_CHECKING}" != "yes" && "${CLOUD_STRICT_HOST_KEY_CHECKING}" != "accept-new" ]]; then
  echo "CLOUD_STRICT_HOST_KEY_CHECKING 仅支持 yes 或 accept-new" >&2
  exit 1
fi
if [[ "${CLOUD_STRICT_HOST_KEY_CHECKING}" == "yes" && ! -r "${CLOUD_KNOWN_HOSTS_FILE}" ]]; then
  echo "SSH known_hosts 不可读：${CLOUD_KNOWN_HOSTS_FILE}；请先通过受信渠道核对并写入主机指纹" >&2
  exit 1
fi
SSH_BASE=(ssh -i "${CLOUD_SSH_KEY}" -o IdentitiesOnly=yes -o BatchMode=yes -o "StrictHostKeyChecking=${CLOUD_STRICT_HOST_KEY_CHECKING}" -o "UserKnownHostsFile=${CLOUD_KNOWN_HOSTS_FILE}")

remote() {
  "${SSH_BASE[@]}" "${CLOUD_USER}@${CLOUD_HOST}" "$@"
}

if [[ -n "${ROLLBACK_RELEASE}" && ! "${ROLLBACK_RELEASE}" =~ ^app\.prev-[A-Za-z0-9._-]+$ ]]; then
  echo "ROLLBACK_RELEASE 只能是 app.prev-* 目录名" >&2
  exit 1
fi

if [[ -n "${ROLLBACK_RELEASE}" ]]; then
  TARGET_DIR="${REMOTE_ROOT}/${ROLLBACK_RELEASE}"
else
  TARGET_DIR="$(remote "find '${REMOTE_ROOT}' -maxdepth 1 -type d -name 'app.prev-*' -print0 | xargs -0 -r ls -1dt 2>/dev/null | head -n 1")"
fi

if [[ -z "${TARGET_DIR}" ]]; then
  echo "没有找到可用回滚点" >&2
  exit 1
fi

echo "回滚到：${TARGET_DIR}"
remote "set -e; ${REMOTE_COMPOSE} if [ ! -f '${TARGET_DIR}/docker-compose.yml' ]; then echo '回滚点不完整' >&2; exit 1; fi; cd '${TARGET_DIR}'; set -a; if [ -f .release.env ]; then . ./.release.env; fi; set +a; target_image=\"\${APP_IMAGE:-${COMPOSE_PROJECT}_app}\"; docker image inspect \"\${target_image}\" >/dev/null; compose -p '${COMPOSE_PROJECT}' config >/dev/null"

# EXIT 同时处理显式健康检查退出和命令失败；保留原错误码，恢复只执行一次。
remote "set -e; APP_DIR='${APP_DIR}'; OPS_LOCK_FILE='${OPS_LOCK_FILE}'; ${REMOTE_OPS_LOCK_SUPPORT}
lock_file=\$(ops_lock_file); exec 200>\"\${lock_file}\"; flock -n 200 || { echo '已有部署、回滚或备份占用运维锁' >&2; exit 1; }; acquire_legacy_ops_lock; ${REMOTE_COMPOSE} rm -rf '${UNDO_DIR}'; mkdir -p '${UNDO_DIR}'; rsync -a --delete --exclude '.ops.lock' --exclude '.ops.lock.holding/' --exclude 'server-data/' '${APP_DIR}/' '${UNDO_DIR}/'; restore_current() { echo '回滚失败，恢复回滚前版本' >&2; rsync -a --delete --exclude '.ops.lock' --exclude '.ops.lock.holding/' --exclude '.env' --exclude 'server-data/' '${UNDO_DIR}/' '${APP_DIR}/' || return 1; cd '${APP_DIR}' || return 1; set -a; if [ -f .release.env ]; then . ./.release.env || return 1; fi; set +a; compose -p '${COMPOSE_PROJECT}' up -d --no-build app caddy; }; finish_rollback() { rollback_exit=\$?; trap - EXIT; if [ \"\${rollback_exit}\" -ne 0 ]; then restore_current || echo '恢复回滚前版本失败，请人工检查' >&2; fi; exit \"\${rollback_exit}\"; }; trap finish_rollback EXIT; prepare_catalog_rollback '${APP_DIR}' '${TARGET_DIR}' '${COMPOSE_PROJECT}'; rsync -a --delete --exclude '.ops.lock' --exclude '.ops.lock.holding/' --exclude '.env' --exclude 'server-data/' '${TARGET_DIR}/' '${APP_DIR}/'; cd '${APP_DIR}'; set -a; if [ -f .release.env ]; then . ./.release.env; fi; set +a; compose -p '${COMPOSE_PROJECT}' up -d --no-build app; SECONDS=0; for i in \$(seq 1 '${HEALTH_RETRIES}'); do if [ \"\$SECONDS\" -ge '${HEALTH_CHECK_MAX_SECONDS}' ]; then echo '回滚健康检查超时' >&2; exit 1; fi; if compose -p '${COMPOSE_PROJECT}' exec -T app node -e 'const req=require(\"http\").get(\"http://127.0.0.1:4174/api/health\", r => { let b=\"\"; r.on(\"data\", c => b += c); r.on(\"end\", () => { try { const h=JSON.parse(b); const expected=process.argv[1]; process.exit(r.statusCode === 200 && h.ok === true && (!expected || (h.release?.sha ?? (process.env.APP_RELEASE_SHA === expected && JSON.parse(require(\"fs\").readFileSync(\"dist/build-info.json\", \"utf8\")).revision)) === expected) ? 0 : 1) } catch { process.exit(1) } }) }); req.setTimeout(${HEALTH_REQUEST_TIMEOUT_MS}, () => { req.destroy(); process.exit(1) }); req.on(\"error\", () => process.exit(1))' \"\${APP_RELEASE_SHA:-}\"; then break; fi; if [ \"\${i}\" = '${HEALTH_RETRIES}' ]; then echo '回滚版本健康检查失败' >&2; exit 1; fi; sleep 2; done; compose -p '${COMPOSE_PROJECT}' run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile >/dev/null; compose -p '${COMPOSE_PROJECT}' up -d --no-build caddy; trap - EXIT; printf '%s\trollback\t%s\t%s\n' '${TIMESTAMP}' '${TARGET_DIR}' '${UNDO_DIR}' >> '${REMOTE_ROOT}/release-history.log'; compose -p '${COMPOSE_PROJECT}' ps"

echo "回滚完成；回滚前版本保存在 ${UNDO_DIR}"
