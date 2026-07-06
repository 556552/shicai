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

# 中文注释：是什么：Docker Compose 兼容调用函数；为什么：生产环境可能使用新版 docker compose 或旧版 docker-compose；用处：统一执行数据库容器查询等备份命令；目的：让完整备份脚本适配不同服务器 Compose 安装方式。
compose() {
  if command -v docker-compose >/dev/null 2>&1; then
    docker-compose "$@"
  else
    docker compose "$@"
  fi
}

# 中文注释：是什么：跨平台文件大小读取函数；为什么：Linux 和 macOS 的 stat 参数不同，备份清单需要稳定记录产物大小；用处：返回指定文件的字节数；目的：让 manifest 在不同运维环境下都能生成可核对的容量信息。
file_size() {
  if stat -c%s "$1" >/dev/null 2>&1; then
    stat -c%s "$1"
  else
    stat -f%z "$1"
  fi
}

# 中文注释：是什么：跨平台 SHA256 计算函数；为什么：不同系统可能提供 sha256sum 或 shasum；用处：为完整备份归档生成校验值；目的：支持后续校验和恢复演练确认归档未损坏。
sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1"
  else
    shasum -a 256 "$1"
  fi
}

# 中文注释：是什么：完整备份工作目录清理函数；为什么：备份过程中会生成 SQL、资源包和清单临时文件；用处：脚本退出时删除本次备份的工作目录；目的：只保留最终归档和校验文件，避免临时文件占用磁盘。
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

mkdir -p server-data
cat > server-data/backup-status.json <<EOF
{
  "kind": "full",
  "successfulAt": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")",
  "archivePath": "${ARCHIVE_PATH}",
  "checksumPath": "${ARCHIVE_PATH}.sha256",
  "archiveBytes": $(file_size "${ARCHIVE_PATH}"),
  "sqlGzipBytes": $(file_size "${WORK_DIR}/random_token_studio.sql.gz"),
  "serverDataBytes": $(file_size "${WORK_DIR}/server-data.tgz")
}
EOF

find "${BACKUP_DIR}" -name 'random_token_studio_full-*.tar.gz' -mtime "+${RETENTION_DAYS}" -delete
find "${BACKUP_DIR}" -name 'random_token_studio_full-*.tar.gz.sha256' -mtime "+${RETENTION_DAYS}" -delete
echo "完整备份已生成：${ARCHIVE_PATH}"
echo "校验文件已生成：${ARCHIVE_PATH}.sha256"
