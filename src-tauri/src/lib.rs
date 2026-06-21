use mysql::{params, prelude::*, OptsBuilder, Pool, PooledConn, Row};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::PathBuf,
};
use tauri::{AppHandle, Manager};

type AppResult<T> = Result<T, String>;
const MAX_GENERATION_COUNT: u64 = 10_000;
const MEMORY_INTERVALS: [(u64, &str, u64); 12] = [
    (1, "5 分钟", 5),
    (2, "30 分钟", 30),
    (3, "12 小时", 12 * 60),
    (4, "1 天", 24 * 60),
    (5, "2 天", 2 * 24 * 60),
    (6, "4 天", 4 * 24 * 60),
    (7, "7 天", 7 * 24 * 60),
    (8, "15 天", 15 * 24 * 60),
    (9, "30 天", 30 * 24 * 60),
    (10, "60 天", 60 * 24 * 60),
    (11, "90 天", 90 * 24 * 60),
    (12, "180 天", 180 * 24 * 60),
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DbConfig {
    host: String,
    port: u16,
    user: String,
    password: String,
    database: String,
}

impl Default for DbConfig {
    fn default() -> Self {
        Self {
            host: "127.0.0.1".to_string(),
            port: 3306,
            user: "root".to_string(),
            password: String::new(),
            database: "random_token_studio".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
struct AppSettings {
    default_group_id: Option<u64>,
    default_allow_repeat: bool,
    default_output_format: String,
    auto_deduplicate: bool,
    include_index: bool,
    theme: String,
    language: String,
    memory_enabled: bool,
    memory_auto_add_history: bool,
    memory_notify_time: String,
    memory_max_daily_reviews: u64,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            default_group_id: None,
            default_allow_repeat: true,
            default_output_format: "lines".to_string(),
            auto_deduplicate: true,
            include_index: false,
            theme: "system".to_string(),
            language: "zh-CN".to_string(),
            memory_enabled: true,
            memory_auto_add_history: true,
            memory_notify_time: "19:00".to_string(),
            memory_max_daily_reviews: 50,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConnectionStatus {
    ok: bool,
    message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MaterialGroup {
    id: u64,
    name: String,
    created_at: String,
    updated_at: String,
    item_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MaterialItem {
    id: u64,
    group_id: u64,
    value: String,
    enabled: bool,
    weight: f64,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct QuoteGroup {
    id: u64,
    name: String,
    created_at: String,
    updated_at: String,
    item_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct QuoteItem {
    id: u64,
    group_id: u64,
    value: String,
    enabled: bool,
    weight: f64,
    pinned: bool,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GenerationHistory {
    id: u64,
    group_id: Option<u64>,
    group_name: Option<String>,
    source_label: Option<String>,
    count_requested: u64,
    allow_repeat: bool,
    output_format: String,
    include_index: bool,
    result_preview: String,
    result_length: u64,
    created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GenerationPreset {
    id: u64,
    name: String,
    count_requested: u64,
    allow_repeat: bool,
    output_format: String,
    #[serde(default)]
    output_template: String,
    include_index: bool,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MemorySummary {
    total_plans: u64,
    total_reviews: u64,
    reviewed_count: u64,
    pending_count: u64,
    due_count: u64,
    overdue_count: u64,
    today_due_count: u64,
    completion_rate: u64,
    should_notify: bool,
    notification_date: String,
    notification_text: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MemoryReview {
    id: u64,
    plan_id: u64,
    history_id: u64,
    stage: u64,
    interval_minutes: u64,
    interval_label: String,
    due_at: String,
    status: String,
    reviewed_at: Option<String>,
    postponed_until: Option<String>,
    effective_due_at: String,
    group_id: Option<u64>,
    group_name: Option<String>,
    source_label: Option<String>,
    count_requested: u64,
    result_preview: String,
    result_length: u64,
    history_created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MemoryDayCount {
    date: String,
    count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MemoryData {
    summary: MemorySummary,
    due_reviews: Vec<MemoryReview>,
    upcoming_reviews: Vec<MemoryReview>,
    day_counts: Vec<MemoryDayCount>,
}

impl Default for MemoryData {
    fn default() -> Self {
        Self {
            summary: MemorySummary {
                total_plans: 0,
                total_reviews: 0,
                reviewed_count: 0,
                pending_count: 0,
                due_count: 0,
                overdue_count: 0,
                today_due_count: 0,
                completion_rate: 0,
                should_notify: false,
                notification_date: String::new(),
                notification_text: String::new(),
            },
            due_reviews: Vec::new(),
            upcoming_reviews: Vec::new(),
            day_counts: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AppData {
    db_config: DbConfig,
    status: ConnectionStatus,
    settings: AppSettings,
    groups: Vec<MaterialGroup>,
    active_group_id: Option<u64>,
    items: Vec<MaterialItem>,
    history: Vec<GenerationHistory>,
    presets: Vec<GenerationPreset>,
    quote_groups: Vec<QuoteGroup>,
    quote_items: Vec<QuoteItem>,
    memory: MemoryData,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MutationResult {
    message: String,
    data: AppData,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportResult {
    file_name: String,
    content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupItem {
    value: String,
    enabled: bool,
    #[serde(default = "default_weight")]
    weight: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupGroup {
    name: String,
    items: Vec<BackupItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupHistory {
    group_name: Option<String>,
    #[serde(default)]
    source_label: Option<String>,
    count_requested: u64,
    allow_repeat: bool,
    output_format: String,
    include_index: bool,
    result: String,
    created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupData {
    version: u64,
    exported_at: String,
    default_group_name: Option<String>,
    settings: AppSettings,
    groups: Vec<BackupGroup>,
    #[serde(default)]
    presets: Vec<GenerationPreset>,
    history: Vec<BackupHistory>,
}

fn app_config_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|err| format!("无法读取应用配置目录：{err}"))?;
    fs::create_dir_all(&dir).map_err(|err| format!("无法创建应用配置目录：{err}"))?;
    Ok(dir)
}

fn db_config_path(app: &AppHandle) -> AppResult<PathBuf> {
    Ok(app_config_dir(app)?.join("mysql-config.json"))
}

fn read_db_config(app: &AppHandle) -> DbConfig {
    db_config_path(app)
        .ok()
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|content| serde_json::from_str::<DbConfig>(&content).ok())
        .unwrap_or_default()
}

fn write_db_config(app: &AppHandle, config: &DbConfig) -> AppResult<()> {
    let content = serde_json::to_string_pretty(config)
        .map_err(|err| format!("无法序列化 MySQL 配置：{err}"))?;
    fs::write(db_config_path(app)?, content).map_err(|err| format!("无法保存 MySQL 配置：{err}"))
}

fn public_db_config(config: &DbConfig) -> DbConfig {
    let mut public_config = config.clone();
    public_config.password.clear();
    public_config
}

fn same_connection(left: &DbConfig, right: &DbConfig) -> bool {
    left.host.trim() == right.host.trim()
        && left.port == right.port
        && left.user.trim() == right.user.trim()
        && left.database.trim() == right.database.trim()
}

fn merge_saved_password(app: &AppHandle, mut config: DbConfig) -> DbConfig {
    let saved = read_db_config(app);
    if config.password.is_empty() && !saved.password.is_empty() && same_connection(&config, &saved)
    {
        config.password = saved.password;
    }
    config
}

fn validate_config(config: &DbConfig) -> AppResult<()> {
    if config.host.trim().is_empty() {
        return Err("MySQL 主机不能为空".to_string());
    }
    if config.user.trim().is_empty() {
        return Err("MySQL 用户名不能为空".to_string());
    }
    if config.database.trim().is_empty() {
        return Err("数据库名称不能为空".to_string());
    }
    if !config
        .database
        .chars()
        .all(|char| char.is_ascii_alphanumeric() || char == '_')
    {
        return Err("数据库名称只能包含英文字母、数字和下划线".to_string());
    }
    Ok(())
}

fn default_weight() -> f64 {
    1.0
}

fn normalized_weight(value: f64) -> f64 {
    if !value.is_finite() || value < 0.0 {
        0.0
    } else {
        (value * 1000.0).round() / 1000.0
    }
}

fn optional_label(value: Option<String>) -> Option<String> {
    let label = value?.trim().chars().take(120).collect::<String>();
    if label.is_empty() {
        None
    } else {
        Some(label)
    }
}

fn mysql_opts(config: &DbConfig, include_database: bool) -> OptsBuilder {
    let mut builder = OptsBuilder::new()
        .ip_or_hostname(Some(config.host.trim().to_string()))
        .tcp_port(config.port)
        .user(Some(config.user.trim().to_string()));

    if !config.password.is_empty() {
        builder = builder.pass(Some(config.password.clone()));
    }
    if include_database {
        builder = builder.db_name(Some(config.database.trim().to_string()));
    }
    builder
}

fn mysql_conn(config: &DbConfig) -> AppResult<PooledConn> {
    validate_config(config)?;
    let pool = Pool::new(mysql_opts(config, true))
        .map_err(|err| format!("无法创建 MySQL 连接池：{err}"))?;
    pool.get_conn()
        .map_err(|err| format!("无法连接 MySQL 数据库：{err}"))
}

fn mysql_server_conn(config: &DbConfig) -> AppResult<PooledConn> {
    validate_config(config)?;
    let pool = Pool::new(mysql_opts(config, false))
        .map_err(|err| format!("无法创建 MySQL 连接池：{err}"))?;
    pool.get_conn()
        .map_err(|err| format!("无法连接 MySQL 服务：{err}"))
}

fn create_schema(conn: &mut PooledConn) -> AppResult<()> {
    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS material_groups (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            name VARCHAR(120) NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uniq_material_group_name (name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建素材库表：{err}"))?;

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS material_items (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            group_id BIGINT UNSIGNED NOT NULL,
            value TEXT NOT NULL,
            enabled TINYINT(1) NOT NULL DEFAULT 1,
            weight DOUBLE NOT NULL DEFAULT 1,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_material_items_group_id (group_id),
            CONSTRAINT fk_material_items_group
                FOREIGN KEY (group_id)
                REFERENCES material_groups(id)
                ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建素材表：{err}"))?;

    match conn.query_drop("ALTER TABLE material_items ADD COLUMN weight DOUBLE NOT NULL DEFAULT 1")
    {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1060 => {}
        Err(err) => return Err(format!("无法更新素材权重字段：{err}")),
    }

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS generation_history (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            group_id BIGINT UNSIGNED NULL,
            source_label VARCHAR(120) NULL,
            count_requested INT UNSIGNED NOT NULL,
            allow_repeat TINYINT(1) NOT NULL,
            output_format VARCHAR(40) NOT NULL,
            include_index TINYINT(1) NOT NULL,
            result LONGTEXT NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_generation_history_created_at (created_at),
            KEY idx_generation_history_group_id (group_id),
            CONSTRAINT fk_generation_history_group
                FOREIGN KEY (group_id)
                REFERENCES material_groups(id)
                ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建历史记录表：{err}"))?;

    match conn
        .query_drop("ALTER TABLE generation_history ADD COLUMN source_label VARCHAR(120) NULL")
    {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1060 => {}
        Err(err) => return Err(format!("无法更新历史来源字段：{err}")),
    }

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS app_settings (
            setting_key VARCHAR(80) NOT NULL,
            setting_value TEXT NOT NULL,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (setting_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建设置表：{err}"))?;

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS generation_presets (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            name VARCHAR(120) NOT NULL,
            count_requested INT UNSIGNED NOT NULL,
            allow_repeat TINYINT(1) NOT NULL,
            output_format VARCHAR(40) NOT NULL,
            output_template TEXT NOT NULL,
            include_index TINYINT(1) NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uniq_generation_preset_name (name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建规则预设表：{err}"))?;

    match conn.query_drop("ALTER TABLE generation_presets ADD COLUMN output_template TEXT NULL") {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1060 => {}
        Err(err) => return Err(format!("无法更新规则预设模板字段：{err}")),
    }

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS quote_groups (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            name VARCHAR(120) NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uniq_quote_group_name (name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建语录库表：{err}"))?;

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS quote_items (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            group_id BIGINT UNSIGNED NOT NULL,
            value TEXT NOT NULL,
            enabled TINYINT(1) NOT NULL DEFAULT 1,
            weight DOUBLE NOT NULL DEFAULT 1,
            pinned TINYINT(1) NOT NULL DEFAULT 0,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_quote_items_group_id (group_id),
            CONSTRAINT fk_quote_items_group
                FOREIGN KEY (group_id)
                REFERENCES quote_groups(id)
                ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建语录表：{err}"))?;

    match conn.query_drop("ALTER TABLE quote_items ADD COLUMN weight DOUBLE NOT NULL DEFAULT 1") {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1060 => {}
        Err(err) => return Err(format!("无法更新语录权重字段：{err}")),
    }

    match conn.query_drop("ALTER TABLE quote_items ADD COLUMN pinned TINYINT(1) NOT NULL DEFAULT 0")
    {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1060 => {}
        Err(err) => return Err(format!("无法更新语录固定字段：{err}")),
    }

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS memory_plans (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            history_id BIGINT UNSIGNED NOT NULL,
            enabled TINYINT(1) NOT NULL DEFAULT 1,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uniq_memory_plan_history (history_id),
            CONSTRAINT fk_memory_plan_history
                FOREIGN KEY (history_id)
                REFERENCES generation_history(id)
                ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建记忆计划表：{err}"))?;

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS memory_reviews (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            plan_id BIGINT UNSIGNED NOT NULL,
            history_id BIGINT UNSIGNED NOT NULL,
            stage INT UNSIGNED NOT NULL,
            interval_minutes INT UNSIGNED NOT NULL,
            interval_label VARCHAR(40) NOT NULL,
            due_at DATETIME NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'pending',
            reviewed_at DATETIME NULL,
            postponed_until DATETIME NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uniq_memory_review_stage (plan_id, stage),
            KEY idx_memory_reviews_due (status, due_at),
            KEY idx_memory_reviews_history (history_id),
            CONSTRAINT fk_memory_review_plan
                FOREIGN KEY (plan_id)
                REFERENCES memory_plans(id)
                ON DELETE CASCADE,
            CONSTRAINT fk_memory_review_history
                FOREIGN KEY (history_id)
                REFERENCES generation_history(id)
                ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建记忆复习表：{err}"))?;

    conn.exec_drop(
        "INSERT IGNORE INTO material_groups (name) VALUES (:name)",
        params! { "name" => "默认素材库" },
    )
    .map_err(|err| format!("无法创建默认素材库：{err}"))?;

    conn.exec_drop(
        "INSERT IGNORE INTO quote_groups (name) VALUES (:name)",
        params! { "name" => "默认语录库" },
    )
    .map_err(|err| format!("无法创建默认语录库：{err}"))?;

    Ok(())
}

fn ensure_database(config: &DbConfig) -> AppResult<()> {
    let mut server_conn = mysql_server_conn(config)?;
    let sql = format!(
        "CREATE DATABASE IF NOT EXISTS `{}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
        config.database
    );
    server_conn
        .query_drop(sql)
        .map_err(|err| format!("无法创建数据库：{err}"))?;

    let mut conn = mysql_conn(config)?;
    create_schema(&mut conn)?;
    let settings = load_settings(&mut conn).unwrap_or_default();
    save_settings_to_db(&mut conn, &settings)?;
    Ok(())
}

fn test_mysql_connection(config: &DbConfig) -> AppResult<String> {
    let mut server_conn = mysql_server_conn(config)?;
    server_conn
        .query_drop("SELECT 1")
        .map_err(|err| format!("MySQL 连接测试失败：{err}"))?;

    let exists = server_conn
        .exec_first::<String, _, _>(
            "SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = :database",
            params! { "database" => config.database.trim() },
        )
        .map_err(|err| format!("无法检查数据库是否存在：{err}"))?
        .is_some();

    if exists {
        Ok("连接成功，数据库已存在".to_string())
    } else {
        Ok("连接成功，数据库尚未初始化".to_string())
    }
}

fn normalize_notify_time(value: &str) -> String {
    let text = value.trim();
    let bytes = text.as_bytes();
    if bytes.len() == 5
        && bytes[0].is_ascii_digit()
        && bytes[1].is_ascii_digit()
        && bytes[2] == b':'
        && bytes[3].is_ascii_digit()
        && bytes[4].is_ascii_digit()
    {
        text.to_string()
    } else {
        "19:00".to_string()
    }
}

fn normalize_daily_review_limit(value: u64) -> u64 {
    value.clamp(10, 500)
}

fn normalize_memory_status(status: &str) -> AppResult<&str> {
    match status {
        "pending" | "reviewed" | "skipped" | "postponed" => Ok(status),
        _ => Err("复习状态不正确".to_string()),
    }
}

fn load_settings(conn: &mut PooledConn) -> AppResult<AppSettings> {
    let rows: Vec<(String, String)> = conn
        .query("SELECT setting_key, setting_value FROM app_settings")
        .map_err(|err| format!("无法读取设置：{err}"))?;
    let mut values: HashMap<String, String> = rows.into_iter().collect();
    let mut settings = AppSettings::default();

    settings.default_group_id = values
        .remove("default_group_id")
        .and_then(|value| value.parse::<u64>().ok());
    settings.default_allow_repeat = values
        .remove("default_allow_repeat")
        .map(|value| value == "true")
        .unwrap_or(settings.default_allow_repeat);
    settings.default_output_format = values
        .remove("default_output_format")
        .unwrap_or(settings.default_output_format);
    settings.auto_deduplicate = values
        .remove("auto_deduplicate")
        .map(|value| value == "true")
        .unwrap_or(settings.auto_deduplicate);
    settings.include_index = values
        .remove("include_index")
        .map(|value| value == "true")
        .unwrap_or(settings.include_index);
    settings.theme = values.remove("theme").unwrap_or(settings.theme);
    settings.language = values.remove("language").unwrap_or(settings.language);
    settings.memory_enabled = values
        .remove("memory_enabled")
        .map(|value| value == "true")
        .unwrap_or(settings.memory_enabled);
    settings.memory_auto_add_history = values
        .remove("memory_auto_add_history")
        .map(|value| value == "true")
        .unwrap_or(settings.memory_auto_add_history);
    settings.memory_notify_time = values
        .remove("memory_notify_time")
        .map(|value| normalize_notify_time(&value))
        .unwrap_or(settings.memory_notify_time);
    settings.memory_max_daily_reviews = values
        .remove("memory_max_daily_reviews")
        .and_then(|value| value.parse::<u64>().ok())
        .map(normalize_daily_review_limit)
        .unwrap_or(settings.memory_max_daily_reviews);

    if settings.default_group_id.is_none() {
        settings.default_group_id = conn
            .query_first::<u64, _>("SELECT id FROM material_groups ORDER BY id LIMIT 1")
            .map_err(|err| format!("无法读取默认素材库：{err}"))?;
    }

    Ok(settings)
}

fn save_settings_to_db(conn: &mut PooledConn, settings: &AppSettings) -> AppResult<()> {
    let pairs = vec![
        (
            "default_group_id",
            settings
                .default_group_id
                .map(|value| value.to_string())
                .unwrap_or_default(),
        ),
        (
            "default_allow_repeat",
            settings.default_allow_repeat.to_string(),
        ),
        (
            "default_output_format",
            settings.default_output_format.clone(),
        ),
        ("auto_deduplicate", settings.auto_deduplicate.to_string()),
        ("include_index", settings.include_index.to_string()),
        ("theme", settings.theme.clone()),
        ("language", settings.language.clone()),
        ("memory_enabled", settings.memory_enabled.to_string()),
        (
            "memory_auto_add_history",
            settings.memory_auto_add_history.to_string(),
        ),
        (
            "memory_notify_time",
            normalize_notify_time(&settings.memory_notify_time),
        ),
        (
            "memory_max_daily_reviews",
            normalize_daily_review_limit(settings.memory_max_daily_reviews).to_string(),
        ),
    ];

    for (key, value) in pairs {
        conn.exec_drop(
            r#"
            INSERT INTO app_settings (setting_key, setting_value)
            VALUES (:setting_key, :setting_value)
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)
            "#,
            params! {
                "setting_key" => key,
                "setting_value" => value,
            },
        )
        .map_err(|err| format!("无法保存设置：{err}"))?;
    }
    Ok(())
}

fn load_groups(conn: &mut PooledConn) -> AppResult<Vec<MaterialGroup>> {
    conn.query_map(
        r#"
        SELECT
            g.id,
            g.name,
            DATE_FORMAT(g.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at,
            COUNT(i.id) AS item_count
        FROM material_groups g
        LEFT JOIN material_items i ON i.group_id = g.id
        GROUP BY g.id, g.name, g.created_at, g.updated_at
        ORDER BY g.id ASC
        "#,
        |(id, name, created_at, updated_at, item_count)| MaterialGroup {
            id,
            name,
            created_at,
            updated_at,
            item_count,
        },
    )
    .map_err(|err| format!("无法读取素材库：{err}"))
}

fn group_exists(conn: &mut PooledConn, group_id: u64) -> AppResult<bool> {
    let count = conn
        .exec_first::<u64, _, _>(
            "SELECT COUNT(*) FROM material_groups WHERE id = :id",
            params! { "id" => group_id },
        )
        .map_err(|err| format!("无法读取素材库：{err}"))?
        .unwrap_or(0);
    Ok(count > 0)
}

fn item_group_id(conn: &mut PooledConn, item_id: u64) -> AppResult<u64> {
    conn.exec_first::<u64, _, _>(
        "SELECT group_id FROM material_items WHERE id = :id",
        params! { "id" => item_id },
    )
    .map_err(|err| format!("无法读取素材：{err}"))?
    .ok_or_else(|| "素材不存在".to_string())
}

fn resolve_active_group_id(
    conn: &mut PooledConn,
    requested_group_id: Option<u64>,
    settings: &AppSettings,
) -> AppResult<Option<u64>> {
    if let Some(group_id) = requested_group_id {
        if group_exists(conn, group_id)? {
            return Ok(Some(group_id));
        }
    }

    if let Some(group_id) = settings.default_group_id {
        if group_exists(conn, group_id)? {
            return Ok(Some(group_id));
        }
    }

    conn.query_first::<u64, _>("SELECT id FROM material_groups ORDER BY id LIMIT 1")
        .map_err(|err| format!("无法读取默认素材库：{err}"))
}

fn load_items(conn: &mut PooledConn, group_id: Option<u64>) -> AppResult<Vec<MaterialItem>> {
    let Some(group_id) = group_id else {
        return Ok(Vec::new());
    };

    conn.exec_map(
        r#"
        SELECT
            id,
            group_id,
            value,
            enabled,
            weight,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
        FROM material_items
        WHERE group_id = :group_id
        ORDER BY id DESC
        "#,
        params! { "group_id" => group_id },
        |(id, group_id, value, enabled, weight, created_at, updated_at): (
            u64,
            u64,
            String,
            u8,
            f64,
            String,
            String,
        )| MaterialItem {
            id,
            group_id,
            value,
            enabled: enabled != 0,
            weight,
            created_at,
            updated_at,
        },
    )
    .map_err(|err| format!("无法读取素材：{err}"))
}

#[tauri::command]
fn load_items_for_groups(app: AppHandle, group_ids: Vec<u64>) -> AppResult<Vec<MaterialItem>> {
    let ids: Vec<u64> = group_ids
        .into_iter()
        .filter(|id| *id > 0)
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    if ids.is_empty() {
        return Ok(Vec::new());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let id_list = ids.iter().map(u64::to_string).collect::<Vec<_>>().join(",");
    let sql = format!(
        r#"
        SELECT
            id,
            group_id,
            value,
            enabled,
            weight,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
        FROM material_items
        WHERE group_id IN ({id_list}) AND enabled = 1
        ORDER BY group_id ASC, id DESC
        "#
    );

    conn.query_map(
        sql,
        |(id, group_id, value, enabled, weight, created_at, updated_at): (
            u64,
            u64,
            String,
            u8,
            f64,
            String,
            String,
        )| MaterialItem {
            id,
            group_id,
            value,
            enabled: enabled != 0,
            weight,
            created_at,
            updated_at,
        },
    )
    .map_err(|err| format!("无法读取混合素材：{err}"))
}

fn load_history(conn: &mut PooledConn) -> AppResult<Vec<GenerationHistory>> {
    conn.query_map(
        r#"
        SELECT
            h.id,
            h.group_id,
            g.name,
            h.source_label,
            h.count_requested,
            h.allow_repeat,
            h.output_format,
            h.include_index,
            CASE
                WHEN CHAR_LENGTH(h.result) > 500 THEN CONCAT(SUBSTRING(h.result, 1, 500), '...')
                ELSE h.result
            END AS result_preview,
            CHAR_LENGTH(h.result) AS result_length,
            DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
        FROM generation_history h
        LEFT JOIN material_groups g ON g.id = h.group_id
        ORDER BY h.created_at DESC, h.id DESC
        LIMIT 50
        "#,
        |(
            id,
            group_id,
            group_name,
            source_label,
            count_requested,
            allow_repeat,
            output_format,
            include_index,
            result_preview,
            result_length,
            created_at,
        ): (
            u64,
            Option<u64>,
            Option<String>,
            Option<String>,
            u64,
            u8,
            String,
            u8,
            String,
            u64,
            String,
        )| GenerationHistory {
            id,
            group_id,
            group_name,
            source_label,
            count_requested,
            allow_repeat: allow_repeat != 0,
            output_format,
            include_index: include_index != 0,
            result_preview,
            result_length,
            created_at,
        },
    )
    .map_err(|err| format!("无法读取历史记录：{err}"))
}

fn load_presets(conn: &mut PooledConn) -> AppResult<Vec<GenerationPreset>> {
    conn.query_map(
        r#"
        SELECT
            id,
            name,
            count_requested,
            allow_repeat,
            output_format,
            COALESCE(output_template, '') AS output_template,
            include_index,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
        FROM generation_presets
        ORDER BY updated_at DESC, id DESC
        "#,
        |(
            id,
            name,
            count_requested,
            allow_repeat,
            output_format,
            output_template,
            include_index,
            created_at,
            updated_at,
        ): (u64, String, u64, u8, String, String, u8, String, String)| GenerationPreset {
            id,
            name,
            count_requested,
            allow_repeat: allow_repeat != 0,
            output_format,
            output_template,
            include_index: include_index != 0,
            created_at,
            updated_at,
        },
    )
    .map_err(|err| format!("无法读取规则预设：{err}"))
}

fn load_quote_groups(conn: &mut PooledConn) -> AppResult<Vec<QuoteGroup>> {
    conn.query_map(
        r#"
        SELECT
            g.id,
            g.name,
            DATE_FORMAT(g.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at,
            COUNT(i.id) AS item_count
        FROM quote_groups g
        LEFT JOIN quote_items i ON i.group_id = g.id
        GROUP BY g.id, g.name, g.created_at, g.updated_at
        ORDER BY g.id ASC
        "#,
        |(id, name, created_at, updated_at, item_count)| QuoteGroup {
            id,
            name,
            created_at,
            updated_at,
            item_count,
        },
    )
    .map_err(|err| format!("无法读取语录库：{err}"))
}

fn load_quote_items(conn: &mut PooledConn) -> AppResult<Vec<QuoteItem>> {
    conn.query_map(
        r#"
        SELECT
            id,
            group_id,
            value,
            enabled,
            weight,
            pinned,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
        FROM quote_items
        ORDER BY group_id ASC, id DESC
        "#,
        |(id, group_id, value, enabled, weight, pinned, created_at, updated_at): (
            u64,
            u64,
            String,
            u8,
            f64,
            u8,
            String,
            String,
        )| QuoteItem {
            id,
            group_id,
            value,
            enabled: enabled != 0,
            weight,
            pinned: pinned != 0,
            created_at,
            updated_at,
        },
    )
    .map_err(|err| format!("无法读取语录：{err}"))
}

fn quote_group_exists(conn: &mut PooledConn, group_id: u64) -> AppResult<bool> {
    let count = conn
        .exec_first::<u64, _, _>(
            "SELECT COUNT(*) FROM quote_groups WHERE id = :id",
            params! { "id" => group_id },
        )
        .map_err(|err| format!("无法读取语录库：{err}"))?
        .unwrap_or(0);
    Ok(count > 0)
}

fn quote_group_id(conn: &mut PooledConn, quote_id: u64) -> AppResult<u64> {
    conn.exec_first::<u64, _, _>(
        "SELECT group_id FROM quote_items WHERE id = :id",
        params! { "id" => quote_id },
    )
    .map_err(|err| format!("无法读取语录：{err}"))?
    .ok_or_else(|| "语录不存在".to_string())
}

fn memory_review_select_sql(where_sql: &str, order_sql: &str, limit_sql: &str) -> String {
    format!(
        r#"
        SELECT
            r.id,
            r.plan_id,
            r.history_id,
            r.stage,
            r.interval_minutes,
            r.interval_label,
            DATE_FORMAT(r.due_at, '%Y-%m-%d %H:%i:%s') AS due_at,
            r.status,
            DATE_FORMAT(r.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at,
            DATE_FORMAT(r.postponed_until, '%Y-%m-%d %H:%i:%s') AS postponed_until,
            DATE_FORMAT(COALESCE(r.postponed_until, r.due_at), '%Y-%m-%d %H:%i:%s') AS effective_due_at,
            h.group_id,
            g.name AS group_name,
            h.source_label,
            h.count_requested,
            CASE
                WHEN CHAR_LENGTH(h.result) > 240 THEN CONCAT(SUBSTRING(h.result, 1, 240), '...')
                ELSE h.result
            END AS result_preview,
            CHAR_LENGTH(h.result) AS result_length,
            DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS history_created_at
        FROM memory_reviews r
        INNER JOIN memory_plans p ON p.id = r.plan_id
        INNER JOIN generation_history h ON h.id = r.history_id
        LEFT JOIN material_groups g ON g.id = h.group_id
        WHERE p.enabled = 1 {where_sql}
        {order_sql}
        {limit_sql}
        "#
    )
}

fn memory_review_from_row(mut row: Row) -> MemoryReview {
    MemoryReview {
        id: row.take("id").unwrap_or_default(),
        plan_id: row.take("plan_id").unwrap_or_default(),
        history_id: row.take("history_id").unwrap_or_default(),
        stage: row.take("stage").unwrap_or_default(),
        interval_minutes: row.take("interval_minutes").unwrap_or_default(),
        interval_label: row.take("interval_label").unwrap_or_default(),
        due_at: row.take("due_at").unwrap_or_default(),
        status: row.take("status").unwrap_or_default(),
        reviewed_at: row.take::<Option<String>, _>("reviewed_at").unwrap_or(None),
        postponed_until: row
            .take::<Option<String>, _>("postponed_until")
            .unwrap_or(None),
        effective_due_at: row.take("effective_due_at").unwrap_or_default(),
        group_id: row.take::<Option<u64>, _>("group_id").unwrap_or(None),
        group_name: row.take::<Option<String>, _>("group_name").unwrap_or(None),
        source_label: row
            .take::<Option<String>, _>("source_label")
            .unwrap_or(None),
        count_requested: row.take("count_requested").unwrap_or_default(),
        result_preview: row.take("result_preview").unwrap_or_default(),
        result_length: row.take("result_length").unwrap_or_default(),
        history_created_at: row.take("history_created_at").unwrap_or_default(),
    }
}

fn load_memory_reviews(conn: &mut PooledConn, sql: String) -> AppResult<Vec<MemoryReview>> {
    conn.query::<Row, _>(sql)
        .map(|rows| rows.into_iter().map(memory_review_from_row).collect())
        .map_err(|err| format!("无法读取记忆复习：{err}"))
}

fn load_memory_reviews_with_history(
    conn: &mut PooledConn,
    history_id: u64,
) -> AppResult<Vec<MemoryReview>> {
    let sql =
        memory_review_select_sql("AND r.history_id = :history_id", "ORDER BY r.stage ASC", "");
    conn.exec::<Row, _, _>(sql, params! { "history_id" => history_id })
        .map(|rows| rows.into_iter().map(memory_review_from_row).collect())
        .map_err(|err| format!("无法读取记忆时间轴：{err}"))
}

fn create_memory_plan_for_history(conn: &mut PooledConn, history_id: u64) -> AppResult<()> {
    conn.exec_drop(
        "INSERT IGNORE INTO memory_plans (history_id) VALUES (:history_id)",
        params! { "history_id" => history_id },
    )
    .map_err(|err| format!("无法创建记忆计划：{err}"))?;

    let plan_id = conn
        .exec_first::<u64, _, _>(
            "SELECT id FROM memory_plans WHERE history_id = :history_id",
            params! { "history_id" => history_id },
        )
        .map_err(|err| format!("无法读取记忆计划：{err}"))?
        .ok_or_else(|| "无法创建记忆计划".to_string())?;

    for (stage, label, minutes) in MEMORY_INTERVALS {
        let sql = format!(
            r#"
            INSERT IGNORE INTO memory_reviews
                (plan_id, history_id, stage, interval_minutes, interval_label, due_at)
            SELECT :plan_id, :history_id, :stage, :interval_minutes, :interval_label,
                DATE_ADD(created_at, INTERVAL {minutes} MINUTE)
            FROM generation_history
            WHERE id = :history_id
            "#
        );
        conn.exec_drop(
            sql,
            params! {
                "plan_id" => plan_id,
                "history_id" => history_id,
                "stage" => stage,
                "interval_minutes" => minutes,
                "interval_label" => label,
            },
        )
        .map_err(|err| format!("无法创建记忆复习节点：{err}"))?;
    }

    Ok(())
}

fn backfill_memory_plan_records(conn: &mut PooledConn) -> AppResult<u64> {
    let ids: Vec<u64> = conn
        .query(
            r#"
            SELECT h.id
            FROM generation_history h
            LEFT JOIN memory_plans p ON p.history_id = h.id
            WHERE p.id IS NULL
            ORDER BY h.created_at ASC, h.id ASC
            "#,
        )
        .map_err(|err| format!("无法读取旧历史：{err}"))?;

    for history_id in &ids {
        create_memory_plan_for_history(conn, *history_id)?;
    }

    Ok(ids.len() as u64)
}

fn load_memory_data(conn: &mut PooledConn, settings: &AppSettings) -> AppResult<MemoryData> {
    if !settings.memory_enabled {
        return Ok(MemoryData::default());
    }

    let limit = normalize_daily_review_limit(settings.memory_max_daily_reviews);
    let due_reviews = load_memory_reviews(
        conn,
        memory_review_select_sql(
            "AND r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) <= NOW()",
            "ORDER BY COALESCE(r.postponed_until, r.due_at) ASC, r.stage ASC",
            &format!("LIMIT {limit}"),
        ),
    )?;
    let upcoming_reviews = load_memory_reviews(
        conn,
        memory_review_select_sql(
            "AND r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) > NOW()",
            "ORDER BY COALESCE(r.postponed_until, r.due_at) ASC, r.stage ASC",
            "LIMIT 20",
        ),
    )?;

    let notify_time = normalize_notify_time(&settings.memory_notify_time);
    let totals = conn
        .exec_first::<(u64, u64, u64, u64, u64, u64, u64, String, u8), _, _>(
            r#"
            SELECT
                (SELECT COUNT(*) FROM memory_plans WHERE enabled = 1) AS total_plans,
                (SELECT COUNT(*) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1) AS total_reviews,
                (SELECT COUNT(*) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1 AND r.status = 'reviewed') AS reviewed_count,
                (SELECT COUNT(*) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1 AND r.status IN ('pending', 'postponed')) AS pending_count,
                (SELECT COUNT(*) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1 AND r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) <= NOW()) AS due_count,
                (SELECT COUNT(*) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1 AND r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) < CURDATE()) AS overdue_count,
                (SELECT COUNT(*) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1 AND r.status IN ('pending', 'postponed') AND DATE(COALESCE(r.postponed_until, r.due_at)) = CURDATE()) AS today_due_count,
                DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS notification_date,
                NOW() >= STR_TO_DATE(CONCAT(CURDATE(), ' ', :notify_time), '%Y-%m-%d %H:%i') AS after_notify_time
            "#,
            params! { "notify_time" => notify_time },
        )
        .map_err(|err| format!("无法读取记忆统计：{err}"))?
        .unwrap_or((0, 0, 0, 0, 0, 0, 0, String::new(), 0));

    let (
        total_plans,
        total_reviews,
        reviewed_count,
        pending_count,
        due_count,
        overdue_count,
        today_due_count,
        notification_date,
        after_notify_time,
    ) = totals;

    let day_counts = conn
        .query_map(
            r#"
            SELECT
                DATE_FORMAT(day_date, '%Y-%m-%d') AS date,
                COUNT(*) AS count
            FROM (
                SELECT DATE(COALESCE(r.postponed_until, r.due_at)) AS day_date
                FROM memory_reviews r
                INNER JOIN memory_plans p ON p.id = r.plan_id
                WHERE p.enabled = 1
                    AND r.status IN ('pending', 'postponed')
                    AND DATE(COALESCE(r.postponed_until, r.due_at)) BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 29 DAY)
            ) AS due_days
            GROUP BY day_date
            ORDER BY day_date ASC
            "#,
            |(date, count)| MemoryDayCount { date, count },
        )
        .map_err(|err| format!("无法读取未来复习数量：{err}"))?;

    let should_notify = after_notify_time != 0 && due_count > 0;
    Ok(MemoryData {
        summary: MemorySummary {
            total_plans,
            total_reviews,
            reviewed_count,
            pending_count,
            due_count,
            overdue_count,
            today_due_count,
            completion_rate: if total_reviews == 0 {
                0
            } else {
                (reviewed_count * 100) / total_reviews
            },
            should_notify,
            notification_date,
            notification_text: if should_notify {
                format!(
                    "记忆提醒：今天有 {due_count} 条历史记录需要复习，其中 {overdue_count} 条已逾期"
                )
            } else {
                String::new()
            },
        },
        due_reviews,
        upcoming_reviews,
        day_counts,
    })
}

fn connected_app_data(config: DbConfig, requested_group_id: Option<u64>) -> AppResult<AppData> {
    let mut conn = mysql_conn(&config)?;
    create_schema(&mut conn)?;
    let settings = load_settings(&mut conn)?;
    let active_group_id = resolve_active_group_id(&mut conn, requested_group_id, &settings)?;
    let groups = load_groups(&mut conn)?;
    let items = load_items(&mut conn, active_group_id)?;
    let history = load_history(&mut conn)?;
    let presets = load_presets(&mut conn)?;
    let quote_groups = load_quote_groups(&mut conn)?;
    let quote_items = load_quote_items(&mut conn)?;
    let memory = load_memory_data(&mut conn, &settings)?;

    Ok(AppData {
        db_config: public_db_config(&config),
        status: ConnectionStatus {
            ok: true,
            message: "MySQL 已连接".to_string(),
        },
        settings,
        groups,
        active_group_id,
        items,
        history,
        presets,
        quote_groups,
        quote_items,
        memory,
    })
}

fn app_data(app: &AppHandle, requested_group_id: Option<u64>) -> AppData {
    let config = read_db_config(app);
    match connected_app_data(config.clone(), requested_group_id) {
        Ok(data) => data,
        Err(err) => AppData {
            db_config: public_db_config(&config),
            status: ConnectionStatus {
                ok: false,
                message: err,
            },
            settings: AppSettings::default(),
            groups: Vec::new(),
            active_group_id: None,
            items: Vec::new(),
            history: Vec::new(),
            presets: Vec::new(),
            quote_groups: Vec::new(),
            quote_items: Vec::new(),
            memory: MemoryData::default(),
        },
    }
}

fn non_empty_name(value: &str, field: &str) -> AppResult<String> {
    let name = value.trim();
    if name.is_empty() {
        return Err(format!("{field}不能为空"));
    }
    Ok(name.to_string())
}

fn parse_lines(raw_text: &str) -> Vec<String> {
    raw_text
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(ToString::to_string)
        .collect()
}

fn unique_group_name(name: &str, used_names: &mut HashSet<String>) -> AppResult<String> {
    let base_name = non_empty_name(name, "素材库名称")?;
    if used_names.insert(base_name.clone()) {
        return Ok(base_name);
    }

    let mut index = 2;
    loop {
        let next_name = format!("{base_name} {index}");
        if used_names.insert(next_name.clone()) {
            return Ok(next_name);
        }
        index += 1;
    }
}

fn create_backup_data(conn: &mut PooledConn) -> AppResult<BackupData> {
    let settings = load_settings(conn)?;
    let exported_at = conn
        .query_first::<String, _>("SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s')")
        .map_err(|err| format!("无法读取当前时间：{err}"))?
        .unwrap_or_else(|| "1970-01-01 00:00:00".to_string());

    let groups: Vec<(u64, String)> = conn
        .query("SELECT id, name FROM material_groups ORDER BY id ASC")
        .map_err(|err| format!("无法读取素材库：{err}"))?;
    let items: Vec<(u64, String, u8, f64)> = conn
        .query(
            "SELECT group_id, value, enabled, weight FROM material_items ORDER BY group_id ASC, id ASC",
        )
        .map_err(|err| format!("无法读取素材：{err}"))?;

    let mut items_by_group: HashMap<u64, Vec<BackupItem>> = HashMap::new();
    for (group_id, value, enabled, weight) in items {
        items_by_group
            .entry(group_id)
            .or_default()
            .push(BackupItem {
                value,
                enabled: enabled != 0,
                weight: normalized_weight(weight),
            });
    }

    let default_group_name = groups
        .iter()
        .find(|(id, _)| Some(*id) == settings.default_group_id)
        .map(|(_, name)| name.clone());

    let backup_groups = groups
        .iter()
        .map(|(id, name)| BackupGroup {
            name: name.clone(),
            items: items_by_group.remove(id).unwrap_or_default(),
        })
        .collect();

    let history = conn
        .query_map(
            r#"
            SELECT
                g.name,
                h.source_label,
                h.count_requested,
                h.allow_repeat,
                h.output_format,
                h.include_index,
                h.result,
                DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
            FROM generation_history h
            LEFT JOIN material_groups g ON g.id = h.group_id
            ORDER BY h.created_at ASC, h.id ASC
            "#,
            |(
                group_name,
                source_label,
                count_requested,
                allow_repeat,
                output_format,
                include_index,
                result,
                created_at,
            ): (
                Option<String>,
                Option<String>,
                u64,
                u8,
                String,
                u8,
                String,
                String,
            )| BackupHistory {
                group_name,
                source_label,
                count_requested,
                allow_repeat: allow_repeat != 0,
                output_format,
                include_index: include_index != 0,
                result,
                created_at,
            },
        )
        .map_err(|err| format!("无法读取历史记录：{err}"))?;
    let presets = load_presets(conn)?;

    Ok(BackupData {
        version: 1,
        exported_at,
        default_group_name,
        settings,
        groups: backup_groups,
        presets,
        history,
    })
}

fn restore_backup_data(conn: &mut PooledConn, backup: BackupData) -> AppResult<Option<u64>> {
    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("无法开始恢复事务：{err}"))?;

    let result = (|| -> AppResult<Option<u64>> {
        conn.query_drop("DELETE FROM generation_history")
            .map_err(|err| format!("无法清空历史记录：{err}"))?;
        conn.query_drop("DELETE FROM material_items")
            .map_err(|err| format!("无法清空素材：{err}"))?;
        conn.query_drop("DELETE FROM generation_presets")
            .map_err(|err| format!("无法清空规则预设：{err}"))?;
        conn.query_drop("DELETE FROM material_groups")
            .map_err(|err| format!("无法清空素材库：{err}"))?;

        let mut used_names = HashSet::new();
        let mut group_name_to_id: HashMap<String, u64> = HashMap::new();
        let mut first_group_id = None;
        let groups = if backup.groups.is_empty() {
            vec![BackupGroup {
                name: "默认素材库".to_string(),
                items: Vec::new(),
            }]
        } else {
            backup.groups
        };

        for group in groups {
            let original_name = group.name.clone();
            let group_name = unique_group_name(&original_name, &mut used_names)?;
            conn.exec_drop(
                "INSERT INTO material_groups (name) VALUES (:name)",
                params! { "name" => &group_name },
            )
            .map_err(|err| format!("无法恢复素材库：{err}"))?;
            let group_id = conn.last_insert_id();
            if first_group_id.is_none() {
                first_group_id = Some(group_id);
            }
            group_name_to_id.insert(original_name, group_id);
            group_name_to_id.insert(group_name, group_id);

            for item in group.items {
                let value = item.value.trim();
                if value.is_empty() {
                    continue;
                }
                conn.exec_drop(
                    "INSERT INTO material_items (group_id, value, enabled, weight) VALUES (:group_id, :value, :enabled, :weight)",
                    params! {
                        "group_id" => group_id,
                        "value" => value,
                        "enabled" => if item.enabled { 1 } else { 0 },
                        "weight" => normalized_weight(item.weight),
                    },
                )
                .map_err(|err| format!("无法恢复素材：{err}"))?;
            }
        }

        let default_group_id = backup
            .default_group_name
            .as_ref()
            .and_then(|name| group_name_to_id.get(name).copied())
            .or(first_group_id);
        let mut settings = backup.settings;
        settings.default_group_id = default_group_id;
        save_settings_to_db(conn, &settings)?;

        for preset in backup.presets {
            let name = preset.name.trim();
            if name.is_empty() {
                continue;
            }
            let count_requested = preset.count_requested.clamp(1, MAX_GENERATION_COUNT);
            conn.exec_drop(
                r#"
                INSERT INTO generation_presets
                    (name, count_requested, allow_repeat, output_format, output_template, include_index)
                VALUES
                    (:name, :count_requested, :allow_repeat, :output_format, :output_template, :include_index)
                ON DUPLICATE KEY UPDATE
                    count_requested = VALUES(count_requested),
                    allow_repeat = VALUES(allow_repeat),
                    output_format = VALUES(output_format),
                    output_template = VALUES(output_template),
                    include_index = VALUES(include_index)
                "#,
                params! {
                    "name" => name,
                    "count_requested" => count_requested,
                    "allow_repeat" => if preset.allow_repeat { 1 } else { 0 },
                    "output_format" => preset.output_format,
                    "output_template" => preset.output_template,
                    "include_index" => if preset.include_index { 1 } else { 0 },
                },
            )
            .map_err(|err| format!("无法恢复规则预设：{err}"))?;
        }

        for entry in backup.history {
            if entry.result.trim().is_empty() {
                continue;
            }
            let group_id = entry
                .group_name
                .as_ref()
                .and_then(|name| group_name_to_id.get(name).copied());
            conn.exec_drop(
                r#"
                INSERT INTO generation_history
                    (group_id, source_label, count_requested, allow_repeat, output_format, include_index, result, created_at)
                VALUES
                    (:group_id, :source_label, :count_requested, :allow_repeat, :output_format, :include_index, :result, :created_at)
                "#,
                params! {
                    "group_id" => group_id,
                    "source_label" => optional_label(entry.source_label),
                    "count_requested" => entry.count_requested,
                    "allow_repeat" => if entry.allow_repeat { 1 } else { 0 },
                    "output_format" => entry.output_format,
                    "include_index" => if entry.include_index { 1 } else { 0 },
                    "result" => entry.result,
                    "created_at" => entry.created_at,
                },
            )
            .map_err(|err| format!("无法恢复历史记录：{err}"))?;
        }

        Ok(default_group_id)
    })();

    match result {
        Ok(default_group_id) => {
            conn.query_drop("COMMIT")
                .map_err(|err| format!("无法提交恢复事务：{err}"))?;
            Ok(default_group_id)
        }
        Err(err) => {
            let _ = conn.query_drop("ROLLBACK");
            Err(err)
        }
    }
}

#[tauri::command]
fn load_app_data(app: AppHandle, group_id: Option<u64>) -> AppData {
    app_data(&app, group_id)
}

#[tauri::command]
fn initialize_database(app: AppHandle, config: DbConfig) -> AppResult<AppData> {
    let config = merge_saved_password(&app, config);
    ensure_database(&config)?;
    write_db_config(&app, &config)?;
    Ok(app_data(&app, None))
}

#[tauri::command]
fn test_connection(app: AppHandle, config: DbConfig) -> ConnectionStatus {
    let config = merge_saved_password(&app, config);
    match test_mysql_connection(&config) {
        Ok(message) => ConnectionStatus { ok: true, message },
        Err(err) => ConnectionStatus {
            ok: false,
            message: err,
        },
    }
}

#[tauri::command]
fn save_app_settings(app: AppHandle, settings: AppSettings) -> AppResult<AppData> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    save_settings_to_db(&mut conn, &settings)?;
    Ok(app_data(&app, settings.default_group_id))
}

#[tauri::command]
fn create_group(app: AppHandle, name: String) -> AppResult<MutationResult> {
    let name = non_empty_name(&name, "素材库名称")?;
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.exec_drop(
        "INSERT INTO material_groups (name) VALUES (:name)",
        params! { "name" => &name },
    )
    .map_err(|err| format!("无法创建素材库：{err}"))?;
    Ok(MutationResult {
        message: format!("已创建素材库：{name}"),
        data: app_data(&app, Some(conn.last_insert_id())),
    })
}

#[tauri::command]
fn rename_group(app: AppHandle, id: u64, name: String) -> AppResult<MutationResult> {
    let name = non_empty_name(&name, "素材库名称")?;
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, id)? {
        return Err("素材库不存在".to_string());
    }
    conn.exec_drop(
        "UPDATE material_groups SET name = :name WHERE id = :id",
        params! { "name" => &name, "id" => id },
    )
    .map_err(|err| format!("无法重命名素材库：{err}"))?;
    Ok(MutationResult {
        message: "素材库已重命名".to_string(),
        data: app_data(&app, Some(id)),
    })
}

#[tauri::command]
fn delete_group(app: AppHandle, id: u64) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_count = conn
        .query_first::<u64, _>("SELECT COUNT(*) FROM material_groups")
        .map_err(|err| format!("无法读取素材库数量：{err}"))?
        .unwrap_or(0);
    if group_count <= 1 {
        return Err("至少需要保留一个素材库".to_string());
    }
    let fallback_group_id = conn
        .exec_first::<u64, _, _>(
            "SELECT id FROM material_groups WHERE id <> :id ORDER BY id LIMIT 1",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取备用素材库：{err}"))?;
    conn.exec_drop(
        "DELETE FROM material_groups WHERE id = :id",
        params! { "id" => id },
    )
    .map_err(|err| format!("无法删除素材库：{err}"))?;
    if conn.affected_rows() == 0 {
        return Err("素材库不存在".to_string());
    }
    let mut settings = load_settings(&mut conn).unwrap_or_default();
    if settings.default_group_id == Some(id) {
        settings.default_group_id = fallback_group_id;
        save_settings_to_db(&mut conn, &settings)?;
    }
    Ok(MutationResult {
        message: "素材库已删除".to_string(),
        data: app_data(&app, fallback_group_id),
    })
}

#[tauri::command]
fn create_quote_group(
    app: AppHandle,
    name: String,
    material_group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let name = non_empty_name(&name, "语录库名称")?;
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.exec_drop(
        "INSERT INTO quote_groups (name) VALUES (:name)",
        params! { "name" => &name },
    )
    .map_err(|err| format!("无法创建语录库：{err}"))?;
    Ok(MutationResult {
        message: format!("已创建语录库：{name}"),
        data: app_data(&app, material_group_id),
    })
}

#[tauri::command]
fn rename_quote_group(
    app: AppHandle,
    id: u64,
    name: String,
    material_group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let name = non_empty_name(&name, "语录库名称")?;
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !quote_group_exists(&mut conn, id)? {
        return Err("语录库不存在".to_string());
    }
    conn.exec_drop(
        "UPDATE quote_groups SET name = :name WHERE id = :id",
        params! { "name" => &name, "id" => id },
    )
    .map_err(|err| format!("无法重命名语录库：{err}"))?;
    Ok(MutationResult {
        message: "语录库已重命名".to_string(),
        data: app_data(&app, material_group_id),
    })
}

#[tauri::command]
fn delete_quote_group(
    app: AppHandle,
    id: u64,
    material_group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_count = conn
        .query_first::<u64, _>("SELECT COUNT(*) FROM quote_groups")
        .map_err(|err| format!("无法读取语录库数量：{err}"))?
        .unwrap_or(0);
    if group_count <= 1 {
        return Err("至少需要保留一个语录库".to_string());
    }
    conn.exec_drop(
        "DELETE FROM quote_groups WHERE id = :id",
        params! { "id" => id },
    )
    .map_err(|err| format!("无法删除语录库：{err}"))?;
    if conn.affected_rows() == 0 {
        return Err("语录库不存在".to_string());
    }
    Ok(MutationResult {
        message: "语录库已删除".to_string(),
        data: app_data(&app, material_group_id),
    })
}

#[tauri::command]
fn add_quotes(
    app: AppHandle,
    group_id: u64,
    raw_text: String,
    auto_deduplicate: bool,
    material_group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let lines = parse_lines(&raw_text);
    if lines.is_empty() {
        return Err("没有可保存的语录".to_string());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !quote_group_exists(&mut conn, group_id)? {
        return Err("语录库不存在".to_string());
    }

    let mut values = Vec::new();
    let mut seen_in_input = HashSet::new();
    if auto_deduplicate {
        let existing: Vec<String> = conn
            .exec_map(
                "SELECT value FROM quote_items WHERE group_id = :group_id",
                params! { "group_id" => group_id },
                |value| value,
            )
            .map_err(|err| format!("无法读取已有语录：{err}"))?;
        let mut seen: HashSet<String> = existing.into_iter().collect();
        for line in lines {
            if seen.insert(line.clone()) && seen_in_input.insert(line.clone()) {
                values.push(line);
            }
        }
    } else {
        values = lines;
    }

    if values.is_empty() {
        return Ok(MutationResult {
            message: "没有新增语录，重复内容已跳过".to_string(),
            data: app_data(&app, material_group_id),
        });
    }

    let params = values.iter().map(|value| {
        params! {
            "group_id" => group_id,
            "value" => value,
        }
    });
    conn.exec_batch(
        "INSERT INTO quote_items (group_id, value) VALUES (:group_id, :value)",
        params,
    )
    .map_err(|err| format!("无法保存语录：{err}"))?;

    Ok(MutationResult {
        message: format!("已新增 {} 条语录", values.len()),
        data: app_data(&app, material_group_id),
    })
}

#[tauri::command]
fn update_quote(
    app: AppHandle,
    id: u64,
    value: String,
    enabled: bool,
    weight: f64,
    pinned: bool,
    material_group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let value = non_empty_name(&value, "语录内容")?;
    let weight = normalized_weight(weight);
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    quote_group_id(&mut conn, id)?;
    conn.exec_drop(
        "UPDATE quote_items SET value = :value, enabled = :enabled, weight = :weight, pinned = :pinned WHERE id = :id",
        params! {
            "value" => &value,
            "enabled" => if enabled { 1 } else { 0 },
            "weight" => weight,
            "pinned" => if pinned { 1 } else { 0 },
            "id" => id,
        },
    )
    .map_err(|err| format!("无法更新语录：{err}"))?;
    Ok(MutationResult {
        message: "语录已更新".to_string(),
        data: app_data(&app, material_group_id),
    })
}

#[tauri::command]
fn delete_quote(
    app: AppHandle,
    id: u64,
    material_group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    quote_group_id(&mut conn, id)?;
    conn.exec_drop(
        "DELETE FROM quote_items WHERE id = :id",
        params! { "id" => id },
    )
    .map_err(|err| format!("无法删除语录：{err}"))?;
    Ok(MutationResult {
        message: "语录已删除".to_string(),
        data: app_data(&app, material_group_id),
    })
}

#[tauri::command]
fn add_items(
    app: AppHandle,
    group_id: u64,
    raw_text: String,
    auto_deduplicate: bool,
) -> AppResult<MutationResult> {
    let lines = parse_lines(&raw_text);
    if lines.is_empty() {
        return Err("没有可保存的素材".to_string());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, group_id)? {
        return Err("素材库不存在".to_string());
    }
    let mut values = Vec::new();
    let mut seen_in_input = HashSet::new();

    if auto_deduplicate {
        let existing: Vec<String> = conn
            .exec_map(
                "SELECT value FROM material_items WHERE group_id = :group_id",
                params! { "group_id" => group_id },
                |value| value,
            )
            .map_err(|err| format!("无法读取已有素材：{err}"))?;
        let mut seen: HashSet<String> = existing.into_iter().collect();
        for line in lines {
            if seen.insert(line.clone()) && seen_in_input.insert(line.clone()) {
                values.push(line);
            }
        }
    } else {
        values = lines;
    }

    if values.is_empty() {
        return Ok(MutationResult {
            message: "没有新增素材，重复内容已跳过".to_string(),
            data: app_data(&app, Some(group_id)),
        });
    }

    let params = values.iter().map(|value| {
        params! {
            "group_id" => group_id,
            "value" => value,
        }
    });

    conn.exec_batch(
        "INSERT INTO material_items (group_id, value) VALUES (:group_id, :value)",
        params,
    )
    .map_err(|err| format!("无法保存素材：{err}"))?;

    Ok(MutationResult {
        message: format!("已新增 {} 条素材", values.len()),
        data: app_data(&app, Some(group_id)),
    })
}

#[tauri::command]
fn update_item(
    app: AppHandle,
    id: u64,
    value: String,
    enabled: bool,
    weight: f64,
) -> AppResult<MutationResult> {
    let value = non_empty_name(&value, "素材内容")?;
    let weight = normalized_weight(weight);
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_id = item_group_id(&mut conn, id)?;
    conn.exec_drop(
        "UPDATE material_items SET value = :value, enabled = :enabled, weight = :weight WHERE id = :id",
        params! {
            "value" => &value,
            "enabled" => if enabled { 1 } else { 0 },
            "weight" => weight,
            "id" => id,
        },
    )
    .map_err(|err| format!("无法更新素材：{err}"))?;
    Ok(MutationResult {
        message: "素材已更新".to_string(),
        data: app_data(&app, Some(group_id)),
    })
}

#[tauri::command]
fn delete_item(app: AppHandle, id: u64) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_id = item_group_id(&mut conn, id)?;
    conn.exec_drop(
        "DELETE FROM material_items WHERE id = :id",
        params! { "id" => id },
    )
    .map_err(|err| format!("无法删除素材：{err}"))?;
    Ok(MutationResult {
        message: "素材已删除".to_string(),
        data: app_data(&app, Some(group_id)),
    })
}

fn unique_ids(ids: Vec<u64>) -> Vec<u64> {
    let mut ids: Vec<u64> = ids
        .into_iter()
        .filter(|id| *id > 0)
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    ids.sort_unstable();
    ids
}

fn id_list(ids: &[u64]) -> String {
    ids.iter().map(u64::to_string).collect::<Vec<_>>().join(",")
}

fn first_selected_group_id(conn: &mut PooledConn, ids: &[u64]) -> AppResult<Option<u64>> {
    if ids.is_empty() {
        return Ok(None);
    }

    conn.query_first::<u64, _>(format!(
        "SELECT group_id FROM material_items WHERE id IN ({}) LIMIT 1",
        id_list(ids)
    ))
    .map_err(|err| format!("无法读取已选素材：{err}"))
}

#[tauri::command]
fn batch_update_items(
    app: AppHandle,
    ids: Vec<u64>,
    enabled: bool,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let ids = unique_ids(ids);
    if ids.is_empty() {
        return Err("请先选择素材".to_string());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let active_group_id = group_id.or(first_selected_group_id(&mut conn, &ids)?);
    if let Some(group_id) = group_id {
        conn.exec_drop(
            format!(
                "UPDATE material_items SET enabled = :enabled WHERE id IN ({}) AND group_id = :group_id",
                id_list(&ids)
            ),
            params! {
                "enabled" => if enabled { 1 } else { 0 },
                "group_id" => group_id,
            },
        )
        .map_err(|err| format!("无法批量更新素材：{err}"))?;
    } else {
        conn.exec_drop(
            format!(
                "UPDATE material_items SET enabled = :enabled WHERE id IN ({})",
                id_list(&ids)
            ),
            params! {
                "enabled" => if enabled { 1 } else { 0 },
            },
        )
        .map_err(|err| format!("无法批量更新素材：{err}"))?;
    }
    let affected_rows = conn.affected_rows();

    Ok(MutationResult {
        message: format!(
            "已{} {} 条素材",
            if enabled { "启用" } else { "停用" },
            affected_rows
        ),
        data: app_data(&app, active_group_id),
    })
}

#[tauri::command]
fn batch_delete_items(
    app: AppHandle,
    ids: Vec<u64>,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let ids = unique_ids(ids);
    if ids.is_empty() {
        return Err("请先选择素材".to_string());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let active_group_id = group_id.or(first_selected_group_id(&mut conn, &ids)?);
    if let Some(group_id) = group_id {
        conn.exec_drop(
            format!(
                "DELETE FROM material_items WHERE id IN ({}) AND group_id = :group_id",
                id_list(&ids)
            ),
            params! { "group_id" => group_id },
        )
        .map_err(|err| format!("无法批量删除素材：{err}"))?;
    } else {
        conn.query_drop(format!(
            "DELETE FROM material_items WHERE id IN ({})",
            id_list(&ids)
        ))
        .map_err(|err| format!("无法批量删除素材：{err}"))?;
    }
    let affected_rows = conn.affected_rows();

    Ok(MutationResult {
        message: format!("已删除 {} 条素材", affected_rows),
        data: app_data(&app, active_group_id),
    })
}

#[tauri::command]
fn move_items(
    app: AppHandle,
    ids: Vec<u64>,
    target_group_id: u64,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let ids = unique_ids(ids);
    if ids.is_empty() {
        return Err("请先选择素材".to_string());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, target_group_id)? {
        return Err("目标素材库不存在".to_string());
    }

    if let Some(group_id) = group_id {
        conn.exec_drop(
            format!(
                "UPDATE material_items SET group_id = :target_group_id WHERE id IN ({}) AND group_id = :group_id",
                id_list(&ids)
            ),
            params! {
                "target_group_id" => target_group_id,
                "group_id" => group_id,
            },
        )
        .map_err(|err| format!("无法移动素材：{err}"))?;
    } else {
        conn.exec_drop(
            format!(
                "UPDATE material_items SET group_id = :target_group_id WHERE id IN ({})",
                id_list(&ids)
            ),
            params! {
                "target_group_id" => target_group_id,
            },
        )
        .map_err(|err| format!("无法移动素材：{err}"))?;
    }
    let affected_rows = conn.affected_rows();

    Ok(MutationResult {
        message: format!("已移动 {} 条素材", affected_rows),
        data: app_data(&app, group_id.or(Some(target_group_id))),
    })
}

#[tauri::command]
fn clear_group_items(app: AppHandle, group_id: u64) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, group_id)? {
        return Err("素材库不存在".to_string());
    }
    conn.exec_drop(
        "DELETE FROM material_items WHERE group_id = :group_id",
        params! { "group_id" => group_id },
    )
    .map_err(|err| format!("无法清空素材：{err}"))?;
    Ok(MutationResult {
        message: "素材已清空".to_string(),
        data: app_data(&app, Some(group_id)),
    })
}

#[tauri::command]
fn save_generation_history(
    app: AppHandle,
    group_id: Option<u64>,
    source_label: Option<String>,
    count_requested: u64,
    allow_repeat: bool,
    output_format: String,
    include_index: bool,
    result: String,
) -> AppResult<AppData> {
    if result.trim().is_empty() {
        return Err("生成结果为空，无法保存历史".to_string());
    }
    if count_requested > MAX_GENERATION_COUNT {
        return Err(format!("生成数量不能超过 {MAX_GENERATION_COUNT} 条"));
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let source_label = optional_label(source_label);
    conn.exec_drop(
        r#"
        INSERT INTO generation_history
            (group_id, source_label, count_requested, allow_repeat, output_format, include_index, result)
        VALUES
            (:group_id, :source_label, :count_requested, :allow_repeat, :output_format, :include_index, :result)
        "#,
        params! {
            "group_id" => group_id,
            "source_label" => source_label,
            "count_requested" => count_requested,
            "allow_repeat" => if allow_repeat { 1 } else { 0 },
            "output_format" => output_format,
            "include_index" => if include_index { 1 } else { 0 },
            "result" => result,
        },
    )
    .map_err(|err| format!("无法保存历史记录：{err}"))?;
    let history_id = conn
        .query_first::<u64, _>("SELECT LAST_INSERT_ID()")
        .map_err(|err| format!("无法读取历史记录编号：{err}"))?
        .unwrap_or(0);
    let settings = load_settings(&mut conn)?;
    if history_id > 0 && settings.memory_enabled && settings.memory_auto_add_history {
        create_memory_plan_for_history(&mut conn, history_id)?;
    }
    Ok(app_data(&app, group_id))
}

#[tauri::command]
fn save_preset(
    app: AppHandle,
    name: String,
    count_requested: u64,
    allow_repeat: bool,
    output_format: String,
    output_template: String,
    include_index: bool,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let name = non_empty_name(&name, "预设名称")?;
    let count_requested = count_requested.clamp(1, MAX_GENERATION_COUNT);
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.exec_drop(
        r#"
        INSERT INTO generation_presets
            (name, count_requested, allow_repeat, output_format, output_template, include_index)
        VALUES
            (:name, :count_requested, :allow_repeat, :output_format, :output_template, :include_index)
        ON DUPLICATE KEY UPDATE
            count_requested = VALUES(count_requested),
            allow_repeat = VALUES(allow_repeat),
            output_format = VALUES(output_format),
            output_template = VALUES(output_template),
            include_index = VALUES(include_index)
        "#,
        params! {
            "name" => &name,
            "count_requested" => count_requested,
            "allow_repeat" => if allow_repeat { 1 } else { 0 },
            "output_format" => output_format,
            "output_template" => output_template,
            "include_index" => if include_index { 1 } else { 0 },
        },
    )
    .map_err(|err| format!("无法保存规则预设：{err}"))?;
    Ok(MutationResult {
        message: format!("规则预设已保存：{name}"),
        data: app_data(&app, group_id),
    })
}

#[tauri::command]
fn delete_preset(app: AppHandle, id: u64, group_id: Option<u64>) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.exec_drop(
        "DELETE FROM generation_presets WHERE id = :id",
        params! { "id" => id },
    )
    .map_err(|err| format!("无法删除规则预设：{err}"))?;
    if conn.affected_rows() == 0 {
        return Err("规则预设不存在".to_string());
    }
    Ok(MutationResult {
        message: "规则预设已删除".to_string(),
        data: app_data(&app, group_id),
    })
}

#[tauri::command]
fn load_history_result(app: AppHandle, id: u64) -> AppResult<String> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.exec_first::<String, _, _>(
        "SELECT result FROM generation_history WHERE id = :id",
        params! { "id" => id },
    )
    .map_err(|err| format!("无法读取历史详情：{err}"))?
    .ok_or_else(|| "历史记录不存在".to_string())
}

#[tauri::command]
fn backfill_memory_plans(app: AppHandle, group_id: Option<u64>) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let count = backfill_memory_plan_records(&mut conn)?;
    Ok(MutationResult {
        message: if count == 0 {
            "没有需要补建的旧历史".to_string()
        } else {
            format!("已将 {count} 条旧历史加入记忆计划")
        },
        data: app_data(&app, group_id),
    })
}

#[tauri::command]
fn update_memory_review_status(
    app: AppHandle,
    id: u64,
    status: String,
    postponed_until: Option<String>,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let status = normalize_memory_status(&status)?;
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    match status {
        "reviewed" => conn.exec_drop(
            "UPDATE memory_reviews SET status = 'reviewed', reviewed_at = NOW(), postponed_until = NULL WHERE id = :id",
            params! { "id" => id },
        ),
        "skipped" => conn.exec_drop(
            "UPDATE memory_reviews SET status = 'skipped', reviewed_at = NULL, postponed_until = NULL WHERE id = :id",
            params! { "id" => id },
        ),
        "postponed" => conn.exec_drop(
            "UPDATE memory_reviews SET status = 'postponed', reviewed_at = NULL, postponed_until = COALESCE(:postponed_until, DATE_ADD(NOW(), INTERVAL 2 HOUR)) WHERE id = :id",
            params! { "id" => id, "postponed_until" => postponed_until },
        ),
        _ => conn.exec_drop(
            "UPDATE memory_reviews SET status = 'pending', reviewed_at = NULL, postponed_until = NULL WHERE id = :id",
            params! { "id" => id },
        ),
    }
    .map_err(|err| format!("无法更新复习状态：{err}"))?;

    Ok(MutationResult {
        message: match status {
            "reviewed" => "已完成本次复习",
            "skipped" => "已跳过本次复习",
            "postponed" => "已推迟到稍后复习",
            _ => "已恢复为待复习",
        }
        .to_string(),
        data: app_data(&app, group_id),
    })
}

#[tauri::command]
fn load_memory_timeline(app: AppHandle, history_id: u64) -> AppResult<Vec<MemoryReview>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    load_memory_reviews_with_history(&mut conn, history_id)
}

#[tauri::command]
fn delete_history(app: AppHandle, id: u64, group_id: Option<u64>) -> AppResult<AppData> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.exec_drop(
        "DELETE FROM generation_history WHERE id = :id",
        params! { "id" => id },
    )
    .map_err(|err| format!("无法删除历史记录：{err}"))?;
    if conn.affected_rows() == 0 {
        return Err("历史记录不存在".to_string());
    }
    Ok(app_data(&app, group_id))
}

#[tauri::command]
fn clear_history(app: AppHandle, group_id: Option<u64>) -> AppResult<AppData> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.query_drop("DELETE FROM generation_history")
        .map_err(|err| format!("无法清空历史记录：{err}"))?;
    Ok(app_data(&app, group_id))
}

#[tauri::command]
fn create_backup(app: AppHandle) -> AppResult<BackupData> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    create_backup_data(&mut conn)
}

#[tauri::command]
fn restore_backup(app: AppHandle, backup: BackupData) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let default_group_id = restore_backup_data(&mut conn, backup)?;
    Ok(MutationResult {
        message: "备份已恢复".to_string(),
        data: app_data(&app, default_group_id),
    })
}

#[tauri::command]
fn import_text_file() -> AppResult<Option<ImportResult>> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("Text", &["txt", "csv"])
        .pick_file()
    else {
        return Ok(None);
    };

    let content = fs::read_to_string(&path).map_err(|err| format!("无法读取文件：{err}"))?;
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("import.txt")
        .to_string();

    Ok(Some(ImportResult { file_name, content }))
}

#[tauri::command]
fn export_text_file(file_name: String, content: String) -> AppResult<Option<String>> {
    let name = if file_name.trim().is_empty() {
        "random-results.txt".to_string()
    } else {
        file_name.trim().to_string()
    };
    let Some(path) = rfd::FileDialog::new().set_file_name(&name).save_file() else {
        return Ok(None);
    };
    fs::write(&path, content).map_err(|err| format!("无法导出文件：{err}"))?;
    Ok(Some(path.display().to_string()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_app_data,
            initialize_database,
            test_connection,
            save_app_settings,
            create_group,
            rename_group,
            delete_group,
            create_quote_group,
            rename_quote_group,
            delete_quote_group,
            add_quotes,
            update_quote,
            delete_quote,
            load_items_for_groups,
            add_items,
            update_item,
            delete_item,
            batch_update_items,
            batch_delete_items,
            move_items,
            clear_group_items,
            save_generation_history,
            save_preset,
            delete_preset,
            load_history_result,
            backfill_memory_plans,
            update_memory_review_status,
            load_memory_timeline,
            delete_history,
            clear_history,
            create_backup,
            restore_backup,
            import_text_file,
            export_text_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
