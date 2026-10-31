#!/usr/bin/env bash

# cron 安装与运行从同一部署 .env 读取周期；显式环境变量仍有优先级。
backup_interval_days() {
  local interval="${BACKUP_INTERVAL_DAYS:-}"
  if [[ -z "${interval}" && -f "${APP_DIR}/.env" ]]; then
    interval="$(. "${APP_DIR}/.env"; printf '%s' "${BACKUP_INTERVAL_DAYS:-14}")"
  fi
  interval="${interval:-14}"
  if [[ ! "${interval}" =~ ^[1-9][0-9]*$ ]]; then
    echo "BACKUP_INTERVAL_DAYS 必须是正整数" >&2
    return 1
  fi
  printf '%s' "${interval}"
}