#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/random-token-studio/app}"
BACKUP_DIR="${BACKUP_DIR:-/opt/random-token-studio/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
DB_NAME="${DB_NAME:-random_token_studio}"
BACKUP_REMOTE_DEST="${BACKUP_REMOTE_DEST:-}"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
WORK_DIR="${BACKUP_DIR}/full-${TIMESTAMP}"
ARCHIVE_PATH="${BACKUP_DIR}/random_token_studio_full-${TIMESTAMP}.tar.gz"

compose() {
  if command -v docker-compose >/dev/null 2>&1; then
    docker-compose "$@"
  else
    docker compose "$@"
  fi
}

file_size() {
  if stat -c%s "$1" >/dev/null 2>&1; then
    stat -c%s "$1"
  else
    stat -f%z "$1"
  fi
}

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1"
  else
    shasum -a 256 "$1"
  fi
}

cleanup() {
  rm -rf "${WORK_DIR}"
}

trap cleanup EXIT

mkdir -p "${WORK_DIR}" "${BACKUP_DIR}"
cd "${APP_DIR}"

DB_CONTAINER="$(compose ps -q db)"
if [[ -z "${DB_CONTAINER}" ]]; then
  echo "未找到 MySQL 容器"
  exit 1
fi

docker exec "${DB_CONTAINER}" sh -lc \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -uroot --single-transaction --routines --triggers --events --no-tablespaces "$1"' \
  sh "${DB_NAME}" \
  | gzip > "${WORK_DIR}/random_token_studio.sql.gz"

tar -czf "${WORK_DIR}/server-data.tgz" server-data
cat > "${WORK_DIR}/manifest.txt" <<EOF
created_at=${TIMESTAMP}
app_dir=${APP_DIR}
db_name=${DB_NAME}
host=$(hostname)
sql_gzip_bytes=$(file_size "${WORK_DIR}/random_token_studio.sql.gz")
server_data_tgz_bytes=$(file_size "${WORK_DIR}/server-data.tgz")
EOF
tar -czf "${ARCHIVE_PATH}" -C "${WORK_DIR}" .
tar -tzf "${ARCHIVE_PATH}" >/dev/null
sha256_file "${ARCHIVE_PATH}" > "${ARCHIVE_PATH}.sha256"

if [[ -n "${BACKUP_REMOTE_DEST}" ]]; then
  if ! command -v rsync >/dev/null 2>&1; then
    echo "BACKUP_REMOTE_DEST 已配置，但 rsync 未安装"
    exit 1
  fi
  rsync -az "${ARCHIVE_PATH}" "${ARCHIVE_PATH}.sha256" "${BACKUP_REMOTE_DEST%/}/"
fi

find "${BACKUP_DIR}" -name 'random_token_studio_full-*.tar.gz' -mtime "+${RETENTION_DAYS}" -delete
find "${BACKUP_DIR}" -name 'random_token_studio_full-*.tar.gz.sha256' -mtime "+${RETENTION_DAYS}" -delete
echo "完整备份已生成：${ARCHIVE_PATH}"
echo "校验文件已生成：${ARCHIVE_PATH}.sha256"
