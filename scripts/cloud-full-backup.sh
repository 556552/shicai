#!/usr/bin/env bash
set -euo pipefail
umask 077

APP_DIR="${APP_DIR:-/opt/random-token-studio/app}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=cloud-ops-lock.sh
. "${SCRIPT_DIR}/cloud-ops-lock.sh"
BACKUP_DIR="${BACKUP_DIR:-/opt/random-token-studio/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
BACKUP_KEEP_COUNT="${BACKUP_KEEP_COUNT:-14}"
RECYCLE_BIN_RETENTION_DAYS="${RECYCLE_BIN_RETENTION_DAYS:-${RETENTION_DAYS}}"
DB_NAME="${DB_NAME:-random_token_studio}"
BACKUP_REMOTE_DEST="${BACKUP_REMOTE_DEST:-}"
BACKUP_RSYNC_RSH="${BACKUP_RSYNC_RSH:-}"
BACKUP_QUIESCE_SERVICE="${BACKUP_QUIESCE_SERVICE:-app}"
BACKUP_APP_STOP_TIMEOUT_SECONDS="${BACKUP_APP_STOP_TIMEOUT_SECONDS:-135}"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
ARCHIVE_PATH="${BACKUP_DIR}/random_token_studio_full-${TIMESTAMP}.tar.gz"
WORK_DIR=""
PURGE_CANDIDATE_PATHS=""
ACTIVE_MEDIA_PATHS=""
PURGE_MEDIA_PATHS=""
STAGED_ARCHIVE_PATH=""
STAGED_CHECKSUM_PATH=""
APP_WAS_RUNNING=0
APP_RESTART_REQUIRED=0
ARCHIVE_PUBLISHED=0
CHECKSUM_PUBLISHED=0

compose() {
  if docker compose version >/dev/null 2>&1; then
    docker compose "$@"
  else
    docker-compose "$@"
  fi
}

run_remote_rsync() {
  if [[ -n "${BACKUP_RSYNC_RSH}" ]]; then
    RSYNC_RSH="${BACKUP_RSYNC_RSH}" rsync "$@"
  else
    rsync "$@"
  fi
}

file_size() {
  if stat -c%s "$1" >/dev/null 2>&1; then
    stat -c%s "$1"
  else
    stat -f%z "$1"
  fi
}

sha256_digest() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

align_server_data_file() {
  local file_path="$1"
  local directory_owner
  local file_owner
  directory_owner="$(stat -c '%u:%g' server-data 2>/dev/null || stat -f '%u:%g' server-data)"
  file_owner="$(stat -c '%u:%g' "${file_path}" 2>/dev/null || stat -f '%u:%g' "${file_path}")"
  chmod 600 "${file_path}"
  if [[ "${file_owner}" != "${directory_owner}" ]]; then
    chown "${directory_owner}" "${file_path}"
  fi
}

resolve_backup_node_image() {
  local runtime_image="${BACKUP_NODE_IMAGE:-${APP_IMAGE:-}}"
  local app_container=""
  if [[ -z "${runtime_image}" ]] && command -v docker >/dev/null 2>&1; then
    app_container="$(docker ps \
      --filter "label=com.docker.compose.project=${COMPOSE_PROJECT:-app}" \
      --filter 'label=com.docker.compose.service=app' \
      --format '{{.ID}}' | head -1)"
    if [[ -n "${app_container}" ]]; then
      runtime_image="$(docker inspect --format '{{.Image}}' "${app_container}")"
    fi
  fi
  if [[ -n "${runtime_image}" ]]; then
    printf '%s' "${runtime_image}"
    return 0
  fi
  return 1
}

run_inline_node() {
  if command -v node >/dev/null 2>&1; then
    node --input-type=module
    return
  fi
  local runtime_image=""
  runtime_image="$(resolve_backup_node_image)" || true
  if ! command -v docker >/dev/null 2>&1 || [[ -z "${runtime_image}" ]]; then
    echo "写入异地备份状态需要 Node，或 Docker 中可用的 BACKUP_NODE_IMAGE/APP_IMAGE" >&2
    return 1
  fi
  local status_dir status_name
  status_dir="$(cd server-data && pwd)"
  status_name="$(basename "${REMOTE_STATUS_PATH}")"
  # 中文注释：纯 Docker 生产机复用当前应用镜像写状态，与备份校验脚本 fallback 一致。
  docker run --rm -i --network none --read-only --cap-drop ALL \
    --security-opt no-new-privileges --user 0:0 --entrypoint node \
    --mount "type=bind,src=${status_dir},dst=/status-data" \
    --env REMOTE_STATUS_OK --env REMOTE_STATUS_MESSAGE \
    --env REMOTE_STATUS_SUCCESSFUL_AT --env REMOTE_STATUS_DESTINATION \
    --env "REMOTE_STATUS_PATH=/status-data/${status_name}" \
    "${runtime_image}" --input-type=module
}

write_remote_backup_status() {
  local ok="$1"
  local message="$2"
  local successful_at="${3:-}"
  local status_temp
  mkdir -p server-data
  status_temp="$(mktemp server-data/.remote-backup-status.XXXXXX)"
  REMOTE_STATUS_OK="${ok}" \
  REMOTE_STATUS_MESSAGE="${message}" \
  REMOTE_STATUS_SUCCESSFUL_AT="${successful_at}" \
  REMOTE_STATUS_DESTINATION="${BACKUP_REMOTE_DEST}" \
  REMOTE_STATUS_PATH="${status_temp}" \
  run_inline_node <<'NODE'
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
writeFileSync(process.env.REMOTE_STATUS_PATH, `${JSON.stringify(payload, null, 2)}\n`)
NODE
  align_server_data_file "${status_temp}"
  mv -f "${status_temp}" server-data/remote-backup-status.json
}

ensure_remote_backup_runtime() {
  if [[ -z "${BACKUP_REMOTE_DEST}" ]]; then
    return 0
  fi
  if ! command -v node >/dev/null 2>&1 && ! resolve_backup_node_image >/dev/null; then
    echo "写入异地备份状态需要 Node，或 Docker 中可用的 BACKUP_NODE_IMAGE/APP_IMAGE" >&2
    exit 1
  fi
  if ! command -v rsync >/dev/null 2>&1; then
    echo "BACKUP_REMOTE_DEST 已配置，但 rsync 未安装" >&2
    write_remote_backup_status false "BACKUP_REMOTE_DEST 已配置，但 rsync 未安装"
    exit 1
  fi
}

mysql_batch() {
  docker exec -i "${DB_CONTAINER}" sh -lc 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot --batch --skip-column-names "$1"' sh "${DB_NAME}"
}

mysql_exec() {
  docker exec -i "${DB_CONTAINER}" sh -lc 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot "$1"' sh "${DB_NAME}"
}

resume_application() {
  if [[ "${APP_RESTART_REQUIRED}" != "1" ]]; then return; fi
  compose up -d "${BACKUP_QUIESCE_SERVICE}" >/dev/null
  APP_RESTART_REQUIRED=0
  echo "备份停写窗口已结束，应用服务已恢复"
}

cleanup() {
  local exit_code=$?
  if [[ "${APP_RESTART_REQUIRED}" == "1" ]]; then
    if ! resume_application; then
      echo "严重错误：备份退出后未能恢复应用服务 ${BACKUP_QUIESCE_SERVICE}" >&2
      exit_code=1
    fi
  fi
  release_ops_lock
  if [[ "${ARCHIVE_PUBLISHED}" != "1" && "${CHECKSUM_PUBLISHED}" == "1" && -f "${ARCHIVE_PATH}.sha256" ]]; then
    rm -f -- "${ARCHIVE_PATH}.sha256"
  fi
  if [[ -n "${WORK_DIR}" ]]; then rm -rf "${WORK_DIR}"; fi
  exit "${exit_code}"
}

trap cleanup EXIT

quiesce_application() {
  local container_id
  local running=0
  local -a containers
  containers=()
  while IFS= read -r container_id; do
    if [[ -n "${container_id}" ]]; then containers[${#containers[@]}]="${container_id}"; fi
  done < <(compose ps -q "${BACKUP_QUIESCE_SERVICE}")
  for container_id in "${containers[@]}"; do
    if [[ "$(docker inspect --format '{{.State.Running}}' "${container_id}")" == "true" ]]; then
      running=1
      break
    fi
  done
  if [[ "${running}" != "1" ]]; then
    echo "应用服务当前未运行，备份将在既有停写状态下抓取"
    return
  fi

  APP_WAS_RUNNING=1
  APP_RESTART_REQUIRED=1
  compose stop -t "${BACKUP_APP_STOP_TIMEOUT_SECONDS}" "${BACKUP_QUIESCE_SERVICE}" >/dev/null
  for container_id in "${containers[@]}"; do
    if [[ "$(docker inspect --format '{{.State.Running}}' "${container_id}")" == "true" ]]; then
      echo "无法建立备份停写屏障：应用容器仍在运行" >&2
      return 1
    fi
  done
  echo "备份停写屏障已建立：数据库与 server-data 将在同一静止窗口抓取"
}

cleanup_old_backups() {
  local archive
  local index
  local -a archives
  while IFS= read -r archive; do
    rm -f -- "${archive}" "${archive}.sha256"
  done < <(find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'random_token_studio_full-*.tar.gz' -mtime "+${RETENTION_DAYS}" -print)

  archives=()
  while IFS= read -r archive; do
    if [[ -n "${archive}" ]]; then archives[${#archives[@]}]="${archive}"; fi
  done < <(find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'random_token_studio_full-*.tar.gz' -print | sort -r)
  for ((index = BACKUP_KEEP_COUNT; index < ${#archives[@]}; index++)); do
    rm -f -- "${archives[index]}" "${archives[index]}.sha256"
  done
  echo "旧备份已清理：保留 ${RETENTION_DAYS} 天内最近 ${BACKUP_KEEP_COUNT} 份"
}

if [[ ! "${RETENTION_DAYS}" =~ ^[0-9]+$ ]]; then
  echo "RETENTION_DAYS 必须是非负整数"
  exit 1
fi

if [[ ! "${BACKUP_KEEP_COUNT}" =~ ^[1-9][0-9]*$ ]]; then
  echo "BACKUP_KEEP_COUNT 必须是正整数"
  exit 1
fi

if [[ ! "${BACKUP_QUIESCE_SERVICE}" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$ ]]; then
  echo "BACKUP_QUIESCE_SERVICE 不是有效的 Compose 服务名" >&2
  exit 1
fi
if [[ ! "${BACKUP_APP_STOP_TIMEOUT_SECONDS}" =~ ^[1-9][0-9]*$ ]] \
  || ((BACKUP_APP_STOP_TIMEOUT_SECONDS < 5 || BACKUP_APP_STOP_TIMEOUT_SECONDS > 1800)); then
  echo "BACKUP_APP_STOP_TIMEOUT_SECONDS 必须是 5–1800 秒的整数" >&2
  exit 1
fi
if [[ "${RECYCLE_BIN_RETENTION_DAYS}" != "disabled" ]]; then
  if [[ ! "${RECYCLE_BIN_RETENTION_DAYS}" =~ ^[0-9]+$ ]]; then
    echo "RECYCLE_BIN_RETENTION_DAYS 必须是非负整数或 disabled" >&2
    exit 1
  fi
  if [[ "${RECYCLE_BIN_RETENTION_DAYS}" == "0" && "${RECYCLE_BIN_PURGE_ALL:-}" != "1" ]]; then
    echo "RECYCLE_BIN_RETENTION_DAYS=0 会清空全部回收站。确认后请同时设置 RECYCLE_BIN_PURGE_ALL=1，或改为正整数 / disabled。" >&2
    exit 1
  fi
fi

purge_recycle_bin() {
  if [[ "${RECYCLE_BIN_RETENTION_DAYS}" == "disabled" ]]; then
    echo "回收站清理已关闭"
    return
  fi
  if [[ ! "${RECYCLE_BIN_RETENTION_DAYS}" =~ ^[0-9]+$ ]]; then
    echo "RECYCLE_BIN_RETENTION_DAYS 必须是非负整数或 disabled"
    exit 1
  fi

  # 旧版本尚未迁移文件表时仍能正常备份，不能让升级前备份被新表查询阻断。
  local library_purge_sql=""
  local library_active_sql=""
  local library_delete_sql=""
  local library_tables
  library_tables="$(mysql_batch <<'SQL'
SELECT COUNT(*) FROM information_schema.tables
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('library_files', 'library_file_resources');
SQL
)"
  if [[ "${library_tables}" == "2" ]]; then
    library_purge_sql="$(cat <<'SQL'
  SELECT f.file_path
  FROM library_files f LEFT JOIN material_groups g ON g.id = f.group_id
  WHERE (f.deleted_at IS NOT NULL AND f.deleted_at < @recycle_bin_cutoff)
     OR (g.deleted_at IS NOT NULL AND g.deleted_at < @recycle_bin_cutoff)
  UNION ALL
  SELECT f.preview_path AS file_path
  FROM library_files f LEFT JOIN material_groups g ON g.id = f.group_id
  WHERE f.preview_path IS NOT NULL AND ((f.deleted_at IS NOT NULL AND f.deleted_at < @recycle_bin_cutoff)
     OR (g.deleted_at IS NOT NULL AND g.deleted_at < @recycle_bin_cutoff))
  UNION ALL
  SELECT r.file_path
  FROM library_file_resources r INNER JOIN library_files f ON f.id = r.file_id
  LEFT JOIN material_groups g ON g.id = f.group_id
  WHERE (f.deleted_at IS NOT NULL AND f.deleted_at < @recycle_bin_cutoff)
     OR (g.deleted_at IS NOT NULL AND g.deleted_at < @recycle_bin_cutoff)
  UNION ALL
SQL
)"
    library_active_sql="$(cat <<'SQL'
  SELECT file_path FROM library_files
  UNION ALL
  SELECT preview_path AS file_path FROM library_files WHERE preview_path IS NOT NULL
  UNION ALL
  SELECT file_path FROM library_file_resources
  UNION ALL
SQL
)"
    library_delete_sql="DELETE FROM library_files WHERE deleted_at IS NOT NULL AND deleted_at < @recycle_bin_cutoff;"
  fi

  mysql_batch <<SQL | sort -u > "${PURGE_CANDIDATE_PATHS}"
SET @recycle_bin_cutoff = DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ${RECYCLE_BIN_RETENTION_DAYS} DAY);
SELECT file_path FROM (
${library_purge_sql}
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
${library_delete_sql}
DELETE FROM material_groups WHERE deleted_at IS NOT NULL AND deleted_at < @recycle_bin_cutoff;
DELETE FROM quote_items WHERE deleted_at IS NOT NULL AND deleted_at < @recycle_bin_cutoff;
DELETE FROM quote_groups WHERE deleted_at IS NOT NULL AND deleted_at < @recycle_bin_cutoff;
COMMIT;
SQL

  mysql_batch <<SQL | sort -u > "${ACTIVE_MEDIA_PATHS}"
SELECT file_path FROM (
${library_active_sql}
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
  local removed_files
  local app_container
  local cleanup_image
  app_container="$(compose ps -q app)"
  cleanup_image=""
  if [[ -n "${app_container}" ]]; then
    cleanup_image="$(docker inspect --format '{{.Image}}' "${app_container}" 2>/dev/null || true)"
  fi
  if [[ -z "${cleanup_image}" ]]; then
    echo "跳过媒体文件清理：无法确定当前 app 容器镜像" >&2
    removed_files=0
  else
    local material_paths="${WORK_DIR}/recycle-material-paths.txt"
    local library_paths="${WORK_DIR}/recycle-library-file-paths.txt"
    awk '/^uploads\/materials\//' "${PURGE_MEDIA_PATHS}" > "${material_paths}"
    awk '/^uploads\/library-files\//' "${PURGE_MEDIA_PATHS}" > "${library_paths}"
    removed_files="$(bash "${SCRIPT_DIR}/cloud-safe-delete-media.sh" server-data "${material_paths}" "${cleanup_image}")"
    local removed_library_files
    removed_library_files="$(bash "${SCRIPT_DIR}/cloud-safe-delete-library-files.sh" server-data "${library_paths}" "${cleanup_image}")"
    removed_files=$((removed_files + removed_library_files))
  fi
  echo "回收站已清理：超过 ${RECYCLE_BIN_RETENTION_DAYS} 天；媒体文件 ${removed_files} 个"
}

mkdir -p "${BACKUP_DIR}"
WORK_DIR="$(mktemp -d "${BACKUP_DIR}/.full-${TIMESTAMP}.XXXXXX")"
PURGE_CANDIDATE_PATHS="${WORK_DIR}/recycle-bin-candidate-paths.txt"
ACTIVE_MEDIA_PATHS="${WORK_DIR}/active-media-paths.txt"
PURGE_MEDIA_PATHS="${WORK_DIR}/recycle-bin-purge-paths.txt"
STAGED_ARCHIVE_PATH="${WORK_DIR}/$(basename "${ARCHIVE_PATH}")"
STAGED_CHECKSUM_PATH="${STAGED_ARCHIVE_PATH}.sha256"
cd "${APP_DIR}"

# 定时任务和人工备份不一定预先导出发布环境；恢复停写服务时必须复用当前不可变镜像。
if [[ -f .release.env ]]; then
  set -a
  . ./.release.env
  set +a
fi

acquire_ops_lock
ensure_remote_backup_runtime

DB_CONTAINER="$(compose ps -q db)"
if [[ -z "${DB_CONTAINER}" ]]; then
  echo "未找到 MySQL 容器"
  exit 1
fi

quiesce_application
docker exec "${DB_CONTAINER}" sh -lc \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -uroot --single-transaction --routines --triggers --events --no-tablespaces "$1"' \
  sh "${DB_NAME}" \
  | gzip > "${WORK_DIR}/random_token_studio.sql.gz"

COPYFILE_DISABLE=1 tar -czf "${WORK_DIR}/server-data.tgz" server-data
cat > "${WORK_DIR}/manifest.txt" <<EOF
created_at=${TIMESTAMP}
app_dir=${APP_DIR}
db_name=${DB_NAME}
host=$(hostname)
consistency=application-stop-barrier
quiesce_service=${BACKUP_QUIESCE_SERVICE}
app_was_running=${APP_WAS_RUNNING}
sql_gzip_bytes=$(file_size "${WORK_DIR}/random_token_studio.sql.gz")
server_data_tgz_bytes=$(file_size "${WORK_DIR}/server-data.tgz")
EOF
resume_application

COPYFILE_DISABLE=1 tar -czf "${STAGED_ARCHIVE_PATH}" -C "${WORK_DIR}" \
  random_token_studio.sql.gz server-data.tgz manifest.txt
printf '%s  %s\n' "$(sha256_digest "${STAGED_ARCHIVE_PATH}")" "$(basename "${ARCHIVE_PATH}")" > "${STAGED_CHECKSUM_PATH}"
bash "${SCRIPT_DIR}/cloud-verify-backup.sh" "${STAGED_ARCHIVE_PATH}"

# 中文注释：先发布校验文件，最后用同文件系统 rename 暴露归档；消费者不会看到仍在写入的最终文件。
mv -f "${STAGED_CHECKSUM_PATH}" "${ARCHIVE_PATH}.sha256"
CHECKSUM_PUBLISHED=1
mv -f "${STAGED_ARCHIVE_PATH}" "${ARCHIVE_PATH}"
ARCHIVE_PUBLISHED=1
chmod 600 "${ARCHIVE_PATH}.sha256" "${ARCHIVE_PATH}"

if [[ -n "${BACKUP_REMOTE_DEST}" ]]; then
  if ! command -v rsync >/dev/null 2>&1; then
    echo "BACKUP_REMOTE_DEST 已配置，但 rsync 未安装"
    write_remote_backup_status false "BACKUP_REMOTE_DEST 已配置，但 rsync 未安装"
    exit 1
  fi
  if run_remote_rsync -az --delay-updates "${ARCHIVE_PATH}.sha256" "${ARCHIVE_PATH}" "${BACKUP_REMOTE_DEST%/}/" \
    && [[ -z "$(run_remote_rsync -rcni --out-format='%n' "${ARCHIVE_PATH}.sha256" "${ARCHIVE_PATH}" "${BACKUP_REMOTE_DEST%/}/")" ]]; then
    write_remote_backup_status true "异地备份上传并校验成功" "$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
  else
    write_remote_backup_status false "异地备份上传或校验失败"
    exit 1
  fi
fi

if [[ "${RECYCLE_BIN_RETENTION_DAYS}" != "disabled" ]]; then
  # 归档校验和异地上传完成后另建短停写窗口，禁止运行中复制/恢复与最终路径清理交错。
  quiesce_application
  purge_recycle_bin
  resume_application
else
  purge_recycle_bin
fi
cleanup_old_backups

mkdir -p server-data
backup_status_temp="$(mktemp server-data/.backup-status.XXXXXX)"
cat > "${backup_status_temp}" <<EOF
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
align_server_data_file "${backup_status_temp}"
mv -f "${backup_status_temp}" server-data/backup-status.json
echo "完整备份已生成：${ARCHIVE_PATH}"
echo "校验文件已生成：${ARCHIVE_PATH}.sha256"
