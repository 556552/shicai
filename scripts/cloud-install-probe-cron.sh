#!/usr/bin/env bash
set -euo pipefail

# 在维护机安装外网拨测。整机假死时服务器 cron 不会跑，必须从外面探。
# 用法：HEALTH_URL=https://example.com/api/health SSH_HOST=<可选IP> bash scripts/cloud-install-probe-cron.sh

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
HEALTH_URL="${HEALTH_URL:?请设置 HEALTH_URL，例如 https://example.com/api/health}"
SSH_HOST="${SSH_HOST:-}"
SSH_PORT="${SSH_PORT:-22}"
PROBE_CRON_SCHEDULE="${PROBE_CRON_SCHEDULE:-* * * * *}"
PROBE_CRON_LOG="${PROBE_CRON_LOG:-${PROJECT_DIR}/.probe-cron.log}"
MARKER="# random-token-studio-probe"

quote() {
  printf '%q' "$1"
}

job="${PROBE_CRON_SCHEDULE} cd $(quote "${PROJECT_DIR}") && HEALTH_URL=$(quote "${HEALTH_URL}") SSH_HOST=$(quote "${SSH_HOST}") SSH_PORT=$(quote "${SSH_PORT}") bash scripts/cloud-probe-health.sh >> $(quote "${PROBE_CRON_LOG}") 2>&1 ${MARKER}"
tmp_file="$(mktemp)"
trap 'rm -f "${tmp_file}"' EXIT

crontab -l 2>/dev/null | grep -vF "${MARKER}" | grep -vF 'scripts/cloud-probe-health.sh' > "${tmp_file}" || true
if [[ "${PROBE_CRON_SCHEDULE}" != "disabled" ]]; then
  echo "${job}" >> "${tmp_file}"
fi
crontab "${tmp_file}"

if [[ "${PROBE_CRON_SCHEDULE}" == "disabled" ]]; then
  echo "外网拨测定时任务已移除"
else
  echo "外网拨测已安装：${PROBE_CRON_SCHEDULE}"
  echo "HEALTH_URL=${HEALTH_URL}"
  echo "日志文件：${PROBE_CRON_LOG}"
fi
