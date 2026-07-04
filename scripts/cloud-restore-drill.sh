#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/random-token-studio/app}"
BACKUP_DIR="${BACKUP_DIR:-/opt/random-token-studio/backups}"
RESTORE_DRILL_LOG="${RESTORE_DRILL_LOG:-${BACKUP_DIR}/restore-drills.log}"
RESTORE_DRILL_DB="${RESTORE_DRILL_DB:-random_token_studio_restore_drill}"
KEEP_RESTORE_DRILL_DB="${KEEP_RESTORE_DRILL_DB:-0}"
ARCHIVE_PATH="${1:-}"

if [[ -z "${ARCHIVE_PATH}" ]]; then
  ARCHIVE_PATH="$(find "${BACKUP_DIR}" -maxdepth 1 -name 'random_token_studio_full-*.tar.gz' -print 2>/dev/null | sort | tail -1 || true)"
fi

if [[ -z "${ARCHIVE_PATH}" || ! -f "${ARCHIVE_PATH}" ]]; then
  echo "未找到备份文件"
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
"${SCRIPT_DIR}/cloud-restore-precheck.sh" "${ARCHIVE_PATH}"

# 中文注释：是什么：Docker Compose 兼容调用函数；为什么：不同服务器可能安装 docker compose 插件或旧版 docker-compose；用处：统一执行后续容器查询和数据库恢复命令；目的：降低恢复演练脚本对服务器 Compose 版本的耦合。
compose() {
  if command -v docker-compose >/dev/null 2>&1; then
    docker-compose "$@"
  else
    docker compose "$@"
  fi
}

# 中文注释：是什么：MySQL 标识符反引号转义函数；为什么：恢复演练数据库名会拼入 SQL，必须避免反引号导致语句结构异常；用处：生成可安全放入反引号标识符位置的数据库名；目的：保证临时恢复库创建和删除过程可靠。
sql_escape() {
  printf '%s' "$1" | sed "s/\`/\`\`/g"
}

TMP_DIR="$(mktemp -d)"
# 中文注释：是什么：恢复演练临时目录清理函数；为什么：解压备份会产生临时 SQL 和资源包，需要在脚本退出时回收；用处：删除当前演练创建的临时目录；目的：避免恢复演练留下磁盘垃圾或占用备份空间。
cleanup() {
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT

cd "${APP_DIR}"
tar -xzf "${ARCHIVE_PATH}" -C "${TMP_DIR}"
test -s "${TMP_DIR}/random_token_studio.sql.gz"

DB_CONTAINER="$(compose ps -q db)"
if [[ -z "${DB_CONTAINER}" ]]; then
  echo "未找到 MySQL 容器"
  exit 1
fi

escaped_db="$(sql_escape "${RESTORE_DRILL_DB}")"
docker exec "${DB_CONTAINER}" sh -lc \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -e "DROP DATABASE IF EXISTS `'"${escaped_db}"'`; CREATE DATABASE `'"${escaped_db}"'` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"'

gunzip -c "${TMP_DIR}/random_token_studio.sql.gz" | docker exec -i "${DB_CONTAINER}" sh -lc \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot "$1"' sh "${RESTORE_DRILL_DB}"

counts="$(docker exec "${DB_CONTAINER}" sh -lc \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -N -uroot "$1" -e "SELECT (SELECT COUNT(*) FROM material_groups), (SELECT COUNT(*) FROM material_items), (SELECT COUNT(*) FROM generation_history), (SELECT COUNT(*) FROM quote_groups), (SELECT COUNT(*) FROM quote_items);"' \
  sh "${RESTORE_DRILL_DB}")"

if [[ "${KEEP_RESTORE_DRILL_DB}" != "1" ]]; then
  docker exec "${DB_CONTAINER}" sh -lc \
    'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -e "DROP DATABASE IF EXISTS `'"${escaped_db}"'`;"'
fi

mkdir -p "$(dirname "${RESTORE_DRILL_LOG}")"
printf '%s restore_ok archive=%s db=%s counts="%s"\n' \
  "$(date -Is)" "${ARCHIVE_PATH}" "${RESTORE_DRILL_DB}" "${counts}" >> "${RESTORE_DRILL_LOG}"

echo "恢复演练通过：${ARCHIVE_PATH}"
