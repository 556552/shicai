#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKUP_DIR="${BACKUP_DIR:-/opt/random-token-studio/backups}"
BACKUP_INTERVAL_DAYS="${BACKUP_INTERVAL_DAYS:-14}"

if [[ ! "${BACKUP_INTERVAL_DAYS}" =~ ^[1-9][0-9]*$ ]]; then
  echo "BACKUP_INTERVAL_DAYS 必须是正整数"
  exit 1
fi

latest_archive="$(find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'random_token_studio_full-*.tar.gz' -print 2>/dev/null | sort | tail -1 || true)"
if [[ -n "${latest_archive}" ]]; then
  latest_name="${latest_archive##*/}"
  latest_stamp="${latest_name#random_token_studio_full-}"
  latest_day="${latest_stamp%%-*}"
  if [[ "${latest_day}" =~ ^[0-9]{8}$ ]]; then
    latest_epoch="$(date -u -d "${latest_day}" +%s)"
    today_epoch="$(date -u -d "$(date +%Y%m%d)" +%s)"
    elapsed_days=$(((today_epoch - latest_epoch) / 86400))
    if ((elapsed_days < BACKUP_INTERVAL_DAYS)); then
      next_epoch=$((latest_epoch + BACKUP_INTERVAL_DAYS * 86400))
      echo "未到备份周期：最近备份 ${latest_day}，下次 $(date -u -d "@${next_epoch}" +%Y%m%d) 03:30"
      exit 0
    fi
  fi
fi

exec bash "${SCRIPT_DIR}/cloud-full-backup.sh"
