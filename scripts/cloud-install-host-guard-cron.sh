#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/random-token-studio/app}"
HOST_GUARD_CRON_SCHEDULE="${HOST_GUARD_CRON_SCHEDULE:-*/5 * * * *}"
HOST_GUARD_CRON_LOG="${HOST_GUARD_CRON_LOG:-/opt/random-token-studio/backups/host-guard-cron.log}"
MARKER="# random-token-studio-host-guard"

quote() {
  printf '%q' "$1"
}

job="${HOST_GUARD_CRON_SCHEDULE} cd $(quote "${APP_DIR}") && APP_DIR=$(quote "${APP_DIR}") bash scripts/cloud-host-guard.sh check --repair >> $(quote "${HOST_GUARD_CRON_LOG}") 2>&1 ${MARKER}"
tmp_file="$(mktemp)"
trap 'rm -f "${tmp_file}"' EXIT

crontab -l 2>/dev/null | grep -vF "${MARKER}" | grep -vF 'scripts/cloud-host-guard.sh' > "${tmp_file}" || true
if [[ "${HOST_GUARD_CRON_SCHEDULE}" != "disabled" ]]; then
  echo "${job}" >> "${tmp_file}"
fi
crontab "${tmp_file}"

if [[ "${HOST_GUARD_CRON_SCHEDULE}" == "disabled" ]]; then
  echo "宿主机防护定时任务已移除"
else
  echo "宿主机防护已安装：${HOST_GUARD_CRON_SCHEDULE}"
  echo "日志文件：${HOST_GUARD_CRON_LOG}"
fi
