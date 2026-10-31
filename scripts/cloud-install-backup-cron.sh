#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/random-token-studio/app}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=cloud-backup-policy.sh
. "${SCRIPT_DIR}/cloud-backup-policy.sh"
BACKUP_DIR="${BACKUP_DIR:-/opt/random-token-studio/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
BACKUP_KEEP_COUNT="${BACKUP_KEEP_COUNT:-14}"
# 未显式指定时保留空值，让 cron 每次运行读取 .env 的最新周期。
BACKUP_INTERVAL_DAYS="${BACKUP_INTERVAL_DAYS:-}"
OPS_LOCK_FILE="${OPS_LOCK_FILE:-}"
backup_interval_days >/dev/null
RECYCLE_BIN_RETENTION_DAYS="${RECYCLE_BIN_RETENTION_DAYS:-${RETENTION_DAYS}}"
DB_NAME="${DB_NAME:-random_token_studio}"
RESTORE_DRILL_DB="${RESTORE_DRILL_DB:-random_token_studio_restore_drill}"
RESTORE_DRILL_MYSQL_IMAGE="${RESTORE_DRILL_MYSQL_IMAGE:-${MYSQL_IMAGE:-}}"
BACKUP_REMOTE_DEST="${BACKUP_REMOTE_DEST:-}"
BACKUP_RSYNC_RSH="${BACKUP_RSYNC_RSH:-}"
BACKUP_QUIESCE_SERVICE="${BACKUP_QUIESCE_SERVICE:-app}"
BACKUP_APP_STOP_TIMEOUT_SECONDS="${BACKUP_APP_STOP_TIMEOUT_SECONDS:-135}"
BACKUP_ARCHIVE_MAX_ENTRIES="${BACKUP_ARCHIVE_MAX_ENTRIES:-200000}"
BACKUP_ARCHIVE_MAX_ENTRY_BYTES="${BACKUP_ARCHIVE_MAX_ENTRY_BYTES:-8589934592}"
BACKUP_ARCHIVE_MAX_EXPANDED_BYTES="${BACKUP_ARCHIVE_MAX_EXPANDED_BYTES:-34359738368}"
BACKUP_CRON_SCHEDULE="${BACKUP_CRON_SCHEDULE:-30 3 * * *}"
RESTORE_DRILL_CRON_SCHEDULE="${RESTORE_DRILL_CRON_SCHEDULE:-47 4 * * 0}"
BACKUP_CRON_LOG="${BACKUP_CRON_LOG:-/opt/random-token-studio/backups/backup-cron.log}"
RESTORE_DRILL_CRON_LOG="${RESTORE_DRILL_CRON_LOG:-/opt/random-token-studio/backups/restore-drill-cron.log}"
MARKER="# random-token-studio-backup"

quote() {
  printf '%q' "$1"
}

backup_job="${BACKUP_CRON_SCHEDULE} cd $(quote "${APP_DIR}") && APP_DIR=$(quote "${APP_DIR}") BACKUP_DIR=$(quote "${BACKUP_DIR}") RETENTION_DAYS=$(quote "${RETENTION_DAYS}") BACKUP_KEEP_COUNT=$(quote "${BACKUP_KEEP_COUNT}") BACKUP_INTERVAL_DAYS=$(quote "${BACKUP_INTERVAL_DAYS}") OPS_LOCK_FILE=$(quote "${OPS_LOCK_FILE}") RECYCLE_BIN_RETENTION_DAYS=$(quote "${RECYCLE_BIN_RETENTION_DAYS}") DB_NAME=$(quote "${DB_NAME}") BACKUP_REMOTE_DEST=$(quote "${BACKUP_REMOTE_DEST}") BACKUP_RSYNC_RSH=$(quote "${BACKUP_RSYNC_RSH}") BACKUP_QUIESCE_SERVICE=$(quote "${BACKUP_QUIESCE_SERVICE}") BACKUP_APP_STOP_TIMEOUT_SECONDS=$(quote "${BACKUP_APP_STOP_TIMEOUT_SECONDS}") BACKUP_ARCHIVE_MAX_ENTRIES=$(quote "${BACKUP_ARCHIVE_MAX_ENTRIES}") BACKUP_ARCHIVE_MAX_ENTRY_BYTES=$(quote "${BACKUP_ARCHIVE_MAX_ENTRY_BYTES}") BACKUP_ARCHIVE_MAX_EXPANDED_BYTES=$(quote "${BACKUP_ARCHIVE_MAX_EXPANDED_BYTES}") bash scripts/cloud-scheduled-backup.sh >> $(quote "${BACKUP_CRON_LOG}") 2>&1 ${MARKER}"
restore_drill_job="${RESTORE_DRILL_CRON_SCHEDULE} cd $(quote "${APP_DIR}") && APP_DIR=$(quote "${APP_DIR}") BACKUP_DIR=$(quote "${BACKUP_DIR}") DB_NAME=$(quote "${DB_NAME}") RESTORE_DRILL_DB=$(quote "${RESTORE_DRILL_DB}") RESTORE_DRILL_MYSQL_IMAGE=$(quote "${RESTORE_DRILL_MYSQL_IMAGE}") BACKUP_ARCHIVE_MAX_ENTRIES=$(quote "${BACKUP_ARCHIVE_MAX_ENTRIES}") BACKUP_ARCHIVE_MAX_ENTRY_BYTES=$(quote "${BACKUP_ARCHIVE_MAX_ENTRY_BYTES}") BACKUP_ARCHIVE_MAX_EXPANDED_BYTES=$(quote "${BACKUP_ARCHIVE_MAX_EXPANDED_BYTES}") bash scripts/cloud-restore-drill.sh >> $(quote "${RESTORE_DRILL_CRON_LOG}") 2>&1 ${MARKER}"
tmp_file="$(mktemp)"
trap 'rm -f "${tmp_file}"' EXIT

# 同一主机只保留安装器管理的一条完整备份任务，并兼容清理旧版无 marker 的任务。
crontab -l 2>/dev/null | grep -vF "${MARKER}" | grep -vF 'scripts/cloud-full-backup.sh' | grep -vF 'scripts/cloud-scheduled-backup.sh' > "${tmp_file}" || true
echo "${backup_job}" >> "${tmp_file}"
if [[ -n "${RESTORE_DRILL_CRON_SCHEDULE}" && "${RESTORE_DRILL_CRON_SCHEDULE}" != "disabled" ]]; then
  echo "${restore_drill_job}" >> "${tmp_file}"
fi
crontab "${tmp_file}"

echo "定时备份已安装：${BACKUP_CRON_SCHEDULE}"
echo "日志文件：${BACKUP_CRON_LOG}"
if [[ -n "${RESTORE_DRILL_CRON_SCHEDULE}" && "${RESTORE_DRILL_CRON_SCHEDULE}" != "disabled" ]]; then
  echo "恢复演练已安装：${RESTORE_DRILL_CRON_SCHEDULE}"
  echo "恢复演练日志：${RESTORE_DRILL_CRON_LOG}"
fi
