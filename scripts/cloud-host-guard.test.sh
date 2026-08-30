#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GUARD="${ROOT}/scripts/cloud-host-guard.sh"

out="$(HOST_MEMORY_TOTAL_BYTES=2147483648 HOST_MEMORY_RESERVE_MIB=512 bash "${GUARD}" recommend)"
echo "${out}" | grep -q '^DB_MEMORY_LIMIT=691m$'
echo "${out}" | grep -q '^APP_MEMORY_LIMIT=692m$'
echo "${out}" | grep -q '^CADDY_MEMORY_LIMIT=153m$'
echo "${out}" | grep -q '^MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB=128$'
echo "${out}" | grep -q '^MYSQL_INNODB_BUFFER_POOL_SIZE=384M$'
echo "${out}" | grep -q '^MYSQL_MAX_CONNECTIONS=80$'

# 1.6GiB 小规格主机的 295MiB 目标必须向下对齐为 256MiB，避免 MySQL 反向扩到 384MiB。
small_out="$(HOST_MEMORY_TOTAL_BYTES=$((1608 * 1024 * 1024)) HOST_MEMORY_RESERVE_MIB=512 bash "${GUARD}" recommend)"
echo "${small_out}" | grep -q '^DB_MEMORY_LIMIT=493m$'
echo "${small_out}" | grep -q '^MYSQL_INNODB_BUFFER_POOL_SIZE=256M$'

wide_alignment_out="$(HOST_MEMORY_TOTAL_BYTES=2147483648 MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB=256 bash "${GUARD}" recommend)"
echo "${wide_alignment_out}" | grep -q '^MYSQL_INNODB_BUFFER_POOL_SIZE=256M$'

if HOST_MEMORY_TOTAL_BYTES=2147483648 MYSQL_INNODB_BUFFER_POOL_ALIGNMENT_MIB=0 bash "${GUARD}" recommend >/dev/null 2>&1; then
  echo "缓冲池对齐单位必须是正整数" >&2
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
