use super::{
    add_column_if_missing, add_constraint_if_missing, add_index_if_missing, drop_index_if_exists,
    normalize_group_display_config, AppResult,
    MaterialGroupDisplayConfig, DISPLAY_CONFIG_VERSION,
};
use mysql::{params, prelude::Queryable, PooledConn};
use std::collections::HashSet;

pub(crate) const BASELINE_SCHEMA_VERSION: u64 = 1;
pub(crate) const BASELINE_SCHEMA_NAME: &str = "baseline_schema";
pub(crate) const BACKUP_METADATA_SCHEMA_VERSION: u64 = 2;
pub(crate) const BACKUP_METADATA_SCHEMA_NAME: &str = "backup_metadata_fields";
pub(crate) const FORMAL_TAG_SCHEMA_VERSION: u64 = 3;
pub(crate) const FORMAL_TAG_SCHEMA_NAME: &str = "formal_tag_index";
pub(crate) const DISPLAY_CONFIG_SCHEMA_VERSION: u64 = 4;
pub(crate) const DISPLAY_CONFIG_SCHEMA_NAME: &str = "material_group_display_config";
pub(crate) const COMPLEX_REQUEST_SCHEMA_VERSION: u64 = 5;
pub(crate) const COMPLEX_REQUEST_SCHEMA_NAME: &str = "complex_material_request_keys";
pub(crate) const DISPLAY_OBSERVATION_SCHEMA_VERSION: u64 = 6;
pub(crate) const DISPLAY_OBSERVATION_SCHEMA_NAME: &str = "display_observations";
pub(crate) const IMPORT_TASK_SCHEMA_VERSION: u64 = 7;
pub(crate) const IMPORT_TASK_SCHEMA_NAME: &str = "import_task_schema";
pub(crate) const IMPORT_STAGING_SCHEMA_VERSION: u64 = 8;
pub(crate) const IMPORT_STAGING_SCHEMA_NAME: &str = "import_staging_assets";
pub(crate) const IMPORT_QUEUE_SCHEMA_VERSION: u64 = 9;
pub(crate) const IMPORT_QUEUE_SCHEMA_NAME: &str = "import_queue_controls";
pub(crate) const DATA_GOVERNANCE_SCHEMA_VERSION: u64 = 10;
pub(crate) const DATA_GOVERNANCE_SCHEMA_NAME: &str = "data_governance";
pub(crate) const SCALE_PERFORMANCE_SCHEMA_VERSION: u64 = 11;
pub(crate) const SCALE_PERFORMANCE_SCHEMA_NAME: &str = "scale_performance_indexes";
pub(crate) const RANDOM_ITEM_STATS_SCHEMA_VERSION: u64 = 12;
pub(crate) const RANDOM_ITEM_STATS_SCHEMA_NAME: &str = "random_item_stats";
pub(crate) const THUMBNAIL_CACHE_SCHEMA_VERSION: u64 = 13;
pub(crate) const THUMBNAIL_CACHE_SCHEMA_NAME: &str = "thumbnail_cache_assets";
pub(crate) const BACKGROUND_ASSET_SCHEMA_VERSION: u64 = 14;
pub(crate) const BACKGROUND_ASSET_SCHEMA_NAME: &str = "background_asset_library";
pub(crate) const MATERIAL_SOURCE_META_SCHEMA_VERSION: u64 = 15;
pub(crate) const MATERIAL_SOURCE_META_SCHEMA_NAME: &str = "material_source_meta_columns";
pub(crate) const LONG_MATERIAL_TEXT_SCHEMA_VERSION: u64 = 16;
pub(crate) const LONG_MATERIAL_TEXT_SCHEMA_NAME: &str = "long_material_text_content";
pub(crate) const QUOTE_CLICK_STATS_SCHEMA_VERSION: u64 = 17;
pub(crate) const QUOTE_CLICK_STATS_SCHEMA_NAME: &str = "quote_click_stats";
pub(crate) const ACTIVE_GROUP_NAME_SCHEMA_VERSION: u64 = 18;
pub(crate) const ACTIVE_GROUP_NAME_SCHEMA_NAME: &str = "active_group_name_indexes";
pub(crate) const MATERIAL_LIBRARY_MANAGEMENT_SCHEMA_VERSION: u64 = 19;
pub(crate) const MATERIAL_LIBRARY_MANAGEMENT_SCHEMA_NAME: &str = "material_library_management";
pub(crate) const TAG_MANAGEMENT_SCHEMA_VERSION: u64 = 20;
pub(crate) const TAG_MANAGEMENT_SCHEMA_NAME: &str = "tag_management";
pub(crate) const MEMORY_REVIEW_MANAGEMENT_SCHEMA_VERSION: u64 = 21;
pub(crate) const MEMORY_REVIEW_MANAGEMENT_SCHEMA_NAME: &str = "memory_review_management";
pub(crate) const CONFIG_TEMPLATE_CENTER_SCHEMA_VERSION: u64 = 22;
pub(crate) const CONFIG_TEMPLATE_CENTER_SCHEMA_NAME: &str = "config_template_center";
pub(crate) const SEARCH_FULLTEXT_SCHEMA_VERSION: u64 = 23;
pub(crate) const SEARCH_FULLTEXT_SCHEMA_NAME: &str = "search_fulltext_indexes";
pub(crate) const ANALYTICS_REPORTING_SCHEMA_VERSION: u64 = 24;
pub(crate) const ANALYTICS_REPORTING_SCHEMA_NAME: &str = "analytics_reporting_indexes";
pub(crate) const BACKGROUND_ASSET_SOFT_DELETE_SCHEMA_VERSION: u64 = 25;
pub(crate) const BACKGROUND_ASSET_SOFT_DELETE_SCHEMA_NAME: &str = "background_asset_soft_delete";
pub(crate) const MUTATION_REQUEST_IDEMPOTENCY_SCHEMA_VERSION: u64 = 26;
pub(crate) const MUTATION_REQUEST_IDEMPOTENCY_SCHEMA_NAME: &str = "mutation_request_idempotency";
pub(crate) const MATERIAL_LIBRARY_CATEGORY_SCHEMA_VERSION: u64 = 27;
pub(crate) const MATERIAL_LIBRARY_CATEGORY_SCHEMA_NAME: &str = "material_library_categories";
pub(crate) const GENERATION_SOURCE_SCOPE_SCHEMA_VERSION: u64 = 28;
pub(crate) const GENERATION_SOURCE_SCOPE_SCHEMA_NAME: &str = "generation_source_scope";
pub(crate) const REPAIR_DUPLICATE_MEMORY_REVIEWS_SCHEMA_VERSION: u64 = 29;
pub(crate) const REPAIR_DUPLICATE_MEMORY_REVIEWS_SCHEMA_NAME: &str = "repair_duplicate_memory_reviews";
pub(crate) const MATERIAL_RICH_CONTENT_DISPLAY_SCHEMA_VERSION: u64 = 30;
pub(crate) const MATERIAL_RICH_CONTENT_DISPLAY_SCHEMA_NAME: &str = "material_rich_content_display";
pub(crate) const MATERIAL_CATEGORY_HIERARCHY_SCHEMA_VERSION: u64 = 31;
pub(crate) const MATERIAL_CATEGORY_HIERARCHY_SCHEMA_NAME: &str = "material_category_hierarchy";
pub(crate) const RESTORE_SQLITE_INLINE_INDEXES_SCHEMA_VERSION: u64 = 32;
pub(crate) const RESTORE_SQLITE_INLINE_INDEXES_SCHEMA_NAME: &str = "restore_sqlite_inline_indexes";
pub(crate) const SCHEMA_MIGRATION_METADATA: &[(u64, &str, &str)] = &[
    (BASELINE_SCHEMA_VERSION, BASELINE_SCHEMA_NAME, "schema-v01-20260721-r1"),
    (BACKUP_METADATA_SCHEMA_VERSION, BACKUP_METADATA_SCHEMA_NAME, "schema-v02-20260721-r1"),
    (FORMAL_TAG_SCHEMA_VERSION, FORMAL_TAG_SCHEMA_NAME, "schema-v03-20260721-r1"),
    (DISPLAY_CONFIG_SCHEMA_VERSION, DISPLAY_CONFIG_SCHEMA_NAME, "schema-v04-20260721-r1"),
    (COMPLEX_REQUEST_SCHEMA_VERSION, COMPLEX_REQUEST_SCHEMA_NAME, "schema-v05-20260721-r1"),
    (DISPLAY_OBSERVATION_SCHEMA_VERSION, DISPLAY_OBSERVATION_SCHEMA_NAME, "schema-v06-20260721-r1"),
    (IMPORT_TASK_SCHEMA_VERSION, IMPORT_TASK_SCHEMA_NAME, "schema-v07-20260721-r1"),
    (IMPORT_STAGING_SCHEMA_VERSION, IMPORT_STAGING_SCHEMA_NAME, "schema-v08-20260721-r1"),
    (IMPORT_QUEUE_SCHEMA_VERSION, IMPORT_QUEUE_SCHEMA_NAME, "schema-v09-20260721-r1"),
    (DATA_GOVERNANCE_SCHEMA_VERSION, DATA_GOVERNANCE_SCHEMA_NAME, "schema-v10-20260721-r1"),
    (SCALE_PERFORMANCE_SCHEMA_VERSION, SCALE_PERFORMANCE_SCHEMA_NAME, "schema-v11-20260721-r1"),
    (RANDOM_ITEM_STATS_SCHEMA_VERSION, RANDOM_ITEM_STATS_SCHEMA_NAME, "schema-v12-20260721-r1"),
    (THUMBNAIL_CACHE_SCHEMA_VERSION, THUMBNAIL_CACHE_SCHEMA_NAME, "schema-v13-20260721-r1"),
    (BACKGROUND_ASSET_SCHEMA_VERSION, BACKGROUND_ASSET_SCHEMA_NAME, "schema-v14-20260721-r1"),
    (MATERIAL_SOURCE_META_SCHEMA_VERSION, MATERIAL_SOURCE_META_SCHEMA_NAME, "schema-v15-20260721-r1"),
    (LONG_MATERIAL_TEXT_SCHEMA_VERSION, LONG_MATERIAL_TEXT_SCHEMA_NAME, "schema-v16-20260721-r1"),
    (QUOTE_CLICK_STATS_SCHEMA_VERSION, QUOTE_CLICK_STATS_SCHEMA_NAME, "schema-v17-20260721-r1"),
    (ACTIVE_GROUP_NAME_SCHEMA_VERSION, ACTIVE_GROUP_NAME_SCHEMA_NAME, "schema-v18-20260721-r1"),
    (MATERIAL_LIBRARY_MANAGEMENT_SCHEMA_VERSION, MATERIAL_LIBRARY_MANAGEMENT_SCHEMA_NAME, "schema-v19-20260721-r1"),
    (TAG_MANAGEMENT_SCHEMA_VERSION, TAG_MANAGEMENT_SCHEMA_NAME, "schema-v20-20260721-r1"),
    (MEMORY_REVIEW_MANAGEMENT_SCHEMA_VERSION, MEMORY_REVIEW_MANAGEMENT_SCHEMA_NAME, "schema-v21-20260721-r1"),
    (CONFIG_TEMPLATE_CENTER_SCHEMA_VERSION, CONFIG_TEMPLATE_CENTER_SCHEMA_NAME, "schema-v22-20260721-r1"),
    (SEARCH_FULLTEXT_SCHEMA_VERSION, SEARCH_FULLTEXT_SCHEMA_NAME, "schema-v23-20260721-r1"),
    (ANALYTICS_REPORTING_SCHEMA_VERSION, ANALYTICS_REPORTING_SCHEMA_NAME, "schema-v24-20260721-r1"),
    (BACKGROUND_ASSET_SOFT_DELETE_SCHEMA_VERSION, BACKGROUND_ASSET_SOFT_DELETE_SCHEMA_NAME, "schema-v25-20260721-r1"),
    (MUTATION_REQUEST_IDEMPOTENCY_SCHEMA_VERSION, MUTATION_REQUEST_IDEMPOTENCY_SCHEMA_NAME, "schema-v26-20260721-r1"),
    (MATERIAL_LIBRARY_CATEGORY_SCHEMA_VERSION, MATERIAL_LIBRARY_CATEGORY_SCHEMA_NAME, "schema-v27-20260721-r1"),
    (GENERATION_SOURCE_SCOPE_SCHEMA_VERSION, GENERATION_SOURCE_SCOPE_SCHEMA_NAME, "schema-v28-20260721-r1"),
    (REPAIR_DUPLICATE_MEMORY_REVIEWS_SCHEMA_VERSION, REPAIR_DUPLICATE_MEMORY_REVIEWS_SCHEMA_NAME, "schema-v29-20260721-r1"),
    (MATERIAL_RICH_CONTENT_DISPLAY_SCHEMA_VERSION, MATERIAL_RICH_CONTENT_DISPLAY_SCHEMA_NAME, "schema-v30-20260722-r1"),
    (MATERIAL_CATEGORY_HIERARCHY_SCHEMA_VERSION, MATERIAL_CATEGORY_HIERARCHY_SCHEMA_NAME, "schema-v31-20260722-r1"),
    (RESTORE_SQLITE_INLINE_INDEXES_SCHEMA_VERSION, RESTORE_SQLITE_INLINE_INDEXES_SCHEMA_NAME, "schema-v32-20260726-r1"),
];

// 中文注释：v32 只为 SQLite 方言补回被建表翻译剥除的内联 KEY 索引（见 server/db/sqlite.mjs）；
// MySQL 端这些索引自建表起就存在，此处登记版本号保持双端迁移序列一致即可。
pub(crate) fn restore_sqlite_inline_indexes(_conn: &mut PooledConn) -> AppResult<()> {
    Ok(())
}

// 中文注释：只新增父级关系，历史分类原样保留为根节点；同名限制收敛到同一父级内。
pub(crate) fn add_material_category_hierarchy_schema(conn: &mut PooledConn) -> AppResult<()> {
    add_column_if_missing(conn, "material_categories", "parent_id BIGINT UNSIGNED NULL")?;
    drop_index_if_exists(conn, "material_categories", "uniq_material_category_name")?;
    add_index_if_missing(
        conn,
        "material_categories",
        "KEY idx_material_categories_parent (parent_id, sort_order, id)",
    )?;
    add_constraint_if_missing(
        conn,
        "material_categories",
        "fk_material_categories_parent FOREIGN KEY (parent_id) REFERENCES material_categories(id) ON DELETE RESTRICT",
    )
}

// 中文注释：MySQL 将 row_number 视为保留字，已发布迁移失败时以等价别名安全重试。
pub(crate) fn repair_duplicate_memory_reviews_compatibility(conn: &mut PooledConn) -> AppResult<()> {
    conn.query_drop(
        r#"
        UPDATE memory_reviews
        SET status = 'superseded', postponed_until = NULL
        WHERE id IN (
            SELECT id
            FROM (
                SELECT
                    id,
                    ROW_NUMBER() OVER (
                        PARTITION BY plan_id
                        ORDER BY COALESCE(postponed_until, due_at), stage, id
                    ) AS review_rank
                FROM memory_reviews
                WHERE status IN ('pending', 'postponed')
            ) ranked
            WHERE review_rank > 1
        )
        "#,
    )
    .map_err(|err| format!("无法通过兼容路径收敛旧记忆节点：{err}"))
}

// 中文注释：历史素材正文不做推断性改写，只将旧素材库切换到新版富文本显示配置。
pub(crate) fn upgrade_material_rich_content_display_config(conn: &mut PooledConn) -> AppResult<()> {
    let rows = conn
        .query::<(u64, Option<String>), _>("SELECT id, display_config_json FROM material_groups")
        .map_err(|err| format!("无法读取历史素材库显示配置：{err}"))?;
    for (id, raw_config) in rows {
        let legacy_version = raw_config
            .as_deref()
            .and_then(|raw| serde_json::from_str::<serde_json::Value>(raw).ok())
            .and_then(|value| value.get("version").and_then(serde_json::Value::as_u64))
            .unwrap_or_default();
        if legacy_version >= DISPLAY_CONFIG_VERSION {
            continue;
        }
        let mut config = raw_config
            .as_deref()
            .and_then(|raw| serde_json::from_str::<MaterialGroupDisplayConfig>(raw).ok())
            .unwrap_or_default();
        config.version = legacy_version;
        let normalized = normalize_group_display_config(config);
        let display_config_json = serde_json::to_string(&normalized)
            .map_err(|err| format!("无法序列化历史素材库显示配置：{err}"))?;
        conn.exec_drop(
            "UPDATE material_groups SET display_config_json = :display_config_json WHERE id = :id",
            params! { "display_config_json" => display_config_json, "id" => id },
        )
        .map_err(|err| format!("无法升级历史素材库显示配置：{err}"))?;
    }
    Ok(())
}

fn schema_migration_metadata(version: u64) -> AppResult<(&'static str, &'static str)> {
    SCHEMA_MIGRATION_METADATA
        .iter()
        .find(|(candidate, _, _)| *candidate == version)
        .map(|(_, name, fingerprint)| (*name, *fingerprint))
        .ok_or_else(|| format!("数据库包含当前程序无法识别的迁移版本 {version}"))
}
pub(crate) fn ensure_schema_migrations_table(conn: &mut PooledConn) -> AppResult<()> {
    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INT UNSIGNED NOT NULL,
            name VARCHAR(120) NOT NULL,
            fingerprint VARCHAR(120) NULL,
            applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (version)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建数据库迁移记录表：{err}"))?;
    add_column_if_missing(conn, "schema_migrations", "fingerprint VARCHAR(120) NULL")
}

pub(crate) fn validate_recorded_schema_migrations(conn: &mut PooledConn) -> AppResult<HashSet<u64>> {
    let rows = conn
        .query::<(u64, String, Option<String>), _>(
            "SELECT version, name, fingerprint FROM schema_migrations ORDER BY version",
        )
        .map_err(|err| format!("无法读取数据库迁移记录：{err}"))?;
    let mut applied_versions = HashSet::with_capacity(rows.len());
    for (version, stored_name, stored_fingerprint) in rows {
        let (expected_name, expected_fingerprint) = schema_migration_metadata(version)?;
        if stored_name != expected_name {
            return Err(format!(
                "数据库迁移元数据不一致：版本 {version} 的名称不一致（数据库：{stored_name}，程序：{expected_name}）"
            ));
        }
        let fingerprint = stored_fingerprint.unwrap_or_default();
        if !fingerprint.is_empty() && fingerprint != expected_fingerprint {
            return Err(format!(
                "数据库迁移元数据不一致：版本 {version} 的指纹不一致（数据库：{fingerprint}，程序：{expected_fingerprint}）"
            ));
        }
        if fingerprint.is_empty() {
            conn.exec_drop(
                "UPDATE schema_migrations SET fingerprint = :fingerprint WHERE version = :version AND COALESCE(fingerprint, '') = ''",
                params! { "version" => version, "fingerprint" => expected_fingerprint },
            )
            .map_err(|err| format!("无法回填数据库迁移指纹：{err}"))?;
        }
        applied_versions.insert(version);
    }
    Ok(applied_versions)
}

pub(crate) fn record_schema_migration(conn: &mut PooledConn, version: u64, name: &str) -> AppResult<()> {
    let (expected_name, fingerprint) = schema_migration_metadata(version)?;
    if name != expected_name {
        return Err(format!("数据库迁移元数据不一致：版本 {version} 的名称必须为 {expected_name}"));
    }
    conn.exec_drop(
        "INSERT INTO schema_migrations (version, name, fingerprint) VALUES (:version, :name, :fingerprint)",
        params! { "version" => version, "name" => name, "fingerprint" => fingerprint },
    )
    .map_err(|err| format!("无法写入数据库迁移记录：{err}"))
}
