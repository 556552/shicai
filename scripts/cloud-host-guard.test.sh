#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GUARD="${ROOT}/scripts/cloud-host-guard.sh"

out="$(HOST_MEMORY_TOTAL_BYTES=2147483648 HOST_MEMORY_RESERVE_MIB=512 bash "${GUARD}" recommend)"
echo "${out}" | grep -q '^DB_MEMORY_LIMIT=814m$'
echo "${out}" | grep -q '^APP_MEMORY_LIMIT=569m$'
echo "${out}" | grep -q '^CADDY_MEMORY_LIMIT=153m$'
echo "${out}" | grep -q '^DB_MEMORY_SHARE=53$'
echo "${out}" | grep -q '^APP_MEMORY_SHARE=37$'
echo "${out}" | grep -q '^CADDY_MEMORY_SHARE=10$'
echo "${out}" | grep -q '^MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB=128$'
echo "${out}" | grep -q '^MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB=384$'
echo "${out}" | grep -q '^MYSQL_INNODB_BUFFER_POOL_SIZE=384M$'
echo "${out}" | grep -q '^MYSQL_MAX_CONNECTIONS=80$'

# 1.6GiB 小规格主机还要给性能统计、连接和临时表留足空间，缓冲池只能使用一个 128MiB 块。
small_out="$(HOST_MEMORY_TOTAL_BYTES=$((1608 * 1024 * 1024)) HOST_MEMORY_RESERVE_MIB=512 bash "${GUARD}" recommend)"
echo "${small_out}" | grep -q '^DB_MEMORY_LIMIT=580m$'
echo "${small_out}" | grep -q '^APP_MEMORY_LIMIT=407m$'
echo "${small_out}" | grep -q '^MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB=384$'
echo "${small_out}" | grep -q '^MYSQL_INNODB_BUFFER_POOL_SIZE=128M$'

# 无法升配时的方案 B：保持系统预留，把更多容器预算给 MySQL，并收紧连接数。
small_plan_b_out="$(HOST_MEMORY_TOTAL_BYTES=$((1608 * 1024 * 1024)) DB_MEMORY_SHARE=58 APP_MEMORY_SHARE=32 CADDY_MEMORY_SHARE=10 MYSQL_MAX_CONNECTIONS=60 bash "${GUARD}" recommend)"
echo "${small_plan_b_out}" | grep -q '^DB_MEMORY_LIMIT=635m$'
echo "${small_plan_b_out}" | grep -q '^APP_MEMORY_LIMIT=352m$'
echo "${small_plan_b_out}" | grep -q '^CADDY_MEMORY_LIMIT=109m$'
echo "${small_plan_b_out}" | grep -q '^MYSQL_INNODB_BUFFER_POOL_SIZE=128M$'
echo "${small_plan_b_out}" | grep -q '^MYSQL_MAX_CONNECTIONS=60$'

small_custom_reserve_out="$(HOST_MEMORY_TOTAL_BYTES=$((1608 * 1024 * 1024)) MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB=128 bash "${GUARD}" recommend)"
echo "${small_custom_reserve_out}" | grep -q '^MYSQL_INNODB_BUFFER_POOL_SIZE=256M$'

wide_alignment_out="$(HOST_MEMORY_TOTAL_BYTES=2147483648 MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB=256 bash "${GUARD}" recommend)"
echo "${wide_alignment_out}" | grep -q '^MYSQL_INNODB_BUFFER_POOL_SIZE=256M$'

config_dir="$(mktemp -d)"
trap 'rm -rf "${config_dir}"' EXIT
printf '%s\n' 'DB_MEMORY_SHARE=60' 'APP_MEMORY_SHARE=30' 'CADDY_MEMORY_SHARE=10' 'MYSQL_MAX_CONNECTIONS=40' > "${config_dir}/.env"
config_out="$(APP_DIR="${config_dir}" HOST_MEMORY_TOTAL_BYTES=2147483648 bash "${GUARD}" recommend)"
echo "${config_out}" | grep -q '^DB_MEMORY_LIMIT=921m$'
echo "${config_out}" | grep -q '^APP_MEMORY_LIMIT=462m$'
echo "${config_out}" | grep -q '^MYSQL_MAX_CONNECTIONS=40$'

if HOST_MEMORY_TOTAL_BYTES=2147483648 MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB=0 bash "${GUARD}" recommend >/dev/null 2>&1; then
  echo "缓冲池对齐单位必须是正整数" >&2
  exit 1
fi

if HOST_MEMORY_TOTAL_BYTES=2147483648 MYSQL_NON_BUFFER_MEMORY_RESERVE_MIB=0 bash "${GUARD}" recommend >/dev/null 2>&1; then
  echo "非缓冲池内存预留必须是正整数" >&2
  exit 1
fi

if HOST_MEMORY_TOTAL_BYTES=2147483648 MYSQL_MAX_CONNECTIONS=0 bash "${GUARD}" recommend >/dev/null 2>&1; then
  echo "MYSQL_MAX_CONNECTIONS 必须拒绝 0" >&2
  exit 1
fi

if HOST_MEMORY_TOTAL_BYTES=2147483648 HOST_GUARD_CONTAINER_MEMORY_MAX_USED_PERCENT=101 bash "${GUARD}" recommend >/dev/null 2>&1; then
  echo "容器内存告警阈值必须拒绝超过 100" >&2
  exit 1
fi

if HOST_MEMORY_TOTAL_BYTES=1073741824 bash "${GUARD}" recommend >/dev/null 2>&1; then
  echo "1GiB 主机应拒绝推荐上限" >&2
  exit 1
fi

if grep -E 'compose down|docker volume prune|docker system prune --volumes' "${GUARD}" "${ROOT}/scripts/cloud-install-host-guard-cron.sh" "${ROOT}/scripts/cloud-probe-health.sh" "${ROOT}/scripts/cloud-harden-host.sh" "${ROOT}/scripts/cloud-install-probe-cron.sh"; then
  echo "防护脚本不得包含破坏数据的清理命令" >&2
  exit 1
fi

if grep -E 'shicai\.tech|60\.205\.177\.93' "${GUARD}" "${ROOT}/scripts/cloud-probe-health.sh" "${ROOT}/scripts/cloud-install-probe-cron.sh" "${ROOT}/docker-compose.memory.yml" "${ROOT}/scripts/cloud-harden-host.sh"; then
  echo "防护脚本不得写死单一生产域名或 IP" >&2
  exit 1
fi

echo "cloud-host-guard tests ok"
