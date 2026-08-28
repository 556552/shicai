#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GUARD="${ROOT}/scripts/cloud-host-guard.sh"

out="$(HOST_MEMORY_TOTAL_BYTES=2147483648 HOST_MEMORY_RESERVE_MIB=512 bash "${GUARD}" recommend)"
echo "${out}" | grep -q '^DB_MEMORY_LIMIT=691m$'
echo "${out}" | grep -q '^APP_MEMORY_LIMIT=692m$'
echo "${out}" | grep -q '^CADDY_MEMORY_LIMIT=153m$'
echo "${out}" | grep -q '^MYSQL_INNODB_BUFFER_POOL_SIZE=414M$'
echo "${out}" | grep -q '^MYSQL_MAX_CONNECTIONS=80$'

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
