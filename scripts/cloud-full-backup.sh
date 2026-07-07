#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/random-token-studio/app}"
BACKUP_DIR="${BACKUP_DIR:-/opt/random-token-studio/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
RECYCLE_BIN_RETENTION_DAYS="${RECYCLE_BIN_RETENTION_DAYS:-${RETENTION_DAYS}}"
DB_NAME="${DB_NAME:-random_token_studio}"
BACKUP_REMOTE_DEST="${BACKUP_REMOTE_DEST:-}"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
WORK_DIR="${BACKUP_DIR}/full-${TIMESTAMP}"
ARCHIVE_PATH="${BACKUP_DIR}/random_token_studio_full-${TIMESTAMP}.tar.gz"
PURGE_CANDIDATE_PATHS="${WORK_DIR}/recycle-bin-candidate-paths.txt"
ACTIVE_MEDIA_PATHS="${WORK_DIR}/active-media-paths.txt"
PURGE_MEDIA_PATHS="${WORK_DIR}/recycle-bin-purge-paths.txt"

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

# 中文注释：是什么：异地备份状态写入函数；为什么：运维面板需要展示最近一次远端上传是否成功；用处：rsync 成功或失败后记录 server-data/remote-backup-status.json；目的：让备份监控不依赖解析 cron 日志。
write_remote_backup_status() {
  local ok="$1"
  local message="$2"
  local successful_at="${3:-}"
  mkdir -p server-data
  REMOTE_STATUS_OK="${ok}" \
  REMOTE_STATUS_MESSAGE="${message}" \
  REMOTE_STATUS_SUCCESSFUL_AT="${successful_at}" \
  REMOTE_STATUS_DESTINATION="${BACKUP_REMOTE_DEST}" \
  node --input-type=module <<'NODE'
import { writeFileSync } from 'node:fs'

const destination = process.env.REMOTE_STATUS_DESTINATION || ''
const payload = {
  enabled: Boolean(destination),
  ok: process.env.REMOTE_STATUS_OK === 'true',
  provider: 'rsync',
  destination,
  successfulAt: process.env.REMOTE_STATUS_SUCCESSFUL_AT || null,
  checkedAt: new Date().toISOString(),
  message: process.env.REMOTE_STATUS_MESSAGE || '',
}
writeFileSync('server-data/remote-backup-status.json', `${JSON.stringify(payload, null, 2)}\n`)
NODE
}

mysql_batch() {
  docker exec -i "${DB_CONTAINER}" sh -lc 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot --batch --skip-column-names "$1"' sh "${DB_NAME}"
}

mysql_exec() {
  docker exec -i "${DB_CONTAINER}" sh -lc 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot "$1"' sh "${DB_NAME}"
}

# 中文注释：是什么：完整备份工作目录清理函数；为什么：备份过程中会生成 SQL、资源包和清单临时文件；用处：脚本退出时删除本次备份的工作目录；目的：只保留最终归档和校验文件，避免临时文件占用磁盘。
cleanup() {
  rm -rf "${WORK_DIR}"
}

trap cleanup EXIT

# 中文注释：是什么：回收站清理函数；为什么：完整备份已经保存软删除数据，备份后可按保留期释放回收站占用；用处：清理过期软删除记录及不再被引用的素材媒体文件；目的：让数据保留策略统一由服务器备份脚本控制。
purge_recycle_bin() {
  if [[ "${RECYCLE_BIN_RETENTION_DAYS}" == "disabled" ]]; then
    echo "回收站清理已关闭"
    return
  fi
  if [[ ! "${RECYCLE_BIN_RETENTION_DAYS}" =~ ^[0-9]+$ ]]; then
    echo "RECYCLE_BIN_RETENTION_DAYS 必须是非负整数或 disabled"
    exit 1
  fi

  mysql_batch <<SQL | sort -u > "${PURGE_CANDIDATE_PATHS}"
SET @recycle_bin_cutoff = DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ${RECYCLE_BIN_RETENTION_DAYS} DAY);
SELECT file_path FROM (
  SELECT a.file_path
  FROM material_assets a
  INNER JOIN material_items i ON i.id = a.item_id
  LEFT JOIN material_groups g ON g.id = i.group_id
  WHERE (i.deleted_at IS NOT NULL AND i.deleted_at < @recycle_bin_cutoff)
     OR (g.deleted_at IS NOT NULL AND g.deleted_at < @recycle_bin_cutoff)
  UNION ALL
  SELECT a.thumbnail_path AS file_path
  FROM material_assets a
  INNER JOIN material_items i ON i.id = a.item_id
  LEFT JOIN material_groups g ON g.id = i.group_id
  WHERE a.thumbnail_path IS NOT NULL
    AND ((i.deleted_at IS NOT NULL AND i.deleted_at < @recycle_bin_cutoff)
      OR (g.deleted_at IS NOT NULL AND g.deleted_at < @recycle_bin_cutoff))
  UNION ALL
  SELECT a.file_path
  FROM generation_history_assets a
  INNER JOIN generation_history h ON h.id = a.history_id
  WHERE h.deleted_at IS NOT NULL AND h.deleted_at < @recycle_bin_cutoff
  UNION ALL
  SELECT a.thumbnail_path AS file_path
  FROM generation_history_assets a
  INNER JOIN generation_history h ON h.id = a.history_id
  WHERE a.thumbnail_path IS NOT NULL AND h.deleted_at IS NOT NULL AND h.deleted_at < @recycle_bin_cutoff
) recycle_media_paths
WHERE file_path IS NOT NULL AND file_path <> '';
SQL

  mysql_exec <<SQL
SET @recycle_bin_cutoff = DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ${RECYCLE_BIN_RETENTION_DAYS} DAY);
START TRANSACTION;
DELETE it FROM item_tags it
INNER JOIN material_items i ON i.id = it.item_id
LEFT JOIN material_groups g ON g.id = i.group_id
WHERE it.target_type = 'material'
  AND ((i.deleted_at IS NOT NULL AND i.deleted_at < @recycle_bin_cutoff)
    OR (g.deleted_at IS NOT NULL AND g.deleted_at < @recycle_bin_cutoff));
DELETE it FROM item_tags it
INNER JOIN quote_items q ON q.id = it.item_id
LEFT JOIN quote_groups g ON g.id = q.group_id
WHERE it.target_type = 'quote'
  AND ((q.deleted_at IS NOT NULL AND q.deleted_at < @recycle_bin_cutoff)
    OR (g.deleted_at IS NOT NULL AND g.deleted_at < @recycle_bin_cutoff));
DELETE FROM generation_history WHERE deleted_at IS NOT NULL AND deleted_at < @recycle_bin_cutoff;
DELETE FROM material_items WHERE deleted_at IS NOT NULL AND deleted_at < @recycle_bin_cutoff;
DELETE FROM material_groups WHERE deleted_at IS NOT NULL AND deleted_at < @recycle_bin_cutoff;
DELETE FROM quote_items WHERE deleted_at IS NOT NULL AND deleted_at < @recycle_bin_cutoff;
DELETE FROM quote_groups WHERE deleted_at IS NOT NULL AND deleted_at < @recycle_bin_cutoff;
COMMIT;
SQL

  mysql_batch <<'SQL' | sort -u > "${ACTIVE_MEDIA_PATHS}"
SELECT file_path FROM (
  SELECT file_path FROM material_assets
  UNION ALL
  SELECT thumbnail_path AS file_path FROM material_assets WHERE thumbnail_path IS NOT NULL
  UNION ALL
  SELECT file_path FROM generation_history_assets
  UNION ALL
  SELECT thumbnail_path AS file_path FROM generation_history_assets WHERE thumbnail_path IS NOT NULL
  UNION ALL
  SELECT file_path FROM background_assets
  UNION ALL
  SELECT thumbnail_path AS file_path FROM background_assets WHERE thumbnail_path IS NOT NULL
) active_media_paths
WHERE file_path IS NOT NULL AND file_path <> '';
SQL

  comm -23 "${PURGE_CANDIDATE_PATHS}" "${ACTIVE_MEDIA_PATHS}" > "${PURGE_MEDIA_PATHS}"
  local removed_files=0
  while IFS= read -r file_path; do
    [[ -z "${file_path}" ]] && continue
    case "${file_path}" in
      uploads/materials/*) ;;
      *) echo "跳过非素材媒体路径：${file_path}"; continue ;;
    esac
    case "${file_path}" in
      *../*|../*|*/..|..) echo "跳过不安全媒体路径：${file_path}"; continue ;;
    esac
    if [[ -f "server-data/${file_path}" ]]; then
      rm -f -- "server-data/${file_path}"
      removed_files=$((removed_files + 1))
    fi
  done < "${PURGE_MEDIA_PATHS}"
  echo "回收站已清理：超过 ${RECYCLE_BIN_RETENTION_DAYS} 天；媒体文件 ${removed_files} 个"
}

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
    write_remote_backup_status false "BACKUP_REMOTE_DEST 已配置，但 rsync 未安装"
    exit 1
  fi
  if rsync -az "${ARCHIVE_PATH}" "${ARCHIVE_PATH}.sha256" "${BACKUP_REMOTE_DEST%/}/"; then
    write_remote_backup_status true "异地备份上传成功" "$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
  else
    write_remote_backup_status false "异地备份上传失败"
    exit 1
  fi
fi

purge_recycle_bin

find "${BACKUP_DIR}" -name 'random_token_studio_full-*.tar.gz' -mtime "+${RETENTION_DAYS}" -delete
find "${BACKUP_DIR}" -name 'random_token_studio_full-*.tar.gz.sha256' -mtime "+${RETENTION_DAYS}" -delete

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
echo "完整备份已生成：${ARCHIVE_PATH}"
echo "校验文件已生成：${ARCHIVE_PATH}.sha256"
