#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/random-token-studio/app}"
BACKUP_DIR="${BACKUP_DIR:-/opt/random-token-studio/backups}"
RESTORE_DRILL_LOG="${RESTORE_DRILL_LOG:-${BACKUP_DIR}/restore-drills.log}"
RESTORE_DRILL_DB="${RESTORE_DRILL_DB:-random_token_studio_restore_drill}"
KEEP_RESTORE_DRILL_DB="${KEEP_RESTORE_DRILL_DB:-0}"
RESTORE_DRILL_STARTUP_RETRIES="${RESTORE_DRILL_STARTUP_RETRIES:-60}"
ARCHIVE_PATH="${1:-}"

production_db_name="${DB_NAME:-}"
if [[ -z "${production_db_name}" && -f "${APP_DIR}/.env" ]]; then
  production_db_name="$(
    set -a
    # 生产 .env 的路径由 APP_DIR 决定。
    # shellcheck disable=SC1090,SC1091
    . "${APP_DIR}/.env"
    printf '%s' "${DB_NAME:-random_token_studio}"
  )"
fi
production_db_name="${production_db_name:-random_token_studio}"

restore_drill_mysql_image="${RESTORE_DRILL_MYSQL_IMAGE:-${MYSQL_IMAGE:-}}"
if [[ -z "${restore_drill_mysql_image}" && -f "${APP_DIR}/.env" ]]; then
  restore_drill_mysql_image="$(
    set -a
    # 这里只从 APP_DIR 指定的生产 .env 读取 MySQL 镜像名。
    # shellcheck disable=SC1090,SC1091
    . "${APP_DIR}/.env"
    printf '%s' "${MYSQL_IMAGE:-mysql:8.0}"
  )"
fi
restore_drill_mysql_image="${restore_drill_mysql_image:-mysql:8.0}"

if [[ ! "${RESTORE_DRILL_DB}" =~ ^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$ ]]; then
  echo "RESTORE_DRILL_DB 只能包含字母、数字、下划线和连字符，且长度不超过 64" >&2
  exit 1
fi

normalized_drill_db="$(printf '%s' "${RESTORE_DRILL_DB}" | tr '[:upper:]' '[:lower:]')"
normalized_production_db="$(printf '%s' "${production_db_name}" | tr '[:upper:]' '[:lower:]')"
case "${normalized_drill_db}" in
  "${normalized_production_db}"|mysql|information_schema|performance_schema|sys)
    echo "拒绝恢复演练：演练库 ${RESTORE_DRILL_DB} 与生产库或 MySQL 系统库冲突" >&2
    exit 1
    ;;
esac

if [[ "${KEEP_RESTORE_DRILL_DB}" != "0" && "${KEEP_RESTORE_DRILL_DB}" != "1" ]]; then
  echo "KEEP_RESTORE_DRILL_DB 只能是 0 或 1" >&2
  exit 1
fi
if [[ ! "${RESTORE_DRILL_STARTUP_RETRIES}" =~ ^[1-9][0-9]*$ ]]; then
  echo "RESTORE_DRILL_STARTUP_RETRIES 必须是正整数" >&2
  exit 1
fi

if [[ -z "${ARCHIVE_PATH}" ]]; then
  ARCHIVE_PATH="$(find "${BACKUP_DIR}" -maxdepth 1 -name 'random_token_studio_full-*.tar.gz' -print 2>/dev/null | sort | tail -1 || true)"
fi

if [[ -z "${ARCHIVE_PATH}" || ! -f "${ARCHIVE_PATH}" ]]; then
  echo "未找到备份文件"
  exit 1
fi

TMP_DIR="$(mktemp -d)"
DRILL_CONTAINER=""
cleanup() {
  if [[ -n "${DRILL_CONTAINER}" && "${KEEP_RESTORE_DRILL_DB}" != "1" ]]; then
    docker rm -f "${DRILL_CONTAINER}" >/dev/null 2>&1 || true
  fi
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT
EXTRACTED_DIR="${TMP_DIR}/payload"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
"${SCRIPT_DIR}/cloud-restore-precheck.sh" "${ARCHIVE_PATH}" "${EXTRACTED_DIR}"
test -s "${EXTRACTED_DIR}/random_token_studio.sql.gz"

if ! command -v docker >/dev/null 2>&1; then
  echo "恢复演练需要 Docker"
  exit 1
fi
if [[ "${restore_drill_mysql_image}" == -* ]]; then
  echo "RESTORE_DRILL_MYSQL_IMAGE 不能以连字符开头" >&2
  exit 1
fi

DRILL_CONTAINER="random-token-studio-restore-drill-$$-${RANDOM}"
drill_root_password="$(od -An -N24 -tx1 /dev/urandom | tr -d '[:space:]')"

# 中文注释：旧 SQL 可能包含 USE、全限定库名甚至 DROP DATABASE；演练只能在无网络、无宿主挂载的临时实例中执行。
docker run -d --rm \
  --name "${DRILL_CONTAINER}" \
  --network none \
  --label com.random-token-studio.restore-drill=true \
  -e "MYSQL_ROOT_PASSWORD=${drill_root_password}" \
  -e "MYSQL_DATABASE=${RESTORE_DRILL_DB}" \
  -- "${restore_drill_mysql_image}" \
  --character-set-server=utf8mb4 \
  --collation-server=utf8mb4_unicode_ci >/dev/null

drill_ready=0
for ((attempt = 1; attempt <= RESTORE_DRILL_STARTUP_RETRIES; attempt++)); do
  if docker exec "${DRILL_CONTAINER}" sh -lc \
    'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqladmin ping -uroot --silent' >/dev/null 2>&1; then
    drill_ready=1
    break
  fi
  if ((attempt < RESTORE_DRILL_STARTUP_RETRIES)); then
    sleep 2
  fi
done
if [[ "${drill_ready}" != "1" ]]; then
  docker logs "${DRILL_CONTAINER}" 2>&1 | tail -80 >&2 || true
  echo "隔离 MySQL 实例未在规定时间内就绪" >&2
  exit 1
fi

gunzip -c "${EXTRACTED_DIR}/random_token_studio.sql.gz" | docker exec -i "${DRILL_CONTAINER}" sh -lc \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot "$1"' sh "${RESTORE_DRILL_DB}"

# 保留旧备份演练能力。已声明迁移 92 的备份必须同时恢复三个触发器与正确的汇总。
drill_query() {
  docker exec "${DRILL_CONTAINER}" sh -lc 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --default-character-set=utf8mb4 -N -uroot "$1" -e "$2"' sh "${RESTORE_DRILL_DB}" "$1"
}
catalog_version="$(drill_query 'SELECT COUNT(*) FROM schema_migrations WHERE version = 92')"
if [[ "$catalog_version" == 1 ]]; then
  installed="$(drill_query "SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema = DATABASE() AND event_object_table = 'material_items' AND action_timing = 'AFTER' AND trigger_name = CONCAT('material_catalog_', LOWER(event_manipulation))")"
  drift="$(drill_query 'SELECT COUNT(*) FROM material_groups g LEFT JOIN material_catalog_totals c ON g.id=c.group_id LEFT JOIN (SELECT group_id, COUNT(*) n, SUM(enabled=1) active, SUM(OCTET_LENGTH(value)) bytes FROM material_items WHERE deleted_at IS NULL GROUP BY group_id) a ON g.id=a.group_id WHERE COALESCE(c.item_count,0)<>COALESCE(a.n,0) OR COALESCE(c.enabled_item_count,0)<>COALESCE(a.active,0) OR COALESCE(c.content_bytes,0)<>COALESCE(a.bytes,0)')"
  [[ "$installed" == 3 && "$drift" == 0 ]] || { echo '恢复后素材触发器或统计不一致' >&2; exit 1; }
  if [[ "$(drill_query 'SELECT COUNT(*) FROM schema_migrations WHERE version = 93')" == 1 ]]; then
    # 与 db-init 同步核对 93 的七个触发器。旧版重复键写入、失效账号都不能算恢复成功。
    triggers="$(drill_query "SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema = DATABASE()
      AND event_object_table = 'material_items' AND action_timing = 'AFTER'
      AND EXISTS (SELECT 1 FROM mysql.user u WHERE CONCAT(u.User, '@', u.Host) = definer)
      AND ((trigger_name = CONCAT('material_catalog_', LOWER(event_manipulation))
          AND action_statement LIKE '%material_catalog_totals%' AND action_statement LIKE '%item_count%'
          AND action_statement NOT LIKE '%ON DUPLICATE KEY UPDATE%')
        OR (trigger_name = CONCAT('material_page_search_item_', LOWER(event_manipulation))
          AND event_manipulation IN ('INSERT','UPDATE') AND action_statement LIKE '%material_page_search_projection%'
          AND (event_manipulation = 'INSERT' OR action_statement NOT LIKE '%ON DUPLICATE KEY UPDATE%'))
        OR (trigger_name = CONCAT('random_stats_item_', LOWER(event_manipulation))
          AND event_manipulation IN ('INSERT','UPDATE') AND action_statement LIKE '%random_item_stats%'
          AND action_statement LIKE '%last_hit_round%'))")"
    [[ "$triggers" == 7 ]] || { echo '恢复后素材触发器版本、定义账号或随机统计不完整' >&2; exit 1; }
    check_fulltext() {
      local ddl
      ddl="$(drill_query "SHOW CREATE TABLE $1" | tr -d ' `')"
      [[ "$ddl" == *"FULLTEXTKEY$2($3)"*"WITHPARSERngram"* ]] || { echo "恢复后 $1 全文索引不匹配" >&2; exit 1; }
    }
    check_fulltext material_items ftx_material_global_search_ngram title,value,tags_json,note
    check_fulltext material_page_search_projection ftx_material_page_search_ngram search_text
    search_drift="$(drill_query "SELECT EXISTS(SELECT 1 FROM material_items i LEFT JOIN material_page_search_projection p ON p.material_id = i.id
      WHERE p.material_id IS NULL OR p.group_id <> i.group_id OR CAST(p.search_text AS BINARY) <> CAST(LOWER(CONCAT_WS(CHAR(10 USING utf8mb4),
        COALESCE(i.value,''), '␞', COALESCE(i.title,''), '␞', i.item_type, '␞', COALESCE(i.source_meta_json,''),
        '␞', COALESCE(i.custom_fields_json,''), '␞', COALESCE(i.import_session_id,0))) AS BINARY))")"
    [[ "$search_drift" == 0 ]] || { echo '恢复后搜索投影或全文索引不一致' >&2; exit 1; }
  fi
fi

counts="$(docker exec "${DRILL_CONTAINER}" sh -lc \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -N -uroot "$1" -e "SELECT (SELECT COUNT(*) FROM material_groups), (SELECT COUNT(*) FROM material_items), (SELECT COUNT(*) FROM generation_history), (SELECT COUNT(*) FROM quote_groups), (SELECT COUNT(*) FROM quote_items);"' \
  sh "${RESTORE_DRILL_DB}")"

mkdir -p "$(dirname "${RESTORE_DRILL_LOG}")"
printf '%s restore_ok archive=%s db=%s isolation=container counts="%s"\n' \
  "$(date -Is)" "${ARCHIVE_PATH}" "${RESTORE_DRILL_DB}" "${counts}" >> "${RESTORE_DRILL_LOG}"

echo "恢复演练通过：${ARCHIVE_PATH}"
if [[ "${KEEP_RESTORE_DRILL_DB}" == "1" ]]; then
  echo "已保留隔离演练容器：${DRILL_CONTAINER}"
fi
