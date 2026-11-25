#!/usr/bin/env bash
set -euo pipefail

SSH_KEY="${CLOUD_SSH_KEY:?请设置 CLOUD_SSH_KEY}"
LOCAL_PORT="${LOCAL_DB_PORT:-3307}"
REMOTE_PORT="${REMOTE_DB_PORT:-3307}"
REMOTE_HOST="${CLOUD_HOST:?请设置 CLOUD_HOST}"
REMOTE_USER="${CLOUD_USER:?请设置 CLOUD_USER}"

echo "Cloud MySQL tunnel: 127.0.0.1:${LOCAL_PORT} -> ${REMOTE_HOST}:127.0.0.1:${REMOTE_PORT}"
echo "Keep this terminal open while developing."

ssh -i "$SSH_KEY" \
  -o IdentitiesOnly=yes \
  -o ExitOnForwardFailure=yes \
  -N \
  -L "${LOCAL_PORT}:127.0.0.1:${REMOTE_PORT}" \
  "${REMOTE_USER}@${REMOTE_HOST}"
