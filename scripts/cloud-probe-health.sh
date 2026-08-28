#!/usr/bin/env bash
set -euo pipefail

# 在维护机或独立拨测机上检查公开健康接口；宿主机假死时内部 cron 不会跑，必须从外面探。
# 用法：HEALTH_URL=https://example.com/api/health bash scripts/cloud-probe-health.sh
# 可选 SSH_HOST 只探测 banner，不登录。

HEALTH_URL="${HEALTH_URL:-}"
SSH_HOST="${SSH_HOST:-}"
SSH_PORT="${SSH_PORT:-22}"
CONNECT_TIMEOUT_SECONDS="${CONNECT_TIMEOUT_SECONDS:-8}"
PROBE_ALERT_MIN_INTERVAL_MS="${PROBE_ALERT_MIN_INTERVAL_MS:-3600000}"
PROBE_STATE_FILE="${PROBE_STATE_FILE:-${TMPDIR:-/tmp}/random-token-studio-probe-alert-state.json}"

if [[ -z "${HEALTH_URL}" ]]; then
  echo "请设置 HEALTH_URL，例如 HEALTH_URL=https://example.com/api/health" >&2
  exit 1
fi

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
  banner=""
  if command -v nc >/dev/null 2>&1; then
    set +e
    banner="$(nc -w "${CONNECT_TIMEOUT_SECONDS}" "${SSH_HOST}" "${SSH_PORT}" </dev/null 2>/dev/null | head -c 8)"
    set -e
  fi
  if [[ "${banner}" != SSH* ]]; then
    alerts+=("ssh_banner_timeout:${SSH_HOST}:${SSH_PORT} 未返回 SSH banner")
  fi
fi

if ((${#alerts[@]} == 0)); then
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

if [[ -n "${OPS_ALERT_WEBHOOK_URL:-}" ]]; then
  now_ms="$(date +%s)000"
  last_ms=0
  if [[ -f "${PROBE_STATE_FILE}" ]]; then
    last_ms="$(sed -n 's/.*"sentAtMs":[[:space:]]*\([0-9][0-9]*\).*/\1/p' "${PROBE_STATE_FILE}" | head -1)"
    last_ms="${last_ms:-0}"
  fi
  if ! [[ "${last_ms}" =~ ^[0-9]+$ ]] || (( now_ms - last_ms >= PROBE_ALERT_MIN_INTERVAL_MS )); then
    curl -fsS --max-time 5 -H 'content-type: application/json' -d "${payload}" "${OPS_ALERT_WEBHOOK_URL}" >/dev/null || true
    printf '{"sentAtMs":%s}\n' "${now_ms}" > "${PROBE_STATE_FILE}"
  fi
fi

exit 1
