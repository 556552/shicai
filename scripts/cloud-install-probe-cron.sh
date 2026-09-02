#!/usr/bin/env bash
set -euo pipefail

# 在维护机安装外网拨测。整机假死时服务器 cron 不会跑，必须从外面探。
# 用法：HEALTH_URL=https://example.com/api/health SSH_HOST=<可选IP> bash scripts/cloud-install-probe-cron.sh

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PROBE_SCRIPT_PATH="${PROBE_SCRIPT_PATH:-${PROJECT_DIR}/scripts/cloud-probe-health.sh}"
HEALTH_URL="${HEALTH_URL:?请设置 HEALTH_URL，例如 https://example.com/api/health}"
SSH_HOST="${SSH_HOST:-}"
SSH_PORT="${SSH_PORT:-22}"
PROBE_CRON_SCHEDULE="${PROBE_CRON_SCHEDULE:-* * * * *}"
PROBE_CRON_LOG="${PROBE_CRON_LOG:-${PROJECT_DIR}/.probe-cron.log}"
PROBE_ALERT_MIN_INTERVAL_MS="${PROBE_ALERT_MIN_INTERVAL_MS:-3600000}"
PROBE_STATE_FILE="${PROBE_STATE_FILE:-${TMPDIR:-/tmp}/random-token-studio-probe-alert-state.json}"
OPS_ALERT_WEBHOOK_URL_FILE="${OPS_ALERT_WEBHOOK_URL_FILE:-}"
MARKER="# random-token-studio-probe"

if [[ ! -r "${PROBE_SCRIPT_PATH}" ]]; then
  echo "外网拨测脚本不可读：${PROBE_SCRIPT_PATH}" >&2
  exit 1
fi

if [[ -n "${OPS_ALERT_WEBHOOK_URL_FILE}" && ! -r "${OPS_ALERT_WEBHOOK_URL_FILE}" ]]; then
  echo "运维告警 Webhook 文件不可读：${OPS_ALERT_WEBHOOK_URL_FILE}" >&2
  exit 1
fi
if [[ -n "${OPS_ALERT_WEBHOOK_URL_FILE}" ]]; then
  webhook_file_mode="$(stat -f '%Lp' "${OPS_ALERT_WEBHOOK_URL_FILE}" 2>/dev/null || stat -c '%a' "${OPS_ALERT_WEBHOOK_URL_FILE}" 2>/dev/null || true)"
  if [[ ! "${webhook_file_mode}" =~ ^[0-7]+$ ]] || (( 8#${webhook_file_mode} & 077 )); then
    echo "运维告警 Webhook 文件权限必须为 0600：${OPS_ALERT_WEBHOOK_URL_FILE}" >&2
    exit 1
  fi
fi

quote() {
  printf '%q' "$1"
}

job="${PROBE_CRON_SCHEDULE} HEALTH_URL=$(quote "${HEALTH_URL}") SSH_HOST=$(quote "${SSH_HOST}") SSH_PORT=$(quote "${SSH_PORT}") PROBE_ALERT_MIN_INTERVAL_MS=$(quote "${PROBE_ALERT_MIN_INTERVAL_MS}") PROBE_STATE_FILE=$(quote "${PROBE_STATE_FILE}") OPS_ALERT_WEBHOOK_URL_FILE=$(quote "${OPS_ALERT_WEBHOOK_URL_FILE}") bash $(quote "${PROBE_SCRIPT_PATH}") >> $(quote "${PROBE_CRON_LOG}") 2>&1 ${MARKER}"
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
