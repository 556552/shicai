#!/usr/bin/env bash
set -Eeuo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CLOUD_HOST="${CLOUD_HOST:?请设置 CLOUD_HOST}"
CLOUD_USER="${CLOUD_USER:?请设置 CLOUD_USER}"
CLOUD_SSH_KEY="${CLOUD_SSH_KEY:?请设置 CLOUD_SSH_KEY}"
REMOTE_ROOT="${REMOTE_ROOT:-/opt/random-token-studio}"
APP_DIR="${APP_DIR:-${REMOTE_ROOT}/app}"
OPS_LOCK_FILE="${OPS_LOCK_FILE:-}"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-app}"
HEALTH_RETRIES="${HEALTH_RETRIES:-30}"
HEALTH_REQUEST_TIMEOUT_MS="${HEALTH_REQUEST_TIMEOUT_MS:-8000}"
HEALTH_CHECK_MAX_SECONDS="${HEALTH_CHECK_MAX_SECONDS:-90}"
CLEANUP_DOCKER_IMAGES="${CLEANUP_DOCKER_IMAGES:-1}"
ROLLBACK_IMAGE_KEEP="${ROLLBACK_IMAGE_KEEP:-2}"
DEPLOY_STAGING_RETENTION_MINUTES="${DEPLOY_STAGING_RETENTION_MINUTES:-1440}"
BACKUP_BEFORE_DEPLOY="${BACKUP_BEFORE_DEPLOY:-0}"
AUTO_ROLLBACK="${AUTO_ROLLBACK:-1}"
RELEASE_CHANNEL="${RELEASE_CHANNEL:-stable}"
ADMIN_UPGRADE_NOT_BEFORE="${ADMIN_UPGRADE_NOT_BEFORE:-}"
DEPLOY_BUILD_MODE="${DEPLOY_BUILD_MODE:-local}"
LOCAL_IMAGE_PLATFORM="${LOCAL_IMAGE_PLATFORM:-linux/amd64}"
REMOTE_DOCKER_BUILD="${REMOTE_DOCKER_BUILD:-0}"
DOCKER_BUILDKIT="${DOCKER_BUILDKIT:-0}"
NPM_REGISTRY="${NPM_REGISTRY:-}"
BUILD_MEMORY="${BUILD_MEMORY:-}"
NODE_BUILD_MAX_OLD_SPACE_SIZE="${NODE_BUILD_MAX_OLD_SPACE_SIZE:-}"
HOST_GUARD_APPLY_LIMITS="${HOST_GUARD_APPLY_LIMITS:-1}"
DEPLOY_REF="${DEPLOY_REF:-HEAD}"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
GIT_SHA="$(git -C "${PROJECT_DIR}" rev-parse --verify "${DEPLOY_REF}^{commit}")"
SHORT_SHA="$(git -C "${PROJECT_DIR}" rev-parse --short=12 "${GIT_SHA}")"
RELEASE_ID="${TIMESTAMP}-${SHORT_SHA}"
STAGING_DIR="${REMOTE_ROOT}/deploy-${RELEASE_ID}"
ROLLBACK_DIR="${REMOTE_ROOT}/app.prev-${RELEASE_ID}"
APP_REPOSITORY="${COMPOSE_PROJECT}_app"
# 源码与可选助手发布输入共同确定只读镜像，时间戳仅用于部署记录和回滚目录。
APP_IMAGE="${APP_REPOSITORY}:sha-${GIT_SHA}"
SWITCHED=0
LOCAL_CONTEXT_DIR=""
LOCAL_HELPER_DIR=""
CLIPBOARD_HELPER_ARTIFACT_SHA=""
REMOTE_COMPOSE='compose() { if docker compose version >/dev/null 2>&1; then docker compose "$@"; elif command -v docker-compose >/dev/null 2>&1; then docker-compose "$@"; else echo "缺少 Docker Compose" >&2; return 1; fi; };'

LOCAL_OVERRIDE_BUILD_ARG_KEYS=(
  NODE_IMAGE
  LIBRARY_FILE_INSTALL_OFFICE
  NPM_REGISTRY
  NODE_BUILD_MAX_OLD_SPACE_SIZE
  VITE_OFFLINE_EDIT_QUEUE_LIMIT
  VITE_OFFLINE_SNAPSHOT_LIMIT
  VITE_MATERIAL_VIRTUAL_THRESHOLD
  VITE_RESULT_MEDIA_LOAD_CONCURRENCY
  VITE_PERFORMANCE_REPORT_URL
  VITE_PERFORMANCE_SAMPLE_RATE
  VITE_CHANGE_EVENTS_ENABLED
  VITE_CHANGE_EVENTS_FALLBACK_POLL_MS
  VITE_BACKGROUND_REMOTE_IMAGE_MAX_BYTES
  VITE_BACKGROUND_REMOTE_IMAGE_TIMEOUT_MS
  VITE_FEEDBACK_ARCHIVE_MAX_DEPTH
  VITE_FEEDBACK_ARCHIVE_MAX_NODES
  VITE_IMPORT_ASSET_STAGE_CONCURRENCY
  VITE_MAX_JSON_BODY_BYTES
  VITE_MAX_ZIP_RESTORE_BYTES
  VITE_DOCUMENT_READER_MAX_ARCHIVE_BYTES
  VITE_DOCUMENT_READER_MAX_ARCHIVE_ENTRIES
  VITE_DOCUMENT_READER_MAX_EXPANDED_BYTES
  VITE_DOCUMENT_READER_MAX_OUTPUT_CHARS
  VITE_DOCUMENT_READER_MAX_STRUCTURED_ROWS
  VITE_DOCUMENT_READER_MAX_TEXT_BYTES
  VITE_XLSX_MAX_ARCHIVE_BYTES
  VITE_XLSX_MAX_CELLS
  VITE_XLSX_MAX_ENTRIES
  VITE_XLSX_MAX_EXPANDED_XML_BYTES
  VITE_XLSX_MAX_ROWS
  VITE_PDF_PAGE_CACHE_BYTES
  VITE_PDF_OUTPUT_MEMORY_BYTES
  VITE_XLSX_MAX_TEXT_CHARS
  VITE_EPUB_MAX_CHAPTERS
  VITE_EPUB_MAX_ARCHIVE_BYTES
  VITE_EPUB_MAX_EXPANDED_BYTES
  VITE_EPUB_MAX_TEXT_CHARS
  VITE_TIMER_READ_TIMEOUT_MS
  VITE_TIMER_ACTION_TIMEOUT_MS
  VITE_CLIPBOARD_READ_TIMEOUT_MS
  VITE_ICP_RECORD_NUMBER
  VITE_ICP_RECORD_URL
  VITE_POLICE_RECORD_NUMBER
  VITE_POLICE_RECORD_CODE
  VITE_POLICE_RECORD_URL
  VITE_POLICE_RECORD_ICON_URL
)

if [[ "${CLEANUP_DOCKER_IMAGES}" == "1" && ! "${ROLLBACK_IMAGE_KEEP}" =~ ^[0-9]+$ ]]; then
  echo "ROLLBACK_IMAGE_KEEP 必须是非负整数" >&2
  exit 1
fi

if [[ "${CLEANUP_DOCKER_IMAGES}" == "1" && ! "${DEPLOY_STAGING_RETENTION_MINUTES}" =~ ^[0-9]+$ ]]; then
  echo "DEPLOY_STAGING_RETENTION_MINUTES 必须是非负整数" >&2
  exit 1
fi

if [[ "${BACKUP_BEFORE_DEPLOY}" != "0" && "${BACKUP_BEFORE_DEPLOY}" != "1" ]]; then
  echo "BACKUP_BEFORE_DEPLOY 只能是 0 或 1" >&2
  exit 1
fi

if [[ "${AUTO_ROLLBACK}" != "0" && "${AUTO_ROLLBACK}" != "1" ]]; then
  echo "AUTO_ROLLBACK 只能是 0 或 1" >&2
  exit 1
fi

if [[ "${RELEASE_CHANNEL}" != "stable" && "${RELEASE_CHANNEL}" != "beta" ]]; then
  echo "RELEASE_CHANNEL 只能是 stable 或 beta" >&2
  exit 1
fi

if [[ -n "${ADMIN_UPGRADE_NOT_BEFORE}" ]]; then
  if node -e 'const value=Date.parse(process.argv[1]); if (!Number.isFinite(value)) process.exit(1); if (Date.now() < value) process.exit(2)' "${ADMIN_UPGRADE_NOT_BEFORE}"; then
    :
  else
    status=$?
    if [[ "${status}" == "2" ]]; then
      echo "管理员延迟升级窗口尚未结束：${ADMIN_UPGRADE_NOT_BEFORE}" >&2
    else
      echo "ADMIN_UPGRADE_NOT_BEFORE 必须是有效 ISO 时间" >&2
    fi
    exit 1
  fi
fi

if [[ "${DEPLOY_BUILD_MODE}" != "local" && "${DEPLOY_BUILD_MODE}" != "remote" ]]; then
  echo "DEPLOY_BUILD_MODE 只能是 local 或 remote；默认 local 会在本机构建镜像后上传" >&2
  exit 1
fi

if [[ "${DEPLOY_BUILD_MODE}" == "remote" && "${REMOTE_DOCKER_BUILD}" != "1" ]]; then
  echo "远端 Docker 构建默认禁用；如确需让服务器构建，必须同时设置 DEPLOY_BUILD_MODE=remote REMOTE_DOCKER_BUILD=1" >&2
  exit 1
fi

if [[ "${DEPLOY_BUILD_MODE}" == "local" ]]; then
  if ! command -v docker >/dev/null 2>&1; then
    echo "本地部署模式需要本机可用的 Docker；请先启动 Docker Desktop" >&2
    exit 1
  fi
  if [[ -n "${BUILD_MEMORY}" ]]; then
    echo "提示：BUILD_MEMORY 只作用于显式远端构建；当前本机构建模式会忽略该变量"
  fi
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

if [[ "${HOST_GUARD_APPLY_LIMITS}" != "0" && "${HOST_GUARD_APPLY_LIMITS}" != "1" ]]; then
  echo "HOST_GUARD_APPLY_LIMITS 只能是 0 或 1" >&2
  exit 1
fi

if ! git -C "${PROJECT_DIR}" diff --quiet || ! git -C "${PROJECT_DIR}" diff --cached --quiet || [[ -n "$(git -C "${PROJECT_DIR}" ls-files --others --exclude-standard)" ]]; then
  echo "工作区存在未提交修改；发布已停止，避免线上代码与提交记录不一致" >&2
  exit 1
fi

# 中文注释：生产发布必须在目标提交上执行仓库版本化的完整构建门禁，禁止环境变量替换或跳过。
if [[ "$(git -C "${PROJECT_DIR}" rev-parse HEAD)" != "${GIT_SHA}" ]]; then
  echo "部署前编译验证要求 HEAD 等于目标提交 ${GIT_SHA}" >&2
  exit 1
fi
echo "开始部署前编译验证，避免镜像构建阶段才发现门禁失败"
bash "${PROJECT_DIR}/scripts/check-deploy-source.sh" "${PROJECT_DIR}" "${GIT_SHA}"
bash "${PROJECT_DIR}/scripts/cloud-deploy-preflight.sh"

CLOUD_KNOWN_HOSTS_FILE="${CLOUD_KNOWN_HOSTS_FILE:-${HOME}/.ssh/known_hosts}"
CLOUD_STRICT_HOST_KEY_CHECKING="${CLOUD_STRICT_HOST_KEY_CHECKING:-yes}"
if [[ "${CLOUD_STRICT_HOST_KEY_CHECKING}" != "yes" && "${CLOUD_STRICT_HOST_KEY_CHECKING}" != "accept-new" ]]; then
  echo "CLOUD_STRICT_HOST_KEY_CHECKING 仅支持 yes 或 accept-new" >&2
  exit 1
fi
if [[ "${CLOUD_STRICT_HOST_KEY_CHECKING}" == "yes" && ! -r "${CLOUD_KNOWN_HOSTS_FILE}" ]]; then
  echo "SSH known_hosts 不可读：${CLOUD_KNOWN_HOSTS_FILE}；请先通过受信渠道核对并写入主机指纹" >&2
  exit 1
fi
# 中文注释：镜像上传会跑十几分钟，中间盒容易因空闲掐 SSH。保活只维持会话，不放宽主机校验。
SSH_BASE=(ssh -i "${CLOUD_SSH_KEY}" -o IdentitiesOnly=yes -o BatchMode=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=40 -o TCPKeepAlive=yes -o "StrictHostKeyChecking=${CLOUD_STRICT_HOST_KEY_CHECKING}" -o "UserKnownHostsFile=${CLOUD_KNOWN_HOSTS_FILE}")

remote() {
  "${SSH_BASE[@]}" "${CLOUD_USER}@${CLOUD_HOST}" "$@"
}

REMOTE_OPS_LOCK_PID=""
REMOTE_OPS_LOCK_LOG=""
REMOTE_OPS_LOCK_SUPPORT="$(cat "${PROJECT_DIR}/scripts/cloud-ops-lock.sh")"

acquire_remote_ops_lock() {
  REMOTE_OPS_LOCK_LOG="$(mktemp)"
  "${SSH_BASE[@]}" "${CLOUD_USER}@${CLOUD_HOST}" \
    "set -e; APP_DIR='${APP_DIR}'; OPS_LOCK_FILE='${OPS_LOCK_FILE}'; ${REMOTE_OPS_LOCK_SUPPORT}
lock_file=\$(ops_lock_file); exec 200>\"\${lock_file}\"; flock -n 200 || { echo '已有部署、回滚或备份占用运维锁' >&2; exit 75; }; acquire_legacy_ops_lock; echo LOCKED; hold_ops_lock_for_parent" \
    >"${REMOTE_OPS_LOCK_LOG}" 2>&1 &
  REMOTE_OPS_LOCK_PID=$!
  local i
  for i in $(seq 1 80); do
    if grep -q '^LOCKED$' "${REMOTE_OPS_LOCK_LOG}" 2>/dev/null; then
      return 0
    fi
    if ! kill -0 "${REMOTE_OPS_LOCK_PID}" 2>/dev/null; then
      wait "${REMOTE_OPS_LOCK_PID}" || true
      cat "${REMOTE_OPS_LOCK_LOG}" >&2 || true
      echo "无法获取 ${APP_DIR} 的运维锁" >&2
      exit 1
    fi
    sleep 0.1
  done
  echo "获取运维锁超时" >&2
  exit 1
}

release_remote_ops_lock() {
  if [[ -n "${REMOTE_OPS_LOCK_PID:-}" ]]; then
    kill "${REMOTE_OPS_LOCK_PID}" 2>/dev/null || true
    wait "${REMOTE_OPS_LOCK_PID}" 2>/dev/null || true
    REMOTE_OPS_LOCK_PID=""
  fi
  rm -f "${REMOTE_OPS_LOCK_LOG:-}"
}

cleanup_local() {
  if [[ -n "${LOCAL_HELPER_DIR}" && -d "${LOCAL_HELPER_DIR}" ]]; then rm -rf "${LOCAL_HELPER_DIR}"; fi
  release_remote_ops_lock
  if [[ -n "${LOCAL_CONTEXT_DIR}" && -d "${LOCAL_CONTEXT_DIR}" && "${KEEP_LOCAL_BUILD_CONTEXT:-0}" != "1" ]]; then
    rm -rf "${LOCAL_CONTEXT_DIR}"
  fi
}

cleanup_remote_images() {
  if [[ "${CLEANUP_DOCKER_IMAGES}" != "1" ]]; then
    echo "跳过 Docker 镜像清理"
    return
  fi

  echo "清理旧发布目录和 Docker 镜像"
  if ! remote "REMOTE_ROOT='${REMOTE_ROOT}' APP_DIR='${APP_DIR}' STAGING_DIR='${STAGING_DIR}' APP_REPOSITORY='${APP_REPOSITORY}' RELEASE_KEEP='${ROLLBACK_IMAGE_KEEP}' STAGING_RETENTION_MINUTES='${DEPLOY_STAGING_RETENTION_MINUTES}' bash -s" <<'REMOTE'
set -euo pipefail

protected_images=()
remember_image() {
  local image="${1:-}"
  [[ -n "${image}" ]] || return
  protected_images+=("${image}")
}

remember_release_image() {
  local release_env="$1"
  [[ -f "${release_env}" ]] || return
  remember_image "$(sed -n 's/^APP_IMAGE=//p' "${release_env}" | head -n 1)"
}

remember_release_image "${APP_DIR}/.release.env"
mapfile -t rollback_dirs < <(
  find "${REMOTE_ROOT}" -mindepth 1 -maxdepth 1 -type d -name 'app.prev-*' -printf '%T@ %p\n' \
    | sort -nr \
    | cut -d' ' -f2-
)
for index in "${!rollback_dirs[@]}"; do
  directory="${rollback_dirs[$index]}"
  if (( index < RELEASE_KEEP )); then
    remember_release_image "${directory}/.release.env"
  else
    rm -rf -- "${directory}"
  fi
done

# 本次 staging 已完整复制到 APP_DIR；其他近期目录可能属于并发发布，只清理明确过期的残留。
rm -rf -- "${STAGING_DIR}"
find "${REMOTE_ROOT}" -mindepth 1 -maxdepth 1 -type d -name 'deploy-*' \
  -mmin "+${STAGING_RETENTION_MINUTES}" -exec rm -rf -- {} +
while IFS= read -r image; do
  remember_image "${image}"
done < <(docker ps --format '{{.Image}}')

while IFS= read -r image; do
  [[ -n "${image}" ]] || continue
  keep=0
  for protected in "${protected_images[@]}"; do
    if [[ "${image}" == "${protected}" ]]; then
      keep=1
      break
    fi
  done
  if [[ "${keep}" == "0" ]]; then
    docker rmi "${image}" >/dev/null 2>&1 || true
  fi
done < <(
  docker images "${APP_REPOSITORY}" --format '{{.Repository}}:{{.Tag}}' \
    | grep -E "^${APP_REPOSITORY}:(sha-|rollback-)" \
    || true
)

docker ps -aq --filter status=exited --filter label=org.opencontainers.image.source=random-token-studio | xargs -r docker rm
docker image prune -f
docker builder prune -f
REMOTE
  then
    echo "旧发布目录或 Docker 镜像清理失败，已跳过" >&2
  fi
}

rollback() {
  status=$?
  # 清理失败也必须继续恢复线上，并保留原始发布失败状态，避免 ERR 递归中断回滚。
  trap - ERR
  set +e
  cleanup_local
  if [[ "${SWITCHED}" == "1" ]]; then
    if [[ "${AUTO_ROLLBACK}" != "1" ]]; then
      echo "部署失败；AUTO_ROLLBACK=0，已保留回滚点供人工处理：${ROLLBACK_DIR}" >&2
      exit "${status}"
    fi
    echo "部署失败，开始回滚：${ROLLBACK_DIR}" >&2
    set +e
    remote "set -e; ${REMOTE_COMPOSE} if [ ! -f '${ROLLBACK_DIR}/docker-compose.yml' ]; then echo '没有可用回滚点，跳过代码回滚' >&2; exit 0; fi; ${REMOTE_OPS_LOCK_SUPPORT:-}
prepare_catalog_rollback '${APP_DIR}' '${ROLLBACK_DIR}' '${COMPOSE_PROJECT}'; rsync -a --delete --exclude '.ops.lock' --exclude '.ops.lock.holding/' --exclude '.env' --exclude 'server-data/' '${ROLLBACK_DIR}/' '${APP_DIR}/'; cd '${APP_DIR}'; if [ ! -f docker-compose.memory.yml ] && [ -f .env ]; then tmp=\$(mktemp); grep -v '^COMPOSE_FILE=' .env > \"\${tmp}\" || true; printf 'COMPOSE_FILE=docker-compose.yml\\n' >> \"\${tmp}\"; cat \"\${tmp}\" > .env; rm -f \"\${tmp}\"; fi; set -a; if [ -f .release.env ]; then . ./.release.env; fi; if [ -f .env ]; then . ./.env; fi; set +a; compose -p '${COMPOSE_PROJECT}' rm -sf app caddy; compose -p '${COMPOSE_PROJECT}' up -d --no-build app caddy"
  fi
  exit "${status}"
}

trap rollback ERR

decode_base64_value() {
  local encoded="$1"
  if printf '%s' "${encoded}" | base64 -d >/tmp/cloud-deploy-base64.$$ 2>/dev/null; then
    cat /tmp/cloud-deploy-base64.$$
    rm -f /tmp/cloud-deploy-base64.$$
    return
  fi
  rm -f /tmp/cloud-deploy-base64.$$
  printf '%s' "${encoded}" | base64 -D
}

remote_build_args() {
  "${SSH_BASE[@]}" "${CLOUD_USER}@${CLOUD_HOST}" "STAGING_DIR='${STAGING_DIR}' bash -s" <<'REMOTE'
set -euo pipefail
set -a
. "${STAGING_DIR}/.env"
set +a
: "${VITE_OFFLINE_EDIT_QUEUE_LIMIT:=200}"
: "${VITE_OFFLINE_SNAPSHOT_LIMIT:=120}"
: "${VITE_MATERIAL_VIRTUAL_THRESHOLD:=24}"
: "${VITE_RESULT_MEDIA_LOAD_CONCURRENCY:=3}"
: "${VITE_PERFORMANCE_REPORT_URL:=./api/performance_metrics}"
: "${VITE_PERFORMANCE_SAMPLE_RATE:=0.1}"
: "${VITE_CHANGE_EVENTS_ENABLED:=1}"
: "${VITE_CHANGE_EVENTS_FALLBACK_POLL_MS:=300000}"
: "${VITE_BACKGROUND_REMOTE_IMAGE_MAX_BYTES:=16777216}"
: "${VITE_BACKGROUND_REMOTE_IMAGE_TIMEOUT_MS:=15000}"
: "${VITE_FEEDBACK_ARCHIVE_MAX_DEPTH:=64}"
: "${VITE_FEEDBACK_ARCHIVE_MAX_NODES:=2000000}"
: "${VITE_IMPORT_ASSET_STAGE_CONCURRENCY:=3}"
: "${MAX_JSON_BODY_BYTES:=25165824}"
: "${MAX_BACKUP_ASSET_BYTES:=134217728}"
: "${LIBRARY_FILE_BACKUP_MAX_BYTES:=1073741824}"
: "${MAX_ZIP_RESTORE_BYTES:=$((MAX_BACKUP_ASSET_BYTES + LIBRARY_FILE_BACKUP_MAX_BYTES + MAX_JSON_BODY_BYTES))}"
: "${VITE_MAX_JSON_BODY_BYTES:=${MAX_JSON_BODY_BYTES}}"
: "${VITE_MAX_ZIP_RESTORE_BYTES:=${MAX_ZIP_RESTORE_BYTES}}"
: "${VITE_DOCUMENT_READER_MAX_ARCHIVE_BYTES:=33554432}"
: "${VITE_DOCUMENT_READER_MAX_ARCHIVE_ENTRIES:=10000}"
: "${VITE_DOCUMENT_READER_MAX_EXPANDED_BYTES:=67108864}"
: "${VITE_DOCUMENT_READER_MAX_OUTPUT_CHARS:=8388608}"
: "${VITE_DOCUMENT_READER_MAX_STRUCTURED_ROWS:=100000}"
: "${VITE_DOCUMENT_READER_MAX_TEXT_BYTES:=16777216}"
: "${VITE_XLSX_MAX_ARCHIVE_BYTES:=33554432}"
: "${VITE_XLSX_MAX_CELLS:=1000000}"
: "${VITE_XLSX_MAX_ENTRIES:=10000}"
: "${VITE_XLSX_MAX_EXPANDED_XML_BYTES:=16777216}"
: "${VITE_XLSX_MAX_ROWS:=50000}"
: "${VITE_PDF_PAGE_CACHE_BYTES:=16777216}"
: "${VITE_PDF_OUTPUT_MEMORY_BYTES:=33554432}"
: "${VITE_XLSX_MAX_TEXT_CHARS:=8388608}"
: "${VITE_EPUB_MAX_CHAPTERS:=2000}"
: "${VITE_EPUB_MAX_ARCHIVE_BYTES:=33554432}"
: "${VITE_EPUB_MAX_EXPANDED_BYTES:=16777216}"
: "${VITE_EPUB_MAX_TEXT_CHARS:=8388608}"
keys=(
  NODE_IMAGE
  LIBRARY_FILE_INSTALL_OFFICE
  NPM_REGISTRY
  VITE_OFFLINE_EDIT_QUEUE_LIMIT
  VITE_OFFLINE_SNAPSHOT_LIMIT
  VITE_MATERIAL_VIRTUAL_THRESHOLD
  VITE_RESULT_MEDIA_LOAD_CONCURRENCY
  VITE_PERFORMANCE_REPORT_URL
  VITE_PERFORMANCE_SAMPLE_RATE
  VITE_CHANGE_EVENTS_ENABLED
  VITE_CHANGE_EVENTS_FALLBACK_POLL_MS
  VITE_BACKGROUND_REMOTE_IMAGE_MAX_BYTES
  VITE_BACKGROUND_REMOTE_IMAGE_TIMEOUT_MS
  VITE_FEEDBACK_ARCHIVE_MAX_DEPTH
  VITE_FEEDBACK_ARCHIVE_MAX_NODES
  VITE_IMPORT_ASSET_STAGE_CONCURRENCY
  VITE_MAX_JSON_BODY_BYTES
  VITE_MAX_ZIP_RESTORE_BYTES
  VITE_DOCUMENT_READER_MAX_ARCHIVE_BYTES
  VITE_DOCUMENT_READER_MAX_ARCHIVE_ENTRIES
  VITE_DOCUMENT_READER_MAX_EXPANDED_BYTES
  VITE_DOCUMENT_READER_MAX_OUTPUT_CHARS
  VITE_DOCUMENT_READER_MAX_STRUCTURED_ROWS
  VITE_DOCUMENT_READER_MAX_TEXT_BYTES
  VITE_XLSX_MAX_ARCHIVE_BYTES
  VITE_XLSX_MAX_CELLS
  VITE_XLSX_MAX_ENTRIES
  VITE_XLSX_MAX_EXPANDED_XML_BYTES
  VITE_XLSX_MAX_ROWS
  VITE_PDF_PAGE_CACHE_BYTES
  VITE_PDF_OUTPUT_MEMORY_BYTES
  VITE_XLSX_MAX_TEXT_CHARS
  VITE_EPUB_MAX_CHAPTERS
  VITE_EPUB_MAX_ARCHIVE_BYTES
  VITE_EPUB_MAX_EXPANDED_BYTES
  VITE_EPUB_MAX_TEXT_CHARS
  VITE_TIMER_READ_TIMEOUT_MS
  VITE_TIMER_ACTION_TIMEOUT_MS
  VITE_CLIPBOARD_READ_TIMEOUT_MS
  VITE_ICP_RECORD_NUMBER
  VITE_ICP_RECORD_URL
  VITE_POLICE_RECORD_NUMBER
  VITE_POLICE_RECORD_CODE
  VITE_POLICE_RECORD_URL
  VITE_POLICE_RECORD_ICON_URL
)
for key in "${keys[@]}"; do
  value="${!key-}"
  if [ -n "${value}" ]; then
    printf '%s\t' "${key}"
    printf '%s' "${value}" | base64 | tr -d '\n'
    printf '\n'
  fi
done
REMOTE
}

add_build_arg() {
  local key="$1"
  local value="$2"
  LOCAL_DOCKER_BUILD_ARGS+=(--build-arg "${key}=${value}")
}

add_local_override_arg() {
  local key="$1"
  local value="${!key-}"
  if [[ -n "${value}" ]]; then
    add_build_arg "${key}" "${value}"
  fi
}

# 助手包是可选的独立发布输入；先校验后暂存，不改签名，也不把开发包默认为公开发行包。
assert_helper_download_preserved() {
  local existing_release
  existing_release="$(remote "if [ -f '${APP_DIR}/clipboard-helper-release/release-metadata.json' ]; then printf present; else printf absent; fi")" || return 1
  if [[ "$existing_release" != absent ]]; then
    echo "线上已有 Mac 助手；请提供原有或新的有效发布包以保留下载。明确下线时设置 CLIPBOARD_HELPER_REMOVE_DOWNLOAD=1" >&2
    return 1
  fi
}

prepare_helper_release() {
  local source="${CLIPBOARD_HELPER_PACKAGE_DIR:-${PROJECT_DIR}/build/clipboard-helper-published}"
  local remove_download="${CLIPBOARD_HELPER_REMOVE_DOWNLOAD:-0}"
  [[ "$remove_download" == 0 || "$remove_download" == 1 ]] || { echo "CLIPBOARD_HELPER_REMOVE_DOWNLOAD 必须为 0 或 1" >&2; return 1; }
  if [[ "$remove_download" == 1 ]]; then
    [[ -z "${CLIPBOARD_HELPER_PACKAGE_DIR:-}" ]] || { echo "下线助手下载时不能同时指定发布包目录" >&2; return 1; }
    return 0
  fi
  if [[ ! -f "${source}/release-metadata.json" ]]; then
    if [[ -n "${CLIPBOARD_HELPER_PACKAGE_DIR:-}" ]]; then echo "指定助手发布目录缺少 release-metadata.json" >&2; return 1; fi
    # 缺少本机包不能让普通网页更新悄悄撤掉线上下载；网络错误也必须停止，而非当作未发布。
    assert_helper_download_preserved || return 1
    return 0
  fi
  LOCAL_HELPER_DIR="$(mktemp -d "${TMPDIR:-/tmp}/shicai-helper-release.XXXXXX")"
  # 仅取运行时使用的公开地址，不输出远端 .env 或任何凭据；本机覆盖值也必须通过校验。
  local runtime_address_encoded runtime_address=""
  runtime_address_encoded="$(remote "APP_DIR='${APP_DIR}' bash -s" <<'HELPER_REMOTE'
set -euo pipefail
if [ -f "${APP_DIR}/.env" ]; then set -a; . "${APP_DIR}/.env"; set +a; fi
printf '%s' "${CLIPBOARD_HELPER_SERVER_URL:-${PUBLIC_ORIGIN:-}}" | base64 | tr -d '\n'
HELPER_REMOTE
)"
  if [[ -n "${runtime_address_encoded}" ]]; then runtime_address="$(decode_base64_value "${runtime_address_encoded}")"; fi
  CLIPBOARD_HELPER_ARTIFACT_SHA="$(node "${PROJECT_DIR}/scripts/stage-clipboard-helper-release.mjs" "${source}" "${LOCAL_HELPER_DIR}" "${CLIPBOARD_HELPER_SERVER_URL:-${PUBLIC_ORIGIN:-}}" "${runtime_address}")"
  [[ "${CLIPBOARD_HELPER_ARTIFACT_SHA}" =~ ^[a-f0-9]{64}$ ]] || { echo "助手发布摘要不正确" >&2; return 1; }
  # 同一源码可发布到不同网站，签名包及配置也必须参与不可变镜像身份。
  # Docker 标签最多 128 字符；完整摘要仍由镜像标签校验，避免缩写碰撞被复用。
  APP_IMAGE="${APP_IMAGE}-helper-${CLIPBOARD_HELPER_ARTIFACT_SHA:0:32}"
}

build_local_image() {
  echo "本机构建发布镜像：${APP_IMAGE}（${LOCAL_IMAGE_PLATFORM}）"
  LOCAL_CONTEXT_DIR="$(mktemp -d "${TMPDIR:-/tmp}/random-token-studio-build.XXXXXX")"
  git -C "${PROJECT_DIR}" archive --format=tar "${GIT_SHA}" | tar -xf - -C "${LOCAL_CONTEXT_DIR}"
  if [[ -n "${LOCAL_HELPER_DIR}" ]]; then cp "${LOCAL_HELPER_DIR}"/* "${LOCAL_CONTEXT_DIR}/clipboard-helper-release/"; fi

  LOCAL_DOCKER_BUILD_ARGS=(--platform "${LOCAL_IMAGE_PLATFORM}")

  while IFS=$'\t' read -r key encoded; do
    if [[ -n "${key}" && -n "${encoded}" ]]; then
      add_build_arg "${key}" "$(decode_base64_value "${encoded}")"
    fi
  done < <(remote_build_args)

  for key in "${LOCAL_OVERRIDE_BUILD_ARG_KEYS[@]}"; do
    add_local_override_arg "${key}"
  done
  add_build_arg APP_RELEASE_SHA "${GIT_SHA}"
  add_build_arg CLIPBOARD_HELPER_ARTIFACT_SHA "${CLIPBOARD_HELPER_ARTIFACT_SHA}"

  docker build "${LOCAL_DOCKER_BUILD_ARGS[@]}" -t "${APP_IMAGE}" "${LOCAL_CONTEXT_DIR}"
  local revision helper_digest
  revision="$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "${APP_IMAGE}")"
  helper_digest="$(docker image inspect --format '{{with index .Config.Labels "org.opencontainers.image.clipboard-helper-sha"}}{{.}}{{end}}' "${APP_IMAGE}")"
  if [[ "${revision}" != "${GIT_SHA}" || "${helper_digest}" != "${CLIPBOARD_HELPER_ARTIFACT_SHA}" ]]; then
    echo "本地镜像源码或助手发布摘要不匹配：${revision}" >&2
    exit 1
  fi
  docker image inspect "${APP_IMAGE}" --format '本地镜像：{{.Id}} {{.Os}}/{{.Architecture}}'

  echo "上传本机构建镜像到服务器"
  local existing_image
  existing_image="$(remote "if docker image inspect '${APP_IMAGE}' >/dev/null 2>&1; then revision=\$(docker image inspect --format '{{ index .Config.Labels \"org.opencontainers.image.revision\" }}' '${APP_IMAGE}'); helper=\$(docker image inspect --format '{{with index .Config.Labels \"org.opencontainers.image.clipboard-helper-sha\"}}{{.}}{{end}}' '${APP_IMAGE}'); test \"\${revision}\" = '${GIT_SHA}' && test \"\${helper}\" = '${CLIPBOARD_HELPER_ARTIFACT_SHA}' || { echo '同名镜像源码或助手身份不一致，拒绝覆盖' >&2; exit 1; }; echo verified; fi")"
  if [[ "${existing_image}" == "verified" ]]; then
    echo "复用服务器已有源码与助手匹配的镜像：${APP_IMAGE}"
    return
  fi
  local image_archive="${LOCAL_CONTEXT_DIR}/app-image-${APP_IMAGE##*:}.tar.gz"
  local remote_archive="${REMOTE_ROOT}/deploy-cache/app-image-${APP_IMAGE##*:}.tar.gz"
  local ssh_upload=(
    -e
    "${SSH_BASE[*]}"
  )
  docker save "${APP_IMAGE}" | gzip -c > "${image_archive}"
  remote "set -e; mkdir -p '${REMOTE_ROOT}/deploy-cache'"
  # 中文注释：rsync --partial 可续传。慢上行或热点被掐后从断点继续，不再整包重来。
  local attempt
  for attempt in 1 2 3 4 5 6 7 8; do
    if rsync -avP --partial --inplace "${ssh_upload[@]}" "${image_archive}" "${CLOUD_USER}@${CLOUD_HOST}:${remote_archive}"; then
      break
    fi
    if [[ "${attempt}" -eq 8 ]]; then
      echo "镜像上传连续中断 8 次" >&2
      exit 1
    fi
    echo "镜像上传中断，10 秒后第 $((attempt + 1)) 次续传"
    sleep 10
  done
  remote "set -e; gzip -dc '${remote_archive}' | docker load >/tmp/random-token-studio-load-${SHORT_SHA}.log; rm -f '${remote_archive}'; cat /tmp/random-token-studio-load-${SHORT_SHA}.log; revision=\$(docker image inspect --format '{{ index .Config.Labels \"org.opencontainers.image.revision\" }}' '${APP_IMAGE}'); test \"\${revision}\" = '${GIT_SHA}'; helper=\$(docker image inspect --format '{{with index .Config.Labels \"org.opencontainers.image.clipboard-helper-sha\"}}{{.}}{{end}}' '${APP_IMAGE}'); test \"\${helper}\" = '${CLIPBOARD_HELPER_ARTIFACT_SHA}'"
}

build_remote_image() {
  echo "显式远端构建发布镜像：${APP_IMAGE}"
  local build_memory_flag=""
  if [[ -n "${BUILD_MEMORY}" ]]; then
    build_memory_flag="--memory '${BUILD_MEMORY}'"
  fi
  remote "set -e; ${REMOTE_COMPOSE} cd '${STAGING_DIR}'; set -a; . ./.release.env; set +a; export NPM_REGISTRY='${NPM_REGISTRY}'; export NODE_BUILD_MAX_OLD_SPACE_SIZE='${NODE_BUILD_MAX_OLD_SPACE_SIZE}'; export DOCKER_BUILDKIT='${DOCKER_BUILDKIT}'; export CLIPBOARD_HELPER_ARTIFACT_SHA='${CLIPBOARD_HELPER_ARTIFACT_SHA}'; if docker image inspect '${APP_IMAGE}' >/dev/null 2>&1; then revision=\$(docker image inspect --format '{{ index .Config.Labels \"org.opencontainers.image.revision\" }}' '${APP_IMAGE}'); helper=\$(docker image inspect --format '{{with index .Config.Labels \"org.opencontainers.image.clipboard-helper-sha\"}}{{.}}{{end}}' '${APP_IMAGE}'); test \"\${revision}\" = '${GIT_SHA}' && test \"\${helper}\" = '${CLIPBOARD_HELPER_ARTIFACT_SHA}' || { echo '同名 SHA 镜像源码或助手身份不一致，拒绝覆盖' >&2; exit 1; }; echo '复用不可变 SHA 镜像：${APP_IMAGE}'; else compose -p '${COMPOSE_PROJECT}' build ${build_memory_flag} app; fi; revision=\$(docker image inspect --format '{{ index .Config.Labels \"org.opencontainers.image.revision\" }}' '${APP_IMAGE}'); helper=\$(docker image inspect --format '{{with index .Config.Labels \"org.opencontainers.image.clipboard-helper-sha\"}}{{.}}{{end}}' '${APP_IMAGE}'); test \"\${revision}\" = '${GIT_SHA}' && test \"\${helper}\" = '${CLIPBOARD_HELPER_ARTIFACT_SHA}'"
}

prepare_helper_release

echo "创建 staging：${STAGING_DIR}"
remote "set -e; rm -rf '${STAGING_DIR}'; mkdir -p '${STAGING_DIR}'"

echo "上传提交快照：${GIT_SHA}"
COPYFILE_DISABLE=1 git -C "${PROJECT_DIR}" archive --format=tar "${GIT_SHA}" \
  | gzip -c \
  | remote "tar -xzf - -C '${STAGING_DIR}'"
remote "set -e; printf '%s\n' 'APP_IMAGE=${APP_IMAGE}' 'APP_RELEASE_SHA=${GIT_SHA}' 'APP_RELEASE_ID=${RELEASE_ID}' 'APP_RELEASE_CHANNEL=${RELEASE_CHANNEL}' 'CLIPBOARD_HELPER_ARTIFACT_SHA=${CLIPBOARD_HELPER_ARTIFACT_SHA}' > '${STAGING_DIR}/.release.env'"

if [[ -n "${LOCAL_HELPER_DIR}" ]]; then
  tar -czf - -C "${LOCAL_HELPER_DIR}" . | remote "tar -xzf - -C '${STAGING_DIR}/clipboard-helper-release'"
fi

echo "准备 staging 配置"
remote "set -e; ${REMOTE_COMPOSE} if [ -f '${APP_DIR}/.env' ]; then cp '${APP_DIR}/.env' '${STAGING_DIR}/.env'; elif [ ! -f '${STAGING_DIR}/.env' ]; then echo '缺少 .env：首次部署请先在服务器 ${APP_DIR}/.env 放置生产配置' >&2; exit 1; fi; cd '${STAGING_DIR}'; set -a; . ./.release.env; set +a; compose -p '${COMPOSE_PROJECT}' config >/dev/null"

if [[ "${DEPLOY_BUILD_MODE}" == "local" ]]; then
  build_local_image
else
  build_remote_image
fi

APP_EXISTS="$(remote "if [ -d '${APP_DIR}' ]; then echo 1; else echo 0; fi")"

if [[ "${BACKUP_BEFORE_DEPLOY}" == "1" && "${APP_EXISTS}" == "1" ]]; then
  echo "生成发布前完整备份"
  remote "set -a; if [ -f '${APP_DIR}/.env' ]; then . '${APP_DIR}/.env'; fi; set +a; cd '${APP_DIR}' && APP_DIR='${APP_DIR}' DB_NAME=\"\${DB_NAME:-random_token_studio}\" bash scripts/cloud-full-backup.sh"
else
  echo "部署不生成完整备份；由定时备份任务负责"
fi

acquire_remote_ops_lock
# 镜像构建期间其他维护者可能已发布助手；持锁后再次确认，防止旧判断撤掉新下载。
if [[ -z "$LOCAL_HELPER_DIR" && "${CLIPBOARD_HELPER_REMOVE_DOWNLOAD:-0}" != 1 ]]; then
  assert_helper_download_preserved
fi

echo "保存代码回滚点：${ROLLBACK_DIR}"
if [[ "${APP_EXISTS}" == "1" ]]; then
  remote "set -e; ${REMOTE_COMPOSE} rm -rf '${ROLLBACK_DIR}'; mkdir -p '${ROLLBACK_DIR}'; rsync -a --delete --exclude '.ops.lock' --exclude '.ops.lock.holding/' --exclude 'server-data/' '${APP_DIR}/' '${ROLLBACK_DIR}/'; if [ ! -f '${ROLLBACK_DIR}/.release.env' ]; then cd '${APP_DIR}'; current_container=\$(compose -p '${COMPOSE_PROJECT}' ps -q app); current_image=\$(docker inspect --format '{{.Config.Image}}' \"\${current_container}\" 2>/dev/null || true); if [ -n \"\${current_image}\" ]; then printf 'APP_IMAGE=%s\nAPP_RELEASE_SHA=\nAPP_RELEASE_ID=legacy\n' \"\${current_image}\" > '${ROLLBACK_DIR}/.release.env'; fi; fi"
else
  remote "set -e; rm -rf '${ROLLBACK_DIR}'; mkdir -p '${ROLLBACK_DIR}'"
fi

echo "准备正式目录权限"
remote "set -e; mkdir -p '${APP_DIR}'; if [ ! -f '${APP_DIR}/.env' ]; then cp '${STAGING_DIR}/.env' '${APP_DIR}/.env'; fi; set -a; . '${APP_DIR}/.env'; set +a; app_uid=\${APP_UID:-1000}; app_gid=\${APP_GID:-1000}; case \"\${app_uid}\" in ''|0*|*[!0-9]*) echo 'APP_UID 必须是正整数' >&2; exit 1;; esac; case \"\${app_gid}\" in ''|0*|*[!0-9]*) echo 'APP_GID 必须是正整数' >&2; exit 1;; esac; install -d -m 0750 '${APP_DIR}/server-data'; chown -R \"\${app_uid}:\${app_gid}\" '${APP_DIR}/server-data'"

# 回滚点已备好：正式目录 rsync --delete 开始前必须能从 ROLLBACK_DIR 恢复。
SWITCHED=1
echo "切换正式目录"
remote "set -e; ${REMOTE_COMPOSE} rsync -a --delete --exclude '.ops.lock' --exclude '.ops.lock.holding/' --exclude '.env' --exclude 'server-data/' '${STAGING_DIR}/' '${APP_DIR}/'"

if [[ "${HOST_GUARD_APPLY_LIMITS}" == "1" ]]; then
  echo "按主机内存写入容器与 MySQL 上限"
  remote "set -e; cd '${APP_DIR}'; set -a; if [ -f .release.env ]; then . ./.release.env; fi; if [ -f .env ]; then . ./.env; fi; set +a; APP_DIR='${APP_DIR}' bash scripts/cloud-host-guard.sh apply-limits"
fi

remote "set -e; ${REMOTE_COMPOSE} cd '${APP_DIR}'; set -a; . ./.release.env; . ./.env; set +a; compose -p '${COMPOSE_PROJECT}' config >/dev/null"

# 匿名探活不再公开 SHA；同时核对容器环境与构建产物，兼容旧版健康响应而不放宽版本校验。
echo "启动 db/app 并健康检查"
remote "set -e; ${REMOTE_COMPOSE} cd '${APP_DIR}'; set -a; . ./.release.env; . ./.env; set +a; if ! compose -p '${COMPOSE_PROJECT}' up -d --no-build db app; then compose -p '${COMPOSE_PROJECT}' rm -sf app; compose -p '${COMPOSE_PROJECT}' up -d --no-build db app; fi; SECONDS=0; for i in \$(seq 1 '${HEALTH_RETRIES}'); do if [ \"\$SECONDS\" -ge '${HEALTH_CHECK_MAX_SECONDS}' ]; then echo app health check timed out; exit 1; fi; if compose -p '${COMPOSE_PROJECT}' exec -T app node -e 'const req=require(\"http\").get(\"http://127.0.0.1:4174/api/health\", r => { let b=\"\"; r.on(\"data\", c => b += c); r.on(\"end\", () => { try { const h=JSON.parse(b); process.exit(r.statusCode === 200 && h.ok === true && (h.release?.sha ?? (process.env.APP_RELEASE_SHA === \"${GIT_SHA}\" && JSON.parse(require(\"fs\").readFileSync(\"dist/build-info.json\", \"utf8\")).revision)) === \"${GIT_SHA}\" ? 0 : 1) } catch { process.exit(1) } }) }); req.setTimeout(${HEALTH_REQUEST_TIMEOUT_MS}, () => { req.destroy(); process.exit(1) }); req.on(\"error\", () => process.exit(1))'; then echo app-health-ok; exit 0; fi; sleep 2; done; echo app health check failed; exit 1"

echo "校验并重启 Caddy"
remote "set -e; ${REMOTE_COMPOSE} cd '${APP_DIR}'; set -a; . ./.release.env; . ./.env; set +a; compose -p '${COMPOSE_PROJECT}' run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile >/dev/null; compose -p '${COMPOSE_PROJECT}' rm -sf caddy; compose -p '${COMPOSE_PROJECT}' up -d --no-build caddy"

echo "加固宿主机并安装巡检"
remote "set -e; cd '${APP_DIR}'; APP_DIR='${APP_DIR}' bash scripts/cloud-harden-host.sh"

echo "加固后复查健康"
remote "set -e; ${REMOTE_COMPOSE} cd '${APP_DIR}'; set -a; . ./.release.env; . ./.env; set +a; SECONDS=0; for i in \$(seq 1 '${HEALTH_RETRIES}'); do if [ \"\$SECONDS\" -ge '${HEALTH_CHECK_MAX_SECONDS}' ]; then echo app health check timed out after host harden; exit 1; fi; if compose -p '${COMPOSE_PROJECT}' exec -T app node -e 'const req=require(\"http\").get(\"http://127.0.0.1:4174/api/health\", r => { let b=\"\"; r.on(\"data\", c => b += c); r.on(\"end\", () => { try { const h=JSON.parse(b); process.exit(r.statusCode === 200 && h.ok === true && (h.release?.sha ?? (process.env.APP_RELEASE_SHA === \"${GIT_SHA}\" && JSON.parse(require(\"fs\").readFileSync(\"dist/build-info.json\", \"utf8\")).revision)) === \"${GIT_SHA}\" ? 0 : 1) } catch { process.exit(1) } }) }); req.setTimeout(${HEALTH_REQUEST_TIMEOUT_MS}, () => { req.destroy(); process.exit(1) }); req.on(\"error\", () => process.exit(1))'; then echo app-health-ok; exit 0; fi; sleep 2; done; echo app health check failed after host harden; exit 1"

echo "最终状态"
remote "set -e; ${REMOTE_COMPOSE} cd '${APP_DIR}'; set -a; . ./.release.env; . ./.env; set +a; compose -p '${COMPOSE_PROJECT}' ps; printf '%s\t%s\t%s\t%s\t%s\n' '${RELEASE_ID}' '${GIT_SHA}' '${APP_IMAGE}' '${ROLLBACK_DIR}' '${RELEASE_CHANNEL}' >> '${REMOTE_ROOT}/release-history.log'"
cleanup_remote_images
cleanup_local
echo "部署完成：${RELEASE_ID}"
