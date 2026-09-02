#!/usr/bin/env bash
set -euo pipefail

# 宿主机防护：按机器内存给出容器上限、检查内存/磁盘/容器健康，必要时重启不健康服务。
# 不能恢复已经假死的内核；那种情况仍需云控制台 VNC 或重启实例。
# 用法：status | recommend | check [--repair] | apply-limits [--restart]

APP_DIR="${APP_DIR:-/opt/random-token-studio/app}"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-app}"
APP_IMAGE="${APP_IMAGE:-}"
HOST_MEMORY_RESERVE_MIB="${HOST_MEMORY_RESERVE_MIB:-}"
DB_MEMORY_SHARE="${DB_MEMORY_SHARE:-}"
APP_MEMORY_SHARE="${APP_MEMORY_SHARE:-}"
CADDY_MEMORY_SHARE="${CADDY_MEMORY_SHARE:-}"
MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB="${MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB:-}"
MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB="${MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB:-}"
MYSQL_MAX_CONNECTIONS="${MYSQL_MAX_CONNECTIONS:-}"
HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT="${HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT:-}"
HOST_MEMORY_MAX_USED_PERCENT="${HOST_MEMORY_MAX_USED_PERCENT:-85}"
HOST_DISK_MAX_USED_PERCENT="${HOST_DISK_MAX_USED_PERCENT:-90}"
HOST_GUARD_ALERT_MIN_INTERVAL_MS="${HOST_GUARD_ALERT_MIN_INTERVAL_MS:-3600000}"
HOST_GUARD_STATE_DIR="${HOST_GUARD_STATE_DIR:-/opt/random-token-studio/backups}"
ACTION="${1:-status}"
DO_REPAIR=0
DO_RESTART=0
shift $(( $# > 0 ? 1 : 0 )) || true
for arg in "$@"; do
  case "${arg}" in
    --repair) DO_REPAIR=1 ;;
    --restart) DO_RESTART=1 ;;
    *) echo "未知参数：${arg}" >&2; exit 1 ;;
  esac
done

compose() {
  if docker compose version >/dev/null 2>&1; then
    docker compose "$@"
  elif command -v docker-compose >/dev/null 2>&1; then
    docker-compose "$@"
  else
    echo "缺少 Docker Compose" >&2
    return 1
  fi
}

read_env_value() {
  local file="$1" key="$2" line=""
  [[ -f "${file}" ]] || return 0
  line="$(grep -E "^${key}=" "${file}" | tail -1 || true)"
  [[ -n "${line}" ]] || return 0
  line="${line#*=}"
  if [[ "${line}" == \"*\" ]]; then
    line="${line:1:${#line}-2}"
  elif [[ "${line}" == \'*\' ]]; then
    line="${line:1:${#line}-2}"
  fi
  printf '%s' "${line}"
}

load_env_overrides() {
  local key value
  for key in \
    HOST_MEMORY_RESERVE_MIB \
    DB_MEMORY_SHARE \
    APP_MEMORY_SHARE \
    CADDY_MEMORY_SHARE \
    MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB \
    MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB \
    MYSQL_MAX_CONNECTIONS \
    HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT; do
    if [[ -z "${!key:-}" ]]; then
      value="$(read_env_value "${APP_DIR}/.env" "${key}")"
      if [[ -n "${value}" ]]; then
        printf -v "${key}" '%s' "${value}"
      fi
    fi
  done
  # 资源修复也可能由定时任务或人工直接执行；沿用当前发布环境，避免
  # Compose 在没有导出 .release.env 时退回默认镜像或丢失发布可观测字段。
  for key in APP_IMAGE APP_RELEASE_SHA APP_RELEASE_ID APP_RELEASE_CHANNEL; do
    if [[ -z "${!key:-}" ]]; then
      value="$(read_env_value "${APP_DIR}/.release.env" "${key}")"
      if [[ -n "${value}" ]]; then
        printf -v "${key}" '%s' "${value}"
      fi
    fi
    if [[ -n "${!key:-}" ]]; then
      export "${key}"
    fi
  done
  HOST_MEMORY_RESERVE_MIB="${HOST_MEMORY_RESERVE_MIB:-512}"
  DB_MEMORY_SHARE="${DB_MEMORY_SHARE:-53}"
  APP_MEMORY_SHARE="${APP_MEMORY_SHARE:-37}"
  CADDY_MEMORY_SHARE="${CADDY_MEMORY_SHARE:-10}"
  MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB="${MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB:-128}"
  MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB="${MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB:-384}"
  MYSQL_MAX_CONNECTIONS="${MYSQL_MAX_CONNECTIONS:-80}"
  HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT="${HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT:-90}"
}

load_env_overrides

upsert_env() {
  local file="$1" key="$2" value="$3"
  local tmp
  tmp="$(mktemp)"
  if [[ -f "${file}" ]]; then
    awk -v k="${key}" -v v="${value}" '
      BEGIN { done = 0 }
      $0 ~ "^" k "=" {
        print k "=" v
        done = 1
        next
      }
      { print }
      END { if (!done) print k "=" v }
    ' "${file}" > "${tmp}"
    cat "${tmp}" > "${file}"
  else
    printf '%s=%s\n' "${key}" "${value}" > "${file}"
  fi
  rm -f "${tmp}"
}

host_total_bytes() {
  if [[ -n "${HOST_MEMORY_TOTAL_BYTES:-}" ]]; then
    printf '%s' "${HOST_MEMORY_TOTAL_BYTES}"
    return 0
  fi
  if [[ -r /proc/meminfo ]]; then
    awk '/^MemTotal:/ { printf "%s", $2 * 1024; found=1 } END { if (!found) exit 1 }' /proc/meminfo
    return 0
  fi
  if command -v sysctl >/dev/null 2>&1; then
    sysctl -n hw.memsize 2>/dev/null && return 0
  fi
  echo "无法读取主机内存" >&2
  return 1
}

host_available_bytes() {
  if [[ -n "${HOST_MEMORY_AVAILABLE_BYTES:-}" ]]; then
    printf '%s' "${HOST_MEMORY_AVAILABLE_BYTES}"
    return 0
  fi
  if [[ -r /proc/meminfo ]]; then
    awk '/^MemAvailable:/ { printf "%s", $2 * 1024; found=1 } END { if (!found) exit 1 }' /proc/meminfo
    return 0
  fi
  return 1
}

bytes_to_mib() {
  printf '%s' "$(( $1 / 1024 / 1024 ))"
}

recommend_limits() {
  local total_bytes total_mib remaining db_mib app_mib caddy_mib leftover innodb_mib innodb_target_mib innodb_cap_mib
  total_bytes="$(host_total_bytes)"
  total_mib="$(bytes_to_mib "${total_bytes}")"
  for share in "${HOST_MEMORY_RESERVE_MIB}" "${DB_MEMORY_SHARE}" "${APP_MEMORY_SHARE}" "${CADDY_MEMORY_SHARE}"; do
    if [[ ! "${share}" =~ ^[0-9]+$ ]]; then
      echo "内存预留和份额必须是非负整数" >&2
      return 1
    fi
  done
  if (( DB_MEMORY_SHARE + APP_MEMORY_SHARE + CADDY_MEMORY_SHARE != 100 )); then
    echo "DB_MEMORY_SHARE + APP_MEMORY_SHARE + CADDY_MEMORY_SHARE 必须等于 100" >&2
    return 1
  fi
  if [[ ! "${MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB}" =~ ^[1-9][0-9]*$ ]]; then
    echo "MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB 必须是正整数" >&2
    return 1
  fi
  if [[ ! "${MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB}" =~ ^[1-9][0-9]*$ ]]; then
    echo "MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB 必须是正整数" >&2
    return 1
  fi
  if [[ ! "${MYSQL_MAX_CONNECTIONS}" =~ ^[1-9][0-9]*$ ]]; then
    echo "MYSQL_MAX_CONNECTIONS 必须是正整数" >&2
    return 1
  fi
  if [[ ! "${HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT}" =~ ^[1-9][0-9]*$ ]] \
    || (( HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT > 100 )); then
    echo "HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT 必须是 1–100 的整数" >&2
    return 1
  fi
  if (( total_mib <= HOST_MEMORY_RESERVE_MIB + 512 )); then
    echo "主机内存 ${total_mib}MiB，预留 ${HOST_MEMORY_RESERVE_MIB}MiB 后不足以安全运行 MySQL 和应用" >&2
    return 1
  fi
  remaining=$((total_mib - HOST_MEMORY_RESERVE_MIB))
  db_mib=$((remaining * DB_MEMORY_SHARE / 100))
  app_mib=$((remaining * APP_MEMORY_SHARE / 100))
  caddy_mib=$((remaining * CADDY_MEMORY_SHARE / 100))
  leftover=$((remaining - db_mib - app_mib - caddy_mib))
  app_mib=$((app_mib + leftover))
  if (( db_mib < 256 || app_mib < 256 || caddy_mib < 32 )); then
    echo "按当前份额分配后容器上限过小（db=${db_mib}m app=${app_mib}m caddy=${caddy_mib}m）" >&2
    return 1
  fi
  # MySQL 会把非整块的缓冲池向上取整；先预留性能统计、连接和临时表内存，再向下对齐。
  innodb_target_mib=$((db_mib * 60 / 100))
  innodb_cap_mib=$((db_mib - MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB))
  if (( innodb_target_mib > innodb_cap_mib )); then
    innodb_target_mib="${innodb_cap_mib}"
  fi
  innodb_mib=$((innodb_target_mib / MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB * MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB))
  if (( innodb_mib < MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB )); then
    innodb_mib="${MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB}"
  fi
  if (( innodb_mib > innodb_cap_mib )); then
    echo "数据库容器 ${db_mib}MiB 无法在缓冲池对齐后保留 ${MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB}MiB 非缓冲池余量" >&2
    return 1
  fi
  printf '# 主机 %sMiB，预留 %sMiB 给系统/SSH；内存份额 DB=%s%% App=%s%% Caddy=%s%%\n' \
    "${total_mib}" "${HOST_MEMORY_RESERVE_MIB}" "${DB_MEMORY_SHARE}" "${APP_MEMORY_SHARE}" "${CADDY_MEMORY_SHARE}"
  printf 'DB_MEMORY_SHARE=%s\n' "${DB_MEMORY_SHARE}"
  printf 'APP_MEMORY_SHARE=%s\n' "${APP_MEMORY_SHARE}"
  printf 'CADDY_MEMORY_SHARE=%s\n' "${CADDY_MEMORY_SHARE}"
  printf 'DB_MEMORY_LIMIT=%sm\n' "${db_mib}"
  printf 'APP_MEMORY_LIMIT=%sm\n' "${app_mib}"
  printf 'CADDY_MEMORY_LIMIT=%sm\n' "${caddy_mib}"
  printf 'MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB=%s\n' "${MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB}"
  printf 'MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB=%s\n' "${MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB}"
  printf 'MYSQL_INNODB_BUFFER_POOL_SIZE=%sM\n' "${innodb_mib}"
  printf 'MYSQL_MAX_CONNECTIONS=%s\n' "${MYSQL_MAX_CONNECTIONS}"
}

ensure_compose_file_includes_memory() {
  local current="${1:-}"
  local overlay="docker-compose.memory.yml"
  if [[ -z "${current}" ]]; then
    printf 'docker-compose.yml:%s' "${overlay}"
    return 0
  fi
  if [[ "${current}" == *"${overlay}"* ]]; then
    printf '%s' "${current}"
    return 0
  fi
  printf '%s:%s' "${current}" "${overlay}"
}

send_webhook() {
  local payload="$1"
  local url="${OPS_ALERT_WEBHOOK_URL:-}"
  local state_file now_ms last_ms
  if [[ -z "${url}" && -f "${APP_DIR}/.env" ]]; then
    url="$(read_env_value "${APP_DIR}/.env" OPS_ALERT_WEBHOOK_URL)"
  fi
  [[ -n "${url}" ]] || return 0
  mkdir -p "${HOST_GUARD_STATE_DIR}"
  state_file="${HOST_GUARD_STATE_DIR}/host-guard-alert-state.json"
  now_ms="$(date +%s)000"
  last_ms=0
  if [[ -f "${state_file}" ]]; then
    last_ms="$(sed -n 's/.*"sentAtMs":[[:space:]]*\([0-9][0-9]*\).*/\1/p' "${state_file}" | head -1)"
    last_ms="${last_ms:-0}"
    if [[ "${now_ms}" =~ ^[0-9]+$ && "${last_ms}" =~ ^[0-9]+$ ]] && (( now_ms - last_ms < HOST_GUARD_ALERT_MIN_INTERVAL_MS )); then
      return 0
    fi
  fi
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --max-time 5 -H 'content-type: application/json' -d "${payload}" "${url}" >/dev/null || true
  fi
  printf '{"sentAtMs":%s}\n' "${now_ms}" > "${state_file}"
}

collect_alerts() {
  local alerts=() total_bytes available_bytes total_mib available_mib used_percent disk_used
  total_bytes="$(host_total_bytes)"
  total_mib="$(bytes_to_mib "${total_bytes}")"
  if available_bytes="$(host_available_bytes)"; then
    available_mib="$(bytes_to_mib "${available_bytes}")"
    used_percent=$(( (total_mib - available_mib) * 100 / total_mib ))
    if (( used_percent >= HOST_MEMORY_MAX_USED_PERCENT )); then
      alerts+=("host_memory_low:主机内存已用 ${used_percent}%，可用 ${available_mib}MiB / ${total_mib}MiB")
    fi
  else
    available_mib="?"
    used_percent="?"
  fi
  disk_used="$(df -P "${APP_DIR}" 2>/dev/null | awk 'NR==2 { gsub("%","",$5); print $5 }')"
  if [[ "${disk_used}" =~ ^[0-9]+$ ]] && (( disk_used >= HOST_DISK_MAX_USED_PERCENT )); then
    alerts+=("host_disk_low:应用盘已用 ${disk_used}%")
  fi
  printf '%s\n' "memory_total_mib=${total_mib}"
  printf '%s\n' "memory_available_mib=${available_mib}"
  printf '%s\n' "memory_used_percent=${used_percent}"
  printf '%s\n' "disk_used_percent=${disk_used:-?}"
  if ((${#alerts[@]})); then
    printf '%s\n' "${alerts[@]}"
  fi
}

container_health_alerts() {
  local line service status
  [[ -d "${APP_DIR}" ]] || return 0
  if ! command -v docker >/dev/null 2>&1; then
    echo "docker_missing:本机没有 Docker"
    return 0
  fi
  (
    cd "${APP_DIR}"
    compose -p "${COMPOSE_PROJECT}" ps --format '{{.Service}} {{.Status}}' 2>/dev/null || true
  ) | while read -r service status; do
    [[ -n "${service}" ]] || continue
    if [[ "${status}" == *unhealthy* || "${status}" == *Exited* || "${status}" == *Dead* || "${status}" == *Restarting* ]]; then
      echo "container_unhealthy:${service} ${status}"
    fi
  done
}

container_memory_alerts() {
  local service container_id memory_limit memory_percent memory_percent_integer
  [[ -d "${APP_DIR}" ]] || return 0
  command -v docker >/dev/null 2>&1 || return 0
  (
    cd "${APP_DIR}"
    while IFS= read -r service; do
      [[ -n "${service}" ]] || continue
      container_id="$(compose -p "${COMPOSE_PROJECT}" ps -q "${service}" | head -1)"
      [[ -n "${container_id}" ]] || continue
      memory_limit="$(docker inspect --format '{{.HostConfig.Memory}}' "${container_id}" 2>/dev/null || true)"
      [[ "${memory_limit}" =~ ^[1-9][0-9]*$ ]] || continue
      memory_percent="$(docker stats --no-stream --format '{{.MemPerc}}' "${container_id}" 2>/dev/null | head -1)"
      memory_percent="${memory_percent%\%}"
      memory_percent_integer="${memory_percent%%.*}"
      if [[ "${memory_percent_integer}" =~ ^[0-9]+$ ]] \
        && (( memory_percent_integer >= HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT )); then
        echo "container_memory_high:${service} 容器内存已用 ${memory_percent}%，阈值 ${HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT}%"
      fi
    done < <(compose -p "${COMPOSE_PROJECT}" ps --services --status running 2>/dev/null || true)
  )
}

repair_unhealthy() {
  local service
  cd "${APP_DIR}"
  while read -r service; do
    [[ -n "${service}" ]] || continue
    echo "重启不健康服务：${service}"
    compose -p "${COMPOSE_PROJECT}" restart "${service}"
  done < <(container_health_alerts | sed -n 's/^container_unhealthy:\([^ ]*\).*/\1/p')
}

print_status() {
  local line
  echo "应用目录：${APP_DIR}"
  collect_alerts | while IFS= read -r line; do
    echo "${line}"
  done
  echo "--- docker ---"
  if [[ -d "${APP_DIR}" ]] && command -v docker >/dev/null 2>&1; then
    (cd "${APP_DIR}" && compose -p "${COMPOSE_PROJECT}" ps) || true
  else
    echo "Docker 或应用目录不可用"
  fi
}

run_check() {
  local alerts=() line code message payload
  while IFS= read -r line; do
    case "${line}" in
      host_*:*|container_*:*|docker_missing:*)
        alerts+=("${line}")
        ;;
    esac
  done < <(collect_alerts; container_health_alerts; container_memory_alerts)
  if (( DO_REPAIR )); then
    repair_unhealthy
    alerts=()
    while IFS= read -r line; do
      case "${line}" in
        host_*:*|container_*:*|docker_missing:*)
          alerts+=("${line}")
          ;;
      esac
    done < <(collect_alerts; container_health_alerts; container_memory_alerts)
  fi
  if ((${#alerts[@]} == 0)); then
    echo "host-guard-ok"
    return 0
  fi
  payload='{"service":"random-token-studio","source":"host-guard","alerts":['
  local first=1
  for line in "${alerts[@]}"; do
    code="${line%%:*}"
    message="${line#*:}"
    if (( first )); then
      first=0
    else
      payload+=','
    fi
    payload+="$(printf '{"code":"%s","level":"warning","message":"%s"}' "${code}" "${message//\"/\\\"}")"
  done
  payload+=']}'
  echo "${payload}"
  send_webhook "${payload}"
  return 1
}

apply_limits() {
  local rec db_limit app_limit caddy_limit db_share app_share caddy_share innodb_alignment non_buffer_reserve innodb_size max_conn env_file current_compose next_compose
  rec="$(recommend_limits)"
  echo "${rec}"
  db_limit="$(printf '%s\n' "${rec}" | awk -F= '/^DB_MEMORY_LIMIT=/ { print $2 }')"
  app_limit="$(printf '%s\n' "${rec}" | awk -F= '/^APP_MEMORY_LIMIT=/ { print $2 }')"
  caddy_limit="$(printf '%s\n' "${rec}" | awk -F= '/^CADDY_MEMORY_LIMIT=/ { print $2 }')"
  db_share="$(printf '%s\n' "${rec}" | awk -F= '/^DB_MEMORY_SHARE=/ { print $2 }')"
  app_share="$(printf '%s\n' "${rec}" | awk -F= '/^APP_MEMORY_SHARE=/ { print $2 }')"
  caddy_share="$(printf '%s\n' "${rec}" | awk -F= '/^CADDY_MEMORY_SHARE=/ { print $2 }')"
  innodb_alignment="$(printf '%s\n' "${rec}" | awk -F= '/^MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB=/ { print $2 }')"
  non_buffer_reserve="$(printf '%s\n' "${rec}" | awk -F= '/^MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB=/ { print $2 }')"
  innodb_size="$(printf '%s\n' "${rec}" | awk -F= '/^MYSQL_INNODB_BUFFER_POOL_SIZE=/ { print $2 }')"
  max_conn="$(printf '%s\n' "${rec}" | awk -F= '/^MYSQL_MAX_CONNECTIONS=/ { print $2 }')"
  env_file="${APP_DIR}/.env"
  if [[ ! -f "${env_file}" ]]; then
    echo "缺少 ${env_file}，拒绝写入内存上限" >&2
    return 1
  fi
  if [[ ! -f "${APP_DIR}/docker-compose.memory.yml" ]]; then
    echo "缺少 ${APP_DIR}/docker-compose.memory.yml，请先发布包含该文件的版本" >&2
    return 1
  fi
  current_compose="$(read_env_value "${env_file}" COMPOSE_FILE)"
  next_compose="$(ensure_compose_file_includes_memory "${current_compose}")"
  upsert_env "${env_file}" HOST_MEMORY_RESERVE_MIB "${HOST_MEMORY_RESERVE_MIB}"
  upsert_env "${env_file}" DB_MEMORY_SHARE "${db_share}"
  upsert_env "${env_file}" APP_MEMORY_SHARE "${app_share}"
  upsert_env "${env_file}" CADDY_MEMORY_SHARE "${caddy_share}"
  upsert_env "${env_file}" DB_MEMORY_LIMIT "${db_limit}"
  upsert_env "${env_file}" APP_MEMORY_LIMIT "${app_limit}"
  upsert_env "${env_file}" CADDY_MEMORY_LIMIT "${caddy_limit}"
  upsert_env "${env_file}" MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB "${innodb_alignment}"
  upsert_env "${env_file}" MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB "${non_buffer_reserve}"
  upsert_env "${env_file}" MYSQL_INNODB_BUFFER_POOL_SIZE "${innodb_size}"
  upsert_env "${env_file}" MYSQL_MAX_CONNECTIONS "${max_conn}"
  upsert_env "${env_file}" DB_SERVER_MAX_CONNECTIONS "${max_conn}"
  upsert_env "${env_file}" HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT "${HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT}"
  upsert_env "${env_file}" COMPOSE_FILE "${next_compose}"
  echo "已写入容器内存上限到 ${env_file}"
  if (( DO_RESTART )); then
    cd "${APP_DIR}"
    compose -p "${COMPOSE_PROJECT}" up -d --no-build db app caddy
    echo "已按新上限重建容器"
  else
    echo "尚未重启容器。确认余量后执行：APP_DIR=${APP_DIR} bash scripts/cloud-host-guard.sh apply-limits --restart"
  fi
}

case "${ACTION}" in
  status) print_status ;;
  recommend) recommend_limits ;;
  check) run_check ;;
  apply-limits) apply_limits ;;
  *)
    echo "用法：$0 status|recommend|check [--repair]|apply-limits [--restart]" >&2
    exit 1
    ;;
esac
