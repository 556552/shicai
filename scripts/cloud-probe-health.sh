#!/usr/bin/env bash
set -euo pipefail
umask 077

# 在维护机或独立拨测机上检查公开健康接口；宿主机假死时内部 cron 不会跑，必须从外面探。
# 用法：HEALTH_URL=https://example.com/api/health bash scripts/cloud-probe-health.sh
# 可选 SSH_HOST 只探测 banner，不登录。

HEALTH_URL="${HEALTH_URL:-}"
SSH_HOST="${SSH_HOST:-}"
SSH_PORT="${SSH_PORT:-22}"
CONNECT_TIMEOUT_SECONDS="${CONNECT_TIMEOUT_SECONDS:-8}"
PROBE_ALERT_MIN_INTERVAL_MS="${PROBE_ALERT_MIN_INTERVAL_MS:-3600000}"
PROBE_STATE_FILE="${PROBE_STATE_FILE:-${TMPDIR:-/tmp}/random-token-studio-probe-alert-state.json}"
OPS_ALERT_WEBHOOK_URL_FILE="${OPS_ALERT_WEBHOOK_URL_FILE:-}"

if [[ -z "${HEALTH_URL}" ]]; then
  echo "请设置 HEALTH_URL，例如 HEALTH_URL=https://example.com/api/health" >&2
  exit 1
fi

read_state_value() {
  local key="$1"
  [[ -f "${PROBE_STATE_FILE}" ]] || return 0
  case "${key}" in
    status) sed -n 's/.*"status":[[:space:]]*"\([^"]*\)".*/\1/p' "${PROBE_STATE_FILE}" | head -1 ;;
    sentAtMs) sed -n 's/.*"sentAtMs":[[:space:]]*\([0-9][0-9]*\).*/\1/p' "${PROBE_STATE_FILE}" | head -1 ;;
  esac
}

write_probe_state() {
  local status="$1" sent_at_ms="$2"
  mkdir -p "$(dirname "${PROBE_STATE_FILE}")"
  printf '{"status":"%s","sentAtMs":%s}\n' "${status}" "${sent_at_ms}" > "${PROBE_STATE_FILE}"
}

resolve_webhook_url() {
  if [[ -n "${OPS_ALERT_WEBHOOK_URL:-}" ]]; then
    printf '%s' "${OPS_ALERT_WEBHOOK_URL}"
    return 0
  fi
  [[ -n "${OPS_ALERT_WEBHOOK_URL_FILE}" ]] || return 0
  if [[ ! -r "${OPS_ALERT_WEBHOOK_URL_FILE}" ]]; then
    echo "运维告警 Webhook 文件不可读：${OPS_ALERT_WEBHOOK_URL_FILE}" >&2
    return 1
  fi
  head -1 "${OPS_ALERT_WEBHOOK_URL_FILE}"
}

send_webhook() {
  local payload="$1" url="$2"
  curl -fsS --max-time 5 -H 'content-type: application/json' -d "${payload}" "${url}" >/dev/null
}

previous_status="$(read_state_value status)"
previous_sent_at_ms="$(read_state_value sentAtMs)"
previous_sent_at_ms="${previous_sent_at_ms:-0}"
webhook_url="$(resolve_webhook_url || true)"

alerts=()

http_body="$(mktemp)"
trap 'rm -f "${http_body}"' EXIT
http_code="000"
http_err=""
if command -v curl >/dev/null 2>&1; then
  set +e
  http_code="$(curl -sS -o "${http_body}" -w '%{http_code}' --connect-timeout "${CONNECT_TIMEOUT_SECONDS}" --max-time "${CONNECT_TIMEOUT_SECONDS}" "${HEALTH_URL}" 2>"${http_body}.err")"
  curl_status=$?
  set -e
  if [[ -s "${http_body}.err" ]]; then
    http_err="$(tr '\n' ' ' < "${http_body}.err")"
  fi
  rm -f "${http_body}.err"
  if (( curl_status != 0 )) || [[ "${http_code}" != "200" ]]; then
    alerts+=("health_unreachable:HTTP ${http_code} ${http_err}")
  else
    if ! python3 -c 'import json,sys; data=json.load(open(sys.argv[1], encoding="utf-8")); sys.exit(0 if data.get("ok") is True else 1)' "${http_body}" 2>/dev/null; then
      alerts+=("health_unhealthy:健康接口未返回 ok=true")
    fi
  fi
else
  echo "需要 curl" >&2
  exit 1
fi

if [[ -n "${SSH_HOST}" ]]; then
  ssh_probe_ok=0
  if command -v ssh-keyscan >/dev/null 2>&1; then
    # 消费全部主机密钥，避免 grep 提前退出触发 pipefail 下的 SIGPIPE 误报。
    if ssh-keyscan -T "${CONNECT_TIMEOUT_SECONDS}" -p "${SSH_PORT}" "${SSH_HOST}" 2>/dev/null | grep -v '^#' >/dev/null; then
      ssh_probe_ok=1
    fi
  elif command -v nc >/dev/null 2>&1; then
    banner=""
    set +e
    banner="$(nc -w "${CONNECT_TIMEOUT_SECONDS}" "${SSH_HOST}" "${SSH_PORT}" </dev/null 2>/dev/null | head -c 8)"
    set -e
    if [[ "${banner}" == SSH* ]]; then ssh_probe_ok=1; fi
  fi
  if [[ "${ssh_probe_ok}" != "1" ]]; then
    alerts+=("ssh_banner_timeout:${SSH_HOST}:${SSH_PORT} 未返回 SSH banner")
  fi
fi

if ((${#alerts[@]} == 0)); then
  if [[ "${previous_status}" == "failed" ]]; then
    recovery_payload='{"service":"random-token-studio","source":"external-probe","alerts":[{"code":"probe_recovered","level":"info","message":"外网健康接口与 SSH 拨测已恢复"}]}'
    if [[ -z "${webhook_url}" ]] || send_webhook "${recovery_payload}" "${webhook_url}"; then
      write_probe_state healthy 0
      echo "probe-recovered ${HEALTH_URL}"
    else
      echo "拨测已恢复，但恢复通知发送失败；下次拨测将重试" >&2
    fi
  fi
  echo "probe-ok ${HEALTH_URL}"
  exit 0
fi

payload='{"service":"random-token-studio","source":"external-probe","alerts":['
first=1
for line in "${alerts[@]}"; do
  code="${line%%:*}"
  message="${line#*:}"
  if (( first )); then
    first=0
  else
    payload+=','
  fi
  payload+="$(printf '{"code":"%s","level":"critical","message":"%s"}' "${code}" "${message//\"/\\\"}")"
done
payload+=']}'
echo "${payload}"

now_ms="$(date +%s)000"
sent_at_ms="${previous_sent_at_ms}"
if [[ -n "${webhook_url}" ]] \
  && { [[ "${previous_status}" != "failed" ]] || ! [[ "${previous_sent_at_ms}" =~ ^[0-9]+$ ]] \
    || (( now_ms - previous_sent_at_ms >= PROBE_ALERT_MIN_INTERVAL_MS )); }; then
  if send_webhook "${payload}" "${webhook_url}"; then
    sent_at_ms="${now_ms}"
  fi
fi
write_probe_state failed "${sent_at_ms:-0}"

exit 1
