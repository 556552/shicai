#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/random-token-studio/app}"
BACKUP_DIR="${BACKUP_DIR:-/opt/random-token-studio/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
BACKUP_REMOTE_DEST="${BACKUP_REMOTE_DEST:-}"
BACKUP_CRON_SCHEDULE="${BACKUP_CRON_SCHEDULE:-17 3 * * *}"
BACKUP_CRON_LOG="${BACKUP_CRON_LOG:-/opt/random-token-studio/backups/backup-cron.log}"
MARKER="# random-token-studio-backup"

quote() {
  printf '%q' "$1"
}

job="${BACKUP_CRON_SCHEDULE} cd $(quote "${APP_DIR}") && APP_DIR=$(quote "${APP_DIR}") BACKUP_DIR=$(quote "${BACKUP_DIR}") RETENTION_DAYS=$(quote "${RETENTION_DAYS}") BACKUP_REMOTE_DEST=$(quote "${BACKUP_REMOTE_DEST}") bash scripts/cloud-full-backup.sh >> $(quote "${BACKUP_CRON_LOG}") 2>&1 ${MARKER}"
tmp_file="$(mktemp)"
trap 'rm -f "${tmp_file}"' EXIT

crontab -l 2>/dev/null | grep -vF "${MARKER}" > "${tmp_file}" || true
echo "${job}" >> "${tmp_file}"
crontab "${tmp_file}"

echo "定时备份已安装：${BACKUP_CRON_SCHEDULE}"
echo "日志文件：${BACKUP_CRON_LOG}"
