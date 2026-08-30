#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/random-token-studio/app}"
BACKUP_DIR="${BACKUP_DIR:-/opt/random-token-studio/backups}"
RESTORE_DRILL_LOG="${RESTORE_DRILL_LOG:-${BACKUP_DIR}/restore-drills.log}"
ARCHIVE_PATH="${1:-}"
EXTRACTED_DIR="${2:-}"

if [[ -z "${ARCHIVE_PATH}" ]]; then
  ARCHIVE_PATH="$(find "${BACKUP_DIR}" -maxdepth 1 -name 'random_token_studio_full-*.tar.gz' -print 2>/dev/null | sort | tail -1 || true)"
fi

if [[ -z "${ARCHIVE_PATH}" || ! -f "${ARCHIVE_PATH}" ]]; then
  echo "未找到备份文件"
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
archive_kb="$((($(wc -c < "${ARCHIVE_PATH}") + 1023) / 1024))"
available_kb="$(df -Pk "${APP_DIR}" | awk 'NR == 2 { print $4 }')"
initial_required_kb="$((archive_kb * 3 + 102400))"

if [[ "${available_kb}" -lt "${initial_required_kb}" ]]; then
  echo "磁盘空间不足：校验至少需要约 ${initial_required_kb} KB，可用 ${available_kb} KB"
  exit 1
fi

TMP_DIR="$(mktemp -d)"
cleanup() {
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT
METRICS_PATH="${TMP_DIR}/archive-metrics.txt"
"${SCRIPT_DIR}/cloud-verify-backup.sh" "${ARCHIVE_PATH}" "${EXTRACTED_DIR}" "${METRICS_PATH}"
outer_expanded_bytes="$(awk -F= '$1 == "outer_expanded_bytes" { print $2 }' "${METRICS_PATH}")"
restored_expanded_bytes="$(awk -F= '$1 == "restored_expanded_bytes" { print $2 }' "${METRICS_PATH}")"
if [[ ! "${outer_expanded_bytes}" =~ ^[0-9]+$ || ! "${restored_expanded_bytes}" =~ ^[0-9]+$ ]]; then
  echo "备份展开预算统计无效" >&2
  exit 1
fi
required_kb="$(((archive_kb * 1024 + outer_expanded_bytes + restored_expanded_bytes + 1024 * 1024 - 1) / 1024 + 102400))"

if [[ "${available_kb}" -lt "${required_kb}" ]]; then
  echo "磁盘空间不足：需要约 ${required_kb} KB，可用 ${available_kb} KB"
  exit 1
fi

mkdir -p "$(dirname "${RESTORE_DRILL_LOG}")"
printf '%s precheck_ok archive=%s required_kb=%s available_kb=%s\n' \
  "$(date -Is)" "${ARCHIVE_PATH}" "${required_kb}" "${available_kb}" >> "${RESTORE_DRILL_LOG}"

echo "恢复前预检查通过，已记录：${RESTORE_DRILL_LOG}"
