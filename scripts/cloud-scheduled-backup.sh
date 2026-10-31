#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="${APP_DIR:-/opt/random-token-studio/app}"
BACKUP_DIR="${BACKUP_DIR:-/opt/random-token-studio/backups}"
# shellcheck source=cloud-backup-policy.sh
. "${SCRIPT_DIR}/cloud-backup-policy.sh"
BACKUP_INTERVAL_DAYS="$(backup_interval_days)"
# shellcheck source=cloud-ops-lock.sh
. "${SCRIPT_DIR}/cloud-ops-lock.sh"

if [[ ! "${BACKUP_INTERVAL_DAYS}" =~ ^[1-9][0-9]*$ ]]; then
  echo "BACKUP_INTERVAL_DAYS 必须是正整数"
  exit 1
fi

acquire_ops_lock
trap release_ops_lock EXIT

read_status_field() {
  local file="$1"
  local key="$2"
  sed -n "s/^[[:space:]]*\"${key}\":[[:space:]]*//p" "${file}" | head -1 | sed 's/,$//; s/^"//; s/"$//'
}

utc_day_from_iso() {
  if [[ "$1" =~ ^([0-9]{4})-([0-9]{2})-([0-9]{2}) ]]; then
    printf '%s%s%s' "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}"
    return 0
  fi
  date -u -d "$1" +%Y%m%d 2>/dev/null || date -u -j -f "%Y-%m-%dT%H:%M:%SZ" "$1" +%Y%m%d 2>/dev/null
}

utc_epoch_from_day() {
  date -u -d "$1" +%s 2>/dev/null || date -u -j -f "%Y%m%d" "$1" +%s 2>/dev/null
}

utc_ymd_from_epoch() {
  date -u -d "@$1" +%Y%m%d 2>/dev/null || date -u -r "$1" +%Y%m%d 2>/dev/null
}

# 中文注释：跳过只看已确认成功的日期。有异地状态时以 ok/successfulAt 为准；本地有新归档但异地失败则不跳过。
latest_day=""
latest_label="异地成功"
status_file="${APP_DIR}/server-data/remote-backup-status.json"
if [[ -f "${status_file}" ]]; then
  remote_ok="$(read_status_field "${status_file}" ok)"
  remote_at="$(read_status_field "${status_file}" successfulAt)"
  if [[ "${remote_ok}" == "true" && -n "${remote_at}" && "${remote_at}" != "null" ]]; then
    latest_day="$(utc_day_from_iso "${remote_at}" || true)"
  fi
else
  local_status="${APP_DIR}/server-data/backup-status.json"
  if [[ -f "${local_status}" ]]; then
    local_at="$(read_status_field "${local_status}" successfulAt)"
    if [[ -n "${local_at}" && "${local_at}" != "null" ]]; then
      latest_day="$(utc_day_from_iso "${local_at}" || true)"
      latest_label="本地成功"
    fi
  fi
fi

if [[ "${latest_day}" =~ ^[0-9]{8}$ ]]; then
  latest_epoch="$(utc_epoch_from_day "${latest_day}")"
  today_epoch="$(utc_epoch_from_day "$(date -u +%Y%m%d)")"
  elapsed_days=$(((today_epoch - latest_epoch) / 86400))
  if ((elapsed_days < BACKUP_INTERVAL_DAYS)); then
    next_epoch=$((latest_epoch + BACKUP_INTERVAL_DAYS * 86400))
    echo "未到备份周期：最近${latest_label} ${latest_day}，下次 $(utc_ymd_from_epoch "${next_epoch}") 03:30"
    exit 0
  fi
fi

trap - EXIT
export OPS_LOCK_HELD
export OPS_LOCK_DIR
export OPS_LOCK_FILE
exec bash "${SCRIPT_DIR}/cloud-full-backup.sh"
