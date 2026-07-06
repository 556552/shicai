use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use mysql::{params, prelude::*, OptsBuilder, Params, Pool, PooledConn, Row, Value};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::{Mutex, OnceLock},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

mod import_commands;
mod tag_commands;
use import_commands::stage_import_item_asset;
use tag_commands::{delete_tag, load_tag_center, merge_tags, rename_tag};

type AppResult<T> = Result<T, String>;
const MAX_GENERATION_COUNT: u64 = 10_000;
const MAX_RANDOM_WEIGHT: f64 = 1_000_000.0;
const DEFAULT_MATERIAL_PAGE_SIZE: u64 = 200;
const MAX_MATERIAL_PAGE_SIZE: u64 = 500;
const DEFAULT_HISTORY_PAGE_SIZE: u64 = 100;
const MAX_HISTORY_PAGE_SIZE: u64 = 300;
const DEFAULT_BACKGROUND_PAGE_SIZE: u64 = 80;
const MAX_BACKGROUND_PAGE_SIZE: u64 = 200;
const MAX_MYSQL_UNSIGNED_INT: u64 = 4_294_967_295;
const MEMORY_ALGORITHM_VERSION: &str = "personal-dsr-v1";
const MEMORY_FORGETTING_FACTOR: f64 = 0.234_567_901_2;
const MAX_MEMORY_COUNTER: u64 = MAX_MYSQL_UNSIGNED_INT - 1;
const MAX_MEMORY_STABILITY_DAYS: f64 = 365.0;
const MAX_MEMORY_INTERVAL_MINUTES: u64 = 365 * 24 * 60;
const MAX_COMPLEX_MATERIAL_ITEMS: usize = 2_500;
const MAX_IMAGES_PER_MATERIAL: usize = 1000;
const MAX_IMAGE_BYTES: usize = 10 * 1024 * 1024;
const MAX_THUMBNAIL_BYTES: usize = 1024 * 1024;
const IMPORT_TEXT_PREVIEW_CHARS: usize = 1200;
const DEFAULT_BACKUP_ASSET_BYTES: u64 = 500 * 1024 * 1024;
const BACKUP_ASSET_LIMIT_ENV: &str = "MAX_BACKUP_ASSET_BYTES";
const IMPORT_DISK_WATERMARK_BYTES: u64 = 512 * 1024 * 1024;
const IMPORT_LIBRARY_QUOTA_ENV: &str = "IMPORT_LIBRARY_QUOTA_BYTES";
const IMPORT_STAGING_TTL_SECS: u64 = 7 * 24 * 60 * 60;
const IMPORT_QUEUE_STALE_SECS: u64 = 30 * 60;
const IMPORT_QUEUE_BATCH_LIMIT: u64 = 80;
const DISPLAY_CONFIG_VERSION: u64 = 4;
const DEFAULT_MARKDOWN_RENDER_CHARS: u64 = 30_000;
const DESKTOP_ACTOR_LABEL: &str = "tauri:desktop";
static BACKGROUND_SUMMARY_CACHE: OnceLock<Mutex<Option<BackgroundAssetSummary>>> = OnceLock::new();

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
    // 中文注释：是什么：default 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 default 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    result_display_mode: String,
    result_density: String,
    theme: String,
    language: String,
    memory_enabled: bool,
    memory_auto_add_history: bool,
    memory_notify_time: String,
    memory_max_daily_reviews: u64,
    memory_desired_retention: f64,
}

impl Default for AppSettings {
    // 中文注释：是什么：default 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 default 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    fn default() -> Self {
        Self {
            default_group_id: None,
            default_allow_repeat: true,
            default_output_format: "lines".to_string(),
            auto_deduplicate: true,
            include_index: false,
            result_display_mode: "auto".to_string(),
            result_density: "standard".to_string(),
            theme: "system".to_string(),
            language: "zh-CN".to_string(),
            memory_enabled: true,
            memory_auto_add_history: true,
            memory_notify_time: "19:00".to_string(),
            memory_max_daily_reviews: 50,
            memory_desired_retention: 0.9,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConnectionStatus {
    ok: bool,
    message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
struct MaterialGroupDisplayConfig {
    version: u64,
    preset_id: String,
    default_mode: String,
    prefer_reader_for_long_text: bool,
    force_raw_when_low_confidence: bool,
    action_words: Vec<String>,
    result_words: Vec<String>,
    field_labels: Vec<String>,
    field_mappings: Vec<DisplayFieldMapping>,
    field_source: DisplayFieldSourceConfig,
    templates: DisplayTemplateConfig,
    reader: DisplayReaderConfig,
    markdown: DisplayMarkdownConfig,
    feature_flags: DisplayFeatureFlags,
    algorithm_variant: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DisplayFieldMapping {
    index: u64,
    label: String,
    #[serde(default)]
    role: Option<String>,
    #[serde(default)]
    source_key: Option<String>,
    #[serde(default)]
    visible: Option<bool>,
    #[serde(default)]
    max_lines: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
struct DisplayFieldSourceConfig {
    #[serde(rename = "type")]
    source_type: String,
    separator: String,
    custom_separator: String,
    pattern: String,
}

impl Default for DisplayFieldSourceConfig {
    // 中文注释：是什么：default 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 default 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    fn default() -> Self {
        Self {
            source_type: "auto".to_string(),
            separator: "auto".to_string(),
            custom_separator: String::new(),
            pattern: String::new(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
struct DisplayTemplateConfig {
    title: String,
    summary: String,
    copy: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
struct DisplayReaderConfig {
    font_scale: String,
    line_height: String,
    highlight_keywords: Vec<String>,
    show_outline: bool,
}

impl Default for DisplayReaderConfig {
    // 中文注释：是什么：default 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 default 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    fn default() -> Self {
        Self {
            font_scale: "standard".to_string(),
            line_height: "standard".to_string(),
            highlight_keywords: Vec::new(),
            show_outline: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
struct DisplayMarkdownConfig {
    enabled: bool,
    auto_detect: bool,
    render_mermaid: bool,
    max_render_chars: u64,
}

impl Default for DisplayMarkdownConfig {
    // 中文注释：是什么：default 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 default 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    fn default() -> Self {
        Self {
            enabled: true,
            auto_detect: true,
            render_mermaid: true,
            max_render_chars: DEFAULT_MARKDOWN_RENDER_CHARS,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
struct DisplayFeatureFlags {
    diagnostics: bool,
    visual_scoring: bool,
    worker: bool,
    safe_renderer: bool,
}

impl Default for DisplayFeatureFlags {
    // 中文注释：是什么：default 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 default 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    fn default() -> Self {
        Self {
            diagnostics: false,
            visual_scoring: true,
            worker: true,
            safe_renderer: true,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DisplayObservationPayload {
    event_type: String,
    #[serde(default)]
    item_key: Option<String>,
    #[serde(default)]
    kind: Option<String>,
    #[serde(default)]
    preferred_mode: Option<String>,
    #[serde(default)]
    layout_hint: Option<String>,
    #[serde(default)]
    quality_score: Option<i64>,
    #[serde(default)]
    risk_flags: serde_json::Value,
    #[serde(default)]
    rules: serde_json::Value,
    #[serde(default)]
    diagnostics: serde_json::Value,
}

impl Default for MaterialGroupDisplayConfig {
    // 中文注释：是什么：default 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 default 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    fn default() -> Self {
        Self {
            version: DISPLAY_CONFIG_VERSION,
            preset_id: "default".to_string(),
            default_mode: "auto".to_string(),
            prefer_reader_for_long_text: true,
            force_raw_when_low_confidence: false,
            action_words: Vec::new(),
            result_words: Vec::new(),
            field_labels: Vec::new(),
            field_mappings: Vec::new(),
            field_source: DisplayFieldSourceConfig::default(),
            templates: DisplayTemplateConfig::default(),
            reader: DisplayReaderConfig::default(),
            markdown: DisplayMarkdownConfig::default(),
            feature_flags: DisplayFeatureFlags::default(),
            algorithm_variant: "stable".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MaterialGroup {
    id: u64,
    name: String,
    display_config: MaterialGroupDisplayConfig,
    archived: bool,
    archived_at: Option<String>,
    created_at: String,
    updated_at: String,
    item_count: u64,
    enabled_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MaterialItem {
    id: u64,
    group_id: u64,
    item_type: String,
    title: Option<String>,
    value: String,
    tags: Vec<String>,
    enabled: bool,
    weight: f64,
    content_hash: Option<String>,
    note: Option<String>,
    favorite: bool,
    pinned: bool,
    source_meta: Option<serde_json::Value>,
    import_session_id: Option<u64>,
    asset_count: u64,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RandomStatsRow {
    item_id: u64,
    group_id: u64,
    item_type: String,
    title: Option<String>,
    value: String,
    enabled: bool,
    weight: f64,
    unique_key: String,
    hit_count: u64,
    miss_rounds: u64,
    last_hit_history_id: Option<u64>,
    last_hit_at: Option<String>,
    updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ClearRandomStatsResult {
    deleted_count: u64,
    message: String,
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
    tags: Vec<String>,
    enabled: bool,
    weight: f64,
    pinned: bool,
    click_count: u64,
    last_clicked_at: Option<String>,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct QuoteClickResult {
    id: u64,
    click_count: u64,
    last_clicked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TagStat {
    name: String,
    material_count: u64,
    quote_count: u64,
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
    favorite: bool,
    rule_snapshot: Option<serde_json::Value>,
    has_media: bool,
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
    leech_count: u64,
    recall_rate: u64,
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
    output_format: String,
    include_index: bool,
    memory_state: String,
    difficulty: f64,
    stability_days: f64,
    desired_retention: f64,
    review_count: u64,
    lapse_count: u64,
    algorithm_version: String,
    retrievability: f64,
    rating: Option<String>,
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
    // 中文注释：是什么：default 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 default 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
                leech_count: 0,
                recall_rate: 0,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    material_page: Option<PageMeta>,
    #[serde(skip_serializing_if = "Option::is_none")]
    history_page: Option<PageMeta>,
    presets: Vec<GenerationPreset>,
    quote_groups: Vec<QuoteGroup>,
    quote_items: Vec<QuoteItem>,
    tag_stats: Vec<TagStat>,
    memory: MemoryData,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PageMeta {
    total: u64,
    limit: u64,
    offset: u64,
    has_more: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PagedResult<T> {
    items: Vec<T>,
    total: u64,
    limit: u64,
    offset: u64,
    has_more: bool,
}

impl<T> PagedResult<T> {
    // 中文注释：是什么：meta 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 meta 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    fn meta(&self) -> PageMeta {
        PageMeta {
            total: self.total,
            limit: self.limit,
            offset: self.offset,
            has_more: self.has_more,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MutationResult {
    message: String,
    data: AppData,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportSession {
    id: u64,
    session_key: String,
    target_group_id: Option<u64>,
    target_group_name: Option<String>,
    status: String,
    source_type: String,
    source_file_name: String,
    source_file_size: u64,
    source_file_hash: String,
    config: Option<serde_json::Value>,
    target_policy: Option<serde_json::Value>,
    priority: u64,
    locked_by: Option<String>,
    locked_at: Option<String>,
    heartbeat_at: Option<String>,
    next_retry_at: Option<String>,
    retry_count: u64,
    total_count: u64,
    prepared_count: u64,
    uploaded_count: u64,
    saved_count: u64,
    skipped_count: u64,
    failed_count: u64,
    estimated_bytes: u64,
    checkpoint: Option<serde_json::Value>,
    error_message: String,
    started_at: Option<String>,
    completed_at: Option<String>,
    deleted_at: Option<String>,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportItem {
    id: u64,
    session_id: u64,
    client_item_id: String,
    target_group_id: Option<u64>,
    status: String,
    item_type: String,
    title: String,
    text_preview: String,
    #[serde(skip_serializing)]
    text_content: Option<String>,
    tags: Vec<String>,
    source_meta: Option<serde_json::Value>,
    content_hash: String,
    perceptual_hash: String,
    image_width: Option<u64>,
    image_height: Option<u64>,
    original_size: u64,
    compressed_size: u64,
    staging_file_path: String,
    material_item_id: Option<u64>,
    error_message: String,
    retry_count: u64,
    sort_order: u64,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportSessionWithItems {
    #[serde(flatten)]
    session: ImportSession,
    items: Vec<ImportItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CountResult {
    saved_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdatedCountResult {
    updated_count: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportItemPayload {
    client_item_id: String,
    #[serde(default)]
    target_group_id: Option<u64>,
    #[serde(default)]
    status: String,
    #[serde(default)]
    item_type: String,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    text_preview: String,
    #[serde(default)]
    text: String,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    source_meta: Option<serde_json::Value>,
    #[serde(default)]
    content_hash: String,
    #[serde(default)]
    perceptual_hash: String,
    #[serde(default)]
    image_width: Option<u64>,
    #[serde(default)]
    image_height: Option<u64>,
    #[serde(default)]
    original_size: u64,
    #[serde(default)]
    compressed_size: u64,
    #[serde(default)]
    staging_file_path: String,
    #[serde(default)]
    material_item_id: Option<u64>,
    #[serde(default)]
    error_message: String,
    #[serde(default)]
    retry_count: u64,
    #[serde(default)]
    retry_delta: u64,
    #[serde(default)]
    sort_order: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportResult {
    file_name: String,
    content: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MaterialImageUpload {
    file_name: String,
    mime_type: String,
    data_base64: String,
    #[serde(default)]
    thumbnail_mime_type: Option<String>,
    #[serde(default)]
    thumbnail_data_base64: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ComplexMaterialEntry {
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    text: String,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    source_meta: Option<serde_json::Value>,
    #[serde(default)]
    images: Vec<MaterialImageUpload>,
}

#[derive(Debug, Clone)]
struct MaterialQuery {
    group_id: Option<u64>,
    search_term: String,
    status_filter: String,
    type_filter: String,
    weight_filter: String,
    tag_filter: String,
    source_filter: String,
    sort_mode: String,
    limit: u64,
    offset: u64,
}

#[derive(Debug, Clone, Default)]
struct HistoryQuery {
    group_filter: String,
    selected_group_id: Option<u64>,
    search_term: String,
    date: String,
    favorite_only: bool,
    sort_mode: String,
    limit: u64,
    offset: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MaterialAsset {
    id: u64,
    item_id: u64,
    file_name: String,
    mime_type: String,
    file_size: u64,
    sort_order: u64,
    source_meta: Option<serde_json::Value>,
    data_url: Option<String>,
    url: Option<String>,
    thumbnail_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BackgroundAsset {
    id: u64,
    title: String,
    file_name: String,
    mime_type: String,
    file_size: u64,
    content_hash: String,
    palette: Option<serde_json::Value>,
    tags: Vec<String>,
    weight: f64,
    enabled: bool,
    motion_preset: String,
    url: Option<String>,
    thumbnail_url: Option<String>,
    created_at: Option<String>,
    updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BackgroundAssetSummary {
    total: u64,
    enabled_count: u64,
    disabled_count: u64,
    total_weight: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BackgroundAssetPage {
    items: Vec<BackgroundAsset>,
    total: u64,
    limit: u64,
    offset: u64,
    has_more: bool,
    summary: BackgroundAssetSummary,
}

#[derive(Debug, Clone)]
struct BackgroundQuery {
    search_term: String,
    status_filter: String,
    motion_filter: String,
    sort_mode: String,
    limit: u64,
    offset: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MaterialDetail {
    item: MaterialItem,
    assets: Vec<MaterialAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HistoryMediaItem {
    item_id: u64,
    #[serde(default)]
    group_id: Option<u64>,
    item_type: String,
    title: Option<String>,
    text: String,
    asset_ids: Vec<u64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HistoryPayloadMeta {
    algorithm: Option<String>,
    generated_at: Option<String>,
    engine: Option<String>,
    rng: Option<String>,
    allow_repeat: Option<bool>,
    mixed_mode: Option<bool>,
    weight_mode: Option<String>,
    fairness_mode: Option<String>,
    exclude_scope: Option<String>,
    candidate_count: Option<u64>,
    unique_candidate_count: Option<u64>,
    source_group_count: Option<u64>,
    seed: Option<String>,
    exclude_previous_result: Option<bool>,
    pool_hash: Option<String>,
    pool_snapshot: Option<serde_json::Value>,
    diagnostics: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HistoryMediaPayload {
    version: u8,
    sequence: Vec<u64>,
    items: HashMap<String, HistoryMediaItem>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    meta: Option<HistoryPayloadMeta>,
}

const RANDOM_ENGINE_VERSION: &str = "weighted-v3";
const RANDOM_POOL_SNAPSHOT_LIMIT: usize = 200;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
struct RandomRulePayload {
    count: Option<u64>,
    allow_repeat: bool,
    seed: Option<String>,
    weight_mode: String,
    group_ratios: HashMap<String, f64>,
    exclude_previous: bool,
    exclude_scope: String,
    fairness: RandomFairnessPayload,
}

impl Default for RandomRulePayload {
    // 中文注释：是什么：default 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 default 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    fn default() -> Self {
        Self {
            count: Some(1),
            allow_repeat: false,
            seed: None,
            weight_mode: "item".to_string(),
            group_ratios: HashMap::new(),
            exclude_previous: false,
            exclude_scope: "itemId".to_string(),
            fairness: RandomFairnessPayload::default(),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
struct RandomFairnessPayload {
    enabled: bool,
    mode: String,
    cooldown_rounds: Option<u64>,
    recent_penalty: Option<f64>,
    long_missed_boost: Option<f64>,
    max_boost: Option<f64>,
    pity_after_misses: Option<u64>,
}

impl Default for RandomFairnessPayload {
    // 中文注释：是什么：default 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 default 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    fn default() -> Self {
        Self {
            enabled: false,
            mode: "off".to_string(),
            cooldown_rounds: Some(1),
            recent_penalty: Some(0.5),
            long_missed_boost: Some(0.2),
            max_boost: Some(3.0),
            pity_after_misses: Some(8),
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
struct RandomPreviousPayload {
    selected_item_ids: Vec<serde_json::Value>,
    selected_unique_keys: Vec<String>,
}

#[derive(Debug, Clone)]
struct NormalizedRandomRule {
    count: usize,
    allow_repeat: bool,
    seed: Option<String>,
    weight_mode: String,
    group_ratios: HashMap<u64, f64>,
    exclude_previous: bool,
    exclude_scope: String,
    fairness: NormalizedRandomFairness,
}

#[derive(Debug, Clone)]
struct NormalizedRandomFairness {
    enabled: bool,
    mode: String,
    cooldown_rounds: u64,
    recent_penalty: f64,
    long_missed_boost: f64,
    max_boost: f64,
    pity_after_misses: u64,
}

#[derive(Debug, Clone, Default)]
struct RandomItemStat {
    miss_rounds: u64,
    last_hit_round: Option<u64>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct RandomSelectionDiagnostics {
    input_count: u64,
    disabled_count: u64,
    empty_value_count: u64,
    zero_weight_count: u64,
    group_ratio_excluded_count: u64,
    previous_excluded_count: u64,
    fairness_excluded_count: u64,
    effective_candidate_count: u64,
    unique_candidate_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RandomSelectionItem {
    id: u64,
    group_id: Option<u64>,
    value: String,
    weight: f64,
    unique_key: String,
    item: MaterialItem,
    base_weight: f64,
    effective_weight: f64,
    fairness_multiplier: f64,
    order: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RandomPoolSnapshotItem {
    id: u64,
    group_id: Option<u64>,
    unique_key: String,
    base_weight: f64,
    effective_weight: f64,
    fairness_multiplier: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RandomPoolSnapshot {
    sample_size: usize,
    truncated_count: usize,
    total_effective_weight: f64,
    items: Vec<RandomPoolSnapshotItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RandomSelectionResponse {
    selections: Vec<RandomSelectionItem>,
    values: Vec<String>,
    item_ids: Vec<u64>,
    meta: serde_json::Value,
    diagnostics: RandomSelectionDiagnostics,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct HistoryResultDetail {
    text: String,
    payload: Option<HistoryMediaPayload>,
    assets: Vec<MaterialAsset>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SaveGenerationHistoryResult {
    history_id: u64,
    data: AppData,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupAsset {
    file_name: String,
    mime_type: String,
    #[serde(default)]
    file_size: u64,
    #[serde(default)]
    content_hash: Option<String>,
    #[serde(default)]
    sort_order: u64,
    data_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupBackgroundAsset {
    #[serde(default)]
    backup_id: Option<String>,
    #[serde(flatten)]
    asset: BackupAsset,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    palette: Option<serde_json::Value>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default = "default_enabled")]
    enabled: bool,
    #[serde(default = "default_weight")]
    weight: f64,
    #[serde(default = "default_background_motion_preset")]
    motion_preset: String,
    #[serde(default)]
    created_at: Option<String>,
    #[serde(default)]
    updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupItem {
    #[serde(default)]
    backup_id: Option<String>,
    #[serde(default = "default_item_type")]
    item_type: String,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    value: String,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default = "default_enabled")]
    enabled: bool,
    #[serde(default = "default_weight")]
    weight: f64,
    #[serde(default)]
    content_hash: Option<String>,
    #[serde(default)]
    assets: Vec<BackupAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupGroup {
    #[serde(default)]
    backup_id: Option<String>,
    name: String,
    #[serde(default)]
    display_config: MaterialGroupDisplayConfig,
    items: Vec<BackupItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupHistoryMediaItem {
    source_key: String,
    item_type: String,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    text: String,
    #[serde(default)]
    assets: Vec<BackupAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupHistoryMedia {
    sequence: Vec<String>,
    items: Vec<BackupHistoryMediaItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupHistory {
    #[serde(default)]
    backup_id: Option<String>,
    group_name: Option<String>,
    #[serde(default)]
    source_label: Option<String>,
    count_requested: u64,
    allow_repeat: bool,
    output_format: String,
    include_index: bool,
    result: String,
    #[serde(default)]
    result_item_keys: Vec<String>,
    #[serde(default)]
    media: Option<BackupHistoryMedia>,
    #[serde(default)]
    favorite: bool,
    #[serde(default)]
    rule_snapshot: Option<serde_json::Value>,
    created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupQuoteItem {
    value: String,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default = "default_enabled")]
    enabled: bool,
    #[serde(default = "default_weight")]
    weight: f64,
    #[serde(default)]
    pinned: bool,
    #[serde(default)]
    click_count: u64,
    #[serde(default)]
    last_clicked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupQuoteGroup {
    name: String,
    #[serde(default)]
    items: Vec<BackupQuoteItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupMemoryPlan {
    backup_id: String,
    history_backup_id: String,
    enabled: bool,
    state: String,
    difficulty: f64,
    stability_days: f64,
    desired_retention: f64,
    review_count: u64,
    lapse_count: u64,
    last_reviewed_at: Option<String>,
    due_at: Option<String>,
    algorithm_version: String,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupMemoryReview {
    backup_id: String,
    plan_backup_id: String,
    history_backup_id: String,
    stage: u64,
    interval_minutes: u64,
    interval_label: String,
    due_at: String,
    status: String,
    reviewed_at: Option<String>,
    postponed_until: Option<String>,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupMemoryReviewLog {
    request_id: String,
    plan_backup_id: String,
    review_backup_id: Option<String>,
    next_review_backup_id: Option<String>,
    history_backup_id: String,
    rating: String,
    elapsed_days: f64,
    previous_state: String,
    previous_difficulty: f64,
    previous_stability_days: f64,
    previous_review_count: u64,
    previous_lapse_count: u64,
    previous_due_at: Option<String>,
    next_state: String,
    next_difficulty: f64,
    next_stability_days: f64,
    next_due_at: String,
    undone: bool,
    reviewed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupData {
    version: u64,
    exported_at: String,
    #[serde(default)]
    asset_bytes: u64,
    #[serde(default)]
    warnings: Vec<String>,
    default_group_name: Option<String>,
    settings: AppSettings,
    groups: Vec<BackupGroup>,
    #[serde(default)]
    background_assets: Vec<BackupBackgroundAsset>,
    #[serde(default)]
    quote_groups: Vec<BackupQuoteGroup>,
    #[serde(default)]
    presets: Vec<GenerationPreset>,
    history: Vec<BackupHistory>,
    #[serde(default)]
    memory_plans: Vec<BackupMemoryPlan>,
    #[serde(default)]
    memory_reviews: Vec<BackupMemoryReview>,
    #[serde(default)]
    memory_review_logs: Vec<BackupMemoryReviewLog>,
}

// 中文注释：是什么：app_config_dir 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 app_config_dir 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn app_config_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|err| format!("无法读取应用配置目录：{err}"))?;
    fs::create_dir_all(&dir).map_err(|err| format!("无法创建应用配置目录：{err}"))?;
    Ok(dir)
}

// 中文注释：是什么：db_config_path 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 db_config_path 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn db_config_path(app: &AppHandle) -> AppResult<PathBuf> {
    Ok(app_config_dir(app)?.join("mysql-config.json"))
}

// 中文注释：是什么：read_db_config 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 read_db_config 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn read_db_config(app: &AppHandle) -> DbConfig {
    db_config_path(app)
        .ok()
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|content| serde_json::from_str::<DbConfig>(&content).ok())
        .unwrap_or_default()
}

// 中文注释：是什么：write_db_config 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 write_db_config 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn write_db_config(app: &AppHandle, config: &DbConfig) -> AppResult<()> {
    let content = serde_json::to_string_pretty(config)
        .map_err(|err| format!("无法序列化 MySQL 配置：{err}"))?;
    fs::write(db_config_path(app)?, content).map_err(|err| format!("无法保存 MySQL 配置：{err}"))
}

// 中文注释：是什么：public_db_config 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 public_db_config 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn public_db_config(config: &DbConfig) -> DbConfig {
    let mut public_config = config.clone();
    public_config.password.clear();
    public_config
}

// 中文注释：是什么：same_connection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 same_connection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn same_connection(left: &DbConfig, right: &DbConfig) -> bool {
    left.host.trim() == right.host.trim()
        && left.port == right.port
        && left.user.trim() == right.user.trim()
        && left.database.trim() == right.database.trim()
}

// 中文注释：是什么：merge_saved_password 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 merge_saved_password 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn merge_saved_password(app: &AppHandle, mut config: DbConfig) -> DbConfig {
    let saved = read_db_config(app);
    if config.password.is_empty() && !saved.password.is_empty() && same_connection(&config, &saved)
    {
        config.password = saved.password;
    }
    config
}

// 中文注释：是什么：validate_config 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 validate_config 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：default_weight 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 default_weight 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn default_weight() -> f64 {
    1.0
}

// 中文注释：是什么：default_enabled 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 default_enabled 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn default_enabled() -> bool {
    true
}

// 中文注释：是什么：default_item_type 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 default_item_type 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn default_item_type() -> String {
    "text".to_string()
}

// 中文注释：是什么：default_background_motion_preset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 default_background_motion_preset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn default_background_motion_preset() -> String {
    "soft".to_string()
}

// 中文注释：是什么：normalized_weight 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalized_weight 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalized_weight(value: f64) -> f64 {
    if !value.is_finite() || value < 0.0 {
        0.0
    } else {
        (value.min(MAX_RANDOM_WEIGHT) * 1000.0).round() / 1000.0
    }
}

// 中文注释：是什么：optional_label 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 optional_label 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn optional_label(value: Option<String>) -> Option<String> {
    let label = value?.trim().chars().take(120).collect::<String>();
    if label.is_empty() {
        None
    } else {
        Some(label)
    }
}

// 中文注释：是什么：optional_title 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 optional_title 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn optional_title(value: Option<String>) -> Option<String> {
    let title = value?.trim().chars().take(200).collect::<String>();
    if title.is_empty() {
        None
    } else {
        Some(title)
    }
}

// 中文注释：是什么：parse_json_string_array 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parse_json_string_array 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn parse_json_string_array(value: Option<String>) -> Vec<String> {
    value
        .and_then(|raw| serde_json::from_str::<Vec<String>>(&raw).ok())
        .unwrap_or_default()
        .into_iter()
        .map(|tag| tag.trim().to_lowercase())
        .filter(|tag| !tag.is_empty())
        .collect()
}

// 中文注释：是什么：parse_json_object_value 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parse_json_object_value 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn parse_json_object_value(value: Option<String>) -> Option<serde_json::Value> {
    value
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
        .filter(|value| value.is_object())
}

// 中文注释：是什么：json_text 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 json_text 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn json_text(value: Option<serde_json::Value>) -> Option<String> {
    value.map(|value| value.to_string())
}

// 中文注释：是什么：operation_json 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 operation_json 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn operation_json(value: serde_json::Value) -> String {
    value.to_string()
}

// 中文注释：是什么：new_operation_key 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 new_operation_key 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn new_operation_key(action: &str) -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    format!("tauri-{action}-{nanos}")
}

// 中文注释：是什么：write_operation_journal 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 write_operation_journal 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn write_operation_journal(
    conn: &mut PooledConn,
    action: &str,
    target_type: &str,
    summary: &str,
    payload: Option<serde_json::Value>,
    before: Option<serde_json::Value>,
    after: Option<serde_json::Value>,
) -> AppResult<()> {
    conn.exec_drop(
        r#"
        INSERT INTO operation_journal
            (operation_key, action, target_type, actor_label, summary, payload_json, before_json, after_json)
        VALUES
            (:operation_key, :action, :target_type, :actor_label, :summary, :payload_json, :before_json, :after_json)
        "#,
        params! {
            "operation_key" => new_operation_key(action),
            "action" => action,
            "target_type" => target_type,
            "actor_label" => DESKTOP_ACTOR_LABEL,
            "summary" => summary,
            "payload_json" => payload.map(operation_json),
            "before_json" => before.map(operation_json),
            "after_json" => after.map(operation_json),
        },
    )
    .map_err(|err| format!("无法写入操作日志：{err}"))
}

// 中文注释：是什么：deleted_after_json 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 deleted_after_json 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn deleted_after_json() -> serde_json::Value {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    serde_json::json!({ "deletedAt": format!("unix:{seconds}") })
}

// 中文注释：是什么：begin_transaction 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 begin_transaction 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn begin_transaction(conn: &mut PooledConn, message: &str) -> AppResult<()> {
    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("{message}：{err}"))
}

// 中文注释：是什么：commit_transaction 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 commit_transaction 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn commit_transaction(conn: &mut PooledConn, message: &str) -> AppResult<()> {
    conn.query_drop("COMMIT")
        .map_err(|err| format!("{message}：{err}"))
}

// 中文注释：是什么：rollback_transaction 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rollback_transaction 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn rollback_transaction(conn: &mut PooledConn) {
    let _ = conn.query_drop("ROLLBACK");
}

// 中文注释：是什么：soft_delete_rows 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 soft_delete_rows 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn soft_delete_rows(conn: &mut PooledConn, table: &str, ids: &[u64]) -> AppResult<u64> {
    if ids.is_empty() {
        return Ok(0);
    }
    match table {
        "material_groups" | "material_items" | "quote_groups" | "quote_items" | "generation_history" => {}
        _ => return Err("软删除目标不支持".to_string()),
    }
    conn.exec_drop(
        format!(
            "UPDATE {table} SET deleted_at = CURRENT_TIMESTAMP, deleted_by = :actor WHERE id IN ({}) AND deleted_at IS NULL",
            id_list(ids)
        ),
        params! { "actor" => DESKTOP_ACTOR_LABEL },
    )
    .map_err(|err| format!("无法移入回收站：{err}"))?;
    Ok(conn.affected_rows())
}

// 中文注释：是什么：normalize_import_status 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_import_status 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_import_status(value: Option<String>, fallback: &str) -> String {
    let status = value.unwrap_or_default();
    match status.as_str() {
        "pending" | "preparing" | "queued" | "running" | "paused" | "cancelled" | "failed"
        | "completed" | "rolled_back" => status,
        _ => fallback.to_string(),
    }
}

// 中文注释：是什么：normalize_import_item_status 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_import_item_status 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_import_item_status(value: Option<String>, fallback: &str) -> String {
    let status = value.unwrap_or_default();
    match status.as_str() {
        "draft" | "rendered" | "compressed" | "uploaded" | "saved" | "skipped"
        | "failed" | "rolled_back" => status,
        _ => fallback.to_string(),
    }
}

// 中文注释：是什么：normalize_import_cleanup_statuses 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_import_cleanup_statuses 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_import_cleanup_statuses(value: Option<Vec<String>>) -> Vec<String> {
    let allowed = ["completed", "cancelled", "failed", "rolled_back"];
    let mut statuses = value
        .unwrap_or_default()
        .into_iter()
        .map(|status| status.trim().to_string())
        .filter(|status| allowed.contains(&status.as_str()))
        .collect::<Vec<_>>();
    statuses.sort();
    statuses.dedup();
    if statuses.is_empty() {
        vec![
            "cancelled".to_string(),
            "completed".to_string(),
            "rolled_back".to_string(),
        ]
    } else {
        statuses
    }
}

// 中文注释：是什么：normalize_session_key 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_session_key 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_session_key(value: &str) -> AppResult<String> {
    let key = value.trim().chars().take(80).collect::<String>();
    if key.len() < 8
        || !key
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-'))
    {
        return Err("导入任务编号无效".to_string());
    }
    Ok(key)
}

// 中文注释：是什么：normalize_short_label 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_short_label 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_short_label(value: Option<String>, fallback: &str, limit: usize) -> String {
    let text = value
        .unwrap_or_else(|| fallback.to_string())
        .trim()
        .chars()
        .take(limit)
        .collect::<String>();
    if text.is_empty() {
        fallback.to_string()
    } else {
        text
    }
}

// 中文注释：是什么：import_text_preview 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 import_text_preview 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn import_text_preview(text: &str) -> String {
    text.trim().chars().take(IMPORT_TEXT_PREVIEW_CHARS).collect()
}

// 中文注释：是什么：normalize_group_display_config 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_group_display_config 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_group_display_config(config: MaterialGroupDisplayConfig) -> MaterialGroupDisplayConfig {
    MaterialGroupDisplayConfig {
        version: DISPLAY_CONFIG_VERSION,
        preset_id: normalize_display_preset_id(&config.preset_id),
        default_mode: normalize_result_display_mode(&config.default_mode),
        prefer_reader_for_long_text: config.prefer_reader_for_long_text,
        force_raw_when_low_confidence: config.force_raw_when_low_confidence,
        action_words: normalize_string_list(config.action_words, 80),
        result_words: normalize_string_list(config.result_words, 80),
        field_labels: normalize_string_list(config.field_labels, 12),
        field_mappings: normalize_field_mappings(config.field_mappings),
        field_source: normalize_field_source(config.field_source),
        templates: normalize_display_templates(config.templates),
        reader: normalize_reader_config(config.reader),
        markdown: normalize_markdown_config(config.markdown),
        feature_flags: config.feature_flags,
        algorithm_variant: if config.algorithm_variant == "next" {
            "next".to_string()
        } else {
            "stable".to_string()
        },
    }
}

// 中文注释：是什么：parse_group_display_config 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parse_group_display_config 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn parse_group_display_config(value: Option<String>) -> MaterialGroupDisplayConfig {
    value
        .and_then(|raw| serde_json::from_str::<MaterialGroupDisplayConfig>(&raw).ok())
        .map(normalize_group_display_config)
        .unwrap_or_default()
}

// 中文注释：是什么：normalize_string_list 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_string_list 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_string_list(values: Vec<String>, limit: usize) -> Vec<String> {
    values
        .into_iter()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .take(limit)
        .collect()
}

// 中文注释：是什么：normalize_display_preset_id 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_display_preset_id 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_display_preset_id(value: &str) -> String {
    match value {
        "exam" | "workflow" | "knowledge" | "quote" | "longform" | "media" | "table" | "code" => {
            value.to_string()
        }
        _ => "default".to_string(),
    }
}

// 中文注释：是什么：normalize_field_mappings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_field_mappings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_field_mappings(values: Vec<DisplayFieldMapping>) -> Vec<DisplayFieldMapping> {
    values
        .into_iter()
        .filter_map(|mapping| {
            let label = mapping.label.trim().to_string();
            if label.is_empty() || mapping.index > 63 {
                return None;
            }
            Some(DisplayFieldMapping {
                index: mapping.index,
                label,
                role: normalize_field_role(mapping.role),
                source_key: normalize_optional_string(mapping.source_key, 80),
                visible: Some(mapping.visible.unwrap_or(true)),
                max_lines: normalize_field_max_lines(mapping.max_lines),
            })
        })
        .take(24)
        .collect()
}

// 中文注释：是什么：normalize_field_source 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_field_source 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_field_source(source: DisplayFieldSourceConfig) -> DisplayFieldSourceConfig {
    DisplayFieldSourceConfig {
        source_type: match source.source_type.as_str() {
            "separator" | "line" | "regex" | "json" => source.source_type,
            _ => "auto".to_string(),
        },
        separator: match source.separator.as_str() {
            "tab" | "space" | "comma" | "pipe" | "custom" => source.separator,
            _ => "auto".to_string(),
        },
        custom_separator: trim_to_limit(&source.custom_separator.split_whitespace().collect::<Vec<_>>().join(" "), 12),
        pattern: trim_to_limit(&source.pattern, 400),
    }
}

// 中文注释：是什么：normalize_optional_string 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_optional_string 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_optional_string(value: Option<String>, limit: usize) -> Option<String> {
    let text = value.unwrap_or_default().trim().chars().take(limit).collect::<String>();
    if text.is_empty() { None } else { Some(text) }
}

// 中文注释：是什么：normalize_field_max_lines 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_field_max_lines 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_field_max_lines(value: Option<u64>) -> Option<u64> {
    value.filter(|lines| *lines > 0 && *lines <= 12)
}

// 中文注释：是什么：normalize_field_role 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_field_role 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_field_role(value: Option<String>) -> Option<String> {
    let role = value.unwrap_or_default();
    match role.as_str() {
        "id" | "title" | "module" | "action" | "object" | "result" | "note" => Some(role),
        _ => None,
    }
}

// 中文注释：是什么：normalize_display_templates 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_display_templates 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_display_templates(templates: DisplayTemplateConfig) -> DisplayTemplateConfig {
    DisplayTemplateConfig {
        title: normalize_template_value(&templates.title),
        summary: normalize_template_value(&templates.summary),
        copy: normalize_template_value(&templates.copy),
    }
}

// 中文注释：是什么：normalize_template_value 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_template_value 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_template_value(value: &str) -> String {
    let text = value.split_whitespace().collect::<Vec<_>>().join(" ");
    text.chars().take(240).collect()
}

// 中文注释：是什么：trim_to_limit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 trim_to_limit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn trim_to_limit(value: &str, limit: usize) -> String {
    value.trim().chars().take(limit).collect()
}

// 中文注释：是什么：normalize_reader_config 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_reader_config 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_reader_config(reader: DisplayReaderConfig) -> DisplayReaderConfig {
    DisplayReaderConfig {
        font_scale: match reader.font_scale.as_str() {
            "small" | "large" => reader.font_scale,
            _ => "standard".to_string(),
        },
        line_height: match reader.line_height.as_str() {
            "compact" | "relaxed" => reader.line_height,
            _ => "standard".to_string(),
        },
        highlight_keywords: normalize_string_list(reader.highlight_keywords, 24),
        show_outline: reader.show_outline,
    }
}

// 中文注释：是什么：normalize_markdown_config 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_markdown_config 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_markdown_config(markdown: DisplayMarkdownConfig) -> DisplayMarkdownConfig {
    DisplayMarkdownConfig {
        enabled: markdown.enabled,
        auto_detect: markdown.auto_detect,
        render_mermaid: markdown.render_mermaid,
        max_render_chars: markdown.max_render_chars.clamp(1_000, 100_000),
    }
}

// 中文注释：是什么：extract_tags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 extract_tags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn extract_tags(parts: &[&str]) -> Vec<String> {
    let mut tags = HashSet::new();
    for part in parts {
        let mut previous_separator = true;
        for token in part.split_inclusive(|ch: char| {
            ch.is_whitespace() || matches!(ch, '，' | ',' | ';' | '；')
        }) {
            let trimmed = token.trim_matches(|ch: char| {
                ch.is_whitespace() || matches!(ch, '，' | ',' | ';' | '；')
            });
            if previous_separator && trimmed.starts_with('#') {
                let tag = trimmed
                    .trim_start_matches('#')
                    .chars()
                    .take_while(|ch| {
                        ch.is_alphanumeric() || matches!(ch, '_' | '-') || ('\u{4e00}'..='\u{9fa5}').contains(ch)
                    })
                    .take(32)
                    .collect::<String>()
                    .to_lowercase();
                if !tag.is_empty() {
                    tags.insert(tag);
                }
            }
            previous_separator = token
                .chars()
                .last()
                .map(|ch| ch.is_whitespace() || matches!(ch, '，' | ',' | ';' | '；'))
                .unwrap_or(true);
        }
    }
    let mut tags = tags.into_iter().collect::<Vec<_>>();
    tags.sort();
    tags
}

// 中文注释：是什么：tags_json 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 tags_json 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn tags_json(parts: &[&str]) -> String {
    serde_json::to_string(&extract_tags(parts)).unwrap_or_else(|_| "[]".to_string())
}

// 中文注释：是什么：normalize_backup_tags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_backup_tags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_backup_tags(tags: &[String], fallback_parts: &[&str]) -> Vec<String> {
    let mut values = tags
        .iter()
        .map(|tag| tag.trim().to_lowercase())
        .filter(|tag| !tag.is_empty())
        .collect::<HashSet<_>>()
        .into_iter()
        .collect::<Vec<_>>();
    if values.is_empty() {
        values = extract_tags(fallback_parts);
    }
    values.sort();
    values
}

// 中文注释：是什么：backup_tags_json 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backup_tags_json 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn backup_tags_json(tags: &[String], fallback_parts: &[&str]) -> String {
    serde_json::to_string(&normalize_backup_tags(tags, fallback_parts))
        .unwrap_or_else(|_| "[]".to_string())
}

// 中文注释：是什么：merged_tags_json 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 merged_tags_json 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn merged_tags_json(tags: &[String], fallback_parts: &[&str]) -> String {
    let mut values = normalize_backup_tags(tags, &[]);
    for tag in extract_tags(fallback_parts) {
        if !values.contains(&tag) {
            values.push(tag);
        }
    }
    values.sort();
    serde_json::to_string(&values).unwrap_or_else(|_| "[]".to_string())
}

// 中文注释：是什么：create_formal_tag_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_formal_tag_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn create_formal_tag_schema(conn: &mut PooledConn) -> AppResult<()> {
    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS tags (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            name VARCHAR(64) NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uniq_tags_name (name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建标签表：{err}"))?;
    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS item_tags (
            target_type VARCHAR(20) NOT NULL,
            item_id BIGINT UNSIGNED NOT NULL,
            tag_id BIGINT UNSIGNED NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (target_type, item_id, tag_id),
            KEY idx_item_tags_tag_id (tag_id),
            KEY idx_item_tags_target (target_type, item_id),
            CONSTRAINT fk_item_tags_tag
                FOREIGN KEY (tag_id)
                REFERENCES tags(id)
                ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建标签关联表：{err}"))
}

// 中文注释：是什么：tag_id 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 tag_id 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn tag_id(conn: &mut PooledConn, tag: &str) -> AppResult<u64> {
    conn.exec_drop(
        "INSERT IGNORE INTO tags (name) VALUES (:name)",
        params! { "name" => tag },
    )
    .map_err(|err| format!("无法保存标签：{err}"))?;
    conn.exec_first::<u64, _, _>(
        "SELECT id FROM tags WHERE name = :name LIMIT 1",
        params! { "name" => tag },
    )
    .map_err(|err| format!("无法读取标签：{err}"))?
    .ok_or_else(|| "标签不存在".to_string())
}

// 中文注释：是什么：sync_item_tags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 sync_item_tags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn sync_item_tags(
    conn: &mut PooledConn,
    target_type: &str,
    item_id: u64,
    tags: &[String],
) -> AppResult<()> {
    conn.exec_drop(
        "DELETE FROM item_tags WHERE target_type = :target_type AND item_id = :item_id",
        params! { "target_type" => target_type, "item_id" => item_id },
    )
    .map_err(|err| format!("无法清理标签关联：{err}"))?;
    for tag in normalize_backup_tags(tags, &[]) {
        let id = tag_id(conn, &tag)?;
        conn.exec_drop(
            "INSERT IGNORE INTO item_tags (target_type, item_id, tag_id) VALUES (:target_type, :item_id, :tag_id)",
            params! { "target_type" => target_type, "item_id" => item_id, "tag_id" => id },
        )
        .map_err(|err| format!("无法保存标签关联：{err}"))?;
    }
    Ok(())
}

// 中文注释：是什么：rebuild_tag_index 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rebuild_tag_index 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn rebuild_tag_index(conn: &mut PooledConn) -> AppResult<()> {
    create_formal_tag_schema(conn)?;
    conn.query_drop("DELETE FROM item_tags")
        .map_err(|err| format!("无法重建标签索引：{err}"))?;
    let material_rows: Vec<(u64, Option<String>, String, Option<String>)> = conn
        .query(
            r#"
            SELECT i.id, i.title, i.value, i.tags_json
            FROM material_items i
            INNER JOIN material_groups g ON g.id = i.group_id AND g.deleted_at IS NULL
            WHERE i.deleted_at IS NULL
            "#,
        )
        .map_err(|err| format!("无法读取素材标签：{err}"))?;
    for (id, title, value, tags_json) in material_rows {
        let tags = normalize_backup_tags(
            &parse_json_string_array(tags_json),
            &[title.as_deref().unwrap_or(""), value.as_str()],
        );
        sync_item_tags(conn, "material", id, &tags)?;
    }
    let quote_rows: Vec<(u64, String, Option<String>)> = conn
        .query(
            r#"
            SELECT q.id, q.value, q.tags_json
            FROM quote_items q
            INNER JOIN quote_groups g ON g.id = q.group_id AND g.deleted_at IS NULL
            WHERE q.deleted_at IS NULL
            "#,
        )
        .map_err(|err| format!("无法读取语录标签：{err}"))?;
    for (id, value, tags_json) in quote_rows {
        let tags = normalize_backup_tags(&parse_json_string_array(tags_json), &[value.as_str()]);
        sync_item_tags(conn, "quote", id, &tags)?;
    }
    Ok(())
}

// 中文注释：是什么：remap_snapshot_group_id 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 remap_snapshot_group_id 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn remap_snapshot_group_id(value: &serde_json::Value, group_key_to_id: &HashMap<String, u64>) -> Option<u64> {
    value
        .as_u64()
        .and_then(|id| group_key_to_id.get(&format!("group-{id}")).copied())
}

// 中文注释：是什么：remap_rule_snapshot_group_ids 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 remap_rule_snapshot_group_ids 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn remap_rule_snapshot_group_ids(
    mut snapshot: Option<serde_json::Value>,
    group_key_to_id: &HashMap<String, u64>,
) -> Option<serde_json::Value> {
    {
        let object = match snapshot.as_mut() {
            Some(serde_json::Value::Object(object)) => object,
            _ => return None,
        };

        if let Some(group_id) = object.get("groupId") {
            object.insert(
                "groupId".to_string(),
                remap_snapshot_group_id(group_id, group_key_to_id)
                    .map(serde_json::Value::from)
                    .unwrap_or(serde_json::Value::Null),
            );
        }

        if let Some(serde_json::Value::Array(ids)) = object.get("activeMixedGroupIds") {
            let remapped_ids = ids
                .iter()
                .filter_map(|id| remap_snapshot_group_id(id, group_key_to_id))
                .map(serde_json::Value::from)
                .collect::<Vec<_>>();
            object.insert("activeMixedGroupIds".to_string(), serde_json::Value::Array(remapped_ids));
        }

        if let Some(serde_json::Value::Object(ratios)) = object.get("groupRatios") {
            let mut remapped = serde_json::Map::new();
            for (old_id, ratio) in ratios {
                if let Some(new_id) = group_key_to_id.get(&format!("group-{old_id}")) {
                    remapped.insert(
                        new_id.to_string(),
                        serde_json::Value::from(normalized_weight(ratio.as_f64().unwrap_or(0.0))),
                    );
                }
            }
            object.insert("groupRatios".to_string(), serde_json::Value::Object(remapped));
        }
    }

    snapshot
}

// 中文注释：是什么：sha256_hex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 sha256_hex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn sha256_hex(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

// 中文注释：是什么：normalize_client_request_id 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_client_request_id 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_client_request_id(value: Option<String>) -> AppResult<Option<String>> {
    let request_id = value.unwrap_or_default().trim().to_string();
    if request_id.is_empty() {
        return Ok(None);
    }
    if request_id.len() < 8
        || request_id.len() > 80
        || !request_id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | ':' | '-'))
    {
        return Err("保存请求编号不正确".to_string());
    }
    Ok(Some(request_id))
}

// 中文注释：是什么：image_extension 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 image_extension 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn image_extension(mime_type: &str) -> AppResult<&'static str> {
    match mime_type {
        "image/jpeg" => Ok(".jpg"),
        "image/png" => Ok(".png"),
        "image/webp" => Ok(".webp"),
        "image/gif" => Ok(".gif"),
        _ => Err("仅支持 JPEG、PNG、WebP 和 GIF 图片".to_string()),
    }
}

// 中文注释：是什么：sniff_image_mime_type 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 sniff_image_mime_type 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn sniff_image_mime_type(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        return Some("image/jpeg");
    }
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) {
        return Some("image/png");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some("image/gif");
    }
    None
}

// 中文注释：是什么：assert_image_mime_matches 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assert_image_mime_matches 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn assert_image_mime_matches(bytes: &[u8], mime_type: &str, file_name: &str) -> AppResult<()> {
    match sniff_image_mime_type(bytes) {
        Some(actual_mime_type) if actual_mime_type == mime_type => Ok(()),
        _ => Err(format!("图片内容与格式不一致：{file_name}")),
    }
}

struct DecodedThumbnailUpload {
    bytes: Vec<u8>,
    mime_type: String,
}

struct DecodedImageUpload {
    file_name: String,
    bytes: Vec<u8>,
    mime_type: String,
    content_hash: String,
    thumbnail: Option<DecodedThumbnailUpload>,
}

// 中文注释：是什么：decode_image_base64 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 decode_image_base64 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn decode_image_base64(
    data_base64: &str,
    file_name: &str,
    max_bytes: usize,
) -> AppResult<Vec<u8>> {
    let encoded = data_base64
        .split_once(";base64,")
        .map(|(_, value)| value)
        .unwrap_or(data_base64);
    let bytes = BASE64_STANDARD
        .decode(encoded)
        .map_err(|_| format!("图片内容无法解析：{file_name}"))?;
    if bytes.is_empty() {
        return Err(format!("图片内容为空：{file_name}"));
    }
    if bytes.len() > max_bytes {
        return Err(format!("图片超过 {}MB：{file_name}", max_bytes / 1024 / 1024));
    }
    Ok(bytes)
}

// 中文注释：是什么：decode_image_upload_full 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 decode_image_upload_full 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn decode_image_upload_full(image: &MaterialImageUpload) -> AppResult<DecodedImageUpload> {
    let file_name = image
        .file_name
        .trim()
        .chars()
        .take(255)
        .collect::<String>();
    let file_name = if file_name.is_empty() {
        "image".to_string()
    } else {
        file_name
    };
    let mime_type = image.mime_type.trim().to_lowercase();
    image_extension(&mime_type)?;
    let bytes = decode_image_base64(&image.data_base64, &file_name, MAX_IMAGE_BYTES)?;
    assert_image_mime_matches(&bytes, &mime_type, &file_name)?;
    let thumbnail = match (&image.thumbnail_mime_type, &image.thumbnail_data_base64) {
        (Some(thumbnail_mime_type), Some(thumbnail_data_base64)) => {
            let thumbnail_mime_type = thumbnail_mime_type.trim().to_lowercase();
            if image_extension(&thumbnail_mime_type).is_ok() {
                let thumbnail_name = format!("{file_name} 缩略图");
                let thumbnail_bytes = decode_image_base64(
                    thumbnail_data_base64,
                    &thumbnail_name,
                    MAX_THUMBNAIL_BYTES,
                )?;
                assert_image_mime_matches(&thumbnail_bytes, &thumbnail_mime_type, &thumbnail_name)?;
                (thumbnail_bytes.len() < bytes.len()).then_some(DecodedThumbnailUpload {
                    bytes: thumbnail_bytes,
                    mime_type: thumbnail_mime_type,
                })
            } else {
                None
            }
        }
        _ => None,
    };
    Ok(DecodedImageUpload {
        file_name,
        content_hash: sha256_hex(&bytes),
        bytes,
        mime_type,
        thumbnail,
    })
}

// 中文注释：是什么：decode_image_upload 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 decode_image_upload 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn decode_image_upload(image: &MaterialImageUpload) -> AppResult<(Vec<u8>, String, String)> {
    let decoded = decode_image_upload_full(image)?;
    Ok((decoded.bytes, decoded.mime_type, decoded.content_hash))
}

// 中文注释：是什么：decode_backup_image_upload 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 decode_backup_image_upload 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn decode_backup_image_upload(asset: &BackupAsset) -> AppResult<DecodedImageUpload> {
    let image = MaterialImageUpload {
        file_name: asset.file_name.clone(),
        mime_type: asset.mime_type.clone(),
        data_base64: asset.data_base64.clone(),
        thumbnail_mime_type: None,
        thumbnail_data_base64: None,
    };
    let decoded = decode_image_upload_full(&image)?;
    let expected_hash = asset
        .content_hash
        .as_deref()
        .unwrap_or_default()
        .trim()
        .to_lowercase();
    if !expected_hash.is_empty() && decoded.content_hash != expected_hash {
        return Err(format!("备份图片哈希校验失败：{}", decoded.file_name));
    }
    if asset.file_size > 0 && decoded.bytes.len() as u64 != asset.file_size {
        return Err(format!("备份图片大小校验失败：{}", decoded.file_name));
    }
    Ok(decoded)
}

// 中文注释：是什么：material_upload_dir 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 material_upload_dir 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn material_upload_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let dir = app_config_dir(app)?.join("uploads").join("materials");
    fs::create_dir_all(&dir).map_err(|err| format!("无法创建素材图片目录：{err}"))?;
    Ok(dir)
}

// 中文注释：是什么：import_staging_dir 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 import_staging_dir 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn import_staging_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let dir = app_config_dir(app)?.join("uploads").join("import-staging");
    fs::create_dir_all(&dir).map_err(|err| format!("无法创建导入暂存目录：{err}"))?;
    Ok(dir)
}

// 中文注释：是什么：import_staging_asset_path 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 import_staging_asset_path 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn import_staging_asset_path(app: &AppHandle, file_path: &str) -> AppResult<PathBuf> {
    let base = app_config_dir(app)?;
    let normalized = file_path.replace('\\', "/");
    if !normalized.starts_with("uploads/import-staging/") {
        return Err("导入暂存路径无效".to_string());
    }
    let relative = PathBuf::from(&normalized);
    if relative.is_absolute()
        || relative
            .components()
            .any(|part| matches!(part, std::path::Component::ParentDir))
    {
        return Err("导入暂存路径无效".to_string());
    }
    Ok(base.join(relative))
}

// 中文注释：是什么：safe_staging_name 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safe_staging_name 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn safe_staging_name(value: &str, fallback: &str, max_len: usize) -> String {
    let value = value
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-'))
        .take(max_len)
        .collect::<String>();
    if value.is_empty() {
        fallback.to_string()
    } else {
        value
    }
}

// 中文注释：是什么：import_staging_relative_path 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 import_staging_relative_path 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn import_staging_relative_path(
    session_key: &str,
    client_item_id: &str,
    asset_index: u64,
    mime_type: &str,
    hash: &str,
) -> AppResult<String> {
    let session = safe_staging_name(session_key, "session", 80);
    let item = safe_staging_name(client_item_id, "item", 120);
    let extension = image_extension(mime_type)?;
    Ok(format!(
        "uploads/import-staging/{session}/{item}-{asset_index}-{}{extension}",
        &hash[..24]
    ))
}

// 中文注释：是什么：remove_import_staging_files 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 remove_import_staging_files 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn remove_import_staging_files(app: &AppHandle, file_paths: &[String]) {
    for file_path in file_paths {
        if let Ok(path) = import_staging_asset_path(app, file_path) {
            let _ = fs::remove_file(path);
        }
    }
}

// 中文注释：是什么：remove_import_session_staging 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 remove_import_session_staging 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn remove_import_session_staging(
    conn: &mut PooledConn,
    app: &AppHandle,
    session_id: u64,
) -> AppResult<()> {
    let file_paths: Vec<Vec<String>> = conn
        .exec_map(
            "SELECT staging_file_path, thumbnail_staging_file_path FROM import_item_assets WHERE session_id = :session_id",
            params! { "session_id" => session_id },
            |(file_path, thumbnail_path): (String, Option<String>)| {
                let mut paths = vec![file_path];
                if let Some(thumbnail_path) = thumbnail_path {
                    paths.push(thumbnail_path);
                }
                paths
            },
        )
        .map_err(|err| format!("无法读取导入暂存文件：{err}"))?;
    let file_paths = file_paths.into_iter().flatten().collect::<Vec<_>>();
    remove_import_staging_files(app, &file_paths);
    conn.exec_drop(
        "DELETE FROM import_item_assets WHERE session_id = :session_id",
        params! { "session_id" => session_id },
    )
    .map_err(|err| format!("无法清理导入暂存记录：{err}"))
}

// 中文注释：是什么：cleanup_expired_import_staging 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cleanup_expired_import_staging 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn cleanup_expired_import_staging(app: &AppHandle) {
    let Ok(dir) = import_staging_dir(app) else {
        return;
    };
    let Some(deadline) = SystemTime::now().checked_sub(Duration::from_secs(IMPORT_STAGING_TTL_SECS))
    else {
        return;
    };
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.filter_map(Result::ok) {
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if metadata.is_dir() && metadata.modified().map(|time| time < deadline).unwrap_or(false) {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

// 中文注释：是什么：directory_size 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 directory_size 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn directory_size(path: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };
    entries
        .filter_map(Result::ok)
        .map(|entry| {
            let path = entry.path();
            match entry.metadata() {
                Ok(meta) if meta.is_dir() => directory_size(&path),
                Ok(meta) if meta.is_file() => meta.len(),
                _ => 0,
            }
        })
        .sum()
}

// 中文注释：是什么：disk_available_bytes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 disk_available_bytes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn disk_available_bytes(path: &Path) -> Option<u64> {
    let output = Command::new("df").arg("-Pk").arg(path).output().ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let line = text.lines().nth(1)?;
    let available_kb = line.split_whitespace().nth(3)?.parse::<u64>().ok()?;
    Some(available_kb.saturating_mul(1024))
}

// 中文注释：是什么：format_bytes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 format_bytes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn format_bytes(bytes: u64) -> String {
    if bytes >= 1024 * 1024 * 1024 {
        format!("{:.1}GB", bytes as f64 / 1024.0 / 1024.0 / 1024.0)
    } else if bytes >= 1024 * 1024 {
        format!("{:.1}MB", bytes as f64 / 1024.0 / 1024.0)
    } else if bytes >= 1024 {
        format!("{:.1}KB", bytes as f64 / 1024.0)
    } else {
        format!("{bytes}B")
    }
}

// 中文注释：是什么：read_u64_env 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 read_u64_env 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn read_u64_env(name: &str, fallback: u64, min: u64) -> u64 {
    std::env::var(name)
        .ok()
        .and_then(|value| value.parse::<u64>().ok())
        .filter(|value| *value >= min)
        .unwrap_or(fallback)
}

// 中文注释：是什么：import_library_quota_bytes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 import_library_quota_bytes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn import_library_quota_bytes() -> u64 {
    read_u64_env(IMPORT_LIBRARY_QUOTA_ENV, 0, 0)
}

// 中文注释：是什么：backup_asset_limit_bytes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backup_asset_limit_bytes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn backup_asset_limit_bytes() -> u64 {
    read_u64_env(BACKUP_ASSET_LIMIT_ENV, DEFAULT_BACKUP_ASSET_BYTES, 1024 * 1024)
}

// 中文注释：是什么：import_storage_status 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 import_storage_status 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn import_storage_status(app: &AppHandle, required_bytes: u64) -> AppResult<serde_json::Value> {
    let data_dir = app_config_dir(app)?;
    fs::create_dir_all(&data_dir).map_err(|err| format!("无法创建数据目录：{err}"))?;
    let material_bytes = directory_size(&material_upload_dir(app)?);
    let staging_bytes = directory_size(&import_staging_dir(app)?);
    let free_bytes = disk_available_bytes(&data_dir).unwrap_or(0);
    let disk_ok = free_bytes == 0
        || free_bytes.saturating_sub(required_bytes) > IMPORT_DISK_WATERMARK_BYTES;
    let quota_bytes = import_library_quota_bytes();
    let quota_ok = quota_bytes == 0
        || material_bytes
            .saturating_add(staging_bytes)
            .saturating_add(required_bytes)
            <= quota_bytes;
    let ok = disk_ok && quota_ok;
    let warning = if !disk_ok {
        format!(
            "磁盘剩余空间不足，预计需要 {}，需保留 {} 安全水位",
            format_bytes(required_bytes),
            format_bytes(IMPORT_DISK_WATERMARK_BYTES)
        )
    } else if !quota_ok {
        format!(
            "素材库配额不足，当前素材 {}、暂存 {}，本次预计 {}，配额 {}",
            format_bytes(material_bytes),
            format_bytes(staging_bytes),
            format_bytes(required_bytes),
            format_bytes(quota_bytes)
        )
    } else {
        String::new()
    };
    Ok(serde_json::json!({
        "ok": ok,
        "freeBytes": free_bytes,
        "totalBytes": 0,
        "materialBytes": material_bytes,
        "stagingBytes": staging_bytes,
        "requiredBytes": required_bytes,
        "watermarkBytes": IMPORT_DISK_WATERMARK_BYTES,
        "quotaBytes": quota_bytes,
        "warning": warning,
    }))
}

#[derive(Debug, Clone)]
struct StagedImportAsset {
    file_name: String,
    mime_type: String,
    content_hash: String,
    staging_file_path: String,
    sort_order: u64,
}

// 中文注释：是什么：asset_source_meta 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 asset_source_meta 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn asset_source_meta(
    source_meta: &Option<serde_json::Value>,
    image_index: usize,
) -> Option<serde_json::Value> {
    let object = source_meta.as_ref()?.as_object()?;
    if let Some(source) = object
        .get("sources")
        .and_then(serde_json::Value::as_array)
        .and_then(|sources| sources.get(image_index))
        .and_then(serde_json::Value::as_object)
    {
        let mut meta = source.clone();
        meta.insert("imageIndex".to_string(), serde_json::json!(image_index));
        if !meta.contains_key("sourceLabel") {
            meta.insert(
                "sourceLabel".to_string(),
                object
                    .get("sourceLabel")
                    .cloned()
                    .unwrap_or(serde_json::Value::Null),
            );
        }
        return Some(serde_json::Value::Object(meta));
    }
    let mut meta = object.clone();
    meta.insert("imageIndex".to_string(), serde_json::json!(image_index));
    Some(serde_json::Value::Object(meta))
}

// 中文注释：是什么：import_source_tags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 import_source_tags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn import_source_tags(source_meta: &Option<serde_json::Value>) -> Vec<String> {
    let mut tags = vec!["导入".to_string()];
    let source_label = source_meta
        .as_ref()
        .and_then(|value| value.get("sourceLabel"))
        .and_then(serde_json::Value::as_str)
        .unwrap_or_default()
        .to_lowercase();
    if source_label.ends_with(".pdf") {
        tags.push("来源_pdf".to_string());
    }
    if source_label.ends_with(".md") || source_label.ends_with(".markdown") {
        tags.push("来源_md".to_string());
    }
    if let Some(page) = source_meta
        .as_ref()
        .and_then(|value| value.get("pageNumber"))
        .and_then(serde_json::Value::as_u64)
    {
        if page > 0 {
            tags.push(format!("第{page}页"));
        }
    }
    if let Some(ocr) = source_meta
        .as_ref()
        .and_then(|value| value.get("ocr"))
        .and_then(serde_json::Value::as_object)
    {
        tags.push("来源_ocr".to_string());
        match ocr
            .get("status")
            .and_then(serde_json::Value::as_str)
            .unwrap_or_default()
        {
            "failed" => tags.push("OCR失败".to_string()),
            "unsupported" => tags.push("OCR不可用".to_string()),
            _ => {}
        }
        if ocr
            .get("needsReview")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(false)
        {
            tags.push("OCR待校对".to_string());
        }
        if ocr
            .get("reviewed")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(false)
        {
            tags.push("OCR人工确认".to_string());
        }
        if let Some(confidence) = ocr.get("confidence").and_then(serde_json::Value::as_f64) {
            let normalized = confidence.clamp(0.0, 1.0);
            tags.push(format!("OCR置信度{}", (normalized * 100.0).round()));
        }
    }
    tags
}

struct StoredMaterialAsset {
    file_name: String,
    file_path: String,
    mime_type: String,
    file_size: u64,
    content_hash: String,
    sort_order: u64,
}

// 中文注释：是什么：save_restored_material_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_restored_material_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn save_restored_material_asset(
    app: &AppHandle,
    asset: &BackupAsset,
    sort_order: u64,
    sequence: u64,
) -> AppResult<StoredMaterialAsset> {
    let decoded = decode_backup_image_upload(asset)?;
    let bytes = decoded.bytes;
    let mime_type = decoded.mime_type;
    let content_hash = decoded.content_hash;
    let extension = image_extension(&mime_type)?;
    let upload_dir = material_upload_dir(app)?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let stored_name = format!(
        "{}-restore-{timestamp}-{sequence}{extension}",
        &content_hash[..24]
    );
    let absolute_path = upload_dir.join(&stored_name);
    fs::write(&absolute_path, &bytes)
        .map_err(|err| format!("无法恢复图片 {}：{err}", asset.file_name))?;
    Ok(StoredMaterialAsset {
        file_name: decoded.file_name,
        file_path: format!("uploads/materials/{stored_name}"),
        mime_type,
        file_size: bytes.len() as u64,
        content_hash,
        sort_order,
    })
}

// 中文注释：是什么：load_backup_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_backup_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_backup_asset(
    app: &AppHandle,
    file_name: String,
    file_path: String,
    mime_type: String,
    file_size: u64,
    content_hash: Option<String>,
    sort_order: u64,
    cache: &mut HashMap<String, Option<String>>,
    warnings: &mut Vec<String>,
    asset_bytes: &mut u64,
) -> Option<BackupAsset> {
    let data_base64 = if let Some(cached) = cache.get(&file_path) {
        cached.clone()
    } else {
        let content = material_asset_path(app, &file_path)
            .ok()
            .and_then(|path| fs::read(path).ok());
        let encoded = content.map(|bytes| {
            *asset_bytes += bytes.len() as u64;
            BASE64_STANDARD.encode(bytes)
        });
        if encoded.is_none() {
            warnings.push(format!("图片文件缺失：{file_name}"));
        }
        cache.insert(file_path.clone(), encoded.clone());
        encoded
    }?;
    Some(BackupAsset {
        file_name,
        mime_type,
        file_size,
        content_hash,
        sort_order,
        data_base64,
    })
}

// 中文注释：是什么：material_item_type 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 material_item_type 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn material_item_type(text: &str, image_count: usize) -> &'static str {
    if image_count > 0 && !text.is_empty() {
        "mixed"
    } else if image_count > 1 {
        "gallery"
    } else if image_count == 1 {
        "image"
    } else {
        "text"
    }
}

// 中文注释：是什么：material_title 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 material_title 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn material_title(
    title: Option<String>,
    text: &str,
    images: &[MaterialImageUpload],
) -> Option<String> {
    if let Some(title) = optional_title(title) {
        return Some(title);
    }
    if let Some(line) = text.lines().map(str::trim).find(|line| !line.is_empty()) {
        return Some(line.chars().take(80).collect());
    }
    if images.len() == 1 {
        return Some(images[0].file_name.chars().take(200).collect());
    }
    if images.len() > 1 {
        return Some(format!("图片组 {} 张", images.len()));
    }
    None
}

// 中文注释：是什么：material_title_from_names 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 material_title_from_names 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn material_title_from_names(
    title: Option<String>,
    text: &str,
    image_names: &[String],
) -> Option<String> {
    if let Some(title) = optional_title(title) {
        return Some(title);
    }
    if let Some(line) = text.lines().map(str::trim).find(|line| !line.is_empty()) {
        return Some(line.chars().take(80).collect());
    }
    if image_names.len() == 1 {
        return Some(image_names[0].chars().take(200).collect());
    }
    if image_names.len() > 1 {
        return Some(format!("图片组 {} 张", image_names.len()));
    }
    None
}

// 中文注释：是什么：material_asset_path 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 material_asset_path 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn material_asset_path(app: &AppHandle, file_path: &str) -> AppResult<PathBuf> {
    let base = app_config_dir(app)?;
    let relative = PathBuf::from(file_path);
    if relative.is_absolute()
        || relative
            .components()
            .any(|part| matches!(part, std::path::Component::ParentDir))
    {
        return Err("素材图片路径无效".to_string());
    }
    Ok(base.join(relative))
}

// 中文注释：是什么：material_asset_url 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 material_asset_url 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn material_asset_url(app: &AppHandle, file_path: &str) -> Option<String> {
    let path = material_asset_path(app, file_path).ok()?;
    Some(format!("tauri-asset:{}", path.to_string_lossy()))
}

// 中文注释：是什么：background_upload_dir 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 background_upload_dir 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn background_upload_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let dir = app_config_dir(app)?.join("uploads").join("backgrounds");
    fs::create_dir_all(&dir).map_err(|err| format!("无法创建背景图片目录：{err}"))?;
    Ok(dir)
}

// 中文注释：是什么：save_background_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_background_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn save_background_asset(app: &AppHandle, image: &DecodedImageUpload) -> AppResult<(String, Option<String>)> {
    let date = chrono_like_date_folder();
    let extension = image_extension(&image.mime_type)?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let stored_name = format!("{}-{timestamp}{extension}", &image.content_hash[..24]);
    let upload_dir = background_upload_dir(app)?.join(&date);
    fs::create_dir_all(&upload_dir).map_err(|err| format!("无法创建背景图片目录：{err}"))?;
    fs::write(upload_dir.join(&stored_name), &image.bytes)
        .map_err(|err| format!("无法保存背景图片 {}：{err}", image.file_name))?;
    let file_path = format!("uploads/backgrounds/{date}/{stored_name}");
    let thumbnail_path = if let Some(thumbnail) = &image.thumbnail {
        let thumbnail_extension = image_extension(&thumbnail.mime_type)?;
        let thumbnail_name = format!(
            "{}-{timestamp}-thumb{thumbnail_extension}",
            &image.content_hash[..24]
        );
        fs::write(upload_dir.join(&thumbnail_name), &thumbnail.bytes)
            .map_err(|err| format!("无法保存背景缩略图 {}：{err}", image.file_name))?;
        Some(format!("uploads/backgrounds/{date}/{thumbnail_name}"))
    } else {
        None
    };
    Ok((file_path, thumbnail_path))
}

// 中文注释：是什么：chrono_like_date_folder 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 chrono_like_date_folder 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn chrono_like_date_folder() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    // Enough for stable daily folders without adding a new time dependency to the desktop build.
    let days = secs / 86_400;
    format!("day-{days}")
}

// 中文注释：是什么：remove_material_files 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 remove_material_files 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn remove_material_files(app: &AppHandle, file_paths: &[String]) {
    for file_path in file_paths {
        if let Ok(path) = material_asset_path(app, file_path) {
            let _ = fs::remove_file(path);
        }
    }
}

// 中文注释：是什么：remove_unreferenced_material_files 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 remove_unreferenced_material_files 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn remove_unreferenced_material_files(
    conn: &mut PooledConn,
    app: &AppHandle,
    file_paths: &[String],
) -> AppResult<()> {
    let mut removable = Vec::new();
    for file_path in file_paths.iter().filter(|path| !path.is_empty()).collect::<HashSet<_>>() {
        let reference_count = conn
            .exec_first::<u64, _, _>(
                r#"
                SELECT
                    (SELECT COUNT(*) FROM material_assets WHERE file_path = :material_path OR thumbnail_path = :material_thumbnail_path) +
                    (SELECT COUNT(*) FROM generation_history_assets WHERE file_path = :history_path OR thumbnail_path = :history_thumbnail_path) +
                    (SELECT COUNT(*) FROM background_assets WHERE file_path = :background_path OR thumbnail_path = :background_thumbnail_path)
                "#,
                params! {
                    "material_path" => file_path,
                    "material_thumbnail_path" => file_path,
                    "history_path" => file_path,
                    "history_thumbnail_path" => file_path,
                    "background_path" => file_path,
                    "background_thumbnail_path" => file_path,
                },
            )
            .map_err(|err| format!("无法检查图片引用：{err}"))?
            .unwrap_or(0);
        if reference_count == 0 {
            removable.push((*file_path).clone());
        }
    }
    remove_material_files(app, &removable);
    Ok(())
}

// 中文注释：是什么：create_history_media_snapshot 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_history_media_snapshot 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn create_history_media_snapshot(
    conn: &mut PooledConn,
    history_id: u64,
    result_item_ids: Vec<u64>,
    meta: Option<HistoryPayloadMeta>,
) -> AppResult<Option<String>> {
    let sequence = result_item_ids
        .into_iter()
        .filter(|id| *id > 0)
        .collect::<Vec<_>>();
    if sequence.is_empty() {
        return Ok(None);
    }
    let unique_ids = unique_ids(sequence.clone());
    let item_rows: Vec<(u64, u64, String, Option<String>, String)> = conn
        .query(format!(
            "SELECT id, group_id, item_type, title, value FROM material_items WHERE id IN ({})",
            id_list(&unique_ids)
        ))
        .map_err(|err| format!("无法读取历史素材：{err}"))?;
    if item_rows.len() != unique_ids.len() {
        return Err("部分素材已发生变化，请重新生成".to_string());
    }
    let asset_rows: Vec<(u64, String, String, String, u64, u64)> = conn
        .query(format!(
            "SELECT item_id, file_name, file_path, mime_type, file_size, sort_order FROM material_assets WHERE item_id IN ({}) ORDER BY item_id ASC, sort_order ASC, id ASC",
            id_list(&unique_ids)
        ))
        .map_err(|err| format!("无法读取历史图片：{err}"))?;
    let mut assets_by_item: HashMap<u64, Vec<u64>> = HashMap::new();
    for (item_id, file_name, file_path, mime_type, file_size, sort_order) in asset_rows {
        conn.exec_drop(
            r#"
            INSERT INTO generation_history_assets
                (history_id, source_item_id, file_name, file_path, mime_type, file_size, sort_order)
            VALUES
                (:history_id, :source_item_id, :file_name, :file_path, :mime_type, :file_size, :sort_order)
            "#,
            params! {
                "history_id" => history_id,
                "source_item_id" => item_id,
                "file_name" => file_name,
                "file_path" => file_path,
                "mime_type" => mime_type,
                "file_size" => file_size,
                "sort_order" => sort_order,
            },
        )
        .map_err(|err| format!("无法保存历史图片：{err}"))?;
        assets_by_item
            .entry(item_id)
            .or_default()
            .push(conn.last_insert_id());
    }
    let items = item_rows
        .into_iter()
        .map(|(item_id, group_id, item_type, title, value)| {
            let text = if matches!(item_type.as_str(), "image" | "gallery") {
                String::new()
            } else {
                value
            };
            (
                item_id.to_string(),
                HistoryMediaItem {
                    item_id,
                    group_id: Some(group_id),
                    item_type,
                    title,
                    text,
                    asset_ids: assets_by_item.remove(&item_id).unwrap_or_default(),
                },
            )
        })
        .collect::<HashMap<_, _>>();
    serde_json::to_string(&HistoryMediaPayload {
        version: 2,
        sequence,
        items,
        meta,
    })
    .map(Some)
    .map_err(|err| format!("无法保存历史媒体快照：{err}"))
}

// 中文注释：是什么：random_stats_group_ids 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 random_stats_group_ids 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn random_stats_group_ids(
    group_id: Option<u64>,
    rule_snapshot: Option<&serde_json::Value>,
) -> Vec<u64> {
    if rule_snapshot
        .and_then(|value| value.get("useMixedGroups"))
        .and_then(|value| value.as_bool())
        .unwrap_or(false)
    {
        if let Some(values) = rule_snapshot
            .and_then(|value| value.get("activeMixedGroupIds"))
            .and_then(|value| value.as_array())
        {
            return values
                .iter()
                .filter_map(|value| value.as_u64())
                .filter(|id| *id > 0)
                .collect::<HashSet<_>>()
                .into_iter()
                .collect();
        }
    }
    group_id.filter(|id| *id > 0).into_iter().collect()
}

// 中文注释：是什么：sync_random_item_stats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 sync_random_item_stats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn sync_random_item_stats(
    conn: &mut PooledConn,
    history_id: u64,
    result_item_ids: &[u64],
    rule_snapshot: Option<&serde_json::Value>,
    group_id: Option<u64>,
) -> AppResult<()> {
    let selected_ids = result_item_ids
        .iter()
        .copied()
        .filter(|id| *id > 0)
        .collect::<Vec<_>>();
    let selected_set = selected_ids.iter().copied().collect::<HashSet<_>>();
    let group_ids = random_stats_group_ids(group_id, rule_snapshot);
    let mut candidate_ids = selected_set.clone();

    if !group_ids.is_empty() {
        let rows: Vec<u64> = conn
            .query(format!(
                "SELECT id FROM material_items WHERE group_id IN ({}) AND enabled = 1 AND deleted_at IS NULL",
                id_list(&group_ids),
            ))
            .map_err(|err| format!("无法读取随机候选统计：{err}"))?;
        candidate_ids.extend(rows.into_iter().filter(|id| *id > 0));
    }

    for item_id in candidate_ids.iter().filter(|id| !selected_set.contains(id)) {
        conn.exec_drop(
            r#"
            INSERT INTO random_item_stats (item_id, group_id, unique_key, hit_count, miss_rounds)
            SELECT id, group_id, COALESCE(NULLIF(content_hash, ''), CONCAT(item_type, ':', value)), 0, 1
            FROM material_items
            WHERE id = :item_id
            ON DUPLICATE KEY UPDATE
                group_id = VALUES(group_id),
                unique_key = VALUES(unique_key),
                miss_rounds = miss_rounds + 1,
                updated_at = CURRENT_TIMESTAMP
            "#,
            params! { "item_id" => *item_id },
        )
        .map_err(|err| format!("无法更新随机未中统计：{err}"))?;
    }

    for item_id in selected_ids {
        conn.exec_drop(
            r#"
            INSERT INTO random_item_stats
                (item_id, group_id, unique_key, hit_count, miss_rounds, last_hit_history_id, last_hit_at)
            SELECT id, group_id, COALESCE(NULLIF(content_hash, ''), CONCAT(item_type, ':', value)), 1, 0, :history_id, CURRENT_TIMESTAMP
            FROM material_items
            WHERE id = :item_id
            ON DUPLICATE KEY UPDATE
                group_id = VALUES(group_id),
                unique_key = VALUES(unique_key),
                hit_count = hit_count + 1,
                miss_rounds = 0,
                last_hit_history_id = VALUES(last_hit_history_id),
                last_hit_at = VALUES(last_hit_at),
                updated_at = CURRENT_TIMESTAMP
            "#,
            params! { "history_id" => history_id, "item_id" => item_id },
        )
        .map_err(|err| format!("无法更新随机命中统计：{err}"))?;
    }

    Ok(())
}

// 中文注释：是什么：mysql_opts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mysql_opts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：mysql_conn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mysql_conn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn mysql_conn(config: &DbConfig) -> AppResult<PooledConn> {
    validate_config(config)?;
    let pool = Pool::new(mysql_opts(config, true))
        .map_err(|err| format!("无法创建 MySQL 连接池：{err}"))?;
    pool.get_conn()
        .map_err(|err| format!("无法连接 MySQL 数据库：{err}"))
}

// 中文注释：是什么：mysql_server_conn 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mysql_server_conn 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn mysql_server_conn(config: &DbConfig) -> AppResult<PooledConn> {
    validate_config(config)?;
    let pool = Pool::new(mysql_opts(config, false))
        .map_err(|err| format!("无法创建 MySQL 连接池：{err}"))?;
    pool.get_conn()
        .map_err(|err| format!("无法连接 MySQL 服务：{err}"))
}

// 中文注释：是什么：add_column_if_missing 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_column_if_missing 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_column_if_missing(conn: &mut PooledConn, table: &str, definition: &str) -> AppResult<()> {
    match conn.query_drop(format!("ALTER TABLE {table} ADD COLUMN {definition}")) {
        Ok(()) => Ok(()),
        Err(mysql::Error::MySqlError(err)) if err.code == 1060 => Ok(()),
        Err(err) => Err(format!("无法更新 {table}：{err}")),
    }
}

// 中文注释：是什么：add_index_if_missing 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_index_if_missing 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_index_if_missing(conn: &mut PooledConn, table: &str, definition: &str) -> AppResult<()> {
    match conn.query_drop(format!("ALTER TABLE {table} ADD {definition}")) {
        Ok(()) => Ok(()),
        Err(mysql::Error::MySqlError(err)) if err.code == 1061 => Ok(()),
        Err(err) => Err(format!("无法更新 {table} 索引：{err}")),
    }
}

// 中文注释：是什么：drop_index_if_exists 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 drop_index_if_exists 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn drop_index_if_exists(conn: &mut PooledConn, table: &str, index: &str) -> AppResult<()> {
    match conn.query_drop(format!("ALTER TABLE {table} DROP INDEX {index}")) {
        Ok(()) => Ok(()),
        Err(mysql::Error::MySqlError(err)) if err.code == 1091 => Ok(()),
        Err(err) => Err(format!("无法更新 {table} 索引：{err}")),
    }
}

// 中文注释：是什么：create_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn create_schema(conn: &mut PooledConn) -> AppResult<()> {
    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS material_groups (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            name VARCHAR(120) NOT NULL,
            display_config_json LONGTEXT NULL,
            archived TINYINT(1) NOT NULL DEFAULT 0,
            archived_at TIMESTAMP NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uniq_material_group_name (name),
            KEY idx_material_groups_archived (archived, id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建素材库表：{err}"))?;
    add_column_if_missing(
        conn,
        "material_groups",
        "display_config_json LONGTEXT NULL",
    )?;
    add_column_if_missing(conn, "material_groups", "archived TINYINT(1) NOT NULL DEFAULT 0")?;
    add_column_if_missing(conn, "material_groups", "archived_at TIMESTAMP NULL")?;
    add_index_if_missing(conn, "material_groups", "KEY idx_material_groups_archived (archived, id)")?;

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS material_items (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            group_id BIGINT UNSIGNED NOT NULL,
            item_type VARCHAR(20) NOT NULL DEFAULT 'text',
            title VARCHAR(200) NULL,
            value LONGTEXT NOT NULL,
            tags_json LONGTEXT NULL,
            enabled TINYINT(1) NOT NULL DEFAULT 1,
            weight DOUBLE NOT NULL DEFAULT 1,
            content_hash CHAR(64) NULL,
            note TEXT NULL,
            favorite TINYINT(1) NOT NULL DEFAULT 0,
            pinned TINYINT(1) NOT NULL DEFAULT 0,
            source_meta_json LONGTEXT NULL,
            import_session_id BIGINT UNSIGNED NULL,
            client_request_id VARCHAR(80) NULL,
            client_request_hash CHAR(64) NULL,
            client_request_index INT UNSIGNED NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_material_items_group_id (group_id),
            KEY idx_material_items_type (item_type),
            KEY idx_material_items_content_hash (content_hash),
            KEY idx_material_items_import_session (import_session_id),
            KEY idx_material_items_favorite (favorite, updated_at, id),
            KEY idx_material_items_pinned (pinned, updated_at, id),
            UNIQUE KEY uniq_material_items_client_request (client_request_id, client_request_index),
            CONSTRAINT fk_material_items_group
                FOREIGN KEY (group_id)
                REFERENCES material_groups(id)
                ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建素材表：{err}"))?;

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS display_observations (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            event_type VARCHAR(40) NOT NULL,
            item_key VARCHAR(160) NULL,
            kind VARCHAR(40) NULL,
            preferred_mode VARCHAR(40) NULL,
            layout_hint VARCHAR(40) NULL,
            quality_score INT NULL,
            risk_flags_json LONGTEXT NULL,
            rules_json LONGTEXT NULL,
            diagnostics_json LONGTEXT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_display_observations_event_type (event_type),
            KEY idx_display_observations_created_at (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建展示观测表：{err}"))?;

    match conn.query_drop("ALTER TABLE material_items ADD COLUMN weight DOUBLE NOT NULL DEFAULT 1")
    {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1060 => {}
        Err(err) => return Err(format!("无法更新素材权重字段：{err}")),
    }
    match conn.query_drop(
        "ALTER TABLE material_items ADD COLUMN item_type VARCHAR(20) NOT NULL DEFAULT 'text'",
    ) {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1060 => {}
        Err(err) => return Err(format!("无法更新素材类型字段：{err}")),
    }
    match conn.query_drop("ALTER TABLE material_items ADD COLUMN title VARCHAR(200) NULL") {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1060 => {}
        Err(err) => return Err(format!("无法更新素材标题字段：{err}")),
    }
    match conn.query_drop("ALTER TABLE material_items ADD COLUMN content_hash CHAR(64) NULL") {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1060 => {}
        Err(err) => return Err(format!("无法更新素材哈希字段：{err}")),
    }
    add_column_if_missing(conn, "material_items", "client_request_id VARCHAR(80) NULL")?;
    add_column_if_missing(conn, "material_items", "client_request_hash CHAR(64) NULL")?;
    add_column_if_missing(
        conn,
        "material_items",
        "client_request_index INT UNSIGNED NULL",
    )?;
    add_column_if_missing(conn, "material_items", "tags_json LONGTEXT NULL")?;
    add_column_if_missing(conn, "material_items", "note TEXT NULL")?;
    add_column_if_missing(conn, "material_items", "favorite TINYINT(1) NOT NULL DEFAULT 0")?;
    add_column_if_missing(conn, "material_items", "pinned TINYINT(1) NOT NULL DEFAULT 0")?;
    add_column_if_missing(conn, "material_items", "source_meta_json LONGTEXT NULL")?;
    add_column_if_missing(conn, "material_items", "import_session_id BIGINT UNSIGNED NULL")?;
    add_index_if_missing(conn, "material_items", "KEY idx_material_items_favorite (favorite, updated_at, id)")?;
    add_index_if_missing(conn, "material_items", "KEY idx_material_items_pinned (pinned, updated_at, id)")?;
    match conn.query_drop("ALTER TABLE material_items ADD KEY idx_material_items_type (item_type)")
    {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1061 => {}
        Err(err) => return Err(format!("无法更新素材类型索引：{err}")),
    }
    match conn.query_drop(
        "ALTER TABLE material_items ADD KEY idx_material_items_content_hash (content_hash)",
    ) {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1061 => {}
        Err(err) => return Err(format!("无法更新素材哈希索引：{err}")),
    }
    match conn.query_drop(
        "ALTER TABLE material_items ADD KEY idx_material_items_import_session (import_session_id)",
    ) {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1061 => {}
        Err(err) => return Err(format!("无法更新导入来源索引：{err}")),
    }
    match conn.query_drop(
        "ALTER TABLE material_items ADD UNIQUE KEY uniq_material_items_client_request (client_request_id, client_request_index)",
    ) {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1061 => {}
        Err(err) => return Err(format!("无法更新素材请求索引：{err}")),
    }

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS material_assets (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            item_id BIGINT UNSIGNED NOT NULL,
            asset_type VARCHAR(20) NOT NULL DEFAULT 'image',
            file_name VARCHAR(255) NOT NULL,
            file_path VARCHAR(512) NOT NULL,
            mime_type VARCHAR(120) NOT NULL,
            file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
            content_hash CHAR(64) NULL,
            source_meta_json LONGTEXT NULL,
            sort_order INT UNSIGNED NOT NULL DEFAULT 0,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_material_assets_item_id (item_id),
            KEY idx_material_assets_content_hash (content_hash),
            CONSTRAINT fk_material_assets_item
                FOREIGN KEY (item_id)
                REFERENCES material_items(id)
                ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建素材附件表：{err}"))?;

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS import_sessions (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            session_key VARCHAR(80) NOT NULL,
            target_group_id BIGINT UNSIGNED NULL,
            status VARCHAR(24) NOT NULL DEFAULT 'pending',
            source_type VARCHAR(24) NOT NULL DEFAULT 'document',
            source_file_name VARCHAR(255) NULL,
            source_file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
            source_file_hash CHAR(64) NULL,
            config_json LONGTEXT NULL,
            target_policy_json LONGTEXT NULL,
            priority INT UNSIGNED NOT NULL DEFAULT 0,
            locked_by VARCHAR(80) NULL,
            locked_at TIMESTAMP NULL,
            heartbeat_at TIMESTAMP NULL,
            pause_requested TINYINT(1) NOT NULL DEFAULT 0,
            cancel_requested TINYINT(1) NOT NULL DEFAULT 0,
            next_retry_at TIMESTAMP NULL,
            retry_count INT UNSIGNED NOT NULL DEFAULT 0,
            total_count INT UNSIGNED NOT NULL DEFAULT 0,
            prepared_count INT UNSIGNED NOT NULL DEFAULT 0,
            uploaded_count INT UNSIGNED NOT NULL DEFAULT 0,
            saved_count INT UNSIGNED NOT NULL DEFAULT 0,
            skipped_count INT UNSIGNED NOT NULL DEFAULT 0,
            failed_count INT UNSIGNED NOT NULL DEFAULT 0,
            estimated_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
            checkpoint_json LONGTEXT NULL,
            error_message TEXT NULL,
            started_at TIMESTAMP NULL,
            completed_at TIMESTAMP NULL,
            deleted_at TIMESTAMP NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uniq_import_sessions_key (session_key),
            KEY idx_import_sessions_status (status),
            KEY idx_import_sessions_queue (status, priority, updated_at),
            KEY idx_import_sessions_target_group (target_group_id),
            KEY idx_import_sessions_created_at (created_at),
            CONSTRAINT fk_import_sessions_group
                FOREIGN KEY (target_group_id)
                REFERENCES material_groups(id)
                ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建导入任务表：{err}"))?;

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS import_items (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            session_id BIGINT UNSIGNED NOT NULL,
            client_item_id VARCHAR(120) NOT NULL,
            target_group_id BIGINT UNSIGNED NULL,
            status VARCHAR(24) NOT NULL DEFAULT 'draft',
            item_type VARCHAR(24) NOT NULL DEFAULT 'text',
            title VARCHAR(200) NULL,
            text_preview TEXT NULL,
            text_content LONGTEXT NULL,
            tags_json LONGTEXT NULL,
            source_meta_json LONGTEXT NULL,
            content_hash CHAR(64) NULL,
            perceptual_hash VARCHAR(80) NULL,
            image_width INT UNSIGNED NULL,
            image_height INT UNSIGNED NULL,
            original_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
            compressed_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
            staging_file_path VARCHAR(512) NULL,
            material_item_id BIGINT UNSIGNED NULL,
            error_message TEXT NULL,
            retry_count INT UNSIGNED NOT NULL DEFAULT 0,
            sort_order INT UNSIGNED NOT NULL DEFAULT 0,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uniq_import_items_client (session_id, client_item_id),
            KEY idx_import_items_session_status (session_id, status),
            KEY idx_import_items_material (material_item_id),
            CONSTRAINT fk_import_items_session
                FOREIGN KEY (session_id)
                REFERENCES import_sessions(id)
                ON DELETE CASCADE,
            CONSTRAINT fk_import_items_material
                FOREIGN KEY (material_item_id)
                REFERENCES material_items(id)
                ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建导入明细表：{err}"))?;

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS import_item_assets (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            session_id BIGINT UNSIGNED NOT NULL,
            item_id BIGINT UNSIGNED NOT NULL,
            client_item_id VARCHAR(120) NOT NULL,
            asset_index INT UNSIGNED NOT NULL DEFAULT 0,
            file_name VARCHAR(255) NOT NULL,
            mime_type VARCHAR(120) NOT NULL,
            file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
            content_hash CHAR(64) NULL,
            staging_file_path VARCHAR(512) NOT NULL,
            image_width INT UNSIGNED NULL,
            image_height INT UNSIGNED NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uniq_import_item_asset (session_id, client_item_id, asset_index),
            KEY idx_import_item_assets_item (item_id),
            KEY idx_import_item_assets_hash (content_hash),
            CONSTRAINT fk_import_item_assets_session
                FOREIGN KEY (session_id)
                REFERENCES import_sessions(id)
                ON DELETE CASCADE,
            CONSTRAINT fk_import_item_assets_item
                FOREIGN KEY (item_id)
                REFERENCES import_items(id)
                ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建导入暂存图片表：{err}"))?;

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS import_audit_logs (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            session_id BIGINT UNSIGNED NOT NULL,
            item_id BIGINT UNSIGNED NULL,
            actor_label VARCHAR(120) NULL,
            action VARCHAR(40) NOT NULL,
            from_status VARCHAR(24) NULL,
            to_status VARCHAR(24) NULL,
            payload_json LONGTEXT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_import_audit_session (session_id),
            KEY idx_import_audit_created_at (created_at),
            CONSTRAINT fk_import_audit_session
                FOREIGN KEY (session_id)
                REFERENCES import_sessions(id)
                ON DELETE CASCADE,
            CONSTRAINT fk_import_audit_item
                FOREIGN KEY (item_id)
                REFERENCES import_items(id)
                ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建导入审计表：{err}"))?;

    conn.query_drop(
        "UPDATE material_items SET item_type = 'text' WHERE item_type IS NULL OR item_type = ''",
    )
    .map_err(|err| format!("无法补全素材类型：{err}"))?;
    conn.query_drop(
        "UPDATE material_items SET content_hash = SHA2(CONCAT('text:', value), 256) WHERE content_hash IS NULL OR content_hash = ''",
    )
    .map_err(|err| format!("无法补全素材哈希：{err}"))?;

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
            result_payload LONGTEXT NULL,
            rule_snapshot LONGTEXT NULL,
            favorite TINYINT(1) NOT NULL DEFAULT 0,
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
    add_column_if_missing(conn, "generation_history", "result_payload LONGTEXT NULL")?;
    add_column_if_missing(conn, "generation_history", "rule_snapshot LONGTEXT NULL")?;
    add_column_if_missing(
        conn,
        "generation_history",
        "favorite TINYINT(1) NOT NULL DEFAULT 0",
    )?;

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS generation_history_assets (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            history_id BIGINT UNSIGNED NOT NULL,
            source_item_id BIGINT UNSIGNED NOT NULL,
            file_name VARCHAR(255) NOT NULL,
            file_path VARCHAR(512) NOT NULL,
            mime_type VARCHAR(120) NOT NULL,
            file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
            sort_order INT UNSIGNED NOT NULL DEFAULT 0,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_generation_history_assets_history_id (history_id),
            KEY idx_generation_history_assets_file_path (file_path(191)),
            CONSTRAINT fk_generation_history_assets_history
                FOREIGN KEY (history_id)
                REFERENCES generation_history(id)
                ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建历史媒体表：{err}"))?;

    create_random_stats_schema(conn)?;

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
            tags_json LONGTEXT NULL,
            enabled TINYINT(1) NOT NULL DEFAULT 1,
            weight DOUBLE NOT NULL DEFAULT 1,
            pinned TINYINT(1) NOT NULL DEFAULT 0,
            click_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
            last_clicked_at TIMESTAMP NULL,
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
    add_column_if_missing(conn, "quote_items", "tags_json LONGTEXT NULL")?;
    add_column_if_missing(
        conn,
        "quote_items",
        "click_count BIGINT UNSIGNED NOT NULL DEFAULT 0",
    )?;
    add_column_if_missing(conn, "quote_items", "last_clicked_at TIMESTAMP NULL")?;
    create_formal_tag_schema(conn)?;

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

    add_column_if_missing(
        conn,
        "memory_plans",
        "state VARCHAR(20) NOT NULL DEFAULT 'learning'",
    )?;
    add_column_if_missing(conn, "memory_plans", "difficulty DOUBLE NOT NULL DEFAULT 5")?;
    add_column_if_missing(
        conn,
        "memory_plans",
        "stability_days DOUBLE NOT NULL DEFAULT 1",
    )?;
    add_column_if_missing(
        conn,
        "memory_plans",
        "desired_retention DOUBLE NOT NULL DEFAULT 0.9",
    )?;
    add_column_if_missing(
        conn,
        "memory_plans",
        "review_count INT UNSIGNED NOT NULL DEFAULT 0",
    )?;
    add_column_if_missing(
        conn,
        "memory_plans",
        "lapse_count INT UNSIGNED NOT NULL DEFAULT 0",
    )?;
    add_column_if_missing(conn, "memory_plans", "last_reviewed_at DATETIME NULL")?;
    add_column_if_missing(conn, "memory_plans", "due_at DATETIME NULL")?;
    add_column_if_missing(
        conn,
        "memory_plans",
        &format!("algorithm_version VARCHAR(40) NOT NULL DEFAULT '{MEMORY_ALGORITHM_VERSION}'"),
    )?;

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS memory_review_logs (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            request_id VARCHAR(64) NOT NULL,
            plan_id BIGINT UNSIGNED NOT NULL,
            review_id BIGINT UNSIGNED NULL,
            next_review_id BIGINT UNSIGNED NULL,
            history_id BIGINT UNSIGNED NOT NULL,
            rating VARCHAR(12) NOT NULL,
            elapsed_days DOUBLE NOT NULL,
            previous_state VARCHAR(20) NOT NULL,
            previous_difficulty DOUBLE NOT NULL,
            previous_stability_days DOUBLE NOT NULL,
            previous_review_count INT UNSIGNED NOT NULL,
            previous_lapse_count INT UNSIGNED NOT NULL,
            previous_due_at DATETIME NULL,
            next_state VARCHAR(20) NOT NULL,
            next_difficulty DOUBLE NOT NULL,
            next_stability_days DOUBLE NOT NULL,
            next_due_at DATETIME NOT NULL,
            undone TINYINT(1) NOT NULL DEFAULT 0,
            reviewed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uniq_memory_review_request (request_id),
            KEY idx_memory_logs_plan (plan_id, reviewed_at),
            CONSTRAINT fk_memory_log_plan
                FOREIGN KEY (plan_id) REFERENCES memory_plans(id) ON DELETE CASCADE,
            CONSTRAINT fk_memory_log_history
                FOREIGN KEY (history_id) REFERENCES generation_history(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建记忆日志表：{err}"))?;
    drop_index_if_exists(conn, "memory_review_logs", "uniq_memory_review_log_review")?;

    conn.query_drop(
        r#"
        UPDATE memory_plans p
        SET p.due_at = (
            SELECT MIN(COALESCE(r.postponed_until, r.due_at))
            FROM memory_reviews r
            WHERE r.plan_id = p.id AND r.status IN ('pending', 'postponed')
        )
        WHERE p.due_at IS NULL
        "#,
    )
    .map_err(|err| format!("无法迁移记忆计划：{err}"))?;
    conn.query_drop(
        r#"
        UPDATE memory_reviews r
        INNER JOIN memory_reviews keep ON keep.plan_id = r.plan_id
            AND keep.status IN ('pending', 'postponed')
            AND r.status IN ('pending', 'postponed')
            AND (
                COALESCE(keep.postponed_until, keep.due_at) < COALESCE(r.postponed_until, r.due_at)
                OR (
                    COALESCE(keep.postponed_until, keep.due_at) = COALESCE(r.postponed_until, r.due_at)
                    AND keep.stage < r.stage
                )
                OR (
                    COALESCE(keep.postponed_until, keep.due_at) = COALESCE(r.postponed_until, r.due_at)
                    AND keep.stage = r.stage
                    AND keep.id < r.id
                )
            )
        SET r.status = 'superseded', r.postponed_until = NULL
        "#,
    )
    .map_err(|err| format!("无法收敛旧记忆节点：{err}"))?;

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

const BASELINE_SCHEMA_VERSION: u64 = 1;
const BASELINE_SCHEMA_NAME: &str = "baseline_schema";
const BACKUP_METADATA_SCHEMA_VERSION: u64 = 2;
const BACKUP_METADATA_SCHEMA_NAME: &str = "backup_metadata_fields";
const FORMAL_TAG_SCHEMA_VERSION: u64 = 3;
const FORMAL_TAG_SCHEMA_NAME: &str = "formal_tag_index";
const DISPLAY_CONFIG_SCHEMA_VERSION: u64 = 4;
const DISPLAY_CONFIG_SCHEMA_NAME: &str = "material_group_display_config";
const COMPLEX_REQUEST_SCHEMA_VERSION: u64 = 5;
const COMPLEX_REQUEST_SCHEMA_NAME: &str = "complex_material_request_keys";
const DISPLAY_OBSERVATION_SCHEMA_VERSION: u64 = 6;
const DISPLAY_OBSERVATION_SCHEMA_NAME: &str = "display_observations";
const IMPORT_TASK_SCHEMA_VERSION: u64 = 7;
const IMPORT_TASK_SCHEMA_NAME: &str = "import_task_schema";
const IMPORT_STAGING_SCHEMA_VERSION: u64 = 8;
const IMPORT_STAGING_SCHEMA_NAME: &str = "import_staging_assets";
const IMPORT_QUEUE_SCHEMA_VERSION: u64 = 9;
const IMPORT_QUEUE_SCHEMA_NAME: &str = "import_queue_controls";
const DATA_GOVERNANCE_SCHEMA_VERSION: u64 = 10;
const DATA_GOVERNANCE_SCHEMA_NAME: &str = "data_governance";
const SCALE_PERFORMANCE_SCHEMA_VERSION: u64 = 11;
const SCALE_PERFORMANCE_SCHEMA_NAME: &str = "scale_performance_indexes";
const RANDOM_ITEM_STATS_SCHEMA_VERSION: u64 = 12;
const RANDOM_ITEM_STATS_SCHEMA_NAME: &str = "random_item_stats";
const THUMBNAIL_CACHE_SCHEMA_VERSION: u64 = 13;
const THUMBNAIL_CACHE_SCHEMA_NAME: &str = "thumbnail_cache_assets";
const BACKGROUND_ASSET_SCHEMA_VERSION: u64 = 14;
const BACKGROUND_ASSET_SCHEMA_NAME: &str = "background_asset_library";
const MATERIAL_SOURCE_META_SCHEMA_VERSION: u64 = 15;
const MATERIAL_SOURCE_META_SCHEMA_NAME: &str = "material_source_meta_columns";
const LONG_MATERIAL_TEXT_SCHEMA_VERSION: u64 = 16;
const LONG_MATERIAL_TEXT_SCHEMA_NAME: &str = "long_material_text_content";
const QUOTE_CLICK_STATS_SCHEMA_VERSION: u64 = 17;
const QUOTE_CLICK_STATS_SCHEMA_NAME: &str = "quote_click_stats";
const ACTIVE_GROUP_NAME_SCHEMA_VERSION: u64 = 18;
const ACTIVE_GROUP_NAME_SCHEMA_NAME: &str = "active_group_name_indexes";
const MATERIAL_LIBRARY_MANAGEMENT_SCHEMA_VERSION: u64 = 19;
const MATERIAL_LIBRARY_MANAGEMENT_SCHEMA_NAME: &str = "material_library_management";

// 中文注释：是什么：ensure_schema_migrations_table 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 ensure_schema_migrations_table 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn ensure_schema_migrations_table(conn: &mut PooledConn) -> AppResult<()> {
    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INT UNSIGNED NOT NULL,
            name VARCHAR(120) NOT NULL,
            applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (version)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建数据库迁移记录表：{err}"))
}

// 中文注释：是什么：schema_migration_exists 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 schema_migration_exists 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn schema_migration_exists(conn: &mut PooledConn, version: u64) -> AppResult<bool> {
    conn.exec_first::<u64, _, _>(
        "SELECT version FROM schema_migrations WHERE version = :version",
        params! { "version" => version },
    )
    .map(|row| row.is_some())
    .map_err(|err| format!("无法读取数据库迁移记录：{err}"))
}

// 中文注释：是什么：record_schema_migration 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 record_schema_migration 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn record_schema_migration(conn: &mut PooledConn, version: u64, name: &str) -> AppResult<()> {
    conn.exec_drop(
        "INSERT INTO schema_migrations (version, name) VALUES (:version, :name) ON DUPLICATE KEY UPDATE name = VALUES(name)",
        params! { "version" => version, "name" => name },
    )
    .map_err(|err| format!("无法写入数据库迁移记录：{err}"))
}

// 中文注释：是什么：add_backup_metadata_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_backup_metadata_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_backup_metadata_schema(conn: &mut PooledConn) -> AppResult<()> {
    add_column_if_missing(conn, "material_items", "tags_json LONGTEXT NULL")?;
    add_column_if_missing(conn, "generation_history", "rule_snapshot LONGTEXT NULL")?;
    add_column_if_missing(
        conn,
        "generation_history",
        "favorite TINYINT(1) NOT NULL DEFAULT 0",
    )?;
    add_column_if_missing(conn, "quote_items", "tags_json LONGTEXT NULL")?;
    Ok(())
}

// 中文注释：是什么：add_formal_tag_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_formal_tag_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_formal_tag_schema(conn: &mut PooledConn) -> AppResult<()> {
    rebuild_tag_index(conn)
}

// 中文注释：是什么：add_display_config_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_display_config_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_display_config_schema(conn: &mut PooledConn) -> AppResult<()> {
    add_column_if_missing(
        conn,
        "material_groups",
        "display_config_json LONGTEXT NULL",
    )
}

// 中文注释：是什么：add_complex_request_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_complex_request_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_complex_request_schema(conn: &mut PooledConn) -> AppResult<()> {
    add_column_if_missing(conn, "material_items", "client_request_id VARCHAR(80) NULL")?;
    add_column_if_missing(conn, "material_items", "client_request_hash CHAR(64) NULL")?;
    add_column_if_missing(
        conn,
        "material_items",
        "client_request_index INT UNSIGNED NULL",
    )?;
    match conn.query_drop(
        "ALTER TABLE material_items ADD UNIQUE KEY uniq_material_items_client_request (client_request_id, client_request_index)",
    ) {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1061 => {}
        Err(err) => return Err(format!("无法更新素材请求索引：{err}")),
    }
    Ok(())
}

// 中文注释：是什么：add_display_observation_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_display_observation_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_display_observation_schema(conn: &mut PooledConn) -> AppResult<()> {
    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS display_observations (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            event_type VARCHAR(40) NOT NULL,
            item_key VARCHAR(160) NULL,
            kind VARCHAR(40) NULL,
            preferred_mode VARCHAR(40) NULL,
            layout_hint VARCHAR(40) NULL,
            quality_score INT NULL,
            risk_flags_json LONGTEXT NULL,
            rules_json LONGTEXT NULL,
            diagnostics_json LONGTEXT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_display_observations_event_type (event_type),
            KEY idx_display_observations_created_at (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建展示观测表：{err}"))
}

// 中文注释：是什么：add_import_task_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_import_task_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_import_task_schema(conn: &mut PooledConn) -> AppResult<()> {
    create_schema(conn)
}

// 中文注释：是什么：add_import_staging_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_import_staging_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_import_staging_schema(conn: &mut PooledConn) -> AppResult<()> {
    add_column_if_missing(conn, "material_items", "source_meta_json LONGTEXT NULL")?;
    add_column_if_missing(conn, "material_items", "import_session_id BIGINT UNSIGNED NULL")?;
    match conn.query_drop(
        "ALTER TABLE material_items ADD KEY idx_material_items_import_session (import_session_id)",
    ) {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1061 => {}
        Err(err) => return Err(format!("无法更新导入来源索引：{err}")),
    }
    create_schema(conn)
}

// 中文注释：是什么：add_material_source_meta_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_material_source_meta_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_material_source_meta_schema(conn: &mut PooledConn) -> AppResult<()> {
    add_column_if_missing(conn, "material_items", "source_meta_json LONGTEXT NULL")?;
    add_column_if_missing(conn, "material_assets", "source_meta_json LONGTEXT NULL")
}

// 中文注释：是什么：add_long_material_text_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_long_material_text_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_long_material_text_schema(conn: &mut PooledConn) -> AppResult<()> {
    conn.query_drop("ALTER TABLE material_items MODIFY COLUMN value LONGTEXT NOT NULL")
        .map_err(|err| format!("无法升级素材正文字段：{err}"))?;
    add_column_if_missing(conn, "import_items", "text_content LONGTEXT NULL")?;
    conn.query_drop(
        "UPDATE import_items SET text_content = text_preview WHERE text_content IS NULL AND text_preview IS NOT NULL",
    )
    .map_err(|err| format!("无法回填导入完整正文：{err}"))
}

// 中文注释：是什么：add_quote_click_stats_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_quote_click_stats_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_quote_click_stats_schema(conn: &mut PooledConn) -> AppResult<()> {
    add_column_if_missing(
        conn,
        "quote_items",
        "click_count BIGINT UNSIGNED NOT NULL DEFAULT 0",
    )?;
    add_column_if_missing(conn, "quote_items", "last_clicked_at TIMESTAMP NULL")
}

// 中文注释：是什么：add_material_library_management_schema 的函数实现；为什么：素材库归档和素材元信息需要兼容既有桌面数据库；用处：补齐归档、备注、收藏和置顶字段；目的：保持 Browser/Tauri schema 一致。
fn add_material_library_management_schema(conn: &mut PooledConn) -> AppResult<()> {
    add_column_if_missing(conn, "material_groups", "archived TINYINT(1) NOT NULL DEFAULT 0")?;
    add_column_if_missing(conn, "material_groups", "archived_at TIMESTAMP NULL")?;
    add_column_if_missing(conn, "material_items", "note TEXT NULL")?;
    add_column_if_missing(conn, "material_items", "favorite TINYINT(1) NOT NULL DEFAULT 0")?;
    add_column_if_missing(conn, "material_items", "pinned TINYINT(1) NOT NULL DEFAULT 0")?;
    add_index_if_missing(conn, "material_groups", "KEY idx_material_groups_archived (archived, id)")?;
    add_index_if_missing(conn, "material_items", "KEY idx_material_items_favorite (favorite, updated_at, id)")?;
    add_index_if_missing(conn, "material_items", "KEY idx_material_items_pinned (pinned, updated_at, id)")
}

// 中文注释：是什么：add_import_queue_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_import_queue_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_import_queue_schema(conn: &mut PooledConn) -> AppResult<()> {
    add_column_if_missing(conn, "import_sessions", "priority INT UNSIGNED NOT NULL DEFAULT 0")?;
    add_column_if_missing(conn, "import_sessions", "locked_by VARCHAR(80) NULL")?;
    add_column_if_missing(conn, "import_sessions", "locked_at TIMESTAMP NULL")?;
    add_column_if_missing(conn, "import_sessions", "heartbeat_at TIMESTAMP NULL")?;
    add_column_if_missing(conn, "import_sessions", "pause_requested TINYINT(1) NOT NULL DEFAULT 0")?;
    add_column_if_missing(conn, "import_sessions", "cancel_requested TINYINT(1) NOT NULL DEFAULT 0")?;
    add_column_if_missing(conn, "import_sessions", "next_retry_at TIMESTAMP NULL")?;
    add_column_if_missing(conn, "import_sessions", "retry_count INT UNSIGNED NOT NULL DEFAULT 0")?;
    match conn.query_drop(
        "ALTER TABLE import_sessions ADD KEY idx_import_sessions_queue (status, priority, updated_at)",
    ) {
        Ok(()) => {}
        Err(mysql::Error::MySqlError(err)) if err.code == 1061 => {}
        Err(err) => return Err(format!("无法更新导入队列索引：{err}")),
    }
    Ok(())
}

// 中文注释：是什么：add_data_governance_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_data_governance_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_data_governance_schema(conn: &mut PooledConn) -> AppResult<()> {
    for table in [
        "material_groups",
        "material_items",
        "quote_groups",
        "quote_items",
        "generation_history",
    ] {
        add_column_if_missing(conn, table, "deleted_at TIMESTAMP NULL")?;
        add_column_if_missing(conn, table, "deleted_by VARCHAR(120) NULL")?;
        add_index_if_missing(conn, table, &format!("KEY idx_{table}_deleted_at (deleted_at)"))?;
    }

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS operation_journal (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            operation_key VARCHAR(80) NOT NULL,
            action VARCHAR(60) NOT NULL,
            target_type VARCHAR(40) NOT NULL,
            actor_label VARCHAR(120) NULL,
            reversible TINYINT(1) NOT NULL DEFAULT 1,
            status VARCHAR(20) NOT NULL DEFAULT 'active',
            summary VARCHAR(240) NULL,
            payload_json LONGTEXT NULL,
            before_json LONGTEXT NULL,
            after_json LONGTEXT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            undone_at TIMESTAMP NULL,
            PRIMARY KEY (id),
            UNIQUE KEY uniq_operation_key (operation_key),
            KEY idx_operation_status (status, created_at),
            KEY idx_operation_action (action, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建操作日志表：{err}"))?;

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS data_versions (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            target_type VARCHAR(40) NOT NULL,
            target_id BIGINT UNSIGNED NOT NULL,
            action VARCHAR(60) NOT NULL,
            operation_key VARCHAR(80) NULL,
            actor_label VARCHAR(120) NULL,
            before_json LONGTEXT NULL,
            after_json LONGTEXT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_data_versions_target (target_type, target_id, created_at),
            KEY idx_data_versions_operation (operation_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建数据版本表：{err}"))?;

    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS media_consistency_reports (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            status VARCHAR(20) NOT NULL,
            referenced_file_count INT UNSIGNED NOT NULL DEFAULT 0,
            checked_file_count INT UNSIGNED NOT NULL DEFAULT 0,
            missing_count INT UNSIGNED NOT NULL DEFAULT 0,
            orphan_count INT UNSIGNED NOT NULL DEFAULT 0,
            report_json LONGTEXT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_media_reports_created_at (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建媒体一致性报告表：{err}"))
}

// 中文注释：是什么：add_active_group_name_indexes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_active_group_name_indexes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_active_group_name_indexes(conn: &mut PooledConn) -> AppResult<()> {
    for (table, old_index, active_index) in [
        (
            "material_groups",
            "uniq_material_group_name",
            "uniq_material_group_active_name",
        ),
        (
            "quote_groups",
            "uniq_quote_group_name",
            "uniq_quote_group_active_name",
        ),
    ] {
        add_column_if_missing(
            conn,
            table,
            "active_name VARCHAR(120) GENERATED ALWAYS AS (CASE WHEN deleted_at IS NULL THEN name ELSE NULL END) STORED",
        )?;
        drop_index_if_exists(conn, table, old_index)?;
        add_index_if_missing(conn, table, &format!("UNIQUE KEY {active_index} (active_name)"))?;
    }
    Ok(())
}

// 中文注释：是什么：add_scale_performance_indexes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_scale_performance_indexes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_scale_performance_indexes(conn: &mut PooledConn) -> AppResult<()> {
    add_index_if_missing(
        conn,
        "material_items",
        "KEY idx_material_items_group_updated (group_id, updated_at, id)",
    )?;
    add_index_if_missing(
        conn,
        "material_items",
        "KEY idx_material_items_group_created (group_id, created_at, id)",
    )?;
    add_index_if_missing(
        conn,
        "material_items",
        "KEY idx_material_items_group_weight (group_id, weight, id)",
    )?;
    add_index_if_missing(
        conn,
        "material_items",
        "KEY idx_material_items_group_type_enabled (group_id, item_type, enabled, id)",
    )?;
    add_index_if_missing(
        conn,
        "generation_history",
        "KEY idx_generation_history_group_created (group_id, created_at, id)",
    )?;
    add_index_if_missing(
        conn,
        "generation_history",
        "KEY idx_generation_history_favorite_created (favorite, created_at, id)",
    )?;
    add_index_if_missing(
        conn,
        "generation_history",
        "KEY idx_generation_history_count_created (count_requested, created_at, id)",
    )?;
    add_index_if_missing(
        conn,
        "item_tags",
        "KEY idx_item_tags_type_tag_item (target_type, tag_id, item_id)",
    )
}

// 中文注释：是什么：create_random_stats_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_random_stats_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn create_random_stats_schema(conn: &mut PooledConn) -> AppResult<()> {
    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS random_item_stats (
            item_id BIGINT UNSIGNED NOT NULL,
            group_id BIGINT UNSIGNED NULL,
            unique_key VARCHAR(191) NULL,
            hit_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
            miss_rounds INT UNSIGNED NOT NULL DEFAULT 0,
            last_hit_history_id BIGINT UNSIGNED NULL,
            last_hit_at TIMESTAMP NULL,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (item_id),
            KEY idx_random_item_stats_group (group_id),
            KEY idx_random_item_stats_unique_key (unique_key),
            KEY idx_random_item_stats_last_hit (last_hit_history_id),
            CONSTRAINT fk_random_item_stats_item
                FOREIGN KEY (item_id)
                REFERENCES material_items(id)
                ON DELETE CASCADE,
            CONSTRAINT fk_random_item_stats_history
                FOREIGN KEY (last_hit_history_id)
                REFERENCES generation_history(id)
                ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建随机统计表：{err}"))
}

// 中文注释：是什么：add_thumbnail_cache_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_thumbnail_cache_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn add_thumbnail_cache_schema(conn: &mut PooledConn) -> AppResult<()> {
    add_column_if_missing(conn, "material_assets", "thumbnail_path VARCHAR(512) NULL")?;
    add_column_if_missing(conn, "material_assets", "source_meta_json LONGTEXT NULL")?;
    add_column_if_missing(
        conn,
        "material_assets",
        "thumbnail_mime_type VARCHAR(120) NULL",
    )?;
    add_column_if_missing(
        conn,
        "material_assets",
        "thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0",
    )?;
    add_index_if_missing(
        conn,
        "material_assets",
        "KEY idx_material_assets_thumbnail_path (thumbnail_path(191))",
    )?;
    add_column_if_missing(
        conn,
        "generation_history_assets",
        "thumbnail_path VARCHAR(512) NULL",
    )?;
    add_column_if_missing(
        conn,
        "generation_history_assets",
        "thumbnail_mime_type VARCHAR(120) NULL",
    )?;
    add_column_if_missing(
        conn,
        "generation_history_assets",
        "thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0",
    )?;
    add_index_if_missing(
        conn,
        "generation_history_assets",
        "KEY idx_generation_history_assets_thumbnail_path (thumbnail_path(191))",
    )?;
    add_column_if_missing(
        conn,
        "import_item_assets",
        "thumbnail_staging_file_path VARCHAR(512) NULL",
    )?;
    add_column_if_missing(
        conn,
        "import_item_assets",
        "thumbnail_mime_type VARCHAR(120) NULL",
    )?;
    add_column_if_missing(
        conn,
        "import_item_assets",
        "thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0",
    )
}

// 中文注释：是什么：create_background_asset_schema 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_background_asset_schema 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn create_background_asset_schema(conn: &mut PooledConn) -> AppResult<()> {
    conn.query_drop(
        r#"
        CREATE TABLE IF NOT EXISTS background_assets (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            title VARCHAR(200) NULL,
            file_name VARCHAR(255) NOT NULL,
            file_path VARCHAR(512) NOT NULL,
            mime_type VARCHAR(120) NOT NULL,
            file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
            content_hash CHAR(64) NULL,
            thumbnail_path VARCHAR(512) NULL,
            thumbnail_mime_type VARCHAR(120) NULL,
            thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
            palette_json LONGTEXT NULL,
            tags_json LONGTEXT NULL,
            weight DOUBLE NOT NULL DEFAULT 1,
            enabled TINYINT(1) NOT NULL DEFAULT 1,
            motion_preset VARCHAR(20) NOT NULL DEFAULT 'soft',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY idx_background_assets_enabled (enabled, weight, updated_at),
            KEY idx_background_assets_content_hash (content_hash),
            KEY idx_background_assets_thumbnail_path (thumbnail_path(191))
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        "#,
    )
    .map_err(|err| format!("无法创建背景图库表：{err}"))?;
    add_column_if_missing(conn, "background_assets", "thumbnail_path VARCHAR(512) NULL")?;
    add_column_if_missing(
        conn,
        "background_assets",
        "thumbnail_mime_type VARCHAR(120) NULL",
    )?;
    add_column_if_missing(
        conn,
        "background_assets",
        "thumbnail_size BIGINT UNSIGNED NOT NULL DEFAULT 0",
    )?;
    add_column_if_missing(conn, "background_assets", "palette_json LONGTEXT NULL")?;
    add_column_if_missing(conn, "background_assets", "tags_json LONGTEXT NULL")?;
    add_column_if_missing(conn, "background_assets", "weight DOUBLE NOT NULL DEFAULT 1")?;
    add_column_if_missing(
        conn,
        "background_assets",
        "enabled TINYINT(1) NOT NULL DEFAULT 1",
    )?;
    add_column_if_missing(
        conn,
        "background_assets",
        "motion_preset VARCHAR(20) NOT NULL DEFAULT 'soft'",
    )?;
    add_index_if_missing(
        conn,
        "background_assets",
        "KEY idx_background_assets_enabled (enabled, weight, updated_at)",
    )?;
    add_index_if_missing(
        conn,
        "background_assets",
        "KEY idx_background_assets_content_hash (content_hash)",
    )?;
    add_index_if_missing(
        conn,
        "background_assets",
        "KEY idx_background_assets_thumbnail_path (thumbnail_path(191))",
    )
}

// 中文注释：是什么：run_schema_migrations 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 run_schema_migrations 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn run_schema_migrations(conn: &mut PooledConn) -> AppResult<()> {
    ensure_schema_migrations_table(conn)?;
    if !schema_migration_exists(conn, BASELINE_SCHEMA_VERSION)? {
        create_schema(conn)?;
        record_schema_migration(conn, BASELINE_SCHEMA_VERSION, BASELINE_SCHEMA_NAME)?;
    }
    if !schema_migration_exists(conn, BACKUP_METADATA_SCHEMA_VERSION)? {
        add_backup_metadata_schema(conn)?;
        record_schema_migration(
            conn,
            BACKUP_METADATA_SCHEMA_VERSION,
            BACKUP_METADATA_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, FORMAL_TAG_SCHEMA_VERSION)? {
        add_formal_tag_schema(conn)?;
        record_schema_migration(conn, FORMAL_TAG_SCHEMA_VERSION, FORMAL_TAG_SCHEMA_NAME)?;
    }
    if !schema_migration_exists(conn, DISPLAY_CONFIG_SCHEMA_VERSION)? {
        add_display_config_schema(conn)?;
        record_schema_migration(
            conn,
            DISPLAY_CONFIG_SCHEMA_VERSION,
            DISPLAY_CONFIG_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, COMPLEX_REQUEST_SCHEMA_VERSION)? {
        add_complex_request_schema(conn)?;
        record_schema_migration(
            conn,
            COMPLEX_REQUEST_SCHEMA_VERSION,
            COMPLEX_REQUEST_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, DISPLAY_OBSERVATION_SCHEMA_VERSION)? {
        add_display_observation_schema(conn)?;
        record_schema_migration(
            conn,
            DISPLAY_OBSERVATION_SCHEMA_VERSION,
            DISPLAY_OBSERVATION_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, IMPORT_TASK_SCHEMA_VERSION)? {
        add_import_task_schema(conn)?;
        record_schema_migration(conn, IMPORT_TASK_SCHEMA_VERSION, IMPORT_TASK_SCHEMA_NAME)?;
    }
    if !schema_migration_exists(conn, IMPORT_STAGING_SCHEMA_VERSION)? {
        add_import_staging_schema(conn)?;
        record_schema_migration(
            conn,
            IMPORT_STAGING_SCHEMA_VERSION,
            IMPORT_STAGING_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, IMPORT_QUEUE_SCHEMA_VERSION)? {
        add_import_queue_schema(conn)?;
        record_schema_migration(
            conn,
            IMPORT_QUEUE_SCHEMA_VERSION,
            IMPORT_QUEUE_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, DATA_GOVERNANCE_SCHEMA_VERSION)? {
        add_data_governance_schema(conn)?;
        record_schema_migration(
            conn,
            DATA_GOVERNANCE_SCHEMA_VERSION,
            DATA_GOVERNANCE_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, SCALE_PERFORMANCE_SCHEMA_VERSION)? {
        add_scale_performance_indexes(conn)?;
        record_schema_migration(
            conn,
            SCALE_PERFORMANCE_SCHEMA_VERSION,
            SCALE_PERFORMANCE_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, RANDOM_ITEM_STATS_SCHEMA_VERSION)? {
        create_random_stats_schema(conn)?;
        record_schema_migration(
            conn,
            RANDOM_ITEM_STATS_SCHEMA_VERSION,
            RANDOM_ITEM_STATS_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, THUMBNAIL_CACHE_SCHEMA_VERSION)? {
        add_thumbnail_cache_schema(conn)?;
        record_schema_migration(
            conn,
            THUMBNAIL_CACHE_SCHEMA_VERSION,
            THUMBNAIL_CACHE_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, BACKGROUND_ASSET_SCHEMA_VERSION)? {
        create_background_asset_schema(conn)?;
        record_schema_migration(
            conn,
            BACKGROUND_ASSET_SCHEMA_VERSION,
            BACKGROUND_ASSET_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, MATERIAL_SOURCE_META_SCHEMA_VERSION)? {
        add_material_source_meta_schema(conn)?;
        record_schema_migration(
            conn,
            MATERIAL_SOURCE_META_SCHEMA_VERSION,
            MATERIAL_SOURCE_META_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, LONG_MATERIAL_TEXT_SCHEMA_VERSION)? {
        add_long_material_text_schema(conn)?;
        record_schema_migration(
            conn,
            LONG_MATERIAL_TEXT_SCHEMA_VERSION,
            LONG_MATERIAL_TEXT_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, QUOTE_CLICK_STATS_SCHEMA_VERSION)? {
        add_quote_click_stats_schema(conn)?;
        record_schema_migration(
            conn,
            QUOTE_CLICK_STATS_SCHEMA_VERSION,
            QUOTE_CLICK_STATS_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, ACTIVE_GROUP_NAME_SCHEMA_VERSION)? {
        add_active_group_name_indexes(conn)?;
        record_schema_migration(
            conn,
            ACTIVE_GROUP_NAME_SCHEMA_VERSION,
            ACTIVE_GROUP_NAME_SCHEMA_NAME,
        )?;
    }
    if !schema_migration_exists(conn, MATERIAL_LIBRARY_MANAGEMENT_SCHEMA_VERSION)? {
        add_material_library_management_schema(conn)?;
        record_schema_migration(
            conn,
            MATERIAL_LIBRARY_MANAGEMENT_SCHEMA_VERSION,
            MATERIAL_LIBRARY_MANAGEMENT_SCHEMA_NAME,
        )?;
    }
    Ok(())
}

// 中文注释：是什么：ensure_database 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 ensure_database 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    run_schema_migrations(&mut conn)?;
    let settings = load_settings(&mut conn).unwrap_or_default();
    save_settings_to_db(&mut conn, &settings)?;
    Ok(())
}

// 中文注释：是什么：test_mysql_connection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 test_mysql_connection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：normalize_notify_time 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_notify_time 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：normalize_result_display_mode 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_result_display_mode 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_result_display_mode(value: &str) -> String {
    match value.trim() {
        "auto" | "card" | "list" | "table" | "raw" => value.trim().to_string(),
        _ => "auto".to_string(),
    }
}

// 中文注释：是什么：normalize_result_density 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_result_density 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_result_density(value: &str) -> String {
    match value.trim() {
        "comfortable" | "standard" | "compact" | "presentation" => value.trim().to_string(),
        _ => "standard".to_string(),
    }
}

// 中文注释：是什么：normalize_daily_review_limit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_daily_review_limit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_daily_review_limit(value: u64) -> u64 {
    value.clamp(10, 500)
}

// 中文注释：是什么：normalize_desired_retention 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_desired_retention 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_desired_retention(value: f64) -> f64 {
    (finite_memory_number(value, 0.9).clamp(0.8, 0.95) * 100.0).round() / 100.0
}

// 中文注释：是什么：normalize_memory_rating 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_memory_rating 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_memory_rating(rating: &str) -> AppResult<&str> {
    match rating.trim() {
        "again" | "hard" | "good" | "easy" => Ok(rating.trim()),
        _ => Err("记忆反馈不正确".to_string()),
    }
}

struct AdaptiveMemoryOutcome {
    difficulty: f64,
    stability_days: f64,
    interval_minutes: u64,
    interval_label: String,
    state: &'static str,
    review_count: u64,
    lapse_count: u64,
}

// 中文注释：是什么：memory_retrievability 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memory_retrievability 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn memory_retrievability(elapsed_days: f64, stability_days: f64) -> f64 {
    let elapsed = normalize_memory_elapsed_days(elapsed_days);
    let stability = normalize_memory_stability_days(stability_days);
    (1.0 + MEMORY_FORGETTING_FACTOR * (elapsed / stability)).powf(-0.5)
}

// 中文注释：是什么：finite_memory_number 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 finite_memory_number 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn finite_memory_number(value: f64, fallback: f64) -> f64 {
    if value.is_finite() {
        value
    } else {
        fallback
    }
}

// 中文注释：是什么：normalize_memory_difficulty 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_memory_difficulty 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_memory_difficulty(value: f64) -> f64 {
    finite_memory_number(value, 5.0).clamp(1.0, 10.0)
}

// 中文注释：是什么：normalize_memory_stability_days 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_memory_stability_days 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_memory_stability_days(value: f64) -> f64 {
    finite_memory_number(value, 1.0).clamp(0.05, MAX_MEMORY_STABILITY_DAYS)
}

// 中文注释：是什么：normalize_memory_elapsed_days 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_memory_elapsed_days 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_memory_elapsed_days(value: f64) -> f64 {
    finite_memory_number(value, 0.0).max(0.0)
}

// 中文注释：是什么：normalize_memory_counter 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_memory_counter 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_memory_counter(value: u64) -> u64 {
    value.min(MAX_MEMORY_COUNTER)
}

// 中文注释：是什么：increment_memory_counter 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 increment_memory_counter 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn increment_memory_counter(value: u64) -> u64 {
    normalize_memory_counter(value).saturating_add(1).min(MAX_MYSQL_UNSIGNED_INT)
}

// 中文注释：是什么：normalize_memory_interval_minutes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_memory_interval_minutes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_memory_interval_minutes(minutes: u64) -> u64 {
    minutes.clamp(1, MAX_MEMORY_INTERVAL_MINUTES)
}

// 中文注释：是什么：memory_interval_minutes_from_days 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memory_interval_minutes_from_days 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn memory_interval_minutes_from_days(target_days: f64, modifier: f64, minimum: u64) -> u64 {
    let minutes = target_days * modifier * 24.0 * 60.0;
    let rounded = if minutes.is_finite() && minutes > 0.0 {
        minutes.round() as u64
    } else {
        MAX_MEMORY_INTERVAL_MINUTES
    };
    normalize_memory_interval_minutes(rounded).max(minimum)
}

// 中文注释：是什么：memory_interval_label 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memory_interval_label 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn memory_interval_label(minutes: u64) -> String {
    if minutes < 60 {
        format!("{minutes} 分钟")
    } else if minutes < 24 * 60 {
        format!("{} 小时", (minutes as f64 / 60.0).round() as u64)
    } else {
        format!("{} 天", (minutes as f64 / (24.0 * 60.0)).round() as u64)
    }
}

// 中文注释：是什么：memory_rating_label 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memory_rating_label 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn memory_rating_label(rating: &str) -> &str {
    match rating {
        "again" => "忘记",
        "hard" => "困难",
        "good" => "记得",
        "easy" => "熟练",
        _ => rating,
    }
}

// 中文注释：是什么：adaptive_memory_outcome 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 adaptive_memory_outcome 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn adaptive_memory_outcome(
    difficulty: f64,
    stability_days: f64,
    desired_retention: f64,
    review_count: u64,
    lapse_count: u64,
    elapsed_days: f64,
    rating: &str,
) -> AdaptiveMemoryOutcome {
    let previous_difficulty = normalize_memory_difficulty(difficulty);
    let previous_stability = normalize_memory_stability_days(stability_days);
    let review_count = normalize_memory_counter(review_count);
    let lapse_count = normalize_memory_counter(lapse_count);
    let retrievability = memory_retrievability(elapsed_days, previous_stability);
    let desired_retention = normalize_desired_retention(desired_retention);

    let (next_difficulty, next_stability, interval_minutes) = if review_count == 0 {
        match rating {
            "again" => (6.0, 0.15, 10),
            "hard" => (5.5, 0.5, 30),
            "easy" => (4.0, 3.0, 3 * 24 * 60),
            _ => (5.0, 1.0, 24 * 60),
        }
    } else if rating == "again" {
        (
            (previous_difficulty + 0.8).min(10.0),
            (previous_stability * 0.45).clamp(0.15, MAX_MEMORY_STABILITY_DAYS),
            10,
        )
    } else {
        let difficulty_change = match rating {
            "hard" => 0.3,
            "easy" => -0.45,
            _ => -0.15,
        };
        let next_difficulty = (previous_difficulty + difficulty_change).clamp(1.0, 10.0);
        let recall_gap = (1.0 - retrievability).max(0.0);
        let ease = ((11.0 - next_difficulty) / 10.0).max(0.1);
        let growth = match rating {
            "hard" => 1.15 + 0.25 * recall_gap,
            "easy" => 2.6 + 2.0 * recall_gap * ease,
            _ => 1.7 + 1.5 * recall_gap * ease,
        };
        let next_stability = (previous_stability * growth)
            .max(previous_stability)
            .min(MAX_MEMORY_STABILITY_DAYS);
        let target_days =
            (next_stability / MEMORY_FORGETTING_FACTOR) * (desired_retention.powf(-2.0) - 1.0);
        let modifier = match rating {
            "hard" => 0.7,
            "easy" => 1.2,
            _ => 1.0,
        };
        let minimum = if rating == "hard" { 30 } else { 24 * 60 };
        (
            next_difficulty,
            next_stability,
            memory_interval_minutes_from_days(target_days, modifier, minimum),
        )
    };

    let difficulty = (next_difficulty * 1000.0).round() / 1000.0;
    let stability_days = (next_stability * 1000.0).round() / 1000.0;
    let interval_minutes = normalize_memory_interval_minutes(interval_minutes);
    AdaptiveMemoryOutcome {
        difficulty,
        stability_days,
        interval_minutes,
        interval_label: memory_interval_label(interval_minutes),
        state: if rating == "again" {
            "relearning"
        } else {
            "review"
        },
        review_count: increment_memory_counter(review_count),
        lapse_count: if rating == "again" {
            increment_memory_counter(lapse_count)
        } else {
            lapse_count
        },
    }
}

// 中文注释：是什么：normalize_memory_status 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_memory_status 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_memory_status(status: &str) -> AppResult<&str> {
    match status {
        "pending" | "reviewed" | "skipped" | "postponed" => Ok(status),
        _ => Err("复习状态不正确".to_string()),
    }
}

// 中文注释：是什么：load_settings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_settings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    settings.result_display_mode = values
        .remove("result_display_mode")
        .map(|value| normalize_result_display_mode(&value))
        .unwrap_or(settings.result_display_mode);
    settings.result_density = values
        .remove("result_density")
        .map(|value| normalize_result_density(&value))
        .unwrap_or(settings.result_density);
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
    settings.memory_desired_retention = values
        .remove("memory_desired_retention")
        .and_then(|value| value.parse::<f64>().ok())
        .map(normalize_desired_retention)
        .unwrap_or(settings.memory_desired_retention);

    if settings.default_group_id.is_none() {
        settings.default_group_id = conn
            .query_first::<u64, _>("SELECT id FROM material_groups ORDER BY id LIMIT 1")
            .map_err(|err| format!("无法读取默认素材库：{err}"))?;
    }

    Ok(settings)
}

// 中文注释：是什么：save_settings_to_db 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_settings_to_db 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
        (
            "result_display_mode",
            normalize_result_display_mode(&settings.result_display_mode),
        ),
        (
            "result_density",
            normalize_result_density(&settings.result_density),
        ),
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
        (
            "memory_desired_retention",
            normalize_desired_retention(settings.memory_desired_retention).to_string(),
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

// 中文注释：是什么：load_groups 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_groups 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_groups(conn: &mut PooledConn) -> AppResult<Vec<MaterialGroup>> {
    conn.query_map(
        r#"
        SELECT
            g.id,
            g.name,
            g.display_config_json,
            g.archived,
            DATE_FORMAT(g.archived_at, '%Y-%m-%d %H:%i:%s') AS archived_at,
            DATE_FORMAT(g.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at,
            COUNT(i.id) AS item_count,
            SUM(CASE WHEN i.enabled = 1 THEN 1 ELSE 0 END) AS enabled_count
        FROM material_groups g
        LEFT JOIN material_items i ON i.group_id = g.id AND i.deleted_at IS NULL
        WHERE g.deleted_at IS NULL AND g.archived = 0
        GROUP BY g.id, g.name, g.display_config_json, g.archived, g.archived_at, g.created_at, g.updated_at
        ORDER BY g.id ASC
        "#,
        |(id, name, display_config_json, archived, archived_at, created_at, updated_at, item_count, enabled_count): (
            u64,
            String,
            Option<String>,
            u8,
            Option<String>,
            String,
            String,
            u64,
            u64,
        )| MaterialGroup {
            id,
            name,
            display_config: parse_group_display_config(display_config_json),
            archived: archived != 0,
            archived_at,
            created_at,
            updated_at,
            item_count,
            enabled_count,
        },
    )
    .map_err(|err| format!("无法读取素材库：{err}"))
}

// 中文注释：是什么：group_exists 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 group_exists 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn group_exists(conn: &mut PooledConn, group_id: u64) -> AppResult<bool> {
    let count = conn
        .exec_first::<u64, _, _>(
            "SELECT COUNT(*) FROM material_groups WHERE id = :id AND deleted_at IS NULL AND archived = 0",
            params! { "id" => group_id },
        )
        .map_err(|err| format!("无法读取素材库：{err}"))?
        .unwrap_or(0);
    Ok(count > 0)
}

// 中文注释：是什么：row_opt_string 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 row_opt_string 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn row_opt_string(row: &Row, key: &str) -> Option<String> {
    row.get::<Option<String>, _>(key).flatten()
}

// 中文注释：是什么：row_string 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 row_string 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn row_string(row: &Row, key: &str) -> String {
    row.get::<String, _>(key).unwrap_or_default()
}

// 中文注释：是什么：import_session_from_row 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 import_session_from_row 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn import_session_from_row(row: Row) -> ImportSession {
    ImportSession {
        id: row.get("id").unwrap_or_default(),
        session_key: row_string(&row, "session_key"),
        target_group_id: row.get::<Option<u64>, _>("target_group_id").flatten(),
        target_group_name: row_opt_string(&row, "target_group_name"),
        status: row_string(&row, "status"),
        source_type: row_string(&row, "source_type"),
        source_file_name: row_opt_string(&row, "source_file_name").unwrap_or_default(),
        source_file_size: row.get("source_file_size").unwrap_or_default(),
        source_file_hash: row_opt_string(&row, "source_file_hash").unwrap_or_default(),
        config: parse_json_object_value(row_opt_string(&row, "config_json")),
        target_policy: parse_json_object_value(row_opt_string(&row, "target_policy_json")),
        priority: row.get("priority").unwrap_or_default(),
        locked_by: row_opt_string(&row, "locked_by"),
        locked_at: row_opt_string(&row, "locked_at"),
        heartbeat_at: row_opt_string(&row, "heartbeat_at"),
        next_retry_at: row_opt_string(&row, "next_retry_at"),
        retry_count: row.get("retry_count").unwrap_or_default(),
        total_count: row.get("total_count").unwrap_or_default(),
        prepared_count: row.get("prepared_count").unwrap_or_default(),
        uploaded_count: row.get("uploaded_count").unwrap_or_default(),
        saved_count: row.get("saved_count").unwrap_or_default(),
        skipped_count: row.get("skipped_count").unwrap_or_default(),
        failed_count: row.get("failed_count").unwrap_or_default(),
        estimated_bytes: row.get("estimated_bytes").unwrap_or_default(),
        checkpoint: parse_json_object_value(row_opt_string(&row, "checkpoint_json")),
        error_message: row_opt_string(&row, "error_message").unwrap_or_default(),
        started_at: row_opt_string(&row, "started_at"),
        completed_at: row_opt_string(&row, "completed_at"),
        deleted_at: row_opt_string(&row, "deleted_at"),
        created_at: row_string(&row, "created_at"),
        updated_at: row_string(&row, "updated_at"),
    }
}

// 中文注释：是什么：import_item_from_row 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 import_item_from_row 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn import_item_from_row(row: Row) -> ImportItem {
    ImportItem {
        id: row.get("id").unwrap_or_default(),
        session_id: row.get("session_id").unwrap_or_default(),
        client_item_id: row_string(&row, "client_item_id"),
        target_group_id: row.get::<Option<u64>, _>("target_group_id").flatten(),
        status: row_string(&row, "status"),
        item_type: row_string(&row, "item_type"),
        title: row_opt_string(&row, "title").unwrap_or_default(),
        text_preview: row_opt_string(&row, "text_preview")
            .unwrap_or_else(|| import_text_preview(&row_opt_string(&row, "text_content").unwrap_or_default())),
        text_content: row_opt_string(&row, "text_content"),
        tags: parse_json_string_array(row_opt_string(&row, "tags_json")),
        source_meta: parse_json_object_value(row_opt_string(&row, "source_meta_json")),
        content_hash: row_opt_string(&row, "content_hash").unwrap_or_default(),
        perceptual_hash: row_opt_string(&row, "perceptual_hash").unwrap_or_default(),
        image_width: row.get::<Option<u64>, _>("image_width").flatten(),
        image_height: row.get::<Option<u64>, _>("image_height").flatten(),
        original_size: row.get("original_size").unwrap_or_default(),
        compressed_size: row.get("compressed_size").unwrap_or_default(),
        staging_file_path: row_opt_string(&row, "staging_file_path").unwrap_or_default(),
        material_item_id: row.get::<Option<u64>, _>("material_item_id").flatten(),
        error_message: row_opt_string(&row, "error_message").unwrap_or_default(),
        retry_count: row.get("retry_count").unwrap_or_default(),
        sort_order: row.get("sort_order").unwrap_or_default(),
        created_at: row_string(&row, "created_at"),
        updated_at: row_string(&row, "updated_at"),
    }
}

// 中文注释：是什么：load_import_assets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_import_assets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_import_assets(
    conn: &mut PooledConn,
    session_id: u64,
    client_item_ids: &[String],
) -> AppResult<HashMap<String, Vec<StagedImportAsset>>> {
    if client_item_ids.is_empty() {
        return Ok(HashMap::new());
    }
    let placeholders = client_item_ids.iter().map(|_| "?").collect::<Vec<_>>().join(",");
    let mut params = Vec::with_capacity(client_item_ids.len() + 1);
    params.push(Value::from(session_id));
    params.extend(client_item_ids.iter().cloned().map(Value::from));
    let rows: Vec<Row> = conn
        .exec(
            format!(
                r#"
                SELECT client_item_id, file_name, mime_type, content_hash, staging_file_path, asset_index
                FROM import_item_assets
                WHERE session_id = ? AND client_item_id IN ({placeholders})
                ORDER BY client_item_id ASC, asset_index ASC, id ASC
                "#
            ),
            Params::Positional(params),
        )
        .map_err(|err| format!("无法读取暂存图片：{err}"))?;
    let mut assets_by_client_id: HashMap<String, Vec<StagedImportAsset>> = HashMap::new();
    for row in rows {
        let client_item_id = row_string(&row, "client_item_id");
        assets_by_client_id
            .entry(client_item_id)
            .or_default()
            .push(StagedImportAsset {
                file_name: row_string(&row, "file_name"),
                mime_type: row_string(&row, "mime_type"),
                content_hash: row_opt_string(&row, "content_hash").unwrap_or_default(),
                staging_file_path: row_string(&row, "staging_file_path"),
                sort_order: row.get("asset_index").unwrap_or_default(),
            });
    }
    Ok(assets_by_client_id)
}

// 中文注释：是什么：load_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_import_session(conn: &mut PooledConn, session_id: u64) -> AppResult<ImportSession> {
    conn.exec_first::<Row, _, _>(
        r#"
        SELECT
            s.*,
            g.name AS target_group_name,
            DATE_FORMAT(s.started_at, '%Y-%m-%d %H:%i:%s') AS started_at,
            DATE_FORMAT(s.completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at,
            DATE_FORMAT(s.locked_at, '%Y-%m-%d %H:%i:%s') AS locked_at,
            DATE_FORMAT(s.heartbeat_at, '%Y-%m-%d %H:%i:%s') AS heartbeat_at,
            DATE_FORMAT(s.next_retry_at, '%Y-%m-%d %H:%i:%s') AS next_retry_at,
            DATE_FORMAT(s.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at,
            DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
        FROM import_sessions s
        LEFT JOIN material_groups g ON g.id = s.target_group_id
        WHERE s.id = :id
        LIMIT 1
        "#,
        params! { "id" => session_id },
    )
    .map_err(|err| format!("无法读取导入任务：{err}"))?
    .map(import_session_from_row)
    .ok_or_else(|| "导入任务不存在".to_string())
}

// 中文注释：是什么：write_import_audit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 write_import_audit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn write_import_audit(
    conn: &mut PooledConn,
    session_id: u64,
    action: &str,
    from_status: Option<&str>,
    to_status: Option<&str>,
    payload: Option<serde_json::Value>,
    item_id: Option<u64>,
) -> AppResult<()> {
    conn.exec_drop(
        r#"
        INSERT INTO import_audit_logs
            (session_id, item_id, actor_label, action, from_status, to_status, payload_json)
        VALUES
            (:session_id, :item_id, 'system', :action, :from_status, :to_status, :payload_json)
        "#,
        params! {
            "session_id" => session_id,
            "item_id" => item_id,
            "action" => action.chars().take(40).collect::<String>(),
            "from_status" => from_status,
            "to_status" => to_status,
            "payload_json" => json_text(payload),
        },
    )
    .map_err(|err| format!("无法写入导入审计：{err}"))
}

// 中文注释：是什么：item_group_id 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 item_group_id 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn item_group_id(conn: &mut PooledConn, item_id: u64) -> AppResult<u64> {
    conn.exec_first::<u64, _, _>(
        r#"
        SELECT i.group_id
        FROM material_items i
        INNER JOIN material_groups g ON g.id = i.group_id
        WHERE i.id = :id AND i.deleted_at IS NULL AND g.deleted_at IS NULL AND g.archived = 0
        "#,
        params! { "id" => item_id },
    )
    .map_err(|err| format!("无法读取素材：{err}"))?
    .ok_or_else(|| "素材不存在".to_string())
}

// 中文注释：是什么：resolve_active_group_id 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 resolve_active_group_id 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

    conn.query_first::<u64, _>(
        "SELECT id FROM material_groups WHERE deleted_at IS NULL AND archived = 0 ORDER BY id LIMIT 1"
    )
        .map_err(|err| format!("无法读取默认素材库：{err}"))
}

// 中文注释：是什么：load_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_items(conn: &mut PooledConn, group_id: Option<u64>) -> AppResult<Vec<MaterialItem>> {
    let Some(group_id) = group_id else {
        return Ok(Vec::new());
    };

    conn.exec_map::<Row, _, _, _, _>(
        r#"
        SELECT
            id,
            group_id,
            item_type,
            title,
            value,
            tags_json,
            enabled,
            weight,
            content_hash,
            note,
            favorite,
            pinned,
            source_meta_json,
            import_session_id,
            (SELECT COUNT(*) FROM material_assets a WHERE a.item_id = material_items.id) AS asset_count,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
        FROM material_items
        WHERE group_id = :group_id AND deleted_at IS NULL
            AND EXISTS (
                SELECT 1 FROM material_groups g
                WHERE g.id = material_items.group_id AND g.deleted_at IS NULL AND g.archived = 0
            )
        ORDER BY pinned DESC, favorite DESC, id DESC
        "#,
        params! { "group_id" => group_id },
        material_item_from_row,
    )
    .map_err(|err| format!("无法读取素材：{err}"))
}

// 中文注释：是什么：load_items_for_group_ids 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_items_for_group_ids 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_items_for_group_ids(
    conn: &mut PooledConn,
    group_ids: impl IntoIterator<Item = u64>,
) -> AppResult<Vec<MaterialItem>> {
    let ids: Vec<u64> = group_ids
        .into_iter()
        .filter(|id| *id > 0)
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    if ids.is_empty() {
        return Ok(Vec::new());
    }

    let id_list = ids.iter().map(u64::to_string).collect::<Vec<_>>().join(",");
    let sql = format!(
        r#"
        SELECT
            id,
            group_id,
            item_type,
            title,
            value,
            tags_json,
            enabled,
            weight,
            content_hash,
            note,
            favorite,
            pinned,
            source_meta_json,
            import_session_id,
            (SELECT COUNT(*) FROM material_assets a WHERE a.item_id = material_items.id) AS asset_count,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
        FROM material_items
        WHERE group_id IN ({id_list}) AND enabled = 1 AND deleted_at IS NULL
            AND EXISTS (
                SELECT 1 FROM material_groups g
                WHERE g.id = material_items.group_id AND g.deleted_at IS NULL AND g.archived = 0
            )
        ORDER BY group_id ASC, pinned DESC, favorite DESC, id DESC
        "#
    );

    conn.query_map::<Row, _, _, _>(
        sql,
        material_item_from_row,
    )
    .map_err(|err| format!("无法读取混合素材：{err}"))
}

// 中文注释：是什么：load_items_for_groups 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_items_for_groups 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn load_items_for_groups(app: AppHandle, group_ids: Vec<u64>) -> AppResult<Vec<MaterialItem>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    load_items_for_group_ids(&mut conn, group_ids)
}

// 中文注释：是什么：normalize_random_rule_payload 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_random_rule_payload 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_random_rule_payload(rule: RandomRulePayload) -> NormalizedRandomRule {
    let mode = match rule.weight_mode.as_str() {
        "groupRatio" | "equal" => rule.weight_mode,
        _ => "item".to_string(),
    };
    let exclude_scope = match rule.exclude_scope.as_str() {
        "uniqueKey" | "both" => rule.exclude_scope,
        _ => "itemId".to_string(),
    };
    let group_ratios = rule
        .group_ratios
        .into_iter()
        .filter_map(|(id, ratio)| {
            let id = id.parse::<u64>().ok()?;
            (id > 0).then_some((id, normalized_weight(ratio)))
        })
        .collect::<HashMap<_, _>>();

    NormalizedRandomRule {
        count: rule
            .count
            .unwrap_or(1)
            .clamp(1, MAX_GENERATION_COUNT) as usize,
        allow_repeat: rule.allow_repeat,
        seed: optional_label(rule.seed),
        weight_mode: mode,
        group_ratios,
        exclude_previous: rule.exclude_previous,
        exclude_scope,
        fairness: normalize_random_fairness_payload(rule.fairness),
    }
}

// 中文注释：是什么：normalize_random_fairness_payload 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_random_fairness_payload 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_random_fairness_payload(fairness: RandomFairnessPayload) -> NormalizedRandomFairness {
    let mode = match fairness.mode.as_str() {
        "cooldown" | "decay" | "pity" | "balanced" => fairness.mode,
        _ => "off".to_string(),
    };
    NormalizedRandomFairness {
        enabled: fairness.enabled && mode != "off",
        mode,
        cooldown_rounds: fairness.cooldown_rounds.unwrap_or(1),
        recent_penalty: fairness.recent_penalty.unwrap_or(0.5).clamp(0.0, 0.95),
        long_missed_boost: fairness.long_missed_boost.unwrap_or(0.2).max(0.0),
        max_boost: fairness.max_boost.unwrap_or(3.0).clamp(1.0, MAX_RANDOM_WEIGHT),
        pity_after_misses: fairness.pity_after_misses.unwrap_or(8).max(1),
    }
}

// 中文注释：是什么：random_value_label 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 random_value_label 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn random_value_label(value: &serde_json::Value) -> Option<String> {
    match value {
        serde_json::Value::String(text) => {
            let value = text.trim();
            (!value.is_empty()).then(|| value.to_string())
        }
        serde_json::Value::Number(number) => Some(number.to_string()),
        serde_json::Value::Bool(value) => Some(value.to_string()),
        _ => None,
    }
}

// 中文注释：是什么：random_previous_item_ids 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 random_previous_item_ids 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn random_previous_item_ids(previous: &RandomPreviousPayload) -> HashSet<String> {
    previous
        .selected_item_ids
        .iter()
        .filter_map(random_value_label)
        .collect()
}

// 中文注释：是什么：random_previous_unique_keys 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 random_previous_unique_keys 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn random_previous_unique_keys(previous: &RandomPreviousPayload) -> HashSet<String> {
    previous
        .selected_unique_keys
        .iter()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .collect()
}

// 中文注释：是什么：random_item_unique_key 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 random_item_unique_key 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn random_item_unique_key(item: &MaterialItem) -> String {
    item.content_hash
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| format!("{}:{}", item.item_type, item.value))
}

// 中文注释：是什么：random_group_weight_totals 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 random_group_weight_totals 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn random_group_weight_totals(items: &[MaterialItem], rule: &NormalizedRandomRule) -> HashMap<u64, f64> {
    let mut totals = HashMap::new();
    if rule.weight_mode != "groupRatio" {
        return totals;
    }
    for item in items {
        if !item.enabled || item.value.trim().is_empty() {
            continue;
        }
        let group_ratio = normalized_weight(*rule.group_ratios.get(&item.group_id).unwrap_or(&1.0));
        let weight = normalized_weight(item.weight);
        if group_ratio <= 0.0 || weight <= 0.0 {
            continue;
        }
        *totals.entry(item.group_id).or_insert(0.0) += weight;
    }
    totals
}

// 中文注释：是什么：random_base_candidate_weight 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 random_base_candidate_weight 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn random_base_candidate_weight(
    item: &MaterialItem,
    rule: &NormalizedRandomRule,
    group_totals: &HashMap<u64, f64>,
) -> f64 {
    let weight = if rule.weight_mode == "equal" {
        1.0
    } else {
        normalized_weight(item.weight)
    };
    if weight <= 0.0 {
        return 0.0;
    }
    if rule.weight_mode != "groupRatio" {
        return weight;
    }
    let group_ratio = normalized_weight(*rule.group_ratios.get(&item.group_id).unwrap_or(&1.0));
    let group_total = *group_totals.get(&item.group_id).unwrap_or(&0.0);
    if group_total > 0.0 {
        (weight / group_total) * group_ratio
    } else {
        0.0
    }
}

// 中文注释：是什么：random_fairness_multiplier 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 random_fairness_multiplier 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn random_fairness_multiplier(
    item: &MaterialItem,
    unique_key: &str,
    rule: &NormalizedRandomFairness,
    stats_by_item_id: &HashMap<String, RandomItemStat>,
    previous_item_ids: &HashSet<String>,
    previous_unique_keys: &HashSet<String>,
) -> f64 {
    if !rule.enabled {
        return 1.0;
    }
    let item_id = item.id.to_string();
    let stats = stats_by_item_id.get(&item_id);
    let recent = previous_item_ids.contains(&item_id)
        || previous_unique_keys.contains(unique_key)
        || stats
            .and_then(|value| value.last_hit_round)
            .map(|round| round < rule.cooldown_rounds)
            .unwrap_or(false);
    let mut multiplier = 1.0;

    if rule.mode == "cooldown" && recent {
        return 0.0;
    }
    if matches!(rule.mode.as_str(), "decay" | "balanced") && recent {
        multiplier *= 1.0 - rule.recent_penalty;
    }
    if matches!(rule.mode.as_str(), "pity" | "balanced") {
        let miss_rounds = stats.map(|value| value.miss_rounds).unwrap_or(0);
        if miss_rounds >= rule.pity_after_misses {
            let boost = 1.0
                + (miss_rounds - rule.pity_after_misses + 1) as f64 * rule.long_missed_boost;
            multiplier *= rule.max_boost.min(boost);
        }
    }

    multiplier
}

// 中文注释：是什么：random_previous_excluded 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 random_previous_excluded 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn random_previous_excluded(
    candidate: &RandomSelectionItem,
    rule: &NormalizedRandomRule,
    previous_item_ids: &HashSet<String>,
    previous_unique_keys: &HashSet<String>,
) -> bool {
    if !rule.exclude_previous {
        return false;
    }
    let item_id = candidate.id.to_string();
    match rule.exclude_scope.as_str() {
        "uniqueKey" => previous_unique_keys.contains(&candidate.unique_key),
        "both" => previous_item_ids.contains(&item_id) || previous_unique_keys.contains(&candidate.unique_key),
        _ => previous_item_ids.contains(&item_id),
    }
}

// 中文注释：是什么：prepare_random_pool 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 prepare_random_pool 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn prepare_random_pool(
    rule: &NormalizedRandomRule,
    items: Vec<MaterialItem>,
    previous: &RandomPreviousPayload,
    stats_by_item_id: &HashMap<String, RandomItemStat>,
) -> (Vec<RandomSelectionItem>, Vec<RandomSelectionItem>, RandomSelectionDiagnostics) {
    let previous_item_ids = random_previous_item_ids(previous);
    let previous_unique_keys = random_previous_unique_keys(previous);
    let group_totals = random_group_weight_totals(&items, rule);
    let mut diagnostics = RandomSelectionDiagnostics {
        input_count: items.len() as u64,
        ..RandomSelectionDiagnostics::default()
    };
    let mut pool = Vec::new();

    for (order, item) in items.into_iter().enumerate() {
        if !item.enabled {
            diagnostics.disabled_count += 1;
            continue;
        }
        if item.value.trim().is_empty() {
            diagnostics.empty_value_count += 1;
            continue;
        }

        let base_weight = random_base_candidate_weight(&item, rule, &group_totals);
        let group_ratio = normalized_weight(*rule.group_ratios.get(&item.group_id).unwrap_or(&1.0));
        let unique_key = random_item_unique_key(&item);
        let fairness_multiplier = random_fairness_multiplier(
            &item,
            &unique_key,
            &rule.fairness,
            stats_by_item_id,
            &previous_item_ids,
            &previous_unique_keys,
        );
        let effective_weight = if rule.weight_mode == "equal" {
            fairness_multiplier
        } else {
            base_weight * fairness_multiplier
        };
        let candidate = RandomSelectionItem {
            id: item.id,
            group_id: Some(item.group_id),
            value: item.value.clone(),
            weight: effective_weight,
            unique_key,
            item,
            base_weight,
            effective_weight,
            fairness_multiplier,
            order,
        };

        if group_ratio <= 0.0 {
            diagnostics.group_ratio_excluded_count += 1;
            continue;
        }
        if candidate.base_weight <= 0.0 {
            diagnostics.zero_weight_count += 1;
            continue;
        }
        if random_previous_excluded(&candidate, rule, &previous_item_ids, &previous_unique_keys) {
            diagnostics.previous_excluded_count += 1;
            continue;
        }
        if candidate.effective_weight <= 0.0 {
            diagnostics.fairness_excluded_count += 1;
            continue;
        }

        pool.push(candidate);
    }

    pool.sort_by(|left, right| {
        left.group_id
            .unwrap_or(0)
            .cmp(&right.group_id.unwrap_or(0))
            .then_with(|| left.unique_key.cmp(&right.unique_key))
            .then_with(|| left.id.to_string().cmp(&right.id.to_string()))
            .then_with(|| left.order.cmp(&right.order))
    });
    let unique_pool = aggregate_random_unique_candidates(&pool);
    diagnostics.effective_candidate_count = pool.len() as u64;
    diagnostics.unique_candidate_count = unique_pool.len() as u64;
    (pool, unique_pool, diagnostics)
}

// 中文注释：是什么：aggregate_random_unique_candidates 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 aggregate_random_unique_candidates 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn aggregate_random_unique_candidates(pool: &[RandomSelectionItem]) -> Vec<RandomSelectionItem> {
    let mut indexes: HashMap<String, usize> = HashMap::new();
    let mut values: Vec<RandomSelectionItem> = Vec::new();
    for item in pool {
        if let Some(index) = indexes.get(&item.unique_key).copied() {
            values[index].weight += item.weight;
            values[index].effective_weight += item.effective_weight;
            continue;
        }
        indexes.insert(item.unique_key.clone(), values.len());
        values.push(item.clone());
    }
    values
}

enum RandomNumberSource {
    Seeded { state: u32 },
    System,
}

impl RandomNumberSource {
    // 中文注释：是什么：new 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 new 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    fn new(seed: Option<&str>) -> Self {
        match seed {
            Some(seed) => Self::Seeded {
                state: hash_random_seed(seed),
            },
            None => Self::System,
        }
    }

    // 中文注释：是什么：next_f64 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 next_f64 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    fn next_f64(&mut self) -> f64 {
        match self {
            Self::Seeded { state } => seeded_random_unit(state),
            Self::System => system_random_unit(),
        }
    }
}

// 中文注释：是什么：seeded_random_unit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 seeded_random_unit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn seeded_random_unit(state: &mut u32) -> f64 {
    *state = state.wrapping_add(0x6d2b79f5);
    let mut value = (*state ^ (*state >> 15)).wrapping_mul(1_u32 | *state);
    value ^= value.wrapping_add((value ^ (value >> 7)).wrapping_mul(61 | value));
    ((value ^ (value >> 14)) as f64) / 4_294_967_296.0
}

// 中文注释：是什么：hash_random_seed 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 hash_random_seed 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn hash_random_seed(seed: &str) -> u32 {
    let mut hash = 0x811c9dc5_u32;
    for value in seed.encode_utf16() {
        hash ^= u32::from(value);
        hash = hash.wrapping_mul(0x01000193);
    }
    if hash == 0 {
        0x9e3779b9
    } else {
        hash
    }
}

// 中文注释：是什么：system_random_seed 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 system_random_seed 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn system_random_seed() -> u32 {
    let mut bytes = [0_u8; 4];
    if getrandom::getrandom(&mut bytes).is_ok() {
        return u32::from_le_bytes(bytes);
    }

    let duration = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_else(|_| Duration::from_secs(0));
    let nanos = duration.as_nanos();
    ((nanos >> 32) as u32) ^ (nanos as u32) ^ 0x9e3779b9
}

// 中文注释：是什么：system_random_unit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 system_random_unit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn system_random_unit() -> f64 {
    let mut bytes = [0_u8; 4];
    if getrandom::getrandom(&mut bytes).is_ok() {
        return (u32::from_le_bytes(bytes) as f64) / 4_294_967_296.0;
    }

    let mut fallback_state = system_random_seed();
    seeded_random_unit(&mut fallback_state)
}

// 中文注释：是什么：pick_random_with_repeat 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pick_random_with_repeat 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn pick_random_with_repeat(
    pool: &[RandomSelectionItem],
    count: usize,
    random: &mut RandomNumberSource,
) -> AppResult<Vec<RandomSelectionItem>> {
    let mut cumulative_weights = Vec::with_capacity(pool.len());
    let mut total_weight = 0.0;
    for item in pool {
        total_weight += item.weight.max(0.0);
        cumulative_weights.push(total_weight);
    }
    if pool.is_empty() || total_weight <= 0.0 {
        return Err("当前随机策略没有可用素材".to_string());
    }

    let mut selections = Vec::with_capacity(count);
    for _ in 0..count {
        let cursor = random.next_f64() * total_weight;
        let mut left = 0usize;
        let mut right = cumulative_weights.len() - 1;
        while left < right {
            let middle = (left + right) / 2;
            if cursor < cumulative_weights[middle] {
                right = middle;
            } else {
                left = middle + 1;
            }
        }
        selections.push(pool[left].clone());
    }
    Ok(selections)
}

// 中文注释：是什么：weighted_random_sample_without_repeat 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 weighted_random_sample_without_repeat 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn weighted_random_sample_without_repeat(
    pool: &[RandomSelectionItem],
    count: usize,
    random: &mut RandomNumberSource,
) -> Vec<RandomSelectionItem> {
    let mut scored = pool
        .iter()
        .filter(|item| item.weight > 0.0)
        .enumerate()
        .map(|(order, item)| {
            let cursor = random.next_f64().max(f64::MIN_POSITIVE);
            (-cursor.ln() / item.weight, order, item.clone())
        })
        .collect::<Vec<_>>();
    scored.sort_by(|left, right| {
        left.0
            .partial_cmp(&right.0)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| left.1.cmp(&right.1))
    });
    scored
        .into_iter()
        .take(count)
        .map(|(_, _, item)| item)
        .collect()
}

// 中文注释：是什么：random_pool_hash 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 random_pool_hash 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn random_pool_hash(pool: &[RandomSelectionItem]) -> String {
    let mut hash = 0x811c9dc5_u32;
    for item in pool {
        let token = format!(
            "{}|{}|{}|{:.8};",
            item.id,
            item.group_id.map(|id| id.to_string()).unwrap_or_default(),
            item.unique_key,
            item.weight
        );
        for value in token.encode_utf16() {
            hash ^= u32::from(value);
            hash = hash.wrapping_mul(0x01000193);
        }
    }
    format!("{:08x}", hash)
}

// 中文注释：是什么：round_random_snapshot_number 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 round_random_snapshot_number 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn round_random_snapshot_number(value: f64) -> f64 {
    (value * 1_000_000.0).round() / 1_000_000.0
}

// 中文注释：是什么：random_pool_snapshot 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 random_pool_snapshot 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn random_pool_snapshot(pool: &[RandomSelectionItem]) -> RandomPoolSnapshot {
    let items = pool
        .iter()
        .take(RANDOM_POOL_SNAPSHOT_LIMIT)
        .map(|item| RandomPoolSnapshotItem {
            id: item.id,
            group_id: item.group_id,
            unique_key: item.unique_key.clone(),
            base_weight: round_random_snapshot_number(item.base_weight),
            effective_weight: round_random_snapshot_number(item.effective_weight),
            fairness_multiplier: round_random_snapshot_number(item.fairness_multiplier),
        })
        .collect::<Vec<_>>();
    RandomPoolSnapshot {
        sample_size: items.len(),
        truncated_count: pool.len().saturating_sub(items.len()),
        total_effective_weight: round_random_snapshot_number(
            pool.iter().map(|item| item.effective_weight).sum(),
        ),
        items,
    }
}

// 中文注释：是什么：load_random_item_stats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_random_item_stats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_random_item_stats(
    conn: &mut PooledConn,
    item_ids: &[u64],
) -> AppResult<HashMap<String, RandomItemStat>> {
    let ids = unique_ids(item_ids.to_vec());
    let mut stats = ids
        .iter()
        .map(|id| (id.to_string(), RandomItemStat::default()))
        .collect::<HashMap<_, _>>();
    if ids.is_empty() {
        return Ok(stats);
    }

    let rows: Vec<Row> = conn
        .query(format!(
            r#"
            SELECT
                item_id,
                miss_rounds,
                last_hit_history_id
            FROM random_item_stats
            WHERE item_id IN ({})
            "#,
            id_list(&ids),
        ))
        .map_err(|err| format!("无法读取随机统计：{err}"))?;
    for row in rows {
        let item_id = row.get::<u64, _>("item_id").unwrap_or_default();
        let miss_rounds = row.get::<u64, _>("miss_rounds").unwrap_or_default();
        let last_hit_history_id = row.get::<Option<u64>, _>("last_hit_history_id").flatten();
        stats.insert(
            item_id.to_string(),
            RandomItemStat {
                miss_rounds,
                last_hit_round: last_hit_history_id.map(|_| miss_rounds),
            },
        );
    }
    Ok(stats)
}

// 中文注释：是什么：generate_random_selection_core 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 generate_random_selection_core 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn generate_random_selection_core(
    conn: &mut PooledConn,
    rule: RandomRulePayload,
    previous: RandomPreviousPayload,
    items: Vec<MaterialItem>,
) -> AppResult<RandomSelectionResponse> {
    let rule = normalize_random_rule_payload(rule);
    let stats_by_item_id = load_random_item_stats(conn, &items.iter().map(|item| item.id).collect::<Vec<_>>())?;
    let (pool, unique_pool, diagnostics) = prepare_random_pool(&rule, items, &previous, &stats_by_item_id);
    if pool.is_empty() {
        return Err("没有可随机抽取的素材".to_string());
    }
    let draw_pool = if rule.allow_repeat { &pool } else { &unique_pool };
    if draw_pool.is_empty() {
        return Err("当前随机策略没有可用素材".to_string());
    }
    if !rule.allow_repeat && rule.count > draw_pool.len() {
        return Err(format!("不重复模式最多生成 {} 条", draw_pool.len()));
    }

    let mut random = RandomNumberSource::new(rule.seed.as_deref());
    let selections = if rule.allow_repeat {
        pick_random_with_repeat(draw_pool, rule.count, &mut random)?
    } else {
        weighted_random_sample_without_repeat(draw_pool, rule.count, &mut random)
    };
    let values = selections.iter().map(|item| item.value.clone()).collect::<Vec<_>>();
    let item_ids = selections.iter().map(|item| item.id).collect::<Vec<_>>();
    let source_group_count = pool
        .iter()
        .filter_map(|item| item.group_id)
        .collect::<HashSet<_>>()
        .len()
        .max(1);
    let generated_at = conn
        .query_first::<String, _>("SELECT DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')")
        .map_err(|err| format!("无法读取随机时间：{err}"))?
        .unwrap_or_else(|| "1970-01-01T00:00:00Z".to_string());
    let result_diagnostics = diagnostics.clone();
    let seed = rule.seed.clone();
    let weight_mode = rule.weight_mode.clone();
    let exclude_scope = rule.exclude_scope.clone();
    let fairness_mode = if rule.fairness.enabled {
        rule.fairness.mode.clone()
    } else {
        "off".to_string()
    };
    let meta = serde_json::json!({
        "algorithm": RANDOM_ENGINE_VERSION,
        "generatedAt": generated_at,
        "engine": "server",
        "rng": if seed.is_some() { "seeded" } else { "crypto" },
        "allowRepeat": rule.allow_repeat,
        "weightMode": weight_mode,
        "fairnessMode": fairness_mode,
        "excludeScope": exclude_scope,
        "mixedMode": rule.weight_mode == "groupRatio",
        "candidateCount": pool.len(),
        "uniqueCandidateCount": unique_pool.len(),
        "sourceGroupCount": source_group_count,
        "seed": seed,
        "excludePreviousResult": rule.exclude_previous.then_some(true),
        "poolHash": random_pool_hash(&pool),
        "poolSnapshot": random_pool_snapshot(&pool),
        "selectionPoolSnapshot": random_pool_snapshot(draw_pool),
        "diagnostics": diagnostics,
    });

    Ok(RandomSelectionResponse {
        selections,
        values,
        item_ids,
        meta,
        diagnostics: result_diagnostics,
    })
}

// 中文注释：是什么：generate_random_selection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 generate_random_selection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn generate_random_selection(
    app: AppHandle,
    group_id: Option<u64>,
    group_ids: Option<Vec<u64>>,
    rule: Option<RandomRulePayload>,
    previous: Option<RandomPreviousPayload>,
) -> AppResult<RandomSelectionResponse> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    let requested_group_ids = group_ids.unwrap_or_default();
    let items = if requested_group_ids.iter().any(|id| *id > 0) {
        load_items_for_group_ids(&mut conn, requested_group_ids)?
    } else {
        let settings = load_settings(&mut conn)?;
        let active_group_id = group_id.or(settings.default_group_id);
        load_items(&mut conn, active_group_id)?
    };
    generate_random_selection_core(
        &mut conn,
        rule.unwrap_or_default(),
        previous.unwrap_or_default(),
        items,
    )
}

// 中文注释：是什么：load_random_stats_rows 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_random_stats_rows 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_random_stats_rows(
    conn: &mut PooledConn,
    group_id: Option<u64>,
) -> AppResult<Vec<RandomStatsRow>> {
    let group_clause = if group_id.filter(|id| *id > 0).is_some() {
        "AND i.group_id = :group_id"
    } else {
        ""
    };
    let query = format!(
        r#"
                SELECT
                    i.id AS item_id,
                    i.group_id,
                    i.item_type,
                    i.title,
                    i.value,
                    i.enabled,
                    i.weight,
                    COALESCE(s.unique_key, COALESCE(NULLIF(i.content_hash, ''), CONCAT(i.item_type, ':', i.value))) AS unique_key,
                    COALESCE(s.hit_count, 0) AS hit_count,
                    COALESCE(s.miss_rounds, 0) AS miss_rounds,
                    s.last_hit_history_id,
                    DATE_FORMAT(s.last_hit_at, '%Y-%m-%d %H:%i:%s') AS last_hit_at,
                    DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
                FROM material_items i
                LEFT JOIN random_item_stats s ON s.item_id = i.id
                WHERE i.deleted_at IS NULL {group_clause}
                ORDER BY hit_count DESC, miss_rounds DESC, i.id DESC
                LIMIT 1000
                "#
    );
    let query_params = if group_clause.is_empty() {
        Params::Empty
    } else {
        params! { "group_id" => group_id.unwrap_or_default() }
    };
    let rows: Vec<Row> = conn
        .exec(query, query_params)
        .map_err(|err| format!("无法读取随机统计：{err}"))?;

    Ok(rows
        .into_iter()
        .map(|row| RandomStatsRow {
            item_id: row.get("item_id").unwrap_or_default(),
            group_id: row.get("group_id").unwrap_or_default(),
            item_type: row.get("item_type").unwrap_or_else(|| "text".to_string()),
            title: row.get("title").unwrap_or_default(),
            value: row.get("value").unwrap_or_default(),
            enabled: row.get::<u8, _>("enabled").unwrap_or(1) != 0,
            weight: row.get("weight").unwrap_or(1.0),
            unique_key: row.get("unique_key").unwrap_or_default(),
            hit_count: row.get("hit_count").unwrap_or_default(),
            miss_rounds: row.get("miss_rounds").unwrap_or_default(),
            last_hit_history_id: row.get::<Option<u64>, _>("last_hit_history_id").flatten(),
            last_hit_at: row.get::<Option<String>, _>("last_hit_at").flatten(),
            updated_at: row.get::<Option<String>, _>("updated_at").flatten(),
        })
        .collect())
}

// 中文注释：是什么：load_random_stats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_random_stats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn load_random_stats(app: AppHandle, group_id: Option<u64>) -> AppResult<Vec<RandomStatsRow>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    load_random_stats_rows(&mut conn, group_id)
}

// 中文注释：是什么：clear_random_stats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clear_random_stats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn clear_random_stats(app: AppHandle, group_id: Option<u64>) -> AppResult<ClearRandomStatsResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    if let Some(group_id) = group_id.filter(|id| *id > 0) {
        conn.exec_drop(
            r#"
            DELETE s FROM random_item_stats s
            INNER JOIN material_items i ON i.id = s.item_id
            WHERE i.group_id = :group_id
            "#,
            params! { "group_id" => group_id },
        )
        .map_err(|err| format!("无法清空随机统计：{err}"))?;
        return Ok(ClearRandomStatsResult {
            deleted_count: conn.affected_rows(),
            message: "已清空当前素材库随机统计".to_string(),
        });
    }

    conn.exec_drop("DELETE FROM random_item_stats", ())
        .map_err(|err| format!("无法清空随机统计：{err}"))?;
    Ok(ClearRandomStatsResult {
        deleted_count: conn.affected_rows(),
        message: "已清空全部随机统计".to_string(),
    })
}

// 中文注释：是什么：page_limit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 page_limit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn page_limit(value: Option<u64>, fallback: u64, max: u64) -> u64 {
    match value {
        Some(limit) if limit > 0 => limit.min(max),
        _ => fallback,
    }
}

// 中文注释：是什么：page_offset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 page_offset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn page_offset(value: Option<u64>) -> u64 {
    value.unwrap_or_default()
}

// 中文注释：是什么：paged_result 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 paged_result 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn paged_result<T>(items: Vec<T>, total: u64, limit: u64, offset: u64) -> PagedResult<T> {
    let loaded = u64::try_from(items.len()).unwrap_or_default();
    PagedResult {
        items,
        total,
        limit,
        offset,
        has_more: offset.saturating_add(loaded) < total,
    }
}

// 中文注释：是什么：material_item_from_row 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 material_item_from_row 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn material_item_from_row(mut row: Row) -> MaterialItem {
    MaterialItem {
        id: row.take("id").unwrap_or_default(),
        group_id: row.take("group_id").unwrap_or_default(),
        item_type: row.take("item_type").unwrap_or_else(|| "text".to_string()),
        title: row.take("title"),
        value: row.take("value").unwrap_or_default(),
        tags: parse_json_string_array(row.take("tags_json")),
        enabled: row.take::<u8, _>("enabled").unwrap_or_default() != 0,
        weight: row.take("weight").unwrap_or(1.0),
        content_hash: row.take("content_hash"),
        note: row.take("note"),
        favorite: row.take::<u8, _>("favorite").unwrap_or_default() != 0,
        pinned: row.take::<u8, _>("pinned").unwrap_or_default() != 0,
        source_meta: parse_json_object_value(row.take("source_meta_json")),
        import_session_id: row.take("import_session_id"),
        asset_count: row.take("asset_count").unwrap_or_default(),
        created_at: row.take("created_at").unwrap_or_default(),
        updated_at: row.take("updated_at").unwrap_or_default(),
    }
}

// 中文注释：是什么：normalize_material_query 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_material_query 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_material_query(
    group_id: Option<u64>,
    search_term: Option<String>,
    status_filter: Option<String>,
    type_filter: Option<String>,
    weight_filter: Option<String>,
    tag_filter: Option<String>,
    source_filter: Option<String>,
    sort_mode: Option<String>,
    limit: Option<u64>,
    offset: Option<u64>,
) -> MaterialQuery {
    let status_filter = match status_filter.unwrap_or_else(|| "all".to_string()).as_str() {
        "enabled" => "enabled",
        "disabled" => "disabled",
        "favorite" => "favorite",
        "pinned" => "pinned",
        _ => "all",
    }
    .to_string();
    let type_filter = match type_filter.unwrap_or_else(|| "all".to_string()).as_str() {
        "text" => "text",
        "multiline" => "multiline",
        "image" => "image",
        "gallery" => "gallery",
        "mixed" => "mixed",
        _ => "all",
    }
    .to_string();
    let weight_filter = match weight_filter.unwrap_or_else(|| "all".to_string()).as_str() {
        "zero" => "zero",
        "positive" => "positive",
        "heavy" => "heavy",
        _ => "all",
    }
    .to_string();
    let sort_mode = match sort_mode.unwrap_or_else(|| "updated_desc".to_string()).as_str() {
        "created_desc" => "created_desc",
        "weight_desc" => "weight_desc",
        "weight_asc" => "weight_asc",
        "type_asc" => "type_asc",
        _ => "updated_desc",
    }
    .to_string();

    MaterialQuery {
        group_id: group_id.filter(|id| *id > 0),
        search_term: search_term
            .unwrap_or_default()
            .trim()
            .to_lowercase()
            .chars()
            .take(120)
            .collect(),
        status_filter,
        type_filter,
        weight_filter,
        tag_filter: tag_filter
            .unwrap_or_default()
            .trim()
            .trim_start_matches('#')
            .to_lowercase()
            .chars()
            .take(64)
            .collect(),
        source_filter: source_filter
            .unwrap_or_default()
            .trim()
            .to_lowercase()
            .chars()
            .take(120)
            .collect(),
        sort_mode,
        limit: page_limit(limit, DEFAULT_MATERIAL_PAGE_SIZE, MAX_MATERIAL_PAGE_SIZE),
        offset: page_offset(offset),
    }
}

// 中文注释：是什么：material_order_by 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 material_order_by 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn material_order_by(sort_mode: &str) -> &'static str {
    match sort_mode {
        "created_desc" => "i.pinned DESC, i.favorite DESC, i.created_at DESC, i.id DESC",
        "weight_desc" => "i.pinned DESC, i.favorite DESC, i.weight DESC, i.updated_at DESC, i.id DESC",
        "weight_asc" => "i.pinned DESC, i.favorite DESC, i.weight ASC, i.updated_at DESC, i.id DESC",
        "type_asc" => "i.pinned DESC, i.favorite DESC, i.item_type ASC, i.updated_at DESC, i.id DESC",
        _ => "i.pinned DESC, i.favorite DESC, i.updated_at DESC, i.id DESC",
    }
}

// 中文注释：是什么：material_where_clause 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 material_where_clause 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn material_where_clause(query: &MaterialQuery) -> (String, Vec<Value>) {
    let mut conditions = vec![
        "i.deleted_at IS NULL".to_string(),
        "EXISTS (SELECT 1 FROM material_groups g WHERE g.id = i.group_id AND g.deleted_at IS NULL AND g.archived = 0)".to_string(),
    ];
    let mut params = Vec::new();

    if let Some(group_id) = query.group_id {
        conditions.push("i.group_id = ?".to_string());
        params.push(Value::from(group_id));
    } else {
        conditions.push("1 = 0".to_string());
    }
    if query.status_filter == "enabled" {
        conditions.push("i.enabled = 1".to_string());
    } else if query.status_filter == "disabled" {
        conditions.push("i.enabled = 0".to_string());
    } else if query.status_filter == "favorite" {
        conditions.push("i.favorite = 1".to_string());
    } else if query.status_filter == "pinned" {
        conditions.push("i.pinned = 1".to_string());
    }
    if query.type_filter == "multiline" {
        conditions.push("(i.item_type = 'text' AND (i.value LIKE ? OR i.value LIKE ?))".to_string());
        params.push(Value::from("%\n%"));
        params.push(Value::from("%\r%"));
    } else if query.type_filter != "all" {
        conditions.push("i.item_type = ?".to_string());
        params.push(Value::from(query.type_filter.clone()));
    }
    if query.weight_filter == "zero" {
        conditions.push("i.weight = 0".to_string());
    } else if query.weight_filter == "positive" {
        conditions.push("i.weight > 0".to_string());
    } else if query.weight_filter == "heavy" {
        conditions.push("i.weight >= 2".to_string());
    }
    if !query.tag_filter.is_empty() {
        conditions.push(
            r#"
            EXISTS (
                SELECT 1
                FROM item_tags it
                INNER JOIN tags t ON t.id = it.tag_id
                WHERE it.target_type = 'material' AND it.item_id = i.id AND t.name = ?
            )
            "#.to_string(),
        );
        params.push(Value::from(query.tag_filter.clone()));
    }
    if !query.source_filter.is_empty() {
        let keyword = history_like_pattern(&query.source_filter);
        if matches!(query.source_filter.as_str(), "manual" | "手动添加") {
            conditions.push(
                "(i.import_session_id IS NULL AND (i.source_meta_json IS NULL OR i.source_meta_json = ''))"
                    .to_string(),
            );
        } else {
            conditions.push(
                r#"
                (
                    LOWER(COALESCE(i.source_meta_json, '')) LIKE ? ESCAPE '\\'
                    OR CAST(COALESCE(i.import_session_id, 0) AS CHAR) LIKE ? ESCAPE '\\'
                )
                "#.to_string(),
            );
            params.push(Value::from(keyword.clone()));
            params.push(Value::from(keyword));
        }
    }
    if !query.search_term.is_empty() {
        let keyword = history_like_pattern(&query.search_term);
        let tag_keyword = history_like_pattern(query.search_term.trim_start_matches('#'));
        conditions.push(
            r#"
            (
                LOWER(i.value) LIKE ? ESCAPE '\\'
                OR LOWER(COALESCE(i.title, '')) LIKE ? ESCAPE '\\'
                OR LOWER(i.item_type) LIKE ? ESCAPE '\\'
                OR LOWER(COALESCE(i.source_meta_json, '')) LIKE ? ESCAPE '\\'
                OR CAST(COALESCE(i.import_session_id, 0) AS CHAR) LIKE ? ESCAPE '\\'
                OR EXISTS (
                    SELECT 1
                    FROM item_tags it
                    INNER JOIN tags t ON t.id = it.tag_id
                    WHERE it.target_type = 'material' AND it.item_id = i.id AND t.name LIKE ? ESCAPE '\\'
                )
            )
            "#.to_string(),
        );
        params.push(Value::from(keyword.clone()));
        params.push(Value::from(keyword.clone()));
        params.push(Value::from(keyword.clone()));
        params.push(Value::from(keyword.clone()));
        params.push(Value::from(keyword));
        params.push(Value::from(tag_keyword));
    }

    (format!("WHERE {}", conditions.join(" AND ")), params)
}

// 中文注释：是什么：normalize_background_motion_preset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_background_motion_preset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_background_motion_preset(value: Option<String>) -> String {
    let value = value.unwrap_or_default();
    match value.as_str() {
        "still" | "slow" | "soft" => value,
        _ => "soft".to_string(),
    }
}

// 中文注释：是什么：normalize_background_palette 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_background_palette 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_background_palette(value: Option<serde_json::Value>) -> Option<serde_json::Value> {
    let value = value?;
    let object = value.as_object()?;
    let keys = [
        "primary",
        "secondary",
        "accent",
        "primarySoft",
        "secondarySoft",
        "accentSoft",
        "surface",
        "ink",
    ];
    let mut normalized = serde_json::Map::new();
    for key in keys {
        let text = object.get(key)?.as_str()?.trim();
        if text.is_empty() || text.len() > 96 {
            return None;
        }
        if !text
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch.is_ascii_whitespace() || matches!(ch, '#' | '(' | ')' | ',' | '.' | '%' | '/' | '-'))
        {
            return None;
        }
        normalized.insert(key.to_string(), serde_json::Value::String(text.to_string()));
    }
    Some(serde_json::Value::Object(normalized))
}

// 中文注释：是什么：normalize_background_query 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_background_query 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_background_query(
    search_term: Option<String>,
    status_filter: Option<String>,
    motion_filter: Option<String>,
    sort_mode: Option<String>,
    limit: Option<u64>,
    offset: Option<u64>,
) -> BackgroundQuery {
    let status_filter = match status_filter.unwrap_or_default().as_str() {
        "enabled" => "enabled",
        "disabled" => "disabled",
        _ => "all",
    }
    .to_string();
    let motion_filter = match motion_filter.unwrap_or_default().as_str() {
        "still" => "still",
        "slow" => "slow",
        "soft" => "soft",
        _ => "all",
    }
    .to_string();
    let sort_mode = match sort_mode.unwrap_or_default().as_str() {
        "created_desc" => "created_desc",
        "weight_desc" => "weight_desc",
        "weight_asc" => "weight_asc",
        "title_asc" => "title_asc",
        _ => "updated_desc",
    }
    .to_string();
    BackgroundQuery {
        search_term: search_term
            .unwrap_or_default()
            .trim()
            .to_lowercase()
            .chars()
            .take(120)
            .collect(),
        status_filter,
        motion_filter,
        sort_mode,
        limit: page_limit(limit, DEFAULT_BACKGROUND_PAGE_SIZE, MAX_BACKGROUND_PAGE_SIZE),
        offset: page_offset(offset),
    }
}

// 中文注释：是什么：background_order_by 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 background_order_by 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn background_order_by(sort_mode: &str) -> &'static str {
    match sort_mode {
        "created_desc" => "created_at DESC, id DESC",
        "weight_desc" => "weight DESC, updated_at DESC, id DESC",
        "weight_asc" => "weight ASC, updated_at DESC, id DESC",
        "title_asc" => "COALESCE(title, file_name) ASC, id ASC",
        _ => "updated_at DESC, id DESC",
    }
}

// 中文注释：是什么：background_where_clause 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 background_where_clause 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn background_where_clause(query: &BackgroundQuery) -> (String, Vec<Value>) {
    let mut conditions = Vec::new();
    let mut params = Vec::new();
    if query.status_filter == "enabled" {
        conditions.push("enabled = 1 AND weight > 0".to_string());
    } else if query.status_filter == "disabled" {
        conditions.push("(enabled = 0 OR weight <= 0)".to_string());
    }
    if query.motion_filter != "all" {
        conditions.push("motion_preset = ?".to_string());
        params.push(Value::from(query.motion_filter.clone()));
    }
    if !query.search_term.is_empty() {
        let keyword = history_like_pattern(&query.search_term);
        conditions.push(
            r#"
            (
                LOWER(COALESCE(title, '')) LIKE ? ESCAPE '\\'
                OR LOWER(file_name) LIKE ? ESCAPE '\\'
                OR LOWER(mime_type) LIKE ? ESCAPE '\\'
                OR LOWER(COALESCE(tags_json, '')) LIKE ? ESCAPE '\\'
                OR LOWER(motion_preset) LIKE ? ESCAPE '\\'
            )
            "#.to_string(),
        );
        params.push(Value::from(keyword.clone()));
        params.push(Value::from(keyword.clone()));
        params.push(Value::from(keyword.clone()));
        params.push(Value::from(keyword.clone()));
        params.push(Value::from(keyword));
    }
    let sql = if conditions.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", conditions.join(" AND "))
    };
    (sql, params)
}

// 中文注释：是什么：background_asset_from_row 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 background_asset_from_row 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn background_asset_from_row(app: &AppHandle, mut row: Row) -> BackgroundAsset {
    let file_path = row_string(&row, "file_path");
    let thumbnail_path = row_opt_string(&row, "thumbnail_path");
    BackgroundAsset {
        id: row.take("id").unwrap_or_default(),
        title: row_opt_string(&row, "title").unwrap_or_default(),
        file_name: row_string(&row, "file_name"),
        mime_type: row_string(&row, "mime_type"),
        file_size: row.get("file_size").unwrap_or_default(),
        content_hash: row_opt_string(&row, "content_hash").unwrap_or_default(),
        palette: parse_json_object_value(row_opt_string(&row, "palette_json")),
        tags: parse_json_string_array(row_opt_string(&row, "tags_json")),
        weight: row.get::<f64, _>("weight").unwrap_or(1.0),
        enabled: row.get::<u8, _>("enabled").unwrap_or_default() != 0,
        motion_preset: normalize_background_motion_preset(row_opt_string(&row, "motion_preset")),
        url: material_asset_url(app, &file_path),
        thumbnail_url: thumbnail_path
            .as_deref()
            .and_then(|path| material_asset_url(app, path))
            .or_else(|| material_asset_url(app, &file_path)),
        created_at: row_opt_string(&row, "created_at"),
        updated_at: row_opt_string(&row, "updated_at"),
    }
}

// 中文注释：是什么：background_asset_summary 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 background_asset_summary 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn background_asset_summary(conn: &mut PooledConn) -> AppResult<BackgroundAssetSummary> {
    let cache = BACKGROUND_SUMMARY_CACHE.get_or_init(|| Mutex::new(None));
    if let Some(summary) = cache
        .lock()
        .map_err(|_| "背景图库统计缓存不可用".to_string())?
        .clone()
    {
        return Ok(summary);
    }
    let summary = conn.query_first::<(u64, Option<u64>, Option<u64>, Option<f64>), _>(
        r#"
        SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN enabled = 1 AND weight > 0 THEN 1 ELSE 0 END) AS enabled_count,
            SUM(CASE WHEN enabled = 0 OR weight <= 0 THEN 1 ELSE 0 END) AS disabled_count,
            COALESCE(SUM(CASE WHEN enabled = 1 THEN GREATEST(weight, 0) ELSE 0 END), 0) AS total_weight
        FROM background_assets
        "#,
    )
    .map_err(|err| format!("无法统计背景图库：{err}"))
    .map(|row| {
        let (total, enabled_count, disabled_count, total_weight) = row.unwrap_or((0, Some(0), Some(0), Some(0.0)));
        BackgroundAssetSummary {
            total,
            enabled_count: enabled_count.unwrap_or(0),
            disabled_count: disabled_count.unwrap_or(0),
            total_weight: total_weight.unwrap_or(0.0),
        }
    })?;
    *cache
        .lock()
        .map_err(|_| "背景图库统计缓存不可用".to_string())? = Some(summary.clone());
    Ok(summary)
}

// 中文注释：是什么：clear_background_summary_cache 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clear_background_summary_cache 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn clear_background_summary_cache() {
    if let Some(cache) = BACKGROUND_SUMMARY_CACHE.get() {
        if let Ok(mut summary) = cache.lock() {
            *summary = None;
        }
    }
}

// 中文注释：是什么：load_background_page_rows 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_background_page_rows 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_background_page_rows(
    app: &AppHandle,
    conn: &mut PooledConn,
    query: &BackgroundQuery,
) -> AppResult<BackgroundAssetPage> {
    let (where_sql, params) = background_where_clause(query);
    let total = conn
        .exec_first::<u64, _, _>(
            format!("SELECT COUNT(*) FROM background_assets {where_sql}"),
            Params::Positional(params.clone()),
        )
        .map_err(|err| format!("无法统计背景图库：{err}"))?
        .unwrap_or_default();
    let mut page_params = params;
    page_params.push(Value::from(query.limit));
    page_params.push(Value::from(query.offset));
    let rows: Vec<Row> = conn
        .exec(
            format!(
                r#"
                SELECT id, title, file_name, file_path, mime_type, file_size, content_hash,
                    thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
                    weight, enabled, motion_preset,
                    DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                    DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
                FROM background_assets
                {where_sql}
                ORDER BY {}
                LIMIT ? OFFSET ?
                "#,
                background_order_by(&query.sort_mode)
            ),
            Params::Positional(page_params),
        )
        .map_err(|err| format!("无法读取背景图库：{err}"))?;
    let items = rows
        .into_iter()
        .map(|row| background_asset_from_row(app, row))
        .collect::<Vec<_>>();
    let loaded = u64::try_from(items.len()).unwrap_or_default();
    Ok(BackgroundAssetPage {
        items,
        total,
        limit: query.limit,
        offset: query.offset,
        has_more: query.offset.saturating_add(loaded) < total,
        summary: background_asset_summary(conn)?,
    })
}

// 中文注释：是什么：load_background_asset_by_id 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_background_asset_by_id 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_background_asset_by_id(
    app: &AppHandle,
    conn: &mut PooledConn,
    id: u64,
) -> AppResult<Option<BackgroundAsset>> {
    let row = conn
        .exec_first::<Row, _, _>(
            r#"
            SELECT id, title, file_name, file_path, mime_type, file_size, content_hash,
                thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
                weight, enabled, motion_preset,
                DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM background_assets
            WHERE id = :id
            LIMIT 1
            "#,
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取背景图片：{err}"))?;
    Ok(row.map(|row| background_asset_from_row(app, row)))
}

// 中文注释：是什么：load_material_page_rows 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_material_page_rows 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_material_page_rows(conn: &mut PooledConn, query: &MaterialQuery) -> AppResult<PagedResult<MaterialItem>> {
    let (where_sql, params) = material_where_clause(query);
    let total = conn
        .exec_first::<u64, _, _>(
            format!("SELECT COUNT(*) FROM material_items i {where_sql}"),
            Params::Positional(params.clone()),
        )
        .map_err(|err| format!("无法统计素材：{err}"))?
        .unwrap_or_default();
    let mut page_params = params;
    page_params.push(Value::from(query.limit));
    page_params.push(Value::from(query.offset));
    let rows: Vec<Row> = conn
        .exec(
            format!(
                r#"
                SELECT
                    i.id,
                    i.group_id,
                    i.item_type,
                    i.title,
                    i.value,
                    i.tags_json,
                    i.enabled,
                    i.weight,
                    i.content_hash,
                    i.note,
                    i.favorite,
                    i.pinned,
                    i.source_meta_json,
                    i.import_session_id,
                    (SELECT COUNT(*) FROM material_assets a WHERE a.item_id = i.id) AS asset_count,
                    DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                    DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
                FROM material_items i
                {where_sql}
                ORDER BY {}
                LIMIT ? OFFSET ?
                "#,
                material_order_by(&query.sort_mode)
            ),
            Params::Positional(page_params),
        )
        .map_err(|err| format!("无法读取素材分页：{err}"))?;
    Ok(paged_result(
        rows.into_iter().map(material_item_from_row).collect(),
        total,
        query.limit,
        query.offset,
    ))
}

// 中文注释：是什么：normalize_history_query 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalize_history_query 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn normalize_history_query(
    group_filter: Option<String>,
    selected_group_id: Option<u64>,
    search_term: Option<String>,
    date: Option<String>,
    favorite_only: Option<bool>,
    sort_mode: Option<String>,
    limit: Option<u64>,
    offset: Option<u64>,
) -> HistoryQuery {
    let normalized_date = date.unwrap_or_default().trim().to_string();
    HistoryQuery {
        group_filter: group_filter
            .unwrap_or_else(|| "all".to_string())
            .trim()
            .to_string(),
        selected_group_id,
        search_term: search_term.unwrap_or_default().trim().to_lowercase(),
        date: if normalized_date.len() == 10
            && normalized_date.chars().enumerate().all(|(index, value)| {
                if index == 4 || index == 7 {
                    value == '-'
                } else {
                    value.is_ascii_digit()
                }
            }) {
            normalized_date
        } else {
            String::new()
        },
        favorite_only: favorite_only.unwrap_or(false),
        sort_mode: sort_mode.unwrap_or_else(|| "newest".to_string()),
        limit: page_limit(limit, DEFAULT_HISTORY_PAGE_SIZE, MAX_HISTORY_PAGE_SIZE),
        offset: page_offset(offset),
    }
}

// 中文注释：是什么：history_like_pattern 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 history_like_pattern 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn history_like_pattern(value: &str) -> String {
    let mut escaped = String::from("%");
    for ch in value.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            escaped.push('\\');
        }
        escaped.push(ch);
    }
    escaped.push('%');
    escaped
}

// 中文注释：是什么：history_where_clause 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 history_where_clause 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn history_where_clause(query: &HistoryQuery) -> (String, Vec<Value>) {
    let mut conditions = vec!["h.deleted_at IS NULL".to_string()];
    let mut params = Vec::new();

    if query.group_filter == "current" {
        if let Some(group_id) = query.selected_group_id {
            conditions.push("h.group_id = ?".to_string());
            params.push(Value::from(group_id));
        } else {
            conditions.push("1 = 0".to_string());
        }
    } else if query.group_filter == "mixed" {
        conditions.push("h.source_label IS NOT NULL".to_string());
    } else if let Some(raw_group_id) = query.group_filter.strip_prefix("group:") {
        if let Ok(group_id) = raw_group_id.parse::<u64>() {
            conditions.push("h.group_id = ?".to_string());
            params.push(Value::from(group_id));
        }
    }

    if query.favorite_only {
        conditions.push("h.favorite = 1".to_string());
    }
    if !query.date.is_empty() {
        conditions.push("DATE(h.created_at) = ?".to_string());
        params.push(Value::from(query.date.clone()));
    }
    if !query.search_term.is_empty() {
        let keyword = history_like_pattern(&query.search_term);
        conditions.push(
            "(LOWER(COALESCE(h.source_label, g.name, '')) LIKE ? ESCAPE '\\\\' OR LOWER(h.result) LIKE ? ESCAPE '\\\\' OR LOWER(h.output_format) LIKE ? ESCAPE '\\\\')".to_string(),
        );
        params.push(Value::from(keyword.clone()));
        params.push(Value::from(keyword.clone()));
        params.push(Value::from(keyword));
    }

    (format!("WHERE {}", conditions.join(" AND ")), params)
}

// 中文注释：是什么：history_order_by 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 history_order_by 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn history_order_by(sort_mode: &str) -> &'static str {
    match sort_mode {
        "oldest" => "h.created_at ASC, h.id ASC",
        "count_desc" => "h.count_requested DESC, h.created_at DESC, h.id DESC",
        "length_desc" => "CHAR_LENGTH(h.result) DESC, h.created_at DESC, h.id DESC",
        _ => "h.created_at DESC, h.id DESC",
    }
}

// 中文注释：是什么：load_history_rows 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history_rows 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_history_rows(conn: &mut PooledConn, query: &HistoryQuery) -> AppResult<Vec<GenerationHistory>> {
    let (where_sql, params) = history_where_clause(query);
    let sql = format!(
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
            h.favorite,
            h.rule_snapshot,
            EXISTS (
                SELECT 1 FROM generation_history_assets a WHERE a.history_id = h.id
            ) AS has_media,
            CASE
                WHEN CHAR_LENGTH(h.result) > 500 THEN CONCAT(SUBSTRING(h.result, 1, 500), '...')
                ELSE h.result
            END AS result_preview,
            CHAR_LENGTH(h.result) AS result_length,
            DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
        FROM generation_history h
        LEFT JOIN material_groups g ON g.id = h.group_id
        {where_sql}
        ORDER BY {}
        "#,
        history_order_by(&query.sort_mode)
    );
    let rows: Vec<Row> = conn
        .exec(sql, Params::Positional(params))
    .map_err(|err| format!("无法读取历史记录：{err}"))?;

    Ok(rows
        .into_iter()
        .map(|mut row| {
            let rule_snapshot: Option<String> = row.take("rule_snapshot");
            GenerationHistory {
                id: row.take("id").unwrap_or_default(),
                group_id: row.take("group_id"),
                group_name: row.take("name"),
                source_label: row.take("source_label"),
                count_requested: row.take("count_requested").unwrap_or_default(),
                allow_repeat: row.take::<u8, _>("allow_repeat").unwrap_or_default() != 0,
                output_format: row.take("output_format").unwrap_or_default(),
                include_index: row.take::<u8, _>("include_index").unwrap_or_default() != 0,
                favorite: row.take::<u8, _>("favorite").unwrap_or_default() != 0,
                rule_snapshot: rule_snapshot
                    .and_then(|value| serde_json::from_str::<serde_json::Value>(&value).ok()),
                has_media: row.take::<u8, _>("has_media").unwrap_or_default() != 0,
                result_preview: row.take("result_preview").unwrap_or_default(),
                result_length: row.take("result_length").unwrap_or_default(),
                created_at: row.take("created_at").unwrap_or_default(),
            }
        })
        .collect())
}

// 中文注释：是什么：load_history_page_rows 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history_page_rows 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_history_page_rows(conn: &mut PooledConn, query: &HistoryQuery) -> AppResult<PagedResult<GenerationHistory>> {
    let (where_sql, params) = history_where_clause(query);
    let total = conn
        .exec_first::<u64, _, _>(
            format!(
                r#"
                SELECT COUNT(*)
                FROM generation_history h
                LEFT JOIN material_groups g ON g.id = h.group_id
                {where_sql}
                "#
            ),
            Params::Positional(params.clone()),
        )
        .map_err(|err| format!("无法统计历史记录：{err}"))?
        .unwrap_or_default();
    let mut page_params = params;
    page_params.push(Value::from(query.limit));
    page_params.push(Value::from(query.offset));
    let sql = format!(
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
            h.favorite,
            h.rule_snapshot,
            EXISTS (
                SELECT 1 FROM generation_history_assets a WHERE a.history_id = h.id
            ) AS has_media,
            CASE
                WHEN CHAR_LENGTH(h.result) > 500 THEN CONCAT(SUBSTRING(h.result, 1, 500), '...')
                ELSE h.result
            END AS result_preview,
            CHAR_LENGTH(h.result) AS result_length,
            DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
        FROM generation_history h
        LEFT JOIN material_groups g ON g.id = h.group_id
        {where_sql}
        ORDER BY {}
        LIMIT ? OFFSET ?
        "#,
        history_order_by(&query.sort_mode)
    );
    let rows: Vec<Row> = conn
        .exec(sql, Params::Positional(page_params))
        .map_err(|err| format!("无法读取历史分页：{err}"))?;

    let items = rows
        .into_iter()
        .map(|mut row| {
            let rule_snapshot: Option<String> = row.take("rule_snapshot");
            GenerationHistory {
                id: row.take("id").unwrap_or_default(),
                group_id: row.take("group_id"),
                group_name: row.take("name"),
                source_label: row.take("source_label"),
                count_requested: row.take("count_requested").unwrap_or_default(),
                allow_repeat: row.take::<u8, _>("allow_repeat").unwrap_or_default() != 0,
                output_format: row.take("output_format").unwrap_or_default(),
                include_index: row.take::<u8, _>("include_index").unwrap_or_default() != 0,
                favorite: row.take::<u8, _>("favorite").unwrap_or_default() != 0,
                rule_snapshot: rule_snapshot
                    .and_then(|value| serde_json::from_str::<serde_json::Value>(&value).ok()),
                has_media: row.take::<u8, _>("has_media").unwrap_or_default() != 0,
                result_preview: row.take("result_preview").unwrap_or_default(),
                result_length: row.take("result_length").unwrap_or_default(),
                created_at: row.take("created_at").unwrap_or_default(),
            }
        })
        .collect();
    Ok(paged_result(items, total, query.limit, query.offset))
}

// 中文注释：是什么：load_presets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_presets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：load_quote_groups 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_quote_groups 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
        LEFT JOIN quote_items i ON i.group_id = g.id AND i.deleted_at IS NULL
        WHERE g.deleted_at IS NULL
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

// 中文注释：是什么：load_quote_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_quote_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_quote_items(conn: &mut PooledConn) -> AppResult<Vec<QuoteItem>> {
    conn.query_map(
        r#"
        SELECT
            q.id,
            q.group_id,
            q.value,
            q.tags_json,
            q.enabled,
            q.weight,
            q.pinned,
            q.click_count,
            DATE_FORMAT(q.last_clicked_at, '%Y-%m-%d %H:%i:%s') AS last_clicked_at,
            DATE_FORMAT(q.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(q.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
        FROM quote_items q
        INNER JOIN quote_groups g ON g.id = q.group_id
        WHERE q.deleted_at IS NULL AND g.deleted_at IS NULL
        ORDER BY q.group_id ASC, q.id DESC
        "#,
        |(id, group_id, value, tags_json, enabled, weight, pinned, click_count, last_clicked_at, created_at, updated_at): (
            u64,
            u64,
            String,
            Option<String>,
            u8,
            f64,
            u8,
            u64,
            Option<String>,
            String,
            String,
        )| QuoteItem {
            id,
            group_id,
            value,
            tags: parse_json_string_array(tags_json),
            enabled: enabled != 0,
            weight,
            pinned: pinned != 0,
            click_count,
            last_clicked_at,
            created_at,
            updated_at,
        },
    )
    .map_err(|err| format!("无法读取语录：{err}"))
}

// 中文注释：是什么：load_tag_stats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_tag_stats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_tag_stats(conn: &mut PooledConn) -> AppResult<Vec<TagStat>> {
    conn.query_map(
        r#"
        SELECT
            t.name,
            CAST(SUM(CASE WHEN it.target_type = 'material' AND mi.id IS NOT NULL THEN 1 ELSE 0 END) AS UNSIGNED) AS material_count,
            CAST(SUM(CASE WHEN it.target_type = 'quote' AND qi.id IS NOT NULL THEN 1 ELSE 0 END) AS UNSIGNED) AS quote_count
        FROM tags t
        LEFT JOIN item_tags it ON it.tag_id = t.id
        LEFT JOIN material_items mi ON mi.id = it.item_id AND it.target_type = 'material' AND mi.deleted_at IS NULL
        LEFT JOIN material_groups mg ON mg.id = mi.group_id AND mg.deleted_at IS NULL
        LEFT JOIN quote_items qi ON qi.id = it.item_id AND it.target_type = 'quote' AND qi.deleted_at IS NULL
        LEFT JOIN quote_groups qg ON qg.id = qi.group_id AND qg.deleted_at IS NULL
        WHERE (it.target_type = 'material' AND mg.id IS NOT NULL)
           OR (it.target_type = 'quote' AND qg.id IS NOT NULL)
        GROUP BY t.id, t.name
        HAVING material_count > 0 OR quote_count > 0
        ORDER BY material_count + quote_count DESC, t.name ASC
        LIMIT 200
        "#,
        |(name, material_count, quote_count)| TagStat {
            name,
            material_count,
            quote_count,
        },
    )
    .map_err(|err| format!("无法读取标签统计：{err}"))
}

// 中文注释：是什么：quote_group_exists 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 quote_group_exists 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn quote_group_exists(conn: &mut PooledConn, group_id: u64) -> AppResult<bool> {
    let count = conn
        .exec_first::<u64, _, _>(
            "SELECT COUNT(*) FROM quote_groups WHERE id = :id AND deleted_at IS NULL",
            params! { "id" => group_id },
        )
        .map_err(|err| format!("无法读取语录库：{err}"))?
        .unwrap_or(0);
    Ok(count > 0)
}

// 中文注释：是什么：quote_group_id 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 quote_group_id 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn quote_group_id(conn: &mut PooledConn, quote_id: u64) -> AppResult<u64> {
    conn.exec_first::<u64, _, _>(
        r#"
        SELECT q.group_id
        FROM quote_items q
        INNER JOIN quote_groups g ON g.id = q.group_id
        WHERE q.id = :id AND q.deleted_at IS NULL AND g.deleted_at IS NULL
        "#,
        params! { "id" => quote_id },
    )
    .map_err(|err| format!("无法读取语录：{err}"))?
    .ok_or_else(|| "语录不存在".to_string())
}

// 中文注释：是什么：memory_review_select_sql 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memory_review_select_sql 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
            h.output_format,
            h.include_index,
            p.state AS memory_state,
            p.difficulty,
            p.stability_days,
            p.desired_retention,
            p.review_count,
            p.lapse_count,
            p.algorithm_version,
            ROUND(
                100 * POW(
                    1 + {MEMORY_FORGETTING_FACTOR} * (
                        GREATEST(0, TIMESTAMPDIFF(SECOND, COALESCE(p.last_reviewed_at, p.created_at), NOW())) / 86400
                    ) / LEAST({MAX_MEMORY_STABILITY_DAYS}, GREATEST(0.05, p.stability_days)),
                    -0.5
                ),
                1
            ) AS retrievability,
            l.rating,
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
        LEFT JOIN memory_review_logs l ON l.review_id = r.id AND l.undone = 0
        WHERE p.enabled = 1 {where_sql}
        {order_sql}
        {limit_sql}
        "#
    )
}

// 中文注释：是什么：memory_review_from_row 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memory_review_from_row 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
        output_format: row.take("output_format").unwrap_or_default(),
        include_index: row.take::<u8, _>("include_index").unwrap_or_default() != 0,
        memory_state: row.take("memory_state").unwrap_or_default(),
        difficulty: row.take("difficulty").unwrap_or_default(),
        stability_days: row.take("stability_days").unwrap_or_default(),
        desired_retention: row.take("desired_retention").unwrap_or_default(),
        review_count: row.take("review_count").unwrap_or_default(),
        lapse_count: row.take("lapse_count").unwrap_or_default(),
        algorithm_version: row.take("algorithm_version").unwrap_or_default(),
        retrievability: row.take("retrievability").unwrap_or_default(),
        rating: row.take::<Option<String>, _>("rating").unwrap_or(None),
        result_preview: row.take("result_preview").unwrap_or_default(),
        result_length: row.take("result_length").unwrap_or_default(),
        history_created_at: row.take("history_created_at").unwrap_or_default(),
    }
}

// 中文注释：是什么：load_memory_reviews 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_memory_reviews 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_memory_reviews(conn: &mut PooledConn, sql: String) -> AppResult<Vec<MemoryReview>> {
    conn.query::<Row, _>(sql)
        .map(|rows| rows.into_iter().map(memory_review_from_row).collect())
        .map_err(|err| format!("无法读取记忆复习：{err}"))
}

// 中文注释：是什么：load_memory_reviews_with_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_memory_reviews_with_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：create_memory_plan_for_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_memory_plan_for_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn create_memory_plan_for_history(
    conn: &mut PooledConn,
    history_id: u64,
    desired_retention: f64,
) -> AppResult<()> {
    conn.exec_drop(
        r#"
        INSERT IGNORE INTO memory_plans
            (history_id, desired_retention, due_at, algorithm_version)
        SELECT :history_id, :desired_retention, DATE_ADD(created_at, INTERVAL 10 MINUTE), :algorithm_version
        FROM generation_history WHERE id = :history_id
        "#,
        params! {
            "history_id" => history_id,
            "desired_retention" => normalize_desired_retention(desired_retention),
            "algorithm_version" => MEMORY_ALGORITHM_VERSION,
        },
    )
    .map_err(|err| format!("无法创建记忆计划：{err}"))?;
    let created = conn.affected_rows() > 0;

    let plan_id = conn
        .exec_first::<u64, _, _>(
            "SELECT id FROM memory_plans WHERE history_id = :history_id",
            params! { "history_id" => history_id },
        )
        .map_err(|err| format!("无法读取记忆计划：{err}"))?
        .ok_or_else(|| "无法创建记忆计划".to_string())?;

    if created {
        conn.exec_drop(
            r#"
            INSERT INTO memory_reviews
                (plan_id, history_id, stage, interval_minutes, interval_label, due_at)
            SELECT :plan_id, :history_id, 1, 10, '10 分钟',
                DATE_ADD(created_at, INTERVAL 10 MINUTE)
            FROM generation_history
            WHERE id = :history_id
            "#,
            params! {
                "plan_id" => plan_id,
                "history_id" => history_id,
            },
        )
        .map_err(|err| format!("无法创建记忆复习节点：{err}"))?;
    }

    Ok(())
}

// 中文注释：是什么：backfill_memory_plan_records 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backfill_memory_plan_records 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

    let settings = load_settings(conn)?;
    for history_id in &ids {
        create_memory_plan_for_history(conn, *history_id, settings.memory_desired_retention)?;
    }

    Ok(ids.len() as u64)
}

// 中文注释：是什么：load_memory_data 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_memory_data 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn load_memory_data(conn: &mut PooledConn, settings: &AppSettings) -> AppResult<MemoryData> {
    if !settings.memory_enabled {
        return Ok(MemoryData::default());
    }

    let limit = normalize_daily_review_limit(settings.memory_max_daily_reviews);
    let due_reviews = load_memory_reviews(
        conn,
        memory_review_select_sql(
            r#"AND r.status IN ('pending', 'postponed')
                AND COALESCE(r.postponed_until, r.due_at) <= NOW()
                AND r.id = (
                    SELECT r2.id FROM memory_reviews r2
                    WHERE r2.plan_id = r.plan_id AND r2.status IN ('pending', 'postponed')
                    ORDER BY COALESCE(r2.postponed_until, r2.due_at) ASC, r2.id ASC LIMIT 1
                )"#,
            "ORDER BY p.lapse_count DESC, COALESCE(r.postponed_until, r.due_at) ASC",
            &format!("LIMIT {limit}"),
        ),
    )?;
    let upcoming_reviews = load_memory_reviews(
        conn,
        memory_review_select_sql(
            r#"AND r.status IN ('pending', 'postponed')
                AND COALESCE(r.postponed_until, r.due_at) > NOW()
                AND r.id = (
                    SELECT r2.id FROM memory_reviews r2
                    WHERE r2.plan_id = r.plan_id AND r2.status IN ('pending', 'postponed')
                    ORDER BY COALESCE(r2.postponed_until, r2.due_at) ASC, r2.id ASC LIMIT 1
                )"#,
            "ORDER BY COALESCE(r.postponed_until, r.due_at) ASC, r.stage ASC",
            "LIMIT 20",
        ),
    )?;

    let notify_time = normalize_notify_time(&settings.memory_notify_time);
    let totals = conn
        .exec_first::<(u64, u64, u64, u64, u64, u64, u64, u64, u64, String, u8), _, _>(
            r#"
            SELECT
                (SELECT COUNT(*) FROM memory_plans WHERE enabled = 1) AS total_plans,
                (SELECT COUNT(*) FROM memory_review_logs WHERE undone = 0) AS total_reviews,
                (SELECT COUNT(*) FROM memory_review_logs WHERE undone = 0) AS reviewed_count,
                (SELECT COUNT(DISTINCT r.plan_id) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1 AND r.status IN ('pending', 'postponed')) AS pending_count,
                (SELECT COUNT(DISTINCT r.plan_id) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1 AND r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) <= NOW()) AS due_count,
                (SELECT COUNT(DISTINCT r.plan_id) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1 AND r.status IN ('pending', 'postponed') AND COALESCE(r.postponed_until, r.due_at) < CURDATE()) AS overdue_count,
                (SELECT COUNT(DISTINCT r.plan_id) FROM memory_reviews r INNER JOIN memory_plans p ON p.id = r.plan_id WHERE p.enabled = 1 AND r.status IN ('pending', 'postponed') AND DATE(COALESCE(r.postponed_until, r.due_at)) = CURDATE()) AS today_due_count,
                (SELECT COUNT(*) FROM memory_plans WHERE enabled = 1 AND lapse_count >= 5) AS leech_count,
                (SELECT COALESCE(ROUND(100 * AVG(rating <> 'again')), 0) FROM memory_review_logs WHERE undone = 0) AS recall_rate,
                DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS notification_date,
                NOW() >= STR_TO_DATE(CONCAT(CURDATE(), ' ', :notify_time), '%Y-%m-%d %H:%i') AS after_notify_time
            "#,
            params! { "notify_time" => notify_time },
        )
        .map_err(|err| format!("无法读取记忆统计：{err}"))?
        .unwrap_or((0, 0, 0, 0, 0, 0, 0, 0, 0, String::new(), 0));

    let (
        total_plans,
        total_reviews,
        reviewed_count,
        pending_count,
        due_count,
        overdue_count,
        today_due_count,
        leech_count,
        recall_rate,
        notification_date,
        after_notify_time,
    ) = totals;

    let day_counts = conn
        .query_map(
            r#"
            SELECT
                DATE_FORMAT(day_date, '%Y-%m-%d') AS date,
                COUNT(DISTINCT plan_id) AS count
            FROM (
                SELECT r.plan_id, DATE(COALESCE(r.postponed_until, r.due_at)) AS day_date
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
            leech_count,
            recall_rate,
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

// 中文注释：是什么：connected_app_data 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 connected_app_data 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn connected_app_data(config: DbConfig, requested_group_id: Option<u64>) -> AppResult<AppData> {
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    let settings = load_settings(&mut conn)?;
    let active_group_id = resolve_active_group_id(&mut conn, requested_group_id, &settings)?;
    let groups = load_groups(&mut conn)?;
    let material_page = load_material_page_rows(
        &mut conn,
        &normalize_material_query(
            active_group_id,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
        ),
    )?;
    let history_page = load_history_page_rows(
        &mut conn,
        &normalize_history_query(
            Some("current".to_string()),
            active_group_id,
            None,
            None,
            None,
            None,
            None,
            None,
        ),
    )?;
    let items = material_page.items.clone();
    let history = history_page.items.clone();
    let presets = load_presets(&mut conn)?;
    let quote_groups = load_quote_groups(&mut conn)?;
    let quote_items = load_quote_items(&mut conn)?;
    let tag_stats = load_tag_stats(&mut conn)?;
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
        material_page: Some(material_page.meta()),
        history_page: Some(history_page.meta()),
        presets,
        quote_groups,
        quote_items,
        tag_stats,
        memory,
    })
}

// 中文注释：是什么：app_data 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 app_data 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
            material_page: None,
            history_page: None,
            presets: Vec::new(),
            quote_groups: Vec::new(),
            quote_items: Vec::new(),
            tag_stats: Vec::new(),
            memory: MemoryData::default(),
        },
    }
}

// 中文注释：是什么：non_empty_name 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 non_empty_name 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn non_empty_name(value: &str, field: &str) -> AppResult<String> {
    let name = value.trim();
    if name.is_empty() {
        return Err(format!("{field}不能为空"));
    }
    Ok(name.to_string())
}

// 中文注释：是什么：parse_lines 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parse_lines 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn parse_lines(raw_text: &str) -> Vec<String> {
    raw_text
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(ToString::to_string)
        .collect()
}

// 中文注释：是什么：unique_group_name 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 unique_group_name 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：create_backup_data 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_backup_data 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn create_backup_data(app: &AppHandle, conn: &mut PooledConn) -> AppResult<BackupData> {
    let settings = load_settings(conn)?;
    let estimated_asset_bytes = conn
        .query_first::<u64, _>(
            r#"
            SELECT COALESCE(SUM(file_size), 0)
            FROM (
                SELECT file_path, MAX(file_size) AS file_size FROM (
                    SELECT ma.file_path, ma.file_size
                    FROM material_assets ma
                    INNER JOIN material_items mi ON mi.id = ma.item_id AND mi.deleted_at IS NULL
                    INNER JOIN material_groups mg ON mg.id = mi.group_id AND mg.deleted_at IS NULL
                    UNION ALL
                    SELECT gha.file_path, gha.file_size
                    FROM generation_history_assets gha
                    INNER JOIN generation_history h ON h.id = gha.history_id AND h.deleted_at IS NULL
                    UNION ALL
                    SELECT file_path, file_size FROM background_assets
                ) asset_files
                GROUP BY file_path
            ) unique_files
            "#,
        )
        .map_err(|err| format!("无法统计备份图片：{err}"))?
        .unwrap_or(0);
    let backup_asset_limit = backup_asset_limit_bytes();
    if estimated_asset_bytes > backup_asset_limit {
        return Err(format!(
            "图片数据超过 {}，请分批导出素材或先清理不需要的图片",
            format_bytes(backup_asset_limit)
        ));
    }
    let exported_at = conn
        .query_first::<String, _>("SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s')")
        .map_err(|err| format!("无法读取当前时间：{err}"))?
        .unwrap_or_else(|| "1970-01-01 00:00:00".to_string());
    let mut warnings = Vec::new();
    let mut file_cache: HashMap<String, Option<String>> = HashMap::new();
    let mut asset_bytes = 0u64;

    let groups: Vec<(u64, String, Option<String>)> = conn
        .query("SELECT id, name, display_config_json FROM material_groups WHERE deleted_at IS NULL ORDER BY id ASC")
        .map_err(|err| format!("无法读取素材库：{err}"))?;
    let items: Vec<(
        u64,
        u64,
        String,
        Option<String>,
        String,
        Option<String>,
        u8,
        f64,
        Option<String>,
    )> = conn
        .query(
            r#"
            SELECT mi.id, mi.group_id, mi.item_type, mi.title, mi.value, mi.tags_json, mi.enabled, mi.weight, mi.content_hash
            FROM material_items mi
            INNER JOIN material_groups mg ON mg.id = mi.group_id AND mg.deleted_at IS NULL
            WHERE mi.deleted_at IS NULL
            ORDER BY mi.group_id ASC, mi.id ASC
            "#,
        )
        .map_err(|err| format!("无法读取素材：{err}"))?;
    let assets: Vec<(u64, String, String, String, u64, Option<String>, u64)> = conn
        .query(
            r#"
            SELECT ma.item_id, ma.file_name, ma.file_path, ma.mime_type, ma.file_size, ma.content_hash, ma.sort_order
            FROM material_assets ma
            INNER JOIN material_items mi ON mi.id = ma.item_id AND mi.deleted_at IS NULL
            INNER JOIN material_groups mg ON mg.id = mi.group_id AND mg.deleted_at IS NULL
            ORDER BY ma.item_id ASC, ma.sort_order ASC, ma.id ASC
            "#,
        )
        .map_err(|err| format!("无法读取素材图片：{err}"))?;
    let background_rows: Vec<Row> = conn
        .query(
            r#"
            SELECT id, title, file_name, file_path, mime_type, file_size, content_hash,
                palette_json, tags_json, weight, enabled, motion_preset,
                DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM background_assets
            ORDER BY id ASC
            "#,
        )
        .map_err(|err| format!("无法读取背景图库：{err}"))?;

    let mut assets_by_item: HashMap<u64, Vec<BackupAsset>> = HashMap::new();
    for (item_id, file_name, file_path, mime_type, file_size, content_hash, sort_order) in assets {
        if let Some(asset) = load_backup_asset(
            app,
            file_name,
            file_path,
            mime_type,
            file_size,
            content_hash,
            sort_order,
            &mut file_cache,
            &mut warnings,
            &mut asset_bytes,
        ) {
            assets_by_item.entry(item_id).or_default().push(asset);
        }
    }

    let mut background_assets = Vec::new();
    for row in background_rows {
        let id = row.get::<u64, _>("id").unwrap_or_default();
        if let Some(asset) = load_backup_asset(
            app,
            row_string(&row, "file_name"),
            row_string(&row, "file_path"),
            row_string(&row, "mime_type"),
            row.get("file_size").unwrap_or_default(),
            row_opt_string(&row, "content_hash"),
            0,
            &mut file_cache,
            &mut warnings,
            &mut asset_bytes,
        ) {
            background_assets.push(BackupBackgroundAsset {
                backup_id: Some(format!("background-{id}")),
                asset,
                title: optional_title(row_opt_string(&row, "title")),
                palette: normalize_background_palette(parse_json_object_value(row_opt_string(&row, "palette_json"))),
                tags: parse_json_string_array(row_opt_string(&row, "tags_json")),
                enabled: row.get::<u8, _>("enabled").unwrap_or(1) != 0,
                weight: normalized_weight(row.get("weight").unwrap_or(1.0)),
                motion_preset: normalize_background_motion_preset(row_opt_string(&row, "motion_preset")),
                created_at: row_opt_string(&row, "created_at"),
                updated_at: row_opt_string(&row, "updated_at"),
            });
        }
    }

    let mut items_by_group: HashMap<u64, Vec<BackupItem>> = HashMap::new();
    let mut item_id_to_backup_id: HashMap<u64, String> = HashMap::new();
    for (id, group_id, item_type, title, value, tags_json, enabled, weight, content_hash) in items {
        let backup_id = format!("item-{id}");
        item_id_to_backup_id.insert(id, backup_id.clone());
        items_by_group
            .entry(group_id)
            .or_default()
            .push(BackupItem {
                backup_id: Some(backup_id),
                item_type,
                title,
                value,
                tags: parse_json_string_array(tags_json),
                enabled: enabled != 0,
                weight: normalized_weight(weight),
                content_hash,
                assets: assets_by_item.remove(&id).unwrap_or_default(),
            });
    }

    let default_group_name = groups
        .iter()
        .find(|(id, _, _)| Some(*id) == settings.default_group_id)
        .map(|(_, name, _)| name.clone());

    let backup_groups = groups
        .iter()
        .map(|(id, name, display_config_json)| BackupGroup {
            backup_id: Some(format!("group-{id}")),
            name: name.clone(),
            display_config: parse_group_display_config(display_config_json.clone()),
            items: items_by_group.remove(id).unwrap_or_default(),
        })
        .collect();

    let history_asset_rows: Vec<(u64, u64, String, String, String, u64, u64)> = conn
        .query(
            r#"
            SELECT gha.id, gha.history_id, gha.file_name, gha.file_path, gha.mime_type, gha.file_size, gha.sort_order
            FROM generation_history_assets gha
            INNER JOIN generation_history h ON h.id = gha.history_id AND h.deleted_at IS NULL
            ORDER BY gha.history_id ASC, gha.source_item_id ASC, gha.sort_order ASC, gha.id ASC
            "#,
        )
        .map_err(|err| format!("无法读取历史图片：{err}"))?;
    let history_assets_by_id = history_asset_rows
        .into_iter()
        .map(|(id, history_id, file_name, file_path, mime_type, file_size, sort_order)| {
            (id, (history_id, file_name, file_path, mime_type, file_size, sort_order))
        })
        .collect::<HashMap<_, _>>();
    let history_rows: Vec<(u64, Option<String>, Option<String>, u64, u8, String, u8, String, Option<String>, Option<String>, u8, String)> = conn
        .query(
            r#"
            SELECT h.id, g.name, h.source_label, h.count_requested, h.allow_repeat,
                h.output_format, h.include_index, h.result, h.result_payload,
                h.rule_snapshot, h.favorite,
                DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
            FROM generation_history h
            LEFT JOIN material_groups g ON g.id = h.group_id
            WHERE h.deleted_at IS NULL
            ORDER BY h.created_at ASC, h.id ASC
            "#,
        )
        .map_err(|err| format!("无法读取历史记录：{err}"))?;
    let mut history_id_to_backup_id = HashMap::new();
    let mut history = Vec::new();
    for (history_id, group_name, source_label, count_requested, allow_repeat, output_format, include_index, result, result_payload, rule_snapshot, favorite, created_at) in history_rows {
        let backup_id = format!("history-{history_id}");
        history_id_to_backup_id.insert(history_id, backup_id.clone());
        let mut result_item_keys = Vec::new();
        let mut media = None;
        if let Some(raw_payload) = result_payload {
            match serde_json::from_str::<HistoryMediaPayload>(&raw_payload) {
                Ok(payload) => {
                    result_item_keys = payload
                        .sequence
                        .iter()
                        .filter_map(|item_id| item_id_to_backup_id.get(item_id).cloned())
                        .collect();
                    let mut source_key_by_item_id = HashMap::new();
                    let mut media_items = Vec::new();
                    for item_id in payload.sequence.iter().copied().collect::<HashSet<_>>() {
                        let Some(item) = payload.items.get(&item_id.to_string()) else { continue };
                        let source_key = format!("history-{history_id}-item-{item_id}");
                        source_key_by_item_id.insert(item_id, source_key.clone());
                        let mut media_assets = Vec::new();
                        for asset_id in &item.asset_ids {
                            let Some((_, file_name, file_path, mime_type, file_size, sort_order)) =
                                history_assets_by_id.get(asset_id).cloned()
                            else { continue };
                            if let Some(asset) = load_backup_asset(
                                app,
                                file_name,
                                file_path,
                                mime_type,
                                file_size,
                                None,
                                sort_order,
                                &mut file_cache,
                                &mut warnings,
                                &mut asset_bytes,
                            ) {
                                media_assets.push(asset);
                            }
                        }
                        media_items.push(BackupHistoryMediaItem {
                            source_key,
                            item_type: item.item_type.clone(),
                            title: item.title.clone(),
                            text: item.text.clone(),
                            assets: media_assets,
                        });
                    }
                    media = Some(BackupHistoryMedia {
                        sequence: payload
                            .sequence
                            .iter()
                            .filter_map(|item_id| source_key_by_item_id.get(item_id).cloned())
                            .collect(),
                        items: media_items,
                    });
                }
                Err(_) => warnings.push(format!(
                    "历史媒体数据无法解析：{}",
                    source_label.as_deref().or(group_name.as_deref()).unwrap_or("未知历史")
                )),
            }
        }
        history.push(BackupHistory {
            backup_id: Some(backup_id),
            group_name,
            source_label,
            count_requested,
            allow_repeat: allow_repeat != 0,
            output_format,
            include_index: include_index != 0,
            result,
            result_item_keys,
            media,
            favorite: favorite != 0,
            rule_snapshot: rule_snapshot.and_then(|value| serde_json::from_str(&value).ok()),
            created_at,
        });
    }

    let quote_groups_rows: Vec<(u64, String)> = conn
        .query("SELECT id, name FROM quote_groups WHERE deleted_at IS NULL ORDER BY id ASC")
        .map_err(|err| format!("无法读取语录库：{err}"))?;
    let quote_items_rows: Vec<(u64, String, Option<String>, u8, f64, u8, u64, Option<String>)> = conn
        .query(
            r#"
            SELECT qi.group_id, qi.value, qi.tags_json, qi.enabled, qi.weight, qi.pinned, qi.click_count,
                DATE_FORMAT(qi.last_clicked_at, '%Y-%m-%d %H:%i:%s') AS last_clicked_at
            FROM quote_items qi
            INNER JOIN quote_groups qg ON qg.id = qi.group_id AND qg.deleted_at IS NULL
            WHERE qi.deleted_at IS NULL
            ORDER BY qi.group_id ASC, qi.id ASC
            "#,
        )
        .map_err(|err| format!("无法读取语录：{err}"))?;
    let mut quote_items_by_group: HashMap<u64, Vec<BackupQuoteItem>> = HashMap::new();
    for (group_id, value, tags_json, enabled, weight, pinned, click_count, last_clicked_at) in quote_items_rows {
        quote_items_by_group.entry(group_id).or_default().push(BackupQuoteItem {
            value,
            tags: parse_json_string_array(tags_json),
            enabled: enabled != 0,
            weight,
            pinned: pinned != 0,
            click_count,
            last_clicked_at,
        });
    }
    let quote_groups = quote_groups_rows
        .into_iter()
        .map(|(id, name)| BackupQuoteGroup {
            name,
            items: quote_items_by_group.remove(&id).unwrap_or_default(),
        })
        .collect();

    let plan_rows: Vec<Row> = conn.query("SELECT mp.id, mp.history_id, mp.enabled, mp.state, mp.difficulty, mp.stability_days, mp.desired_retention, mp.review_count, mp.lapse_count, DATE_FORMAT(mp.last_reviewed_at, '%Y-%m-%d %H:%i:%s') AS last_reviewed_at, DATE_FORMAT(mp.due_at, '%Y-%m-%d %H:%i:%s') AS due_at, mp.algorithm_version, DATE_FORMAT(mp.created_at, '%Y-%m-%d %H:%i:%s') AS created_at, DATE_FORMAT(mp.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at FROM memory_plans mp INNER JOIN generation_history h ON h.id = mp.history_id AND h.deleted_at IS NULL ORDER BY mp.id ASC").map_err(|err| format!("无法读取记忆计划：{err}"))?;
    let review_rows: Vec<Row> = conn.query("SELECT mr.id, mr.plan_id, mr.history_id, mr.stage, mr.interval_minutes, mr.interval_label, DATE_FORMAT(mr.due_at, '%Y-%m-%d %H:%i:%s') AS due_at, mr.status, DATE_FORMAT(mr.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at, DATE_FORMAT(mr.postponed_until, '%Y-%m-%d %H:%i:%s') AS postponed_until, DATE_FORMAT(mr.created_at, '%Y-%m-%d %H:%i:%s') AS created_at, DATE_FORMAT(mr.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at FROM memory_reviews mr INNER JOIN generation_history h ON h.id = mr.history_id AND h.deleted_at IS NULL ORDER BY mr.id ASC").map_err(|err| format!("无法读取记忆节点：{err}"))?;
    let log_rows: Vec<Row> = conn.query("SELECT mrl.id, mrl.request_id, mrl.plan_id, mrl.review_id, mrl.next_review_id, mrl.history_id, mrl.rating, mrl.elapsed_days, mrl.previous_state, mrl.previous_difficulty, mrl.previous_stability_days, mrl.previous_review_count, mrl.previous_lapse_count, DATE_FORMAT(mrl.previous_due_at, '%Y-%m-%d %H:%i:%s') AS previous_due_at, mrl.next_state, mrl.next_difficulty, mrl.next_stability_days, DATE_FORMAT(mrl.next_due_at, '%Y-%m-%d %H:%i:%s') AS next_due_at, mrl.undone, DATE_FORMAT(mrl.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at FROM memory_review_logs mrl INNER JOIN generation_history h ON h.id = mrl.history_id AND h.deleted_at IS NULL ORDER BY mrl.id ASC").map_err(|err| format!("无法读取记忆日志：{err}"))?;
    let plan_id_to_backup_id = plan_rows.iter().filter_map(|row| row.get::<u64, _>("id").map(|id| (id, format!("memory-plan-{id}")))).collect::<HashMap<_, _>>();
    let review_id_to_backup_id = review_rows.iter().filter_map(|row| row.get::<u64, _>("id").map(|id| (id, format!("memory-review-{id}")))).collect::<HashMap<_, _>>();
    let memory_plans = plan_rows.into_iter().filter_map(|row| {
        let id = row.get::<u64, _>("id")?;
        let history_id = row.get::<u64, _>("history_id")?;
        Some(BackupMemoryPlan {
            backup_id: plan_id_to_backup_id.get(&id)?.clone(),
            history_backup_id: history_id_to_backup_id.get(&history_id)?.clone(),
            enabled: row.get::<u8, _>("enabled").unwrap_or(1) != 0,
            state: row.get("state").unwrap_or_else(|| "learning".to_string()),
            difficulty: row.get("difficulty").unwrap_or(5.0),
            stability_days: row.get("stability_days").unwrap_or(1.0),
            desired_retention: row.get("desired_retention").unwrap_or(0.9),
            review_count: row.get("review_count").unwrap_or(0),
            lapse_count: row.get("lapse_count").unwrap_or(0),
            last_reviewed_at: row.get("last_reviewed_at"),
            due_at: row.get("due_at"),
            algorithm_version: row.get("algorithm_version").unwrap_or_else(|| MEMORY_ALGORITHM_VERSION.to_string()),
            created_at: row.get("created_at").unwrap_or_else(|| exported_at.clone()),
            updated_at: row.get("updated_at").unwrap_or_else(|| exported_at.clone()),
        })
    }).collect();
    let memory_reviews = review_rows.into_iter().filter_map(|row| {
        let id = row.get::<u64, _>("id")?;
        let plan_id = row.get::<u64, _>("plan_id")?;
        let history_id = row.get::<u64, _>("history_id")?;
        Some(BackupMemoryReview {
            backup_id: review_id_to_backup_id.get(&id)?.clone(),
            plan_backup_id: plan_id_to_backup_id.get(&plan_id)?.clone(),
            history_backup_id: history_id_to_backup_id.get(&history_id)?.clone(),
            stage: row.get("stage").unwrap_or(1),
            interval_minutes: row.get("interval_minutes").unwrap_or(10),
            interval_label: row.get("interval_label").unwrap_or_else(|| "10 分钟".to_string()),
            due_at: row.get("due_at")?,
            status: row.get("status").unwrap_or_else(|| "pending".to_string()),
            reviewed_at: row.get("reviewed_at"),
            postponed_until: row.get("postponed_until"),
            created_at: row.get("created_at").unwrap_or_else(|| exported_at.clone()),
            updated_at: row.get("updated_at").unwrap_or_else(|| exported_at.clone()),
        })
    }).collect();
    let memory_review_logs = log_rows.into_iter().filter_map(|row| {
        let plan_id = row.get::<u64, _>("plan_id")?;
        let history_id = row.get::<u64, _>("history_id")?;
        Some(BackupMemoryReviewLog {
            request_id: row.get("request_id")?,
            plan_backup_id: plan_id_to_backup_id.get(&plan_id)?.clone(),
            review_backup_id: row.get::<u64, _>("review_id").and_then(|id| review_id_to_backup_id.get(&id).cloned()),
            next_review_backup_id: row.get::<u64, _>("next_review_id").and_then(|id| review_id_to_backup_id.get(&id).cloned()),
            history_backup_id: history_id_to_backup_id.get(&history_id)?.clone(),
            rating: row.get("rating")?,
            elapsed_days: row.get("elapsed_days").unwrap_or(0.0),
            previous_state: row.get("previous_state")?,
            previous_difficulty: row.get("previous_difficulty").unwrap_or(5.0),
            previous_stability_days: row.get("previous_stability_days").unwrap_or(1.0),
            previous_review_count: row.get("previous_review_count").unwrap_or(0),
            previous_lapse_count: row.get("previous_lapse_count").unwrap_or(0),
            previous_due_at: row.get("previous_due_at"),
            next_state: row.get("next_state")?,
            next_difficulty: row.get("next_difficulty").unwrap_or(5.0),
            next_stability_days: row.get("next_stability_days").unwrap_or(1.0),
            next_due_at: row.get("next_due_at")?,
            undone: row.get::<u8, _>("undone").unwrap_or(0) != 0,
            reviewed_at: row.get("reviewed_at")?,
        })
    }).collect();
    let presets = load_presets(conn)?;

    Ok(BackupData {
        version: 4,
        exported_at,
        asset_bytes,
        warnings,
        default_group_name,
        settings,
        groups: backup_groups,
        background_assets,
        quote_groups,
        presets,
        history,
        memory_plans,
        memory_reviews,
        memory_review_logs,
    })
}

// 中文注释：是什么：restore_backup_data 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restore_backup_data 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn restore_backup_data(
    app: &AppHandle,
    conn: &mut PooledConn,
    backup: BackupData,
) -> AppResult<Option<u64>> {
    let BackupData {
        version,
        default_group_name,
        settings: backup_settings,
        groups: backup_groups,
        background_assets: backup_background_assets,
        quote_groups,
        presets,
        history: backup_history,
        memory_plans,
        memory_reviews,
        memory_review_logs,
        ..
    } = backup;
    let old_file_paths: Vec<String> = conn
        .query_map(
            r#"
            SELECT file_path FROM material_assets
            UNION
            SELECT thumbnail_path AS file_path FROM material_assets WHERE thumbnail_path IS NOT NULL
            UNION
            SELECT file_path FROM generation_history_assets
            UNION
            SELECT thumbnail_path AS file_path FROM generation_history_assets WHERE thumbnail_path IS NOT NULL
            UNION
            SELECT file_path FROM background_assets
            UNION
            SELECT thumbnail_path AS file_path FROM background_assets WHERE thumbnail_path IS NOT NULL
            "#,
            |file_path| file_path,
        )
        .map_err(|err| format!("无法读取旧图片：{err}"))?;
    let mut written_file_paths: Vec<String> = Vec::new();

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
        conn.query_drop("DELETE FROM background_assets")
            .map_err(|err| format!("无法清空背景图库：{err}"))?;
        if version >= 3 {
            conn.query_drop("DELETE FROM quote_items")
                .map_err(|err| format!("无法清空语录：{err}"))?;
            conn.query_drop("DELETE FROM quote_groups")
                .map_err(|err| format!("无法清空语录库：{err}"))?;
        }

        let mut used_names = HashSet::new();
        let mut group_name_to_id: HashMap<String, u64> = HashMap::new();
        let mut item_key_to_id: HashMap<String, u64> = HashMap::new();
        let mut history_key_to_id: HashMap<String, u64> = HashMap::new();
        let mut first_group_id = None;
        let groups = if backup_groups.is_empty() {
            vec![BackupGroup {
                backup_id: None,
                name: "默认素材库".to_string(),
                display_config: MaterialGroupDisplayConfig::default(),
                items: Vec::new(),
            }]
        } else {
            backup_groups
        };

        for group in groups {
            let original_name = group.name.clone();
            let group_name = unique_group_name(&original_name, &mut used_names)?;
            let display_config = normalize_group_display_config(group.display_config.clone());
            let display_config_json = serde_json::to_string(&display_config)
                .map_err(|err| format!("无法保存素材库展示配置：{err}"))?;
            conn.exec_drop(
                "INSERT INTO material_groups (name, display_config_json) VALUES (:name, :display_config_json)",
                params! { "name" => &group_name, "display_config_json" => display_config_json },
            )
            .map_err(|err| format!("无法恢复素材库：{err}"))?;
            let group_id = conn.last_insert_id();
            if first_group_id.is_none() {
                first_group_id = Some(group_id);
            }
            group_name_to_id.insert(original_name.clone(), group_id);
            group_name_to_id.insert(group_name, group_id);
            if let Some(backup_id) = group.backup_id.as_deref().map(str::trim).filter(|value| !value.is_empty()) {
                group_name_to_id.insert(backup_id.to_string(), group_id);
            }

            for (item_index, item) in group.items.into_iter().enumerate() {
                let fallback_value = item
                    .assets
                    .iter()
                    .map(|asset| asset.file_name.trim())
                    .filter(|value| !value.is_empty())
                    .collect::<Vec<_>>()
                    .join("\n");
                let value = item.value.trim();
                let restored_value = if value.is_empty() {
                    fallback_value
                } else {
                    value.to_string()
                };
                if restored_value.is_empty() && item.assets.is_empty() {
                    continue;
                }
                conn.exec_drop(
                    "INSERT INTO material_items (group_id, item_type, title, value, tags_json, enabled, weight, content_hash) VALUES (:group_id, :item_type, :title, :value, :tags_json, :enabled, :weight, :content_hash)",
                    params! {
                        "group_id" => group_id,
                        "item_type" => if item.item_type.trim().is_empty() { "text" } else { item.item_type.trim() },
                        "title" => item.title.as_deref().map(str::trim).filter(|value| !value.is_empty()),
                        "value" => &restored_value,
                        "tags_json" => backup_tags_json(&item.tags, &[item.title.as_deref().unwrap_or(""), &restored_value]),
                        "enabled" => if item.enabled { 1 } else { 0 },
                        "weight" => normalized_weight(item.weight),
                        "content_hash" => item.content_hash.as_deref().map(str::trim).filter(|value| !value.is_empty()),
                    },
                )
                .map_err(|err| format!("无法恢复素材：{err}"))?;
                let item_id = conn.last_insert_id();
                let backup_id = item
                    .backup_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| format!("legacy-{original_name}-{item_index}"));
                item_key_to_id.insert(backup_id, item_id);

                for (asset_index, asset) in item.assets.iter().enumerate() {
                    if asset.data_base64.trim().is_empty() {
                        continue;
                    }
                    let sort_order = if asset.sort_order > 0 {
                        asset.sort_order
                    } else {
                        asset_index as u64
                    };
                    let stored = save_restored_material_asset(
                        app,
                        asset,
                        sort_order,
                        (item_id * 1000) + asset_index as u64,
                    )?;
                    written_file_paths.push(stored.file_path.clone());
                    conn.exec_drop(
                        "INSERT INTO material_assets (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash, source_meta_json, sort_order) VALUES (:item_id, 'image', :file_name, :file_path, :mime_type, :file_size, :content_hash, :source_meta_json, :sort_order)",
                        params! {
                            "item_id" => item_id,
                            "file_name" => stored.file_name,
                            "file_path" => stored.file_path,
                            "mime_type" => stored.mime_type,
                            "file_size" => stored.file_size,
                            "content_hash" => stored.content_hash,
                            "source_meta_json" => Option::<String>::None,
                            "sort_order" => stored.sort_order,
                        },
                    )
                    .map_err(|err| format!("无法恢复素材图片：{err}"))?;
                }
            }
        }

        conn.query_drop(
            "UPDATE material_items SET content_hash = SHA2(CONCAT('text:', value), 256) WHERE item_type = 'text' AND (content_hash IS NULL OR content_hash = '')",
        )
        .map_err(|err| format!("无法补全恢复素材哈希：{err}"))?;

        let default_group_id = default_group_name
            .as_ref()
            .and_then(|name| group_name_to_id.get(name).copied())
            .or(first_group_id);
        let mut settings = backup_settings;
        settings.default_group_id = default_group_id;
        save_settings_to_db(conn, &settings)?;

        for preset in presets {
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

        for background in backup_background_assets {
            if background.asset.data_base64.trim().is_empty() {
                continue;
            }
            let decoded = decode_backup_image_upload(&background.asset)?;
            let file_size = decoded.bytes.len() as u64;
            let file_name = decoded.file_name.clone();
            let mime_type = decoded.mime_type.clone();
            let content_hash = decoded.content_hash.clone();
            let thumbnail_mime_type = decoded.thumbnail.as_ref().map(|thumbnail| thumbnail.mime_type.clone());
            let thumbnail_size = decoded
                .thumbnail
                .as_ref()
                .map(|thumbnail| thumbnail.bytes.len() as u64)
                .unwrap_or(0);
            let title = optional_title(background.title)
                .unwrap_or_else(|| file_name.rsplit_once('.').map(|(name, _)| name).unwrap_or(file_name.as_str()).chars().take(200).collect());
            let (file_path, thumbnail_path) = save_background_asset(app, &decoded)?;
            written_file_paths.push(file_path.clone());
            if let Some(path) = thumbnail_path.clone() {
                written_file_paths.push(path);
            }
            conn.exec_drop(
                r#"
                INSERT INTO background_assets
                    (title, file_name, file_path, mime_type, file_size, content_hash,
                     thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
                     weight, enabled, motion_preset)
                VALUES
                    (:title, :file_name, :file_path, :mime_type, :file_size, :content_hash,
                     :thumbnail_path, :thumbnail_mime_type, :thumbnail_size, :palette_json, :tags_json,
                     :weight, :enabled, :motion_preset)
                "#,
                params! {
                    "title" => title,
                    "file_name" => file_name,
                    "file_path" => file_path,
                    "mime_type" => mime_type,
                    "file_size" => file_size,
                    "content_hash" => content_hash,
                    "thumbnail_path" => thumbnail_path,
                    "thumbnail_mime_type" => thumbnail_mime_type,
                    "thumbnail_size" => thumbnail_size,
                    "palette_json" => json_text(normalize_background_palette(background.palette)),
                    "tags_json" => serde_json::to_string(&normalize_backup_tags(&background.tags, &[])).unwrap_or_else(|_| "[]".to_string()),
                    "weight" => normalized_weight(background.weight),
                    "enabled" => if background.enabled { 1 } else { 0 },
                    "motion_preset" => normalize_background_motion_preset(Some(background.motion_preset)),
                },
            )
            .map_err(|err| format!("无法恢复背景图库：{err}"))?;
        }

        for (history_index, entry) in backup_history.into_iter().enumerate() {
            if entry.result.trim().is_empty() {
                continue;
            }
            let group_id = entry
                .group_name
                .as_ref()
                .and_then(|name| group_name_to_id.get(name).copied());
            let rule_snapshot = remap_rule_snapshot_group_ids(entry.rule_snapshot.clone(), &group_name_to_id)
                .map(|value| value.to_string());
            conn.exec_drop(
                r#"
                INSERT INTO generation_history
                    (group_id, source_label, count_requested, allow_repeat, output_format, include_index, result, rule_snapshot, favorite, created_at)
                VALUES
                    (:group_id, :source_label, :count_requested, :allow_repeat, :output_format, :include_index, :result, :rule_snapshot, :favorite, :created_at)
                "#,
                params! {
                    "group_id" => group_id,
                    "source_label" => optional_label(entry.source_label.clone()),
                    "count_requested" => entry.count_requested,
                    "allow_repeat" => if entry.allow_repeat { 1 } else { 0 },
                    "output_format" => entry.output_format.clone(),
                    "include_index" => if entry.include_index { 1 } else { 0 },
                    "result" => entry.result.clone(),
                    "rule_snapshot" => rule_snapshot,
                    "favorite" => if entry.favorite { 1 } else { 0 },
                    "created_at" => entry.created_at.clone(),
                },
            )
            .map_err(|err| format!("无法恢复历史记录：{err}"))?;
            let history_id = conn.last_insert_id();
            let history_backup_id = entry
                .backup_id
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| format!("history-{history_index}"));
            history_key_to_id.insert(history_backup_id, history_id);

            let payload = if let Some(media) = entry.media {
                let mut source_id_by_key = HashMap::new();
                let mut payload_items = HashMap::new();
                for (media_index, media_item) in media.items.iter().enumerate() {
                    let source_item_id = history_id * 100_000 + media_index as u64 + 1;
                    source_id_by_key.insert(media_item.source_key.clone(), source_item_id);
                    let mut asset_ids = Vec::new();
                    for (asset_index, asset) in media_item.assets.iter().enumerate() {
                        if asset.data_base64.trim().is_empty() {
                            continue;
                        }
                        let sort_order = if asset.sort_order > 0 {
                            asset.sort_order
                        } else {
                            asset_index as u64
                        };
                        let stored = save_restored_material_asset(
                            app,
                            asset,
                            sort_order,
                            source_item_id * 1000 + asset_index as u64,
                        )?;
                        written_file_paths.push(stored.file_path.clone());
                        conn.exec_drop(
                            "INSERT INTO generation_history_assets (history_id, source_item_id, file_name, file_path, mime_type, file_size, sort_order) VALUES (:history_id, :source_item_id, :file_name, :file_path, :mime_type, :file_size, :sort_order)",
                            params! {
                                "history_id" => history_id,
                                "source_item_id" => source_item_id,
                                "file_name" => stored.file_name,
                                "file_path" => stored.file_path,
                                "mime_type" => stored.mime_type,
                                "file_size" => stored.file_size,
                                "sort_order" => stored.sort_order,
                            },
                        )
                        .map_err(|err| format!("无法恢复历史图片：{err}"))?;
                        asset_ids.push(conn.last_insert_id());
                    }
                    payload_items.insert(
                        source_item_id.to_string(),
                        HistoryMediaItem {
                            item_id: source_item_id,
                            group_id: None,
                            item_type: media_item.item_type.clone(),
                            title: media_item.title.clone(),
                            text: media_item.text.clone(),
                            asset_ids,
                        },
                    );
                }
                Some(
                    serde_json::to_string(&HistoryMediaPayload {
                        version: 2,
                        sequence: media
                            .sequence
                            .iter()
                            .filter_map(|key| source_id_by_key.get(key).copied())
                            .collect(),
                        items: payload_items,
                        meta: None,
                    })
                    .map_err(|err| format!("无法恢复历史媒体：{err}"))?,
                )
            } else {
                let result_item_ids = entry
                    .result_item_keys
                    .iter()
                    .filter_map(|key| item_key_to_id.get(key.trim()).copied())
                    .collect::<Vec<_>>();
                if !result_item_ids.is_empty()
                    && result_item_ids.len() == entry.result_item_keys.len()
                {
                    create_history_media_snapshot(conn, history_id, result_item_ids, None)?
                } else {
                    None
                }
            };
            if let Some(payload) = payload {
                conn.exec_drop(
                    "UPDATE generation_history SET result_payload = :payload WHERE id = :id",
                    params! { "payload" => payload, "id" => history_id },
                )
                .map_err(|err| format!("无法恢复历史图片：{err}"))?;
            }
        }

        if version >= 3 {
            let quote_groups = if quote_groups.is_empty() {
                vec![BackupQuoteGroup {
                    name: "默认语录库".to_string(),
                    items: Vec::new(),
                }]
            } else {
                quote_groups
            };
            let mut quote_names = HashSet::new();
            for group in quote_groups {
                let name = unique_group_name(&group.name, &mut quote_names)?;
                conn.exec_drop(
                    "INSERT INTO quote_groups (name) VALUES (:name)",
                    params! { "name" => name },
                )
                .map_err(|err| format!("无法恢复语录库：{err}"))?;
                let quote_group_id = conn.last_insert_id();
                for item in group.items {
                    let value = item.value.trim();
                    if value.is_empty() {
                        continue;
                    }
                    let last_clicked_at = item
                        .last_clicked_at
                        .as_deref()
                        .map(str::trim)
                        .filter(|value| !value.is_empty())
                        .map(String::from);
                    conn.exec_drop(
                        "INSERT INTO quote_items (group_id, value, tags_json, enabled, weight, pinned, click_count, last_clicked_at) VALUES (:group_id, :value, :tags_json, :enabled, :weight, :pinned, :click_count, :last_clicked_at)",
                        params! {
                            "group_id" => quote_group_id,
                            "value" => value,
                            "tags_json" => backup_tags_json(&item.tags, &[value]),
                            "enabled" => if item.enabled { 1 } else { 0 },
                            "weight" => normalized_weight(item.weight),
                            "pinned" => if item.pinned { 1 } else { 0 },
                            "click_count" => item.click_count,
                            "last_clicked_at" => last_clicked_at,
                        },
                    )
                    .map_err(|err| format!("无法恢复语录：{err}"))?;
                }
            }
        }

        let has_memory_backup = !memory_plans.is_empty();
        let mut plan_key_to_id = HashMap::new();
        let mut review_key_to_id = HashMap::new();
        for plan in memory_plans {
            let Some(history_id) = history_key_to_id.get(plan.history_backup_id.trim()).copied()
            else { continue };
            conn.exec_drop(
                "INSERT INTO memory_plans (history_id, enabled, state, difficulty, stability_days, desired_retention, review_count, lapse_count, last_reviewed_at, due_at, algorithm_version, created_at, updated_at) VALUES (:history_id, :enabled, :state, :difficulty, :stability_days, :desired_retention, :review_count, :lapse_count, :last_reviewed_at, :due_at, :algorithm_version, :created_at, :updated_at)",
                params! {
                    "history_id" => history_id,
                    "enabled" => if plan.enabled { 1 } else { 0 },
                    "state" => plan.state,
                    "difficulty" => plan.difficulty,
                    "stability_days" => plan.stability_days,
                    "desired_retention" => normalize_desired_retention(plan.desired_retention),
                    "review_count" => plan.review_count,
                    "lapse_count" => plan.lapse_count,
                    "last_reviewed_at" => plan.last_reviewed_at,
                    "due_at" => plan.due_at,
                    "algorithm_version" => plan.algorithm_version,
                    "created_at" => plan.created_at,
                    "updated_at" => plan.updated_at,
                },
            )
            .map_err(|err| format!("无法恢复记忆计划：{err}"))?;
            plan_key_to_id.insert(plan.backup_id, conn.last_insert_id());
        }
        for review in memory_reviews {
            let Some(plan_id) = plan_key_to_id.get(review.plan_backup_id.trim()).copied() else { continue };
            let Some(history_id) = history_key_to_id.get(review.history_backup_id.trim()).copied() else { continue };
            conn.exec_drop(
                "INSERT INTO memory_reviews (plan_id, history_id, stage, interval_minutes, interval_label, due_at, status, reviewed_at, postponed_until, created_at, updated_at) VALUES (:plan_id, :history_id, :stage, :interval_minutes, :interval_label, :due_at, :status, :reviewed_at, :postponed_until, :created_at, :updated_at)",
                params! {
                    "plan_id" => plan_id,
                    "history_id" => history_id,
                    "stage" => review.stage,
                    "interval_minutes" => review.interval_minutes,
                    "interval_label" => review.interval_label,
                    "due_at" => review.due_at,
                    "status" => review.status,
                    "reviewed_at" => review.reviewed_at,
                    "postponed_until" => review.postponed_until,
                    "created_at" => review.created_at,
                    "updated_at" => review.updated_at,
                },
            )
            .map_err(|err| format!("无法恢复记忆节点：{err}"))?;
            review_key_to_id.insert(review.backup_id, conn.last_insert_id());
        }
        for log in memory_review_logs {
            let Some(plan_id) = plan_key_to_id.get(log.plan_backup_id.trim()).copied() else { continue };
            let Some(history_id) = history_key_to_id.get(log.history_backup_id.trim()).copied() else { continue };
            conn.exec_drop(
                "INSERT INTO memory_review_logs (request_id, plan_id, review_id, next_review_id, history_id, rating, elapsed_days, previous_state, previous_difficulty, previous_stability_days, previous_review_count, previous_lapse_count, previous_due_at, next_state, next_difficulty, next_stability_days, next_due_at, undone, reviewed_at) VALUES (:request_id, :plan_id, :review_id, :next_review_id, :history_id, :rating, :elapsed_days, :previous_state, :previous_difficulty, :previous_stability_days, :previous_review_count, :previous_lapse_count, :previous_due_at, :next_state, :next_difficulty, :next_stability_days, :next_due_at, :undone, :reviewed_at)",
                params! {
                    "request_id" => log.request_id,
                    "plan_id" => plan_id,
                    "review_id" => log.review_backup_id.as_ref().and_then(|key| review_key_to_id.get(key).copied()),
                    "next_review_id" => log.next_review_backup_id.as_ref().and_then(|key| review_key_to_id.get(key).copied()),
                    "history_id" => history_id,
                    "rating" => log.rating,
                    "elapsed_days" => log.elapsed_days,
                    "previous_state" => log.previous_state,
                    "previous_difficulty" => log.previous_difficulty,
                    "previous_stability_days" => log.previous_stability_days,
                    "previous_review_count" => log.previous_review_count,
                    "previous_lapse_count" => log.previous_lapse_count,
                    "previous_due_at" => log.previous_due_at,
                    "next_state" => log.next_state,
                    "next_difficulty" => log.next_difficulty,
                    "next_stability_days" => log.next_stability_days,
                    "next_due_at" => log.next_due_at,
                    "undone" => if log.undone { 1 } else { 0 },
                    "reviewed_at" => log.reviewed_at,
                },
            )
            .map_err(|err| format!("无法恢复记忆日志：{err}"))?;
        }
        if version < 3 && !has_memory_backup && settings.memory_enabled {
            backfill_memory_plan_records(conn)?;
        }

        rebuild_tag_index(conn)?;
        Ok(default_group_id)
    })();

    match result {
        Ok(default_group_id) => {
            conn.query_drop("COMMIT")
                .map_err(|err| format!("无法提交恢复事务：{err}"))?;
            clear_background_summary_cache();
            remove_material_files(app, &old_file_paths);
            Ok(default_group_id)
        }
        Err(err) => {
            let _ = conn.query_drop("ROLLBACK");
            remove_material_files(app, &written_file_paths);
            Err(err)
        }
    }
}

// 中文注释：是什么：load_app_data 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_app_data 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn load_app_data(app: AppHandle, group_id: Option<u64>) -> AppData {
    app_data(&app, group_id)
}

// 中文注释：是什么：check_import_capacity 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 check_import_capacity 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn check_import_capacity(app: AppHandle, estimated_bytes: Option<u64>, required_bytes: Option<u64>) -> AppResult<serde_json::Value> {
    import_storage_status(&app, estimated_bytes.or(required_bytes).unwrap_or_default())
}

// 中文注释：是什么：list_import_sessions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 list_import_sessions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn list_import_sessions(
    app: AppHandle,
    limit: Option<u64>,
    search_term: Option<String>,
) -> AppResult<Vec<ImportSessionWithItems>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let limit = limit.unwrap_or(30).clamp(1, 100);
    let search = search_term
        .unwrap_or_default()
        .trim()
        .to_lowercase()
        .chars()
        .take(120)
        .collect::<String>();
    let mut search_sql = String::new();
    let mut query_params: Vec<Value> = Vec::new();
    if !search.is_empty() {
        let keyword = history_like_pattern(&search);
        search_sql = r#"
            AND (
                CAST(s.id AS CHAR) LIKE ? ESCAPE '\\'
                OR LOWER(s.session_key) LIKE ? ESCAPE '\\'
                OR LOWER(s.status) LIKE ? ESCAPE '\\'
                OR LOWER(COALESCE(s.source_file_name, '')) LIKE ? ESCAPE '\\'
                OR LOWER(COALESCE(s.source_file_hash, '')) LIKE ? ESCAPE '\\'
                OR LOWER(COALESCE(g.name, '')) LIKE ? ESCAPE '\\'
                OR EXISTS (
                    SELECT 1
                    FROM import_items ii
                    WHERE ii.session_id = s.id
                      AND (
                        LOWER(ii.client_item_id) LIKE ? ESCAPE '\\'
                        OR LOWER(ii.status) LIKE ? ESCAPE '\\'
                        OR LOWER(COALESCE(ii.title, '')) LIKE ? ESCAPE '\\'
                        OR LOWER(COALESCE(ii.text_content, ii.text_preview, '')) LIKE ? ESCAPE '\\'
                        OR LOWER(COALESCE(ii.source_meta_json, '')) LIKE ? ESCAPE '\\'
                        OR CAST(COALESCE(ii.material_item_id, 0) AS CHAR) LIKE ? ESCAPE '\\'
                      )
                )
            )
        "#.to_string();
        for _ in 0..12 {
            query_params.push(Value::from(keyword.clone()));
        }
    }
    query_params.push(Value::from(limit));
    let rows: Vec<Row> = conn
        .exec(
            format!(
                r#"
            SELECT
                s.*,
                g.name AS target_group_name,
                DATE_FORMAT(s.started_at, '%Y-%m-%d %H:%i:%s') AS started_at,
                DATE_FORMAT(s.completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at,
                DATE_FORMAT(s.locked_at, '%Y-%m-%d %H:%i:%s') AS locked_at,
                DATE_FORMAT(s.heartbeat_at, '%Y-%m-%d %H:%i:%s') AS heartbeat_at,
                DATE_FORMAT(s.next_retry_at, '%Y-%m-%d %H:%i:%s') AS next_retry_at,
                DATE_FORMAT(s.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at,
                DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM import_sessions s
            LEFT JOIN material_groups g ON g.id = s.target_group_id
            WHERE s.deleted_at IS NULL
            {search_sql}
            ORDER BY s.updated_at DESC, s.id DESC
            LIMIT ?
            "#
            ),
            Params::Positional(query_params),
        )
        .map_err(|err| format!("无法读取导入任务：{err}"))?;
    let sessions = rows.into_iter().map(import_session_from_row).collect::<Vec<_>>();
    if sessions.is_empty() {
        return Ok(Vec::new());
    }
    let session_ids = sessions.iter().map(|session| session.id).collect::<Vec<_>>();
    let item_rows: Vec<Row> = conn
        .query(format!(
            r#"
                SELECT
                    *,
                    DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                    DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
                FROM import_items
                WHERE session_id IN ({})
                ORDER BY session_id ASC, sort_order ASC, id ASC
                "#,
            id_list(&session_ids),
        ))
        .map_err(|err| format!("无法读取导入明细：{err}"))?;
    let mut items_by_session: HashMap<u64, Vec<ImportItem>> = HashMap::new();
    for item in item_rows.into_iter().map(import_item_from_row) {
        items_by_session.entry(item.session_id).or_default().push(item);
    }
    Ok(sessions
        .into_iter()
        .map(|session| ImportSessionWithItems {
            items: items_by_session.remove(&session.id).unwrap_or_default(),
            session,
        })
        .collect())
}

// 中文注释：是什么：create_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn create_import_session(
    app: AppHandle,
    session_key: String,
    target_group_id: Option<u64>,
    status: Option<String>,
    source_type: Option<String>,
    source_file_name: Option<String>,
    source_file_size: Option<u64>,
    source_file_hash: Option<String>,
    config: Option<serde_json::Value>,
    target_policy: Option<serde_json::Value>,
    total_count: Option<u64>,
    estimated_bytes: Option<u64>,
    checkpoint: Option<serde_json::Value>,
) -> AppResult<ImportSession> {
    let session_key = normalize_session_key(&session_key)?;
    let db_config = read_db_config(&app);
    let mut conn = mysql_conn(&db_config)?;
    if let Some(group_id) = target_group_id {
        if !group_exists(&mut conn, group_id)? {
            return Err("目标素材库不存在".to_string());
        }
    }
    let status = normalize_import_status(status, "pending");
    conn.exec_drop(
        r#"
        INSERT INTO import_sessions
            (session_key, target_group_id, status, source_type, source_file_name, source_file_size,
             source_file_hash, config_json, target_policy_json, total_count, estimated_bytes, checkpoint_json)
        VALUES
            (:session_key, :target_group_id, :status, :source_type, :source_file_name, :source_file_size,
             :source_file_hash, :config_json, :target_policy_json, :total_count, :estimated_bytes, :checkpoint_json)
        ON DUPLICATE KEY UPDATE
            target_group_id = VALUES(target_group_id),
            status = VALUES(status),
            source_type = VALUES(source_type),
            source_file_name = VALUES(source_file_name),
            source_file_size = VALUES(source_file_size),
            source_file_hash = VALUES(source_file_hash),
            config_json = VALUES(config_json),
            target_policy_json = VALUES(target_policy_json),
            total_count = VALUES(total_count),
            estimated_bytes = VALUES(estimated_bytes),
            checkpoint_json = VALUES(checkpoint_json),
            locked_by = NULL,
            locked_at = NULL,
            heartbeat_at = NULL,
            pause_requested = 0,
            cancel_requested = 0,
            next_retry_at = NULL,
            retry_count = 0,
            prepared_count = 0,
            uploaded_count = 0,
            saved_count = 0,
            skipped_count = 0,
            failed_count = 0,
            error_message = NULL,
            started_at = NULL,
            completed_at = NULL,
            deleted_at = NULL
        "#,
        params! {
            "session_key" => &session_key,
            "target_group_id" => target_group_id,
            "status" => &status,
            "source_type" => normalize_short_label(source_type, "document", 24),
            "source_file_name" => optional_label(source_file_name).map(|value| value.chars().take(255).collect::<String>()),
            "source_file_size" => source_file_size.unwrap_or_default(),
            "source_file_hash" => source_file_hash.unwrap_or_default().chars().take(64).collect::<String>(),
            "config_json" => json_text(config.clone()),
            "target_policy_json" => json_text(target_policy.clone()),
            "total_count" => total_count.unwrap_or_default(),
            "estimated_bytes" => estimated_bytes.unwrap_or_default(),
            "checkpoint_json" => json_text(checkpoint.clone()),
        },
    )
    .map_err(|err| format!("无法创建导入任务：{err}"))?;
    let session_id = conn
        .exec_first::<u64, _, _>(
            "SELECT id FROM import_sessions WHERE session_key = :session_key LIMIT 1",
            params! { "session_key" => &session_key },
        )
        .map_err(|err| format!("无法读取导入任务：{err}"))?
        .ok_or_else(|| "导入任务不存在".to_string())?;
    remove_import_session_staging(&mut conn, &app, session_id)?;
    conn.exec_drop(
        "DELETE FROM import_items WHERE session_id = :session_id",
        params! { "session_id" => session_id },
    )
    .map_err(|err| format!("无法清理旧导入明细：{err}"))?;
    write_import_audit(
        &mut conn,
        session_id,
        "create",
        None,
        Some(&status),
        Some(serde_json::json!({ "sessionKey": session_key })),
        None,
    )?;
    load_import_session(&mut conn, session_id)
}

// 中文注释：是什么：get_import_item_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 get_import_item_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn get_import_item_asset(app: AppHandle, session_id: u64, client_item_id: String) -> AppResult<serde_json::Value> {
    let client_item_id = client_item_id.trim().chars().take(120).collect::<String>();
    if client_item_id.is_empty() {
        return Err("导入明细不存在".to_string());
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let _ = load_import_session(&mut conn, session_id)?;
    let rows: Vec<Row> = conn
        .exec(
            r#"
            SELECT file_name, mime_type, file_size, content_hash, staging_file_path, asset_index
            FROM import_item_assets
            WHERE session_id = :session_id AND client_item_id = :client_item_id
            ORDER BY asset_index ASC, id ASC
            "#,
            params! { "session_id" => session_id, "client_item_id" => &client_item_id },
        )
        .map_err(|err| format!("无法读取导入暂存图片：{err}"))?;
    let mut assets = Vec::new();
    for row in rows {
        let mime_type = row_string(&row, "mime_type");
        let staging_file_path = row_string(&row, "staging_file_path");
        let content = fs::read(import_staging_asset_path(&app, &staging_file_path)?)
            .map_err(|err| format!("无法读取导入暂存图片：{err}"))?;
        assets.push(serde_json::json!({
            "fileName": row_string(&row, "file_name"),
            "mimeType": mime_type,
            "fileSize": row.get::<u64, _>("file_size").unwrap_or_default(),
            "contentHash": row_opt_string(&row, "content_hash").unwrap_or_default(),
            "assetIndex": row.get::<u64, _>("asset_index").unwrap_or_default(),
            "dataUrl": format!("data:{mime_type};base64,{}", BASE64_STANDARD.encode(content)),
        }));
    }
    Ok(serde_json::json!({ "assets": assets }))
}

// 中文注释：是什么：cleanup_import_session_staging 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cleanup_import_session_staging 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn cleanup_import_session_staging(app: AppHandle, session_id: u64) -> AppResult<serde_json::Value> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let _ = load_import_session(&mut conn, session_id)?;
    remove_import_session_staging(&mut conn, &app, session_id)?;
    cleanup_expired_import_staging(&app);
    write_import_audit(&mut conn, session_id, "cleanup_staging", None, None, None, None)?;
    Ok(serde_json::json!({ "ok": true }))
}

// 中文注释：是什么：cleanup_import_sessions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cleanup_import_sessions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn cleanup_import_sessions(
    app: AppHandle,
    statuses: Option<Vec<String>>,
    older_than_days: Option<u64>,
    include_staging: Option<bool>,
) -> AppResult<serde_json::Value> {
    let statuses = normalize_import_cleanup_statuses(statuses);
    let older_than_days = older_than_days.unwrap_or_default();
    let include_staging = include_staging.unwrap_or(true);
    let placeholders = vec!["?"; statuses.len()].join(",");
    let mut where_sql = format!(
        "deleted_at IS NULL AND status IN ({placeholders})"
    );
    let mut params = statuses
        .iter()
        .cloned()
        .map(Value::from)
        .collect::<Vec<_>>();
    if older_than_days > 0 {
        where_sql.push_str(" AND updated_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)");
        params.push(Value::from(older_than_days));
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let query = format!("SELECT id FROM import_sessions WHERE {where_sql} ORDER BY updated_at ASC, id ASC");
    let rows: Vec<Row> = conn
        .exec(query, Params::Positional(params))
        .map_err(|err| format!("无法读取可清理导入任务：{err}"))?;
    let session_ids = rows
        .into_iter()
        .filter_map(|row| row.get::<u64, _>("id"))
        .collect::<Vec<_>>();
    if session_ids.is_empty() {
        return Ok(serde_json::json!({
            "deletedCount": 0,
            "message": "没有可清理的导入任务",
        }));
    }
    if include_staging {
        for session_id in &session_ids {
            remove_import_session_staging(&mut conn, &app, *session_id)?;
        }
    }
    let update_placeholders = vec!["?"; session_ids.len()].join(",");
    let update_params = session_ids.iter().copied().map(Value::from).collect::<Vec<_>>();
    conn.exec_drop(
        format!(
            "UPDATE import_sessions SET deleted_at = CURRENT_TIMESTAMP, locked_by = NULL, locked_at = NULL, heartbeat_at = NULL WHERE id IN ({update_placeholders})"
        ),
        Params::Positional(update_params),
    )
    .map_err(|err| format!("无法清理导入任务：{err}"))?;
    for session_id in &session_ids {
        write_import_audit(
            &mut conn,
            *session_id,
            "cleanup_session",
            None,
            None,
            Some(serde_json::json!({
                "statuses": statuses.clone(),
                "olderThanDays": older_than_days,
                "includeStaging": include_staging,
            })),
            None,
        )?;
    }
    Ok(serde_json::json!({
        "deletedCount": session_ids.len(),
        "message": format!("已清理 {} 个导入任务", session_ids.len()),
    }))
}

// 中文注释：是什么：enqueue_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 enqueue_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn enqueue_import_session(app: AppHandle, session_id: u64, priority: Option<u64>) -> AppResult<ImportSession> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    conn.exec_drop(
        r#"
        UPDATE import_sessions
        SET status = 'queued',
            priority = :priority,
            pause_requested = 0,
            cancel_requested = 0,
            locked_by = NULL,
            locked_at = NULL,
            heartbeat_at = NULL,
            error_message = NULL,
            next_retry_at = NULL
        WHERE id = :id AND status NOT IN ('completed', 'rolled_back')
        "#,
        params! { "id" => session_id, "priority" => priority.unwrap_or_default() },
    )
    .map_err(|err| format!("无法加入导入队列：{err}"))?;
    write_import_audit(
        &mut conn,
        session_id,
        "enqueue",
        Some(&current.status),
        Some("queued"),
        None,
        None,
    )?;
    load_import_session(&mut conn, session_id)
}

// 中文注释：是什么：update_import_session_priority 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_import_session_priority 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn update_import_session_priority(app: AppHandle, session_id: u64, priority: Option<u64>) -> AppResult<ImportSession> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    let priority = priority.unwrap_or_default();
    conn.exec_drop(
        "UPDATE import_sessions SET priority = :priority WHERE id = :id AND status NOT IN ('completed', 'rolled_back')",
        params! { "id" => session_id, "priority" => priority },
    )
    .map_err(|err| format!("无法更新导入优先级：{err}"))?;
    write_import_audit(
        &mut conn,
        session_id,
        "update_priority",
        Some(&current.status),
        Some(&current.status),
        Some(serde_json::json!({ "priority": priority })),
        None,
    )?;
    load_import_session(&mut conn, session_id)
}

// 中文注释：是什么：pause_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pause_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn pause_import_session(app: AppHandle, session_id: u64) -> AppResult<ImportSession> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    conn.exec_drop(
        "UPDATE import_sessions SET status = 'paused', pause_requested = 1, locked_by = NULL, locked_at = NULL WHERE id = :id AND status NOT IN ('completed', 'rolled_back')",
        params! { "id" => session_id },
    )
    .map_err(|err| format!("无法暂停导入任务：{err}"))?;
    write_import_audit(
        &mut conn,
        session_id,
        "pause",
        Some(&current.status),
        Some("paused"),
        None,
        None,
    )?;
    load_import_session(&mut conn, session_id)
}

// 中文注释：是什么：cancel_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cancel_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn cancel_import_session(app: AppHandle, session_id: u64) -> AppResult<ImportSession> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    conn.exec_drop(
        r#"
        UPDATE import_sessions
        SET status = 'cancelled',
            cancel_requested = 1,
            locked_by = NULL,
            locked_at = NULL,
            completed_at = CURRENT_TIMESTAMP
        WHERE id = :id AND status NOT IN ('completed', 'rolled_back')
        "#,
        params! { "id" => session_id },
    )
    .map_err(|err| format!("无法取消导入任务：{err}"))?;
    write_import_audit(
        &mut conn,
        session_id,
        "cancel",
        Some(&current.status),
        Some("cancelled"),
        None,
        None,
    )?;
    load_import_session(&mut conn, session_id)
}

// 中文注释：是什么：retry_failed_import_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 retry_failed_import_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn retry_failed_import_items(app: AppHandle, session_id: u64) -> AppResult<ImportSession> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    conn.exec_drop(
        "UPDATE import_items SET status = CASE WHEN item_type = 'text' THEN 'draft' ELSE 'uploaded' END, error_message = NULL WHERE session_id = :session_id AND status = 'failed'",
        params! { "session_id" => session_id },
    )
    .map_err(|err| format!("无法重置失败项：{err}"))?;
    conn.exec_drop(
        r#"
        UPDATE import_sessions
        SET status = 'queued',
            failed_count = 0,
            error_message = NULL,
            pause_requested = 0,
            cancel_requested = 0,
            retry_count = retry_count + 1,
            next_retry_at = NULL,
            completed_at = NULL
        WHERE id = :id AND status NOT IN ('completed', 'rolled_back')
        "#,
        params! { "id" => session_id },
    )
    .map_err(|err| format!("无法重试导入任务：{err}"))?;
    write_import_audit(
        &mut conn,
        session_id,
        "retry_failed",
        Some(&current.status),
        Some("queued"),
        None,
        None,
    )?;
    load_import_session(&mut conn, session_id)
}

// 中文注释：是什么：retry_import_item 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 retry_import_item 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn retry_import_item(app: AppHandle, session_id: u64, item_id: u64) -> AppResult<ImportSession> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    conn.exec_drop(
        r#"
        UPDATE import_items
        SET status = CASE WHEN item_type = 'text' THEN 'draft' ELSE 'uploaded' END,
            error_message = NULL
        WHERE session_id = :session_id AND id = :item_id AND status = 'failed'
        "#,
        params! { "session_id" => session_id, "item_id" => item_id },
    )
    .map_err(|err| format!("无法重置失败项：{err}"))?;
    if conn.affected_rows() == 0 {
        return Err("该失败项已不存在或不需要重试".to_string());
    }
    let failed_count = conn
        .exec_first::<Option<u64>, _, _>(
            "SELECT COUNT(*) AS failed_count FROM import_items WHERE session_id = :session_id AND status = 'failed'",
            params! { "session_id" => session_id },
        )
        .map_err(|err| format!("无法统计失败项：{err}"))?
        .flatten()
        .unwrap_or(0);
    conn.exec_drop(
        r#"
        UPDATE import_sessions
        SET status = 'queued',
            failed_count = :failed_count,
            error_message = CASE WHEN :failed_count_for_error = 0 THEN NULL ELSE error_message END,
            pause_requested = 0,
            cancel_requested = 0,
            retry_count = retry_count + 1,
            next_retry_at = NULL,
            completed_at = NULL
        WHERE id = :id AND status NOT IN ('completed', 'rolled_back')
        "#,
        params! {
            "id" => session_id,
            "failed_count" => failed_count,
            "failed_count_for_error" => failed_count,
        },
    )
    .map_err(|err| format!("无法重试导入明细：{err}"))?;
    write_import_audit(
        &mut conn,
        session_id,
        "retry_item",
        Some(&current.status),
        Some("queued"),
        None,
        None,
    )?;
    load_import_session(&mut conn, session_id)
}

// 中文注释：是什么：commit_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 commit_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn commit_import_session(
    app: AppHandle,
    session_id: u64,
    client_item_ids: Option<Vec<String>>,
    auto_deduplicate: Option<bool>,
    default_group_id: Option<u64>,
    request_id: Option<String>,
) -> AppResult<serde_json::Value> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let session = load_import_session(&mut conn, session_id)?;
    let default_group_id = default_group_id.or(session.target_group_id);
    let requested_ids = client_item_ids
        .unwrap_or_default()
        .into_iter()
        .map(|id| id.trim().chars().take(120).collect::<String>())
        .filter(|id| !id.is_empty())
        .collect::<Vec<_>>();
    let request_id = normalize_client_request_id(request_id.or_else(|| {
        Some(format!("{}-commit", session.session_key))
    }))?;
    let filter = if requested_ids.is_empty() {
        String::new()
    } else {
        let values = requested_ids
            .iter()
            .map(|id| format!("'{}'", id.replace('\'', "''")))
            .collect::<Vec<_>>()
            .join(",");
        format!(" AND client_item_id IN ({values})")
    };
    let item_rows: Vec<Row> = conn
        .query(format!(
            r#"
            SELECT
                *,
                DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM import_items
            WHERE session_id = {session_id}
                AND status NOT IN ('saved', 'skipped', 'rolled_back')
                {filter}
            ORDER BY sort_order ASC, id ASC
            "#
        ))
        .map_err(|err| format!("无法读取导入明细：{err}"))?;
    if item_rows.is_empty() {
        return Ok(serde_json::json!({
            "message": "没有需要继续保存的导入项",
            "data": app_data(&app, default_group_id),
            "savedItems": [],
            "skippedItems": [],
            "failedItems": [],
            "savedCount": session.saved_count,
            "skippedCount": session.skipped_count,
            "failedCount": session.failed_count,
        }));
    }
    let items = item_rows
        .into_iter()
        .map(import_item_from_row)
        .collect::<Vec<_>>();
    let item_client_ids = items
        .iter()
        .map(|item| item.client_item_id.clone())
        .collect::<Vec<_>>();
    let assets_by_client_id = load_import_assets(&mut conn, session_id, &item_client_ids)?;
    let target_group_ids = items
        .iter()
        .filter_map(|item| item.target_group_id.or(default_group_id))
        .collect::<HashSet<_>>();
    for group_id in &target_group_ids {
        if !group_exists(&mut conn, *group_id)? {
            return Err(format!("目标素材库不存在：{group_id}"));
        }
    }
    let mut seen_by_group = HashMap::new();
    for group_id in &target_group_ids {
        let hashes: Vec<String> = conn
            .exec_map(
                "SELECT content_hash FROM material_items WHERE group_id = :group_id AND content_hash IS NOT NULL AND deleted_at IS NULL",
                params! { "group_id" => group_id },
                |hash| hash,
            )
            .map_err(|err| format!("无法读取已有素材哈希：{err}"))?;
        seen_by_group.insert(*group_id, hashes.into_iter().collect::<HashSet<_>>());
    }

    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let upload_dir = material_upload_dir(&app)?;
    let mut written_paths = Vec::new();
    let mut saved_items = Vec::new();
    let mut skipped_items = Vec::new();
    let mut failed_items = Vec::new();
    let mut committed = false;
    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("无法开始导入提交：{err}"))?;
    let save_result: AppResult<()> = (|| {
        conn.exec_drop(
            "UPDATE import_sessions SET status = 'running', started_at = COALESCE(started_at, CURRENT_TIMESTAMP) WHERE id = :id",
            params! { "id" => session_id },
        )
        .map_err(|err| format!("无法更新导入任务：{err}"))?;
        for item in &items {
            let item_result: AppResult<()> = (|| {
                let target_group_id = item
                    .target_group_id
                    .or(default_group_id)
                    .ok_or_else(|| "导入项缺少目标素材库".to_string())?;
                let assets = assets_by_client_id
                    .get(&item.client_item_id)
                    .cloned()
                    .unwrap_or_default();
                if item.item_type != "text" && assets.is_empty() {
                    return Err("图片暂存文件缺失，请重新导入该项".to_string());
                }
                let text = item
                    .text_content
                    .as_deref()
                    .unwrap_or(&item.text_preview)
                    .trim()
                    .to_string();
                if text.is_empty() && assets.is_empty() {
                    conn.exec_drop(
                        "UPDATE import_items SET status = 'skipped', error_message = NULL WHERE id = :id",
                        params! { "id" => item.id },
                    )
                    .map_err(|err| format!("无法更新导入明细：{err}"))?;
                    skipped_items.push(serde_json::json!({
                        "clientItemId": item.client_item_id,
                        "status": "skipped",
                        "targetGroupId": target_group_id,
                    }));
                    return Ok(());
                }
                let image_hashes = assets
                    .iter()
                    .map(|asset| asset.content_hash.clone())
                    .collect::<Vec<_>>();
                let content_hash = sha256_hex(
                    serde_json::json!({ "text": text, "imageHashes": image_hashes })
                        .to_string()
                        .as_bytes(),
                );
                if auto_deduplicate.unwrap_or(true)
                    && seen_by_group
                        .get(&target_group_id)
                        .map(|seen| seen.contains(&content_hash))
                        .unwrap_or(false)
                {
                    conn.exec_drop(
                        "UPDATE import_items SET status = 'skipped', error_message = NULL WHERE id = :id",
                        params! { "id" => item.id },
                    )
                    .map_err(|err| format!("无法更新导入明细：{err}"))?;
                    skipped_items.push(serde_json::json!({
                        "clientItemId": item.client_item_id,
                        "status": "skipped",
                        "targetGroupId": target_group_id,
                    }));
                    return Ok(());
                }
                seen_by_group
                    .entry(target_group_id)
                    .or_insert_with(HashSet::new)
                    .insert(content_hash.clone());

                let image_names = assets
                    .iter()
                    .map(|asset| asset.file_name.clone())
                    .collect::<Vec<_>>();
                let title = material_title_from_names(optional_title(Some(item.title.clone())), &text, &image_names);
                let value = if text.is_empty() {
                    image_names.join("\n")
                } else {
                    text.clone()
                };
                let item_type = material_item_type(&text, assets.len()).to_string();
                let mut tags = item.tags.clone();
                tags.extend(import_source_tags(&item.source_meta));
                let normalized_tags = normalize_backup_tags(
                    &tags,
                    &[title.as_deref().unwrap_or(""), value.as_str()],
                );
                let tags_json = serde_json::to_string(&normalized_tags)
                    .unwrap_or_else(|_| "[]".to_string());
                let source_meta = serde_json::json!({
                    "source": item.source_meta.clone().unwrap_or(serde_json::Value::Null),
                    "importSessionId": session_id,
                    "importSessionKey": session.session_key.clone(),
                    "sourceFileName": session.source_file_name.clone(),
                });
                let request_hash = request_id.as_ref().map(|_| {
                    sha256_hex(
                        serde_json::json!({
                            "sessionId": session_id,
                            "targetGroupId": target_group_id,
                            "clientItemId": item.client_item_id,
                            "contentHash": content_hash,
                        })
                        .to_string()
                        .as_bytes(),
                    )
                });
                let insert_result = conn.exec_drop(
                    "INSERT INTO material_items (group_id, item_type, title, value, tags_json, enabled, weight, content_hash, source_meta_json, import_session_id, client_request_id, client_request_hash, client_request_index) VALUES (:group_id, :item_type, :title, :value, :tags_json, 1, 1, :content_hash, :source_meta_json, :import_session_id, :client_request_id, :client_request_hash, :client_request_index)",
                    params! {
                        "group_id" => target_group_id,
                        "item_type" => &item_type,
                        "title" => &title,
                        "value" => &value,
                        "tags_json" => &tags_json,
                        "content_hash" => &content_hash,
                        "source_meta_json" => source_meta.to_string(),
                        "import_session_id" => session_id,
                        "client_request_id" => request_id.as_deref(),
                        "client_request_hash" => request_hash.as_deref(),
                        "client_request_index" => request_id.as_ref().map(|_| item.sort_order),
                    },
                );
                let mut existing_request = false;
                let item_id = match insert_result {
                    Ok(()) => conn.last_insert_id(),
                    Err(mysql::Error::MySqlError(err)) if err.code == 1062 => {
                        existing_request = true;
                        conn.exec_first::<u64, _, _>(
                            "SELECT id FROM material_items WHERE client_request_id = :request_id AND client_request_index = :request_index LIMIT 1",
                            params! {
                                "request_id" => request_id.as_deref(),
                                "request_index" => item.sort_order,
                            },
                        )
                        .map_err(|err| format!("无法读取已保存素材：{err}"))?
                        .ok_or_else(|| "保存请求编号已冲突".to_string())?
                    }
                    Err(err) => return Err(format!("无法保存导入素材：{err}")),
                };
                if !existing_request {
                    for (image_index, asset) in assets.iter().enumerate() {
                        let bytes = fs::read(import_staging_asset_path(&app, &asset.staging_file_path)?)
                            .map_err(|err| format!("无法读取暂存图片 {}：{err}", asset.file_name))?;
                        if bytes.is_empty() {
                            return Err(format!("暂存图片为空：{}", asset.file_name));
                        }
                        if bytes.len() > MAX_IMAGE_BYTES {
                            return Err(format!("图片超过 10MB：{}", asset.file_name));
                        }
                        let content_hash = if asset.content_hash.is_empty() {
                            sha256_hex(&bytes)
                        } else {
                            asset.content_hash.clone()
                        };
                        let extension = image_extension(&asset.mime_type)?;
                        let stored_name = format!(
                            "{}-{timestamp}-{}-{}{}",
                            &content_hash[..24],
                            item.sort_order,
                            image_index,
                            extension
                        );
                        let absolute_path = upload_dir.join(&stored_name);
                        fs::write(&absolute_path, &bytes)
                            .map_err(|err| format!("无法保存图片 {}：{err}", asset.file_name))?;
                        written_paths.push(absolute_path);
                        conn.exec_drop(
                            "INSERT INTO material_assets (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash, source_meta_json, sort_order) VALUES (:item_id, 'image', :file_name, :file_path, :mime_type, :file_size, :content_hash, :source_meta_json, :sort_order)",
                            params! {
                                "item_id" => item_id,
                                "file_name" => asset.file_name.trim(),
                                "file_path" => format!("uploads/materials/{stored_name}"),
                                "mime_type" => &asset.mime_type,
                                "file_size" => bytes.len() as u64,
                                "content_hash" => &content_hash,
                                "source_meta_json" => json_text(asset_source_meta(&item.source_meta, image_index)),
                                "sort_order" => asset.sort_order,
                            },
                        )
                        .map_err(|err| format!("无法保存图片记录：{err}"))?;
                    }
                    sync_item_tags(&mut conn, "material", item_id, &normalized_tags)?;
                }
                conn.exec_drop(
                    "UPDATE import_items SET status = 'saved', material_item_id = :material_item_id, target_group_id = :target_group_id, error_message = NULL WHERE id = :id",
                    params! {
                        "material_item_id" => item_id,
                        "target_group_id" => target_group_id,
                        "id" => item.id,
                    },
                )
                .map_err(|err| format!("无法更新导入明细：{err}"))?;
                saved_items.push(serde_json::json!({
                    "clientItemId": item.client_item_id,
                    "materialItemId": item_id,
                    "status": "saved",
                    "targetGroupId": target_group_id,
                }));
                Ok(())
            })();
            if let Err(err) = item_result {
                conn.exec_drop(
                    "UPDATE import_items SET status = 'failed', error_message = :error_message, retry_count = retry_count + 1 WHERE id = :id",
                    params! {
                        "error_message" => err.chars().take(2000).collect::<String>(),
                        "id" => item.id,
                    },
                )
                .map_err(|update_err| format!("无法更新导入失败项：{update_err}"))?;
                failed_items.push(serde_json::json!({
                    "clientItemId": item.client_item_id,
                    "status": "failed",
                    "errorMessage": err,
                }));
            }
        }
        let count_row = conn
            .exec_first::<Row, _, _>(
                r#"
                SELECT
                    SUM(status = 'saved') AS saved_count,
                    SUM(status = 'skipped') AS skipped_count,
                    SUM(status = 'failed') AS failed_count,
                    SUM(status NOT IN ('saved', 'skipped', 'rolled_back')) AS remaining_count
                FROM import_items
                WHERE session_id = :session_id
                "#,
                params! { "session_id" => session_id },
            )
            .map_err(|err| format!("无法统计导入任务：{err}"))?
            .ok_or_else(|| "导入任务不存在".to_string())?;
        let saved_count = count_row.get::<Option<u64>, _>("saved_count").flatten().unwrap_or(0);
        let skipped_count = count_row.get::<Option<u64>, _>("skipped_count").flatten().unwrap_or(0);
        let failed_count = count_row.get::<Option<u64>, _>("failed_count").flatten().unwrap_or(0);
        let remaining_count = count_row.get::<Option<u64>, _>("remaining_count").flatten().unwrap_or(0);
        let next_status = if remaining_count == 0 && failed_count == 0 {
            "completed"
        } else if !failed_items.is_empty() {
            "failed"
        } else {
            "running"
        };
        conn.exec_drop(
            r#"
            UPDATE import_sessions
            SET status = :status,
                uploaded_count = GREATEST(uploaded_count, :uploaded_count),
                saved_count = :saved_count,
                skipped_count = :skipped_count,
                failed_count = :failed_count,
                checkpoint_json = :checkpoint_json,
                error_message = :error_message,
                locked_by = CASE WHEN :status_for_lock = 'running' THEN locked_by ELSE NULL END,
                locked_at = CASE WHEN :status_for_lock = 'running' THEN locked_at ELSE NULL END,
                heartbeat_at = CASE WHEN :status_for_lock = 'running' THEN heartbeat_at ELSE NULL END,
                completed_at = CASE WHEN :status_for_complete IN ('completed', 'failed') THEN CURRENT_TIMESTAMP ELSE completed_at END
            WHERE id = :id
            "#,
            params! {
                "status" => next_status,
                "uploaded_count" => saved_count + skipped_count + failed_count,
                "saved_count" => saved_count,
                "skipped_count" => skipped_count,
                "failed_count" => failed_count,
                "checkpoint_json" => serde_json::json!({
                    "savedCount": saved_count,
                    "skippedCount": skipped_count,
                    "failedCount": failed_count,
                    "remainingCount": remaining_count,
                }).to_string(),
                "error_message" => failed_items
                    .first()
                    .and_then(|item| item.get("errorMessage"))
                    .and_then(serde_json::Value::as_str),
                "status_for_lock" => next_status,
                "status_for_complete" => next_status,
                "id" => session_id,
            },
        )
        .map_err(|err| format!("无法更新导入任务：{err}"))?;
        write_import_audit(
            &mut conn,
            session_id,
            "commit",
            Some(&session.status),
            Some(next_status),
            Some(serde_json::json!({
                "requestedCount": items.len(),
                "savedCount": saved_items.len(),
                "skippedCount": skipped_items.len(),
                "failedCount": failed_items.len(),
            })),
            None,
        )?;
        conn.query_drop("COMMIT")
            .map_err(|err| format!("无法提交导入任务：{err}"))?;
        committed = true;
        if next_status == "completed" {
            remove_import_session_staging(&mut conn, &app, session_id)?;
        }
        Ok(())
    })();

    if let Err(err) = save_result {
        if !committed {
            let _ = conn.query_drop("ROLLBACK");
            for path in &written_paths {
                let _ = fs::remove_file(path);
            }
        }
        return Err(err);
    }
    let message = if failed_items.is_empty() {
        format!("已保存 {} 条，跳过 {} 条", saved_items.len(), skipped_items.len())
    } else {
        format!(
            "已保存 {} 条，跳过 {} 条，失败 {} 条",
            saved_items.len(),
            skipped_items.len(),
            failed_items.len()
        )
    };
    let saved_count = saved_items.len() as u64;
    let skipped_count = skipped_items.len() as u64;
    let failed_count = failed_items.len() as u64;
    Ok(serde_json::json!({
        "message": message,
        "data": app_data(&app, default_group_id),
        "savedItems": saved_items,
        "skippedItems": skipped_items,
        "failedItems": failed_items,
        "savedCount": saved_count,
        "skippedCount": skipped_count,
        "failedCount": failed_count,
    }))
}

// 中文注释：是什么：recover_stale_import_sessions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 recover_stale_import_sessions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn recover_stale_import_sessions(conn: &mut PooledConn) -> AppResult<()> {
    conn.exec_drop(
        r#"
        UPDATE import_sessions
        SET status = 'queued',
            locked_by = NULL,
            locked_at = NULL,
            heartbeat_at = NULL,
            error_message = '导入队列心跳超时，已自动恢复排队',
            retry_count = retry_count + 1
        WHERE status = 'running'
            AND (
                (heartbeat_at IS NOT NULL AND heartbeat_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL :stale_seconds SECOND))
                OR (heartbeat_at IS NULL AND locked_at IS NOT NULL AND locked_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL :stale_seconds_fallback SECOND))
            )
        "#,
        params! {
            "stale_seconds" => IMPORT_QUEUE_STALE_SECS,
            "stale_seconds_fallback" => IMPORT_QUEUE_STALE_SECS,
        },
    )
    .map_err(|err| format!("无法恢复超时导入任务：{err}"))
}

// 中文注释：是什么：claim_queued_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 claim_queued_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn claim_queued_import_session(app: &AppHandle) -> AppResult<Option<ImportSession>> {
    let config = read_db_config(app);
    let mut conn = mysql_conn(&config)?;
    recover_stale_import_sessions(&mut conn)?;
    let row: Option<Row> = conn
        .exec_first(
            r#"
            SELECT
                s.*,
                g.name AS target_group_name,
                DATE_FORMAT(s.started_at, '%Y-%m-%d %H:%i:%s') AS started_at,
                DATE_FORMAT(s.completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at,
                DATE_FORMAT(s.locked_at, '%Y-%m-%d %H:%i:%s') AS locked_at,
                DATE_FORMAT(s.heartbeat_at, '%Y-%m-%d %H:%i:%s') AS heartbeat_at,
                DATE_FORMAT(s.next_retry_at, '%Y-%m-%d %H:%i:%s') AS next_retry_at,
                DATE_FORMAT(s.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at,
                DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM import_sessions s
            LEFT JOIN material_groups g ON g.id = s.target_group_id
            WHERE s.status = 'queued'
                AND s.pause_requested = 0
                AND s.cancel_requested = 0
                AND (s.next_retry_at IS NULL OR s.next_retry_at <= CURRENT_TIMESTAMP)
            ORDER BY s.priority DESC, s.updated_at ASC, s.id ASC
            LIMIT 1
            "#,
            (),
        )
        .map_err(|err| format!("无法读取导入队列：{err}"))?;
    let Some(row) = row else {
        return Ok(None);
    };
    let session = import_session_from_row(row);
    conn.exec_drop(
        r#"
        UPDATE import_sessions
        SET status = 'running',
            locked_by = 'tauri',
            locked_at = CURRENT_TIMESTAMP,
            heartbeat_at = CURRENT_TIMESTAMP,
            started_at = COALESCE(started_at, CURRENT_TIMESTAMP)
        WHERE id = :id AND status = 'queued'
        "#,
        params! { "id" => session.id },
    )
    .map_err(|err| format!("无法领取导入任务：{err}"))?;
    if conn.affected_rows() == 0 {
        return Ok(None);
    }
    Ok(Some(session))
}

// 中文注释：是什么：next_queued_import_batch 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 next_queued_import_batch 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn next_queued_import_batch(app: &AppHandle, session_id: u64, limit: u64) -> AppResult<Option<(ImportSession, Vec<String>)>> {
    let config = read_db_config(app);
    let mut conn = mysql_conn(&config)?;
    let session = load_import_session(&mut conn, session_id)?;
    let controls: Option<Row> = conn
        .exec_first(
            "SELECT pause_requested, cancel_requested FROM import_sessions WHERE id = :id LIMIT 1",
            params! { "id" => session_id },
        )
        .map_err(|err| format!("无法读取导入控制状态：{err}"))?;
    let pause_requested = controls
        .as_ref()
        .and_then(|row| row.get::<u64, _>("pause_requested"))
        .unwrap_or(0);
    let cancel_requested = controls
        .as_ref()
        .and_then(|row| row.get::<u64, _>("cancel_requested"))
        .unwrap_or(0);
    if cancel_requested > 0 {
        conn.exec_drop(
            "UPDATE import_sessions SET status = 'cancelled', locked_by = NULL, locked_at = NULL, completed_at = CURRENT_TIMESTAMP WHERE id = :id",
            params! { "id" => session_id },
        )
        .map_err(|err| format!("无法取消导入任务：{err}"))?;
        return Ok(None);
    }
    if pause_requested > 0 {
        conn.exec_drop(
            "UPDATE import_sessions SET status = 'paused', locked_by = NULL, locked_at = NULL WHERE id = :id",
            params! { "id" => session_id },
        )
        .map_err(|err| format!("无法暂停导入任务：{err}"))?;
        return Ok(None);
    }
    conn.exec_drop(
        "UPDATE import_sessions SET heartbeat_at = CURRENT_TIMESTAMP WHERE id = :id",
        params! { "id" => session_id },
    )
    .map_err(|err| format!("无法更新导入队列心跳：{err}"))?;
    let client_item_ids: Vec<String> = conn
        .exec_map(
            r#"
            SELECT client_item_id
            FROM import_items
            WHERE session_id = :session_id
                AND status NOT IN ('saved', 'skipped', 'rolled_back')
            ORDER BY sort_order ASC, id ASC
            LIMIT :limit
            "#,
            params! { "session_id" => session_id, "limit" => limit },
            |client_item_id| client_item_id,
        )
        .map_err(|err| format!("无法读取导入批次：{err}"))?;
    if client_item_ids.is_empty() {
        Ok(None)
    } else {
        Ok(Some((session, client_item_ids)))
    }
}

// 中文注释：是什么：commit_queued_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 commit_queued_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn commit_queued_import_session(app: AppHandle, session: ImportSession) -> AppResult<()> {
    loop {
        let Some((latest, client_item_ids)) = next_queued_import_batch(&app, session.id, IMPORT_QUEUE_BATCH_LIMIT)? else {
            return Ok(());
        };
        let result = commit_import_session(
            app.clone(),
            latest.id,
            Some(client_item_ids),
            Some(true),
            latest.target_group_id,
            Some(format!("{}-commit", latest.session_key)),
        )?;
        if result
            .get("failedItems")
            .and_then(serde_json::Value::as_array)
            .map(|items| !items.is_empty())
            .unwrap_or(false)
        {
            return Ok(());
        }
    }
}

// 中文注释：是什么：run_import_queue_once 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 run_import_queue_once 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn run_import_queue_once(app: AppHandle) -> AppResult<()> {
    let Some(session) = claim_queued_import_session(&app)? else {
        return Ok(());
    };
    commit_queued_import_session(app, session)
}

// 中文注释：是什么：start_import_queue 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 start_import_queue 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn start_import_queue(app: AppHandle) {
    std::thread::spawn(move || loop {
        if let Err(err) = run_import_queue_once(app.clone()) {
            eprintln!("[import-queue] {err}");
        }
        std::thread::sleep(Duration::from_secs(3));
    });
}

// 中文注释：是什么：upsert_import_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 upsert_import_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn upsert_import_items(
    app: AppHandle,
    session_id: u64,
    items: Vec<ImportItemPayload>,
) -> AppResult<CountResult> {
    if items.is_empty() {
        return Ok(CountResult { saved_count: 0 });
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let _ = load_import_session(&mut conn, session_id)?;
    for (index, item) in items.iter().enumerate() {
        let client_item_id = normalize_short_label(Some(item.client_item_id.clone()), "item", 120);
        let text_content = if item.text.trim().is_empty() {
            item.text_preview.trim()
        } else {
            item.text.trim()
        };
        let text_preview = import_text_preview(if item.text_preview.trim().is_empty() {
            text_content
        } else {
            item.text_preview.trim()
        });
        let tags_json = serde_json::to_string(&normalize_backup_tags(&item.tags, &[]))
            .unwrap_or_else(|_| "[]".to_string());
        conn.exec_drop(
            r#"
            INSERT INTO import_items
                (session_id, client_item_id, target_group_id, status, item_type, title, text_preview, text_content,
                 tags_json, source_meta_json, content_hash, perceptual_hash, image_width, image_height,
                 original_size, compressed_size, staging_file_path, material_item_id, error_message,
                 retry_count, sort_order)
            VALUES
                (:session_id, :client_item_id, :target_group_id, :status, :item_type, :title, :text_preview, :text_content,
                 :tags_json, :source_meta_json, :content_hash, :perceptual_hash, :image_width, :image_height,
                 :original_size, :compressed_size, :staging_file_path, :material_item_id, :error_message,
                 :retry_count, :sort_order)
            ON DUPLICATE KEY UPDATE
                target_group_id = VALUES(target_group_id),
                status = VALUES(status),
                item_type = VALUES(item_type),
                title = VALUES(title),
                text_preview = VALUES(text_preview),
                text_content = VALUES(text_content),
                tags_json = VALUES(tags_json),
                source_meta_json = VALUES(source_meta_json),
                content_hash = VALUES(content_hash),
                perceptual_hash = VALUES(perceptual_hash),
                image_width = VALUES(image_width),
                image_height = VALUES(image_height),
                original_size = VALUES(original_size),
                compressed_size = VALUES(compressed_size),
                staging_file_path = VALUES(staging_file_path),
                material_item_id = VALUES(material_item_id),
                error_message = VALUES(error_message),
                retry_count = VALUES(retry_count),
                sort_order = VALUES(sort_order)
            "#,
            params! {
                "session_id" => session_id,
                "client_item_id" => client_item_id,
                "target_group_id" => item.target_group_id,
                "status" => normalize_import_item_status(Some(item.status.clone()), "draft"),
                "item_type" => normalize_short_label(Some(item.item_type.clone()), "text", 24),
                "title" => optional_title(item.title.clone()),
                "text_preview" => if text_preview.is_empty() { None } else { Some(text_preview) },
                "text_content" => if text_content.is_empty() { None } else { Some(text_content) },
                "tags_json" => tags_json,
                "source_meta_json" => json_text(item.source_meta.clone()),
                "content_hash" => optional_label(Some(item.content_hash.clone())),
                "perceptual_hash" => optional_label(Some(item.perceptual_hash.clone())),
                "image_width" => item.image_width,
                "image_height" => item.image_height,
                "original_size" => item.original_size,
                "compressed_size" => item.compressed_size,
                "staging_file_path" => optional_label(Some(item.staging_file_path.clone())).map(|value| value.chars().take(512).collect::<String>()),
                "material_item_id" => item.material_item_id,
                "error_message" => optional_label(Some(item.error_message.clone())).map(|value| value.chars().take(2000).collect::<String>()),
                "retry_count" => item.retry_count,
                "sort_order" => if item.sort_order > 0 { item.sort_order } else { index as u64 },
            },
        )
        .map_err(|err| format!("无法保存导入明细：{err}"))?;
    }
    write_import_audit(
        &mut conn,
        session_id,
        "upsert_items",
        None,
        None,
        Some(serde_json::json!({ "count": items.len() })),
        None,
    )?;
    Ok(CountResult {
        saved_count: items.len() as u64,
    })
}

// 中文注释：是什么：update_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn update_import_session(
    app: AppHandle,
    session_id: u64,
    status: Option<String>,
    prepared_count: Option<u64>,
    uploaded_count: Option<u64>,
    saved_count: Option<u64>,
    skipped_count: Option<u64>,
    failed_count: Option<u64>,
    checkpoint: Option<serde_json::Value>,
    error_message: Option<String>,
) -> AppResult<ImportSession> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    let next_status = normalize_import_status(status, &current.status);
    conn.exec_drop(
        r#"
        UPDATE import_sessions
        SET status = :status,
            prepared_count = :prepared_count,
            uploaded_count = :uploaded_count,
            saved_count = :saved_count,
            skipped_count = :skipped_count,
            failed_count = :failed_count,
            checkpoint_json = :checkpoint_json,
            error_message = :error_message,
            started_at = CASE WHEN :status_for_start = 'running' AND started_at IS NULL THEN CURRENT_TIMESTAMP ELSE started_at END,
            completed_at = CASE WHEN :status_for_complete IN ('completed', 'cancelled', 'failed', 'rolled_back') THEN CURRENT_TIMESTAMP ELSE completed_at END
        WHERE id = :id
        "#,
        params! {
            "id" => session_id,
            "status" => &next_status,
            "prepared_count" => prepared_count.unwrap_or(current.prepared_count),
            "uploaded_count" => uploaded_count.unwrap_or(current.uploaded_count),
            "saved_count" => saved_count.unwrap_or(current.saved_count),
            "skipped_count" => skipped_count.unwrap_or(current.skipped_count),
            "failed_count" => failed_count.unwrap_or(current.failed_count),
            "checkpoint_json" => json_text(checkpoint.or(current.checkpoint.clone())),
            "error_message" => optional_label(error_message).or_else(|| {
                if current.error_message.is_empty() { None } else { Some(current.error_message.clone()) }
            }),
            "status_for_start" => &next_status,
            "status_for_complete" => &next_status,
        },
    )
    .map_err(|err| format!("无法更新导入任务：{err}"))?;
    write_import_audit(
        &mut conn,
        session_id,
        "update_session",
        Some(&current.status),
        Some(&next_status),
        None,
        None,
    )?;
    load_import_session(&mut conn, session_id)
}

// 中文注释：是什么：update_import_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_import_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn update_import_items(
    app: AppHandle,
    session_id: u64,
    items: Vec<ImportItemPayload>,
) -> AppResult<UpdatedCountResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let _ = load_import_session(&mut conn, session_id)?;
    let mut updated_count = 0;
    for item in items {
        let client_item_id = item.client_item_id.trim().chars().take(120).collect::<String>();
        if client_item_id.is_empty() {
            continue;
        }
        conn.exec_drop(
            r#"
            UPDATE import_items
            SET status = :status,
                material_item_id = :material_item_id,
                target_group_id = COALESCE(:target_group_id, target_group_id),
                error_message = :error_message,
                retry_count = retry_count + :retry_delta
            WHERE session_id = :session_id AND client_item_id = :client_item_id
            "#,
            params! {
                "session_id" => session_id,
                "client_item_id" => client_item_id,
                "status" => normalize_import_item_status(Some(item.status), "draft"),
                "material_item_id" => item.material_item_id,
                "target_group_id" => item.target_group_id,
                "error_message" => optional_label(Some(item.error_message)).map(|value| value.chars().take(2000).collect::<String>()),
                "retry_delta" => item.retry_delta,
            },
        )
        .map_err(|err| format!("无法更新导入明细：{err}"))?;
        updated_count += conn.affected_rows();
    }
    write_import_audit(
        &mut conn,
        session_id,
        "update_items",
        None,
        None,
        Some(serde_json::json!({ "count": updated_count })),
        None,
    )?;
    Ok(UpdatedCountResult { updated_count })
}

// 中文注释：是什么：rollback_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rollback_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn rollback_import_session(app: AppHandle, session_id: u64) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let session = load_import_session(&mut conn, session_id)?;
    let ids: Vec<u64> = conn
        .exec_map(
            "SELECT material_item_id FROM import_items WHERE session_id = :session_id AND material_item_id IS NOT NULL",
            params! { "session_id" => session_id },
            |id: u64| id,
        )
        .map_err(|err| format!("无法读取导入素材：{err}"))?;
    let ids = unique_ids(ids);
    begin_transaction(&mut conn, "无法开始撤回导入事务")?;
    let result: AppResult<u64> = (|| {
        let mut deleted_count = 0;
        if !ids.is_empty() {
            deleted_count = soft_delete_rows(&mut conn, "material_items", &ids)?;
            write_operation_journal(
                &mut conn,
                "rollback_import_session",
                "material_item",
                &format!("撤回导入 {deleted_count} 条素材"),
                Some(serde_json::json!({ "sessionId": session_id, "sessionKey": session.session_key.clone() })),
                Some(serde_json::json!({ "itemIds": ids })),
                Some(deleted_after_json()),
            )?;
        }
        conn.exec_drop(
            "UPDATE import_items SET status = 'rolled_back' WHERE session_id = :session_id AND material_item_id IS NOT NULL",
            params! { "session_id" => session_id },
        )
        .map_err(|err| format!("无法更新导入明细：{err}"))?;
        conn.exec_drop(
            "UPDATE import_sessions SET status = 'rolled_back', completed_at = CURRENT_TIMESTAMP WHERE id = :session_id",
            params! { "session_id" => session_id },
        )
        .map_err(|err| format!("无法更新导入任务：{err}"))?;
        write_import_audit(
            &mut conn,
            session_id,
            "rollback",
            Some(&session.status),
            Some("rolled_back"),
            Some(serde_json::json!({ "deletedCount": deleted_count })),
            None,
        )?;
        Ok(deleted_count)
    })();
    let deleted_count = match result {
        Ok(deleted_count) => {
            commit_transaction(&mut conn, "无法提交撤回导入事务")?;
            deleted_count
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    };
    remove_import_session_staging(&mut conn, &app, session_id)?;
    Ok(MutationResult {
        message: format!("已撤回 {} 条导入素材", deleted_count),
        data: app_data(&app, session.target_group_id),
    })
}

// 中文注释：是什么：load_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn load_history(
    app: AppHandle,
    group_filter: Option<String>,
    selected_group_id: Option<u64>,
    search_term: Option<String>,
    date: Option<String>,
    favorite_only: Option<bool>,
    sort_mode: Option<String>,
) -> AppResult<Vec<GenerationHistory>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let query = normalize_history_query(
        group_filter,
        selected_group_id,
        search_term,
        date,
        favorite_only,
        sort_mode,
        None,
        None,
    );
    load_history_rows(&mut conn, &query)
}

// 中文注释：是什么：load_history_page 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history_page 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn load_history_page(
    app: AppHandle,
    group_filter: Option<String>,
    selected_group_id: Option<u64>,
    search_term: Option<String>,
    date: Option<String>,
    favorite_only: Option<bool>,
    sort_mode: Option<String>,
    limit: Option<u64>,
    offset: Option<u64>,
) -> AppResult<PagedResult<GenerationHistory>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let query = normalize_history_query(
        group_filter,
        selected_group_id,
        search_term,
        date,
        favorite_only,
        sort_mode,
        limit,
        offset,
    );
    load_history_page_rows(&mut conn, &query)
}

// 中文注释：是什么：load_material_page 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_material_page 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn load_material_page(
    app: AppHandle,
    group_id: Option<u64>,
    search_term: Option<String>,
    status_filter: Option<String>,
    type_filter: Option<String>,
    weight_filter: Option<String>,
    tag_filter: Option<String>,
    source_filter: Option<String>,
    sort_mode: Option<String>,
    limit: Option<u64>,
    offset: Option<u64>,
) -> AppResult<PagedResult<MaterialItem>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let query = normalize_material_query(
        group_id,
        search_term,
        status_filter,
        type_filter,
        weight_filter,
        tag_filter,
        source_filter,
        sort_mode,
        limit,
        offset,
    );
    load_material_page_rows(&mut conn, &query)
}

// 中文注释：是什么：list_background_assets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 list_background_assets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn list_background_assets(
    app: AppHandle,
    search_term: Option<String>,
    status_filter: Option<String>,
    motion_filter: Option<String>,
    sort_mode: Option<String>,
    limit: Option<u64>,
    offset: Option<u64>,
) -> AppResult<BackgroundAssetPage> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    let query = normalize_background_query(
        search_term,
        status_filter,
        motion_filter,
        sort_mode,
        limit,
        offset,
    );
    load_background_page_rows(&app, &mut conn, &query)
}

// 中文注释：是什么：upload_background_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 upload_background_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn upload_background_asset(
    app: AppHandle,
    title: Option<String>,
    image: MaterialImageUpload,
    palette: Option<serde_json::Value>,
    tags: Option<Vec<String>>,
    weight: Option<f64>,
    enabled: Option<bool>,
    motion_preset: Option<String>,
) -> AppResult<BackgroundAsset> {
    let decoded = decode_image_upload_full(&image)?;
    let title = optional_title(title).unwrap_or_else(|| {
        decoded
            .file_name
            .rsplit_once('.')
            .map(|(name, _)| name)
            .unwrap_or(decoded.file_name.as_str())
            .chars()
            .take(200)
            .collect()
    });
    let (file_path, thumbnail_path) = save_background_asset(&app, &decoded)?;
    let written_paths = [Some(file_path.clone()), thumbnail_path.clone()]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>();
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    let result = conn.exec_drop(
        r#"
        INSERT INTO background_assets
            (title, file_name, file_path, mime_type, file_size, content_hash,
             thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
             weight, enabled, motion_preset)
        VALUES
            (:title, :file_name, :file_path, :mime_type, :file_size, :content_hash,
             :thumbnail_path, :thumbnail_mime_type, :thumbnail_size, :palette_json, :tags_json,
             :weight, :enabled, :motion_preset)
        "#,
        params! {
            "title" => title,
            "file_name" => decoded.file_name,
            "file_path" => file_path,
            "mime_type" => decoded.mime_type,
            "file_size" => decoded.bytes.len() as u64,
            "content_hash" => decoded.content_hash,
            "thumbnail_path" => thumbnail_path,
            "thumbnail_mime_type" => decoded.thumbnail.as_ref().map(|thumbnail| thumbnail.mime_type.as_str()),
            "thumbnail_size" => decoded.thumbnail.as_ref().map(|thumbnail| thumbnail.bytes.len() as u64).unwrap_or(0),
            "palette_json" => json_text(normalize_background_palette(palette)),
            "tags_json" => serde_json::to_string(&normalize_backup_tags(&tags.unwrap_or_default(), &[])).unwrap_or_else(|_| "[]".to_string()),
            "weight" => normalized_weight(weight.unwrap_or(1.0)),
            "enabled" => if enabled.unwrap_or(true) { 1 } else { 0 },
            "motion_preset" => normalize_background_motion_preset(motion_preset),
        },
    );
    if let Err(err) = result {
        remove_material_files(&app, &written_paths);
        return Err(format!("无法保存背景图片：{err}"));
    }
    clear_background_summary_cache();
    let id = conn.last_insert_id();
    load_background_asset_by_id(&app, &mut conn, id)?.ok_or_else(|| "背景图片不存在".to_string())
}

// 中文注释：是什么：update_background_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_background_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn update_background_asset(
    app: AppHandle,
    id: u64,
    title: Option<String>,
    enabled: Option<bool>,
    weight: Option<f64>,
    motion_preset: Option<String>,
    palette: Option<serde_json::Value>,
    tags: Option<Vec<String>>,
) -> AppResult<BackgroundAsset> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    let mut fields = Vec::new();
    let mut params = Vec::new();
    if let Some(title) = title {
        fields.push("title = ?");
        params.push(Value::from(optional_title(Some(title))));
    }
    if let Some(enabled) = enabled {
        fields.push("enabled = ?");
        params.push(Value::from(if enabled { 1 } else { 0 }));
    }
    if let Some(weight) = weight {
        fields.push("weight = ?");
        params.push(Value::from(normalized_weight(weight)));
    }
    if let Some(motion_preset) = motion_preset {
        fields.push("motion_preset = ?");
        params.push(Value::from(normalize_background_motion_preset(Some(motion_preset))));
    }
    if let Some(palette) = palette {
        fields.push("palette_json = ?");
        params.push(Value::from(json_text(normalize_background_palette(Some(palette)))));
    }
    if let Some(tags) = tags {
        fields.push("tags_json = ?");
        params.push(Value::from(
            serde_json::to_string(&normalize_backup_tags(&tags, &[])).unwrap_or_else(|_| "[]".to_string()),
        ));
    }
    if !fields.is_empty() {
        params.push(Value::from(id));
        conn.exec_drop(
            format!("UPDATE background_assets SET {} WHERE id = ?", fields.join(", ")),
            Params::Positional(params),
        )
        .map_err(|err| format!("无法更新背景图片：{err}"))?;
        clear_background_summary_cache();
    }
    load_background_asset_by_id(&app, &mut conn, id)?.ok_or_else(|| "背景图片不存在".to_string())
}

// 中文注释：是什么：delete_background_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_background_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn delete_background_asset(app: AppHandle, id: u64) -> AppResult<serde_json::Value> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    let paths = conn
        .exec_first::<(String, Option<String>), _, _>(
            "SELECT file_path, thumbnail_path FROM background_assets WHERE id = :id",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取背景图片：{err}"))?;
    let Some((file_path, thumbnail_path)) = paths else {
        return Ok(serde_json::json!({ "deletedCount": 0, "message": "背景图片不存在" }));
    };
    conn.exec_drop("DELETE FROM background_assets WHERE id = :id", params! { "id" => id })
        .map_err(|err| format!("无法删除背景图片：{err}"))?;
    clear_background_summary_cache();
    remove_material_files(
        &app,
        &[Some(file_path), thumbnail_path]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>(),
    );
    Ok(serde_json::json!({ "deletedCount": 1, "message": "已删除背景图片" }))
}

// 中文注释：是什么：pick_background_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pick_background_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn pick_background_asset(
    app: AppHandle,
    previous_id: Option<u64>,
    seed: Option<String>,
) -> AppResult<Option<BackgroundAsset>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    let mut rows: Vec<(u64, f64)> = conn
        .exec(
            r#"
            SELECT id, weight
            FROM background_assets
            WHERE enabled = 1 AND weight > 0 AND (:previous_id IS NULL OR id <> :previous_id)
            ORDER BY id ASC
            "#,
            params! { "previous_id" => previous_id },
        )
        .map_err(|err| format!("无法读取背景随机池：{err}"))?;
    if rows.is_empty() && previous_id.is_some() {
        rows = conn
            .query("SELECT id, weight FROM background_assets WHERE enabled = 1 AND weight > 0 ORDER BY id ASC")
            .map_err(|err| format!("无法读取背景随机池：{err}"))?;
    }
    if rows.is_empty() {
        return Ok(None);
    }
    let total_weight = rows
        .iter()
        .map(|(_, weight)| weight.max(0.0))
        .sum::<f64>();
    if total_weight <= 0.0 {
        return Ok(None);
    }
    let mut random = RandomNumberSource::new(seed.as_deref());
    let mut cursor = random.next_f64() * total_weight;
    let mut selected_id = rows[0].0;
    for (id, weight) in rows {
        cursor -= weight.max(0.0);
        if cursor <= 0.0 {
            selected_id = id;
            break;
        }
    }
    load_background_asset_by_id(&app, &mut conn, selected_id)
}

// 中文注释：是什么：initialize_database 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 initialize_database 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn initialize_database(app: AppHandle, config: DbConfig) -> AppResult<AppData> {
    let config = merge_saved_password(&app, config);
    ensure_database(&config)?;
    write_db_config(&app, &config)?;
    Ok(app_data(&app, None))
}

// 中文注释：是什么：test_connection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 test_connection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：save_app_settings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_app_settings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn save_app_settings(app: AppHandle, settings: AppSettings) -> AppResult<AppData> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    save_settings_to_db(&mut conn, &settings)?;
    conn.exec_drop(
        "UPDATE memory_plans SET desired_retention = :retention WHERE enabled = 1",
        params! { "retention" => normalize_desired_retention(settings.memory_desired_retention) },
    )
    .map_err(|err| format!("无法更新目标记忆率：{err}"))?;
    Ok(app_data(&app, settings.default_group_id))
}

// 中文注释：是什么：create_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：复制素材库时复用附件文件路径，只复制素材记录和附件引用，避免大图库执行重复文件写入。
fn material_group_copy_name(conn: &mut PooledConn, base_name: &str) -> AppResult<String> {
    let trimmed = non_empty_name(base_name, "素材库名称")?;
    let copy_base = format!("{trimmed} 副本");
    let exists = |conn: &mut PooledConn, name: &str| -> AppResult<bool> {
        Ok(conn
            .exec_first::<u64, _, _>(
                "SELECT COUNT(*) FROM material_groups WHERE name = :name AND deleted_at IS NULL",
                params! { "name" => name },
            )
            .map_err(|err| format!("无法检查素材库名称：{err}"))?
            .unwrap_or_default()
            > 0)
    };
    if !exists(conn, &copy_base)? {
        return Ok(copy_base);
    }
    for index in 2..1000 {
        let candidate = format!("{copy_base} {index}");
        if !exists(conn, &candidate)? {
            return Ok(candidate);
        }
    }
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    Ok(format!("{copy_base} {millis}"))
}

#[tauri::command]
fn copy_group(app: AppHandle, id: u64, name: Option<String>) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let (source_name, display_config_json) = conn
        .exec_first::<(String, Option<String>), _, _>(
            "SELECT name, display_config_json FROM material_groups WHERE id = :id AND deleted_at IS NULL AND archived = 0",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取素材库：{err}"))?
        .ok_or_else(|| "素材库不存在".to_string())?;
    let target_name = match name {
        Some(value) if !value.trim().is_empty() => non_empty_name(&value, "素材库名称")?,
        _ => material_group_copy_name(&mut conn, &source_name)?,
    };
    begin_transaction(&mut conn, "无法开始复制素材库事务")?;
    let result: AppResult<u64> = (|| {
        conn.exec_drop(
            "INSERT INTO material_groups (name, display_config_json) VALUES (:name, :display_config_json)",
            params! { "name" => &target_name, "display_config_json" => display_config_json },
        )
        .map_err(|err| format!("无法复制素材库：{err}"))?;
        let new_group_id = conn.last_insert_id();
        let items: Vec<Row> = conn
            .exec(
                r#"
                SELECT id, item_type, title, value, tags_json, enabled, weight, content_hash,
                    note, favorite, pinned, source_meta_json, import_session_id
                FROM material_items
                WHERE group_id = :group_id AND deleted_at IS NULL
                ORDER BY id ASC
                "#,
                params! { "group_id" => id },
            )
            .map_err(|err| format!("无法读取待复制素材：{err}"))?;
        for mut item in items {
            let source_item_id = item.take::<u64, _>("id").unwrap_or_default();
            conn.exec_drop(
                r#"
                INSERT INTO material_items
                    (group_id, item_type, title, value, tags_json, enabled, weight, content_hash,
                        note, favorite, pinned, source_meta_json, import_session_id)
                VALUES
                    (:group_id, :item_type, :title, :value, :tags_json, :enabled, :weight, :content_hash,
                        :note, :favorite, :pinned, :source_meta_json, :import_session_id)
                "#,
                params! {
                    "group_id" => new_group_id,
                    "item_type" => item.take::<String, _>("item_type").unwrap_or_else(|| "text".to_string()),
                    "title" => item.take::<Option<String>, _>("title").flatten(),
                    "value" => item.take::<String, _>("value").unwrap_or_default(),
                    "tags_json" => item.take::<Option<String>, _>("tags_json").flatten(),
                    "enabled" => item.take::<u8, _>("enabled").unwrap_or(1),
                    "weight" => item.take::<f64, _>("weight").unwrap_or(1.0),
                    "content_hash" => item.take::<Option<String>, _>("content_hash").flatten(),
                    "note" => item.take::<Option<String>, _>("note").flatten(),
                    "favorite" => item.take::<u8, _>("favorite").unwrap_or_default(),
                    "pinned" => item.take::<u8, _>("pinned").unwrap_or_default(),
                    "source_meta_json" => item.take::<Option<String>, _>("source_meta_json").flatten(),
                    "import_session_id" => item.take::<Option<u64>, _>("import_session_id").flatten(),
                },
            )
            .map_err(|err| format!("无法复制素材：{err}"))?;
            let new_item_id = conn.last_insert_id();
            let assets: Vec<Row> = conn
                .exec(
                    r#"
                    SELECT asset_type, file_name, file_path, mime_type, file_size, content_hash,
                        thumbnail_path, thumbnail_mime_type, thumbnail_size, source_meta_json, sort_order
                    FROM material_assets
                    WHERE item_id = :item_id
                    ORDER BY sort_order ASC, id ASC
                    "#,
                    params! { "item_id" => source_item_id },
                )
                .map_err(|err| format!("无法读取素材附件：{err}"))?;
            for mut asset in assets {
                conn.exec_drop(
                    r#"
                    INSERT INTO material_assets
                        (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
                            thumbnail_path, thumbnail_mime_type, thumbnail_size, source_meta_json, sort_order)
                    VALUES
                        (:item_id, :asset_type, :file_name, :file_path, :mime_type, :file_size, :content_hash,
                            :thumbnail_path, :thumbnail_mime_type, :thumbnail_size, :source_meta_json, :sort_order)
                    "#,
                    params! {
                        "item_id" => new_item_id,
                        "asset_type" => asset.take::<String, _>("asset_type").unwrap_or_else(|| "image".to_string()),
                        "file_name" => asset.take::<String, _>("file_name").unwrap_or_default(),
                        "file_path" => asset.take::<String, _>("file_path").unwrap_or_default(),
                        "mime_type" => asset.take::<String, _>("mime_type").unwrap_or_default(),
                        "file_size" => asset.take::<u64, _>("file_size").unwrap_or_default(),
                        "content_hash" => asset.take::<Option<String>, _>("content_hash").flatten(),
                        "thumbnail_path" => asset.take::<Option<String>, _>("thumbnail_path").flatten(),
                        "thumbnail_mime_type" => asset.take::<Option<String>, _>("thumbnail_mime_type").flatten(),
                        "thumbnail_size" => asset.take::<Option<u64>, _>("thumbnail_size").flatten(),
                        "source_meta_json" => asset.take::<Option<String>, _>("source_meta_json").flatten(),
                        "sort_order" => asset.take::<u64, _>("sort_order").unwrap_or_default(),
                    },
                )
                .map_err(|err| format!("无法复制素材附件：{err}"))?;
            }
        }
        write_operation_journal(
            &mut conn,
            "copy_group",
            "material_group",
            &format!("复制素材库：{source_name} -> {target_name}"),
            Some(serde_json::json!({ "sourceGroupId": id, "targetGroupId": new_group_id })),
            None,
            None,
        )?;
        Ok(new_group_id)
    })();
    match result {
        Ok(new_group_id) => {
            commit_transaction(&mut conn, "无法提交复制素材库事务")?;
            Ok(MutationResult {
                message: format!("已复制素材库：{target_name}"),
                data: app_data(&app, Some(new_group_id)),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

// 中文注释：是什么：rename_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rename_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：save_group_display_config 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_group_display_config 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn save_group_display_config(
    app: AppHandle,
    id: u64,
    display_config: MaterialGroupDisplayConfig,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, id)? {
        return Err("素材库不存在".to_string());
    }
    let display_config = normalize_group_display_config(display_config);
    let display_config_json = serde_json::to_string(&display_config)
        .map_err(|err| format!("无法保存素材库展示配置：{err}"))?;
    conn.exec_drop(
        "UPDATE material_groups SET display_config_json = :display_config_json WHERE id = :id",
        params! { "display_config_json" => display_config_json, "id" => id },
    )
    .map_err(|err| format!("无法保存素材库展示配置：{err}"))?;
    Ok(MutationResult {
        message: "素材库展示配置已保存".to_string(),
        data: app_data(&app, Some(id)),
    })
}

#[tauri::command]
fn archive_group(app: AppHandle, id: u64, archived: bool) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_name = conn
        .exec_first::<String, _, _>(
            "SELECT name FROM material_groups WHERE id = :id AND deleted_at IS NULL",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取素材库：{err}"))?
        .ok_or_else(|| "素材库不存在".to_string())?;
    if archived {
        let active_count = conn
            .query_first::<u64, _>(
                "SELECT COUNT(*) FROM material_groups WHERE deleted_at IS NULL AND archived = 0",
            )
            .map_err(|err| format!("无法读取素材库数量：{err}"))?
            .unwrap_or_default();
        if active_count <= 1 {
            return Err("至少需要保留一个未归档素材库".to_string());
        }
    }
    begin_transaction(&mut conn, "无法开始归档素材库事务")?;
    let result: AppResult<Option<u64>> = (|| {
        conn.exec_drop(
            r#"
            UPDATE material_groups
            SET archived = :archived,
                archived_at = CASE WHEN :archived = 1 THEN CURRENT_TIMESTAMP ELSE NULL END
            WHERE id = :id AND deleted_at IS NULL
            "#,
            params! { "archived" => if archived { 1 } else { 0 }, "id" => id },
        )
        .map_err(|err| format!("无法更新素材库归档状态：{err}"))?;
        let mut settings = load_settings(&mut conn).unwrap_or_default();
        let fallback_group_id = if archived {
            conn.exec_first::<u64, _, _>(
                "SELECT id FROM material_groups WHERE id <> :id AND deleted_at IS NULL AND archived = 0 ORDER BY id LIMIT 1",
                params! { "id" => id },
            )
            .map_err(|err| format!("无法读取备用素材库：{err}"))?
        } else {
            Some(id)
        };
        if archived && settings.default_group_id == Some(id) {
            settings.default_group_id = fallback_group_id;
            save_settings_to_db(&mut conn, &settings)?;
        }
        let summary = if archived {
            format!("归档素材库：{group_name}")
        } else {
            format!("取消归档素材库：{group_name}")
        };
        write_operation_journal(
            &mut conn,
            if archived { "archive_group" } else { "unarchive_group" },
            "material_group",
            &summary,
            Some(serde_json::json!({ "groupId": id, "archived": archived })),
            None,
            None,
        )?;
        Ok(fallback_group_id)
    })();
    match result {
        Ok(fallback_group_id) => {
            commit_transaction(&mut conn, "无法提交归档素材库事务")?;
            Ok(MutationResult {
                message: if archived {
                    "素材库已归档".to_string()
                } else {
                    "素材库已取消归档".to_string()
                },
                data: app_data(&app, fallback_group_id),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
fn merge_groups(
    app: AppHandle,
    source_group_ids: Vec<u64>,
    target_group_id: u64,
    archive_sources: bool,
) -> AppResult<MutationResult> {
    let source_group_ids = unique_ids(source_group_ids)
        .into_iter()
        .filter(|id| *id != target_group_id)
        .collect::<Vec<_>>();
    if source_group_ids.is_empty() {
        return Err("请选择要合并的来源素材库".to_string());
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, target_group_id)? {
        return Err("目标素材库不存在".to_string());
    }
    let source_id_list = id_list(&source_group_ids);
    let existing_source_count = conn
        .query_first::<u64, _>(format!(
            "SELECT COUNT(*) FROM material_groups WHERE id IN ({source_id_list}) AND deleted_at IS NULL AND archived = 0"
        ))
        .map_err(|err| format!("无法读取来源素材库：{err}"))?
        .unwrap_or_default();
    if existing_source_count != source_group_ids.len() as u64 {
        return Err("部分来源素材库不存在或已归档".to_string());
    }
    begin_transaction(&mut conn, "无法开始合并素材库事务")?;
    let result: AppResult<u64> = (|| {
        conn.exec_drop(
            format!(
                "UPDATE material_items SET group_id = :target_group_id WHERE group_id IN ({source_id_list}) AND deleted_at IS NULL"
            ),
            params! { "target_group_id" => target_group_id },
        )
        .map_err(|err| format!("无法合并素材：{err}"))?;
        let moved_count = conn.affected_rows();
        if archive_sources {
            conn.query_drop(format!(
                "UPDATE material_groups SET archived = 1, archived_at = CURRENT_TIMESTAMP WHERE id IN ({source_id_list}) AND deleted_at IS NULL"
            ))
            .map_err(|err| format!("无法归档来源素材库：{err}"))?;
            let mut settings = load_settings(&mut conn).unwrap_or_default();
            if settings
                .default_group_id
                .is_some_and(|default_id| source_group_ids.contains(&default_id))
            {
                settings.default_group_id = Some(target_group_id);
                save_settings_to_db(&mut conn, &settings)?;
            }
        }
        write_operation_journal(
            &mut conn,
            "merge_groups",
            "material_group",
            &format!("合并素材库 {} 个到 #{target_group_id}", source_group_ids.len()),
            Some(serde_json::json!({
                "sourceGroupIds": source_group_ids,
                "targetGroupId": target_group_id,
                "archiveSources": archive_sources,
                "movedCount": moved_count,
            })),
            None,
            None,
        )?;
        Ok(moved_count)
    })();
    match result {
        Ok(moved_count) => {
            commit_transaction(&mut conn, "无法提交合并素材库事务")?;
            Ok(MutationResult {
                message: format!("已合并 {moved_count} 条素材"),
                data: app_data(&app, Some(target_group_id)),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

// 中文注释：是什么：record_display_observation 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 record_display_observation 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn record_display_observation(app: AppHandle, payload: DisplayObservationPayload) -> AppResult<bool> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let risk_flags_json = serde_json::to_string(&payload.risk_flags)
        .map_err(|err| format!("无法保存展示风险数据：{err}"))?;
    let rules_json = serde_json::to_string(&payload.rules)
        .map_err(|err| format!("无法保存展示规则数据：{err}"))?;
    let diagnostics_json = serde_json::to_string(&payload.diagnostics)
        .map_err(|err| format!("无法保存展示诊断数据：{err}"))?;
    conn.exec_drop(
        r#"
        INSERT INTO display_observations
            (event_type, item_key, kind, preferred_mode, layout_hint, quality_score, risk_flags_json, rules_json, diagnostics_json)
        VALUES
            (:event_type, :item_key, :kind, :preferred_mode, :layout_hint, :quality_score, :risk_flags_json, :rules_json, :diagnostics_json)
        "#,
        params! {
            "event_type" => trim_to_limit(&payload.event_type, 40),
            "item_key" => payload.item_key.as_deref().map(|value| trim_to_limit(value, 160)),
            "kind" => payload.kind.as_deref().map(|value| trim_to_limit(value, 40)),
            "preferred_mode" => payload.preferred_mode.as_deref().map(|value| trim_to_limit(value, 40)),
            "layout_hint" => payload.layout_hint.as_deref().map(|value| trim_to_limit(value, 40)),
            "quality_score" => payload.quality_score,
            "risk_flags_json" => risk_flags_json,
            "rules_json" => rules_json,
            "diagnostics_json" => diagnostics_json,
        },
    )
    .map_err(|err| format!("无法保存展示观测数据：{err}"))?;
    Ok(true)
}

// 中文注释：是什么：delete_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn delete_group(app: AppHandle, id: u64) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_count = conn
        .query_first::<u64, _>("SELECT COUNT(*) FROM material_groups WHERE deleted_at IS NULL AND archived = 0")
        .map_err(|err| format!("无法读取素材库数量：{err}"))?
        .unwrap_or(0);
    if group_count <= 1 {
        return Err("至少需要保留一个素材库".to_string());
    }
    let fallback_group_id = conn
        .exec_first::<u64, _, _>(
            "SELECT id FROM material_groups WHERE id <> :id AND deleted_at IS NULL AND archived = 0 ORDER BY id LIMIT 1",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取备用素材库：{err}"))?;
    let group_name = conn.exec_first::<String, _, _>(
        "SELECT name FROM material_groups WHERE id = :id AND deleted_at IS NULL AND archived = 0",
        params! { "id" => id },
    )
    .map_err(|err| format!("无法读取素材库：{err}"))?
    .ok_or_else(|| "素材库不存在".to_string())?;

    begin_transaction(&mut conn, "无法开始删除素材库事务")?;
    let result: AppResult<()> = (|| {
        let deleted_count = soft_delete_rows(&mut conn, "material_groups", &[id])?;
        if deleted_count == 0 {
            return Err("素材库不存在".to_string());
        }
        let mut settings = load_settings(&mut conn).unwrap_or_default();
        if settings.default_group_id == Some(id) {
            settings.default_group_id = fallback_group_id;
            save_settings_to_db(&mut conn, &settings)?;
        }
        write_operation_journal(
            &mut conn,
            "delete_group",
            "material_group",
            &format!("删除素材库：{group_name}"),
            None,
            Some(serde_json::json!({ "groupIds": [id] })),
            Some(deleted_after_json()),
        )
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交删除素材库事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    Ok(MutationResult {
        message: "素材库已移入回收站".to_string(),
        data: app_data(&app, fallback_group_id),
    })
}

// 中文注释：是什么：create_quote_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_quote_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：rename_quote_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rename_quote_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：delete_quote_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_quote_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn delete_quote_group(
    app: AppHandle,
    id: u64,
    material_group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_count = conn
        .query_first::<u64, _>("SELECT COUNT(*) FROM quote_groups WHERE deleted_at IS NULL")
        .map_err(|err| format!("无法读取语录库数量：{err}"))?
        .unwrap_or(0);
    if group_count <= 1 {
        return Err("至少需要保留一个语录库".to_string());
    }
    let group_name = conn.exec_first::<String, _, _>(
        "SELECT name FROM quote_groups WHERE id = :id AND deleted_at IS NULL",
        params! { "id" => id },
    )
    .map_err(|err| format!("无法读取语录库：{err}"))?
    .ok_or_else(|| "语录库不存在".to_string())?;

    begin_transaction(&mut conn, "无法开始删除语录库事务")?;
    let result: AppResult<()> = (|| {
        let deleted_count = soft_delete_rows(&mut conn, "quote_groups", &[id])?;
        if deleted_count == 0 {
            return Err("语录库不存在".to_string());
        }
        write_operation_journal(
            &mut conn,
            "delete_quote_group",
            "quote_group",
            &format!("删除语录库：{group_name}"),
            None,
            Some(serde_json::json!({ "groupIds": [id] })),
            Some(deleted_after_json()),
        )
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交删除语录库事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    Ok(MutationResult {
        message: "语录库已移入回收站".to_string(),
        data: app_data(&app, material_group_id),
    })
}

// 中文注释：是什么：add_quotes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_quotes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
                "SELECT value FROM quote_items WHERE group_id = :group_id AND deleted_at IS NULL",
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

    begin_transaction(&mut conn, "无法开始保存语录事务")?;
    let result: AppResult<Vec<u64>> = (|| {
        let mut inserted_ids = Vec::new();
        for value in &values {
            conn.exec_drop(
                "INSERT INTO quote_items (group_id, value, tags_json) VALUES (:group_id, :value, :tags_json)",
                params! {
                    "group_id" => group_id,
                    "value" => value,
                    "tags_json" => tags_json(&[value.as_str()]),
                },
            )
            .map_err(|err| format!("无法保存语录：{err}"))?;
            let item_id = conn.last_insert_id();
            sync_item_tags(&mut conn, "quote", item_id, &extract_tags(&[value.as_str()]))?;
            inserted_ids.push(item_id);
        }
        write_operation_journal(
            &mut conn,
            "add_quotes",
            "quote_item",
            &format!("新增 {} 条语录", inserted_ids.len()),
            Some(serde_json::json!({ "groupId": group_id })),
            None,
            Some(serde_json::json!({ "itemIds": inserted_ids.clone() })),
        )?;
        Ok(inserted_ids)
    })();
    match result {
        Ok(_) => commit_transaction(&mut conn, "无法提交保存语录事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }

    Ok(MutationResult {
        message: format!("已新增 {} 条语录", values.len()),
        data: app_data(&app, material_group_id),
    })
}

// 中文注释：是什么：update_quote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_quote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
        "UPDATE quote_items SET value = :value, tags_json = :tags_json, enabled = :enabled, weight = :weight, pinned = :pinned WHERE id = :id AND deleted_at IS NULL",
        params! {
            "value" => &value,
            "tags_json" => tags_json(&[value.as_str()]),
            "enabled" => if enabled { 1 } else { 0 },
            "weight" => weight,
            "pinned" => if pinned { 1 } else { 0 },
            "id" => id,
        },
    )
    .map_err(|err| format!("无法更新语录：{err}"))?;
    sync_item_tags(&mut conn, "quote", id, &extract_tags(&[value.as_str()]))?;
    Ok(MutationResult {
        message: "语录已更新".to_string(),
        data: app_data(&app, material_group_id),
    })
}

// 中文注释：是什么：record_quote_click 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 record_quote_click 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn record_quote_click(app: AppHandle, id: u64) -> AppResult<QuoteClickResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    quote_group_id(&mut conn, id)?;
    conn.exec_drop(
        r#"
        UPDATE quote_items
        SET click_count = click_count + 1,
            last_clicked_at = CURRENT_TIMESTAMP
        WHERE id = :id AND deleted_at IS NULL
        "#,
        params! { "id" => id },
    )
    .map_err(|err| format!("无法记录语录点击：{err}"))?;

    conn.exec_first::<(u64, u64, Option<String>), _, _>(
        r#"
        SELECT
            id,
            click_count,
            DATE_FORMAT(last_clicked_at, '%Y-%m-%d %H:%i:%s') AS last_clicked_at
        FROM quote_items
        WHERE id = :id AND deleted_at IS NULL
        "#,
        params! { "id" => id },
    )
    .map_err(|err| format!("无法读取语录点击次数：{err}"))?
    .map(|(id, click_count, last_clicked_at)| QuoteClickResult {
        id,
        click_count,
        last_clicked_at,
    })
    .ok_or_else(|| "语录不存在".to_string())
}

// 中文注释：是什么：delete_quote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_quote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn delete_quote(
    app: AppHandle,
    id: u64,
    material_group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    quote_group_id(&mut conn, id)?;
    begin_transaction(&mut conn, "无法开始删除语录事务")?;
    let result: AppResult<()> = (|| {
        let deleted_count = soft_delete_rows(&mut conn, "quote_items", &[id])?;
        if deleted_count == 0 {
            return Err("语录不存在".to_string());
        }
        write_operation_journal(
            &mut conn,
            "delete_quote",
            "quote_item",
            "删除语录",
            None,
            Some(serde_json::json!({ "itemIds": [id] })),
            Some(deleted_after_json()),
        )
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交删除语录事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    Ok(MutationResult {
        message: "语录已移入回收站".to_string(),
        data: app_data(&app, material_group_id),
    })
}

// 中文注释：是什么：add_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
                "SELECT value FROM material_items WHERE group_id = :group_id AND item_type = 'text' AND deleted_at IS NULL",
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

    begin_transaction(&mut conn, "无法开始保存素材事务")?;
    let result: AppResult<Vec<u64>> = (|| {
        let mut inserted_ids = Vec::new();
        for value in &values {
            conn.exec_drop(
                "INSERT INTO material_items (group_id, item_type, title, value, tags_json, content_hash) VALUES (:group_id, 'text', NULL, :value, :tags_json, SHA2(CONCAT('text:', :value), 256))",
                params! {
                    "group_id" => group_id,
                    "value" => value,
                    "tags_json" => tags_json(&[value.as_str()]),
                },
            )
            .map_err(|err| format!("无法保存素材：{err}"))?;
            let item_id = conn.last_insert_id();
            sync_item_tags(&mut conn, "material", item_id, &extract_tags(&[value.as_str()]))?;
            inserted_ids.push(item_id);
        }
        write_operation_journal(
            &mut conn,
            "add_items",
            "material_item",
            &format!("新增 {} 条素材", inserted_ids.len()),
            Some(serde_json::json!({ "groupId": group_id })),
            None,
            Some(serde_json::json!({ "itemIds": inserted_ids.clone() })),
        )?;
        Ok(inserted_ids)
    })();
    match result {
        Ok(_) => commit_transaction(&mut conn, "无法提交保存素材事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }

    Ok(MutationResult {
        message: format!("已新增 {} 条素材", values.len()),
        data: app_data(&app, Some(group_id)),
    })
}

// 中文注释：是什么：add_complex_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_complex_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn add_complex_items(
    app: AppHandle,
    group_id: u64,
    entries: Vec<ComplexMaterialEntry>,
    auto_deduplicate: bool,
    request_id: Option<String>,
) -> AppResult<MutationResult> {
    if entries.is_empty() {
        return Err("没有可保存的复杂素材".to_string());
    }
    if entries.len() > MAX_COMPLEX_MATERIAL_ITEMS {
        return Err(format!(
            "一次最多保存 {MAX_COMPLEX_MATERIAL_ITEMS} 条复杂素材"
        ));
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, group_id)? {
        return Err("素材库不存在".to_string());
    }
    let existing: Vec<String> = conn
        .exec_map(
            "SELECT content_hash FROM material_items WHERE group_id = :group_id AND content_hash IS NOT NULL AND deleted_at IS NULL",
            params! { "group_id" => group_id },
            |value| value,
        )
        .map_err(|err| format!("无法读取已有素材哈希：{err}"))?;
    let mut seen: HashSet<String> = existing.into_iter().collect();
    let upload_dir = material_upload_dir(&app)?;
    let mut normalized = Vec::new();
    let mut request_entries = Vec::new();
    let mut duplicate_count = 0usize;

    for (request_index, entry) in entries.into_iter().enumerate() {
        let text = entry.text.trim().to_string();
        if text.is_empty() && entry.images.is_empty() {
            continue;
        }
        if entry.images.len() > MAX_IMAGES_PER_MATERIAL {
            return Err(format!("单条素材最多保存 {MAX_IMAGES_PER_MATERIAL} 张图片"));
        }

        let mut images = Vec::new();
        for image in &entry.images {
            let (bytes, mime_type, hash) = decode_image_upload(image)?;
            images.push((image.clone(), bytes, mime_type, hash));
        }
        let image_hashes = images
            .iter()
            .map(|(_, _, _, hash)| hash.clone())
            .collect::<Vec<_>>();
        let hash_source = serde_json::json!({
            "text": text,
            "imageHashes": image_hashes,
        })
        .to_string();
        let content_hash = sha256_hex(hash_source.as_bytes());

        let raw_title = entry.title.clone();
        let title = material_title(raw_title.clone(), &text, &entry.images);
        let value = if text.is_empty() {
            entry
                .images
                .iter()
                .map(|image| image.file_name.trim())
                .collect::<Vec<_>>()
                .join("\n")
        } else {
            text.clone()
        };
        let tags_json = merged_tags_json(&entry.tags, &[raw_title.as_deref().unwrap_or(""), &text]);
        request_entries.push(serde_json::json!({
            "requestIndex": request_index,
            "itemType": material_item_type(&text, entry.images.len()),
            "title": title.clone(),
            "value": value.clone(),
            "tagsJson": tags_json.clone(),
            "contentHash": content_hash.clone(),
            "imageHashes": image_hashes,
            "sourceMeta": entry.source_meta.clone(),
        }));
        if auto_deduplicate && !seen.insert(content_hash.clone()) {
            duplicate_count += 1;
            continue;
        }
        normalized.push((
            request_index as u64,
            material_item_type(&text, entry.images.len()).to_string(),
            title,
            value,
            tags_json,
            content_hash,
            entry.source_meta.clone(),
            images,
        ));
    }

    let request_id = normalize_client_request_id(request_id)?;
    let request_hash = request_id.as_ref().map(|_| {
        sha256_hex(
            serde_json::json!({
                "groupId": group_id,
                "autoDeduplicate": auto_deduplicate,
                "entries": request_entries,
            })
            .to_string()
            .as_bytes(),
        )
    });
    if let (Some(request_id), Some(request_hash)) = (&request_id, &request_hash) {
        let request_rows: Vec<(u64, Option<String>)> = conn
            .exec(
                "SELECT id, client_request_hash FROM material_items WHERE group_id = :group_id AND client_request_id = :request_id ORDER BY client_request_index ASC, id ASC",
                params! { "group_id" => group_id, "request_id" => request_id },
            )
            .map_err(|err| format!("无法读取保存请求：{err}"))?;
        if !request_rows.is_empty() {
            if request_rows
                .iter()
                .any(|(_, hash)| hash.as_deref() != Some(request_hash.as_str()))
            {
                return Err("保存请求编号已被不同内容使用".to_string());
            }
            return Ok(MutationResult {
                message: format!("已保存 {} 条素材", request_rows.len()),
                data: app_data(&app, Some(group_id)),
            });
        }
    }

    if normalized.is_empty() {
        let message = if duplicate_count > 0 {
            format!("没有新增素材，跳过重复 {duplicate_count} 条")
        } else {
            "没有可保存的素材".to_string()
        };
        return Ok(MutationResult {
            message,
            data: app_data(&app, Some(group_id)),
        });
    }

    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let mut written_paths = Vec::new();
    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("无法开始保存素材：{err}"))?;

    let save_result: AppResult<usize> = (|| {
        for (entry_index, (request_index, item_type, title, value, tags_json, content_hash, source_meta, images)) in
            normalized.iter().enumerate()
        {
            conn.exec_drop(
                "INSERT INTO material_items (group_id, item_type, title, value, tags_json, enabled, weight, content_hash, source_meta_json, client_request_id, client_request_hash, client_request_index) VALUES (:group_id, :item_type, :title, :value, :tags_json, 1, 1, :content_hash, :source_meta_json, :client_request_id, :client_request_hash, :client_request_index)",
                params! {
                    "group_id" => group_id,
                    "item_type" => item_type,
                    "title" => title,
                    "value" => value,
                    "tags_json" => tags_json,
                    "content_hash" => content_hash,
                    "source_meta_json" => json_text(source_meta.clone()),
                    "client_request_id" => request_id.as_deref(),
                    "client_request_hash" => request_hash.as_deref(),
                    "client_request_index" => request_id.as_ref().map(|_| *request_index),
                },
            )
            .map_err(|err| format!("无法保存复杂素材：{err}"))?;
            let item_id = conn.last_insert_id();

            for (image_index, (image, bytes, mime_type, image_hash)) in images.iter().enumerate() {
                let extension = image_extension(mime_type)?;
                let stored_name = format!(
                    "{}-{timestamp}-{entry_index}-{image_index}{extension}",
                    &image_hash[..24]
                );
                let absolute_path = upload_dir.join(&stored_name);
                fs::write(&absolute_path, bytes)
                    .map_err(|err| format!("无法保存图片 {}：{err}", image.file_name))?;
                written_paths.push(absolute_path);
                let relative_path = format!("uploads/materials/{stored_name}");
                conn.exec_drop(
                    "INSERT INTO material_assets (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash, source_meta_json, sort_order) VALUES (:item_id, 'image', :file_name, :file_path, :mime_type, :file_size, :content_hash, :source_meta_json, :sort_order)",
                    params! {
                        "item_id" => item_id,
                        "file_name" => image.file_name.trim(),
                        "file_path" => relative_path,
                        "mime_type" => mime_type,
                        "file_size" => bytes.len() as u64,
                        "content_hash" => image_hash,
                        "source_meta_json" => json_text(asset_source_meta(source_meta, image_index)),
                        "sort_order" => image_index as u64,
                    },
                )
                .map_err(|err| format!("无法保存图片记录：{err}"))?;
            }
        }
        Ok(normalized.len())
    })();

    match save_result {
        Ok(inserted_count) => {
            conn.query_drop("COMMIT")
                .map_err(|err| format!("无法提交复杂素材：{err}"))?;
            rebuild_tag_index(&mut conn)?;
            Ok(MutationResult {
                message: if duplicate_count > 0 {
                    format!("已新增 {inserted_count} 条复杂素材，跳过重复 {duplicate_count} 条")
                } else {
                    format!("已新增 {inserted_count} 条复杂素材")
                },
                data: app_data(&app, Some(group_id)),
            })
        }
        Err(error) => {
            let _ = conn.query_drop("ROLLBACK");
            for path in written_paths {
                let _ = fs::remove_file(path);
            }
            Err(error)
        }
    }
}

// 中文注释：是什么：get_material_detail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 get_material_detail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn get_material_detail(app: AppHandle, id: u64) -> AppResult<MaterialDetail> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    let item = conn
        .exec_first::<Row, _, _>(
            r#"
            SELECT
                i.id,
                i.group_id,
                i.item_type,
                i.title,
                i.value,
                i.tags_json,
                i.enabled,
                i.weight,
                i.content_hash,
                i.note,
                i.favorite,
                i.pinned,
                i.source_meta_json,
                i.import_session_id,
                (SELECT COUNT(*) FROM material_assets a WHERE a.item_id = i.id) AS asset_count,
                DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM material_items i
            INNER JOIN material_groups g ON g.id = i.group_id
            WHERE i.id = :id AND i.deleted_at IS NULL AND g.deleted_at IS NULL AND g.archived = 0
            LIMIT 1
            "#,
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取素材：{err}"))?
        .map(material_item_from_row)
        .ok_or_else(|| "素材不存在".to_string())?;
    let rows: Vec<(u64, u64, String, String, String, u64, Option<String>, Option<String>, u64)> = conn
        .exec(
            r#"
            SELECT id, item_id, file_name, file_path, mime_type, file_size, thumbnail_path, source_meta_json, sort_order
            FROM material_assets
            WHERE item_id = :item_id
            ORDER BY sort_order ASC, id ASC
            "#,
            params! { "item_id" => id },
        )
        .map_err(|err| format!("无法读取素材图片：{err}"))?;
    let assets = rows
        .into_iter()
        .map(
            |(asset_id, item_id, file_name, file_path, mime_type, file_size, thumbnail_path, source_meta_json, sort_order)| {
                let url = material_asset_url(&app, &file_path);
                let thumbnail_url = thumbnail_path
                    .as_deref()
                    .and_then(|path| material_asset_url(&app, path));
                MaterialAsset {
                    id: asset_id,
                    item_id,
                    file_name,
                    mime_type,
                    file_size,
                    sort_order,
                    source_meta: parse_json_object_value(source_meta_json),
                    data_url: None,
                    url,
                    thumbnail_url,
                }
            },
        )
        .collect();
    Ok(MaterialDetail { item, assets })
}

// 中文注释：是什么：update_complex_item 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_complex_item 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn update_complex_item(
    app: AppHandle,
    id: u64,
    title: Option<String>,
    text: String,
    enabled: bool,
    weight: f64,
    keep_asset_ids: Vec<u64>,
    new_images: Vec<MaterialImageUpload>,
    auto_deduplicate: bool,
) -> AppResult<MutationResult> {
    let text = text.trim().to_string();
    let weight = normalized_weight(weight);
    let keep_asset_ids = keep_asset_ids
        .into_iter()
        .filter(|asset_id| *asset_id > 0)
        .collect::<Vec<_>>();
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_id = item_group_id(&mut conn, id)?;
    let existing_assets: Vec<(u64, String, String, String, u64, Option<String>, u64)> = conn
        .exec(
            r#"
            SELECT id, file_name, file_path, mime_type, file_size, content_hash, sort_order
            FROM material_assets
            WHERE item_id = :item_id
            ORDER BY sort_order ASC, id ASC
            "#,
            params! { "item_id" => id },
        )
        .map_err(|err| format!("无法读取素材图片：{err}"))?;
    let existing_by_id = existing_assets
        .iter()
        .map(|asset| (asset.0, asset.clone()))
        .collect::<HashMap<_, _>>();
    if keep_asset_ids
        .iter()
        .any(|asset_id| !existing_by_id.contains_key(asset_id))
    {
        return Err("素材图片已发生变化，请重新打开后再保存".to_string());
    }
    let kept_assets = keep_asset_ids
        .iter()
        .filter_map(|asset_id| existing_by_id.get(asset_id).cloned())
        .collect::<Vec<_>>();

    let mut decoded_images = Vec::new();
    for image in new_images {
        let (bytes, mime_type, hash) = decode_image_upload(&image)?;
        decoded_images.push((image, bytes, mime_type, hash));
    }
    if kept_assets.len() + decoded_images.len() > MAX_IMAGES_PER_MATERIAL {
        return Err(format!("单条素材最多保存 {MAX_IMAGES_PER_MATERIAL} 张图片"));
    }
    if text.is_empty() && kept_assets.is_empty() && decoded_images.is_empty() {
        return Err("素材必须包含文本或图片".to_string());
    }

    let image_names = kept_assets
        .iter()
        .map(|asset| asset.1.clone())
        .chain(
            decoded_images
                .iter()
                .map(|(image, _, _, _)| image.file_name.clone()),
        )
        .collect::<Vec<_>>();
    let image_hashes = kept_assets
        .iter()
        .filter_map(|asset| asset.5.clone())
        .chain(decoded_images.iter().map(|(_, _, _, hash)| hash.clone()))
        .collect::<Vec<_>>();
    let content_hash = sha256_hex(
        serde_json::json!({ "text": text, "imageHashes": image_hashes })
            .to_string()
            .as_bytes(),
    );
    if auto_deduplicate {
        let duplicate = conn
            .exec_first::<u64, _, _>(
                "SELECT id FROM material_items WHERE group_id = :group_id AND content_hash = :content_hash AND id <> :id AND deleted_at IS NULL LIMIT 1",
                params! {
                    "group_id" => group_id,
                    "content_hash" => &content_hash,
                    "id" => id,
                },
            )
            .map_err(|err| format!("无法检查重复素材：{err}"))?;
        if duplicate.is_some() {
            return Err("当前素材库已存在相同内容".to_string());
        }
    }

    let item_type = material_item_type(&text, image_names.len());
    let title = material_title_from_names(title, &text, &image_names);
    let value = if text.is_empty() {
        image_names.join("\n")
    } else {
        text.clone()
    };
    let removed_assets = existing_assets
        .iter()
        .filter(|asset| !keep_asset_ids.contains(&asset.0))
        .cloned()
        .collect::<Vec<_>>();
    let upload_dir = material_upload_dir(&app)?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let mut written_paths = Vec::new();

    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("无法开始更新素材：{err}"))?;
    let save_result: AppResult<()> = (|| {
        let mut sort_order = 0u64;
        for asset in &kept_assets {
            conn.exec_drop(
                "UPDATE material_assets SET sort_order = :sort_order WHERE id = :id AND item_id = :item_id",
                params! { "sort_order" => sort_order, "id" => asset.0, "item_id" => id },
            )
            .map_err(|err| format!("无法更新图片顺序：{err}"))?;
            sort_order += 1;
        }

        for (image_index, (image, bytes, mime_type, image_hash)) in
            decoded_images.iter().enumerate()
        {
            let extension = image_extension(mime_type)?;
            let stored_name = format!(
                "{}-{timestamp}-edit-{image_index}{extension}",
                &image_hash[..24]
            );
            let absolute_path = upload_dir.join(&stored_name);
            fs::write(&absolute_path, bytes)
                .map_err(|err| format!("无法保存图片 {}：{err}", image.file_name))?;
            written_paths.push(absolute_path);
            conn.exec_drop(
                "INSERT INTO material_assets (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash, source_meta_json, sort_order) VALUES (:item_id, 'image', :file_name, :file_path, :mime_type, :file_size, :content_hash, :source_meta_json, :sort_order)",
                params! {
                    "item_id" => id,
                    "file_name" => image.file_name.trim(),
                    "file_path" => format!("uploads/materials/{stored_name}"),
                    "mime_type" => mime_type,
                    "file_size" => bytes.len() as u64,
                    "content_hash" => image_hash,
                    "source_meta_json" => Option::<String>::None,
                    "sort_order" => sort_order,
                },
            )
            .map_err(|err| format!("无法保存图片记录：{err}"))?;
            sort_order += 1;
        }

        if !removed_assets.is_empty() {
            conn.query_drop(format!(
                "DELETE FROM material_assets WHERE item_id = {id} AND id IN ({})",
                id_list(
                    &removed_assets
                        .iter()
                        .map(|asset| asset.0)
                        .collect::<Vec<_>>()
                )
            ))
            .map_err(|err| format!("无法删除旧图片记录：{err}"))?;
        }
        conn.exec_drop(
            "UPDATE material_items SET item_type = :item_type, title = :title, value = :value, tags_json = :tags_json, enabled = :enabled, weight = :weight, content_hash = :content_hash WHERE id = :id AND deleted_at IS NULL",
            params! {
                "item_type" => item_type,
                "title" => &title,
                "value" => &value,
                "tags_json" => tags_json(&[title.as_deref().unwrap_or(""), value.as_str()]),
                "enabled" => if enabled { 1 } else { 0 },
                "weight" => weight,
                "content_hash" => content_hash,
                "id" => id,
            },
        )
        .map_err(|err| format!("无法更新复杂素材：{err}"))?;
        sync_item_tags(
            &mut conn,
            "material",
            id,
            &extract_tags(&[title.as_deref().unwrap_or(""), value.as_str()]),
        )?;
        Ok(())
    })();

    match save_result {
        Ok(()) => {
            conn.query_drop("COMMIT")
                .map_err(|err| format!("无法提交复杂素材更新：{err}"))?;
            remove_unreferenced_material_files(
                &mut conn,
                &app,
                &removed_assets
                    .iter()
                    .map(|asset| asset.2.clone())
                    .collect::<Vec<_>>(),
            )?;
            Ok(MutationResult {
                message: "复杂素材已更新".to_string(),
                data: app_data(&app, Some(group_id)),
            })
        }
        Err(error) => {
            let _ = conn.query_drop("ROLLBACK");
            for path in written_paths {
                let _ = fs::remove_file(path);
            }
            Err(error)
        }
    }
}

// 中文注释：是什么：update_item 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_item 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
        "UPDATE material_items SET value = :value, tags_json = :tags_json, enabled = :enabled, weight = :weight, content_hash = CASE WHEN item_type = 'text' THEN SHA2(CONCAT('text:', :value), 256) ELSE content_hash END WHERE id = :id AND deleted_at IS NULL",
        params! {
            "value" => &value,
            "tags_json" => tags_json(&[value.as_str()]),
            "enabled" => if enabled { 1 } else { 0 },
            "weight" => weight,
            "id" => id,
        },
    )
    .map_err(|err| format!("无法更新素材：{err}"))?;
    sync_item_tags(&mut conn, "material", id, &extract_tags(&[value.as_str()]))?;
    Ok(MutationResult {
        message: "素材已更新".to_string(),
        data: app_data(&app, Some(group_id)),
    })
}

#[tauri::command]
fn update_item_meta(
    app: AppHandle,
    id: u64,
    note: Option<String>,
    favorite: Option<bool>,
    pinned: Option<bool>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_id = item_group_id(&mut conn, id)?;
    if note.is_none() && favorite.is_none() && pinned.is_none() {
        return Ok(MutationResult {
            message: "素材元信息无变化".to_string(),
            data: app_data(&app, Some(group_id)),
        });
    }
    let note_present = note.is_some();
    let normalized_note = note.and_then(|value| {
        let value = value.trim().chars().take(2000).collect::<String>();
        if value.is_empty() { None } else { Some(value) }
    });
    conn.exec_drop(
        r#"
        UPDATE material_items
        SET note = IF(:note_present = 1, :note_value, note),
            favorite = COALESCE(:favorite_value, favorite),
            pinned = COALESCE(:pinned_value, pinned)
        WHERE id = :id AND deleted_at IS NULL
        "#,
        params! {
            "note_present" => if note_present { 1 } else { 0 },
            "note_value" => normalized_note,
            "favorite_value" => favorite.map(|value| if value { 1 } else { 0 }),
            "pinned_value" => pinned.map(|value| if value { 1 } else { 0 }),
            "id" => id,
        },
    )
    .map_err(|err| format!("无法更新素材元信息：{err}"))?;
    Ok(MutationResult {
        message: "素材元信息已更新".to_string(),
        data: app_data(&app, Some(group_id)),
    })
}

// 中文注释：是什么：delete_item 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_item 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn delete_item(app: AppHandle, id: u64) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_id = item_group_id(&mut conn, id)?;
    begin_transaction(&mut conn, "无法开始删除素材事务")?;
    let result: AppResult<()> = (|| {
        let deleted_count = soft_delete_rows(&mut conn, "material_items", &[id])?;
        if deleted_count == 0 {
            return Err("素材不存在".to_string());
        }
        write_operation_journal(
            &mut conn,
            "delete_item",
            "material_item",
            "删除素材",
            None,
            Some(serde_json::json!({ "itemIds": [id] })),
            Some(deleted_after_json()),
        )
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交删除素材事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    Ok(MutationResult {
        message: "素材已移入回收站".to_string(),
        data: app_data(&app, Some(group_id)),
    })
}

// 中文注释：是什么：unique_ids 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 unique_ids 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：id_list 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 id_list 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn id_list(ids: &[u64]) -> String {
    ids.iter().map(u64::to_string).collect::<Vec<_>>().join(",")
}

// 中文注释：是什么：first_selected_group_id 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 first_selected_group_id 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
fn first_selected_group_id(conn: &mut PooledConn, ids: &[u64]) -> AppResult<Option<u64>> {
    if ids.is_empty() {
        return Ok(None);
    }

    conn.query_first::<u64, _>(format!(
        r#"
        SELECT i.group_id
        FROM material_items i
        INNER JOIN material_groups g ON g.id = i.group_id
        WHERE i.id IN ({}) AND i.deleted_at IS NULL AND g.deleted_at IS NULL AND g.archived = 0
        LIMIT 1
        "#,
        id_list(ids)
    ))
    .map_err(|err| format!("无法读取已选素材：{err}"))
}

fn selected_material_ids(
    conn: &mut PooledConn,
    ids: &[u64],
    group_id: Option<u64>,
) -> AppResult<Vec<u64>> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let list = id_list(ids);
    let base_where = format!(
        r#"
        i.id IN ({list}) AND i.deleted_at IS NULL
            AND EXISTS (
                SELECT 1 FROM material_groups g
                WHERE g.id = i.group_id AND g.deleted_at IS NULL AND g.archived = 0
            )
        "#
    );
    if let Some(group_id) = group_id {
        conn.exec_map(
            format!("SELECT i.id FROM material_items i WHERE {base_where} AND i.group_id = :group_id"),
            params! { "group_id" => group_id },
            |id| id,
        )
    } else {
        conn.query_map(
            format!("SELECT i.id FROM material_items i WHERE {base_where}"),
            |id| id,
        )
    }
    .map_err(|err| format!("无法读取已选素材：{err}"))
}

fn replace_text_value(value: &str, find_text: &str, replace_text: &str) -> String {
    if find_text.is_empty() {
        value.to_string()
    } else {
        value.replace(find_text, replace_text)
    }
}

// 中文注释：是什么：batch_update_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 batch_update_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
                "UPDATE material_items SET enabled = :enabled WHERE id IN ({}) AND deleted_at IS NULL AND group_id = :group_id",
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
                "UPDATE material_items SET enabled = :enabled WHERE id IN ({}) AND deleted_at IS NULL",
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
fn batch_replace_items(
    app: AppHandle,
    ids: Vec<u64>,
    group_id: Option<u64>,
    find_text: String,
    replace_text: Option<String>,
) -> AppResult<MutationResult> {
    let ids = unique_ids(ids);
    let find_text = find_text.trim().to_string();
    if ids.is_empty() {
        return Err("请先选择素材".to_string());
    }
    if find_text.is_empty() {
        return Err("请输入要查找的内容".to_string());
    }
    let replace_text = replace_text.unwrap_or_default();
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let active_group_id = group_id.or(first_selected_group_id(&mut conn, &ids)?);
    let selected_ids = selected_material_ids(&mut conn, &ids, group_id)?;
    if selected_ids.is_empty() {
        return Ok(MutationResult {
            message: "没有可替换的素材".to_string(),
            data: app_data(&app, active_group_id),
        });
    }
    let rows: Vec<Row> = conn
        .query(format!(
            "SELECT id, title, value FROM material_items WHERE id IN ({}) AND deleted_at IS NULL",
            id_list(&selected_ids)
        ))
        .map_err(|err| format!("无法读取待替换素材：{err}"))?;
    let mut changed_ids = Vec::new();
    begin_transaction(&mut conn, "无法开始批量替换素材事务")?;
    let result: AppResult<()> = (|| {
        for mut row in rows {
            let id = row.take::<u64, _>("id").unwrap_or_default();
            let title = row.take::<Option<String>, _>("title").flatten();
            let value = row.take::<String, _>("value").unwrap_or_default();
            let next_title = title
                .as_ref()
                .map(|title| replace_text_value(title, &find_text, &replace_text));
            let next_value = replace_text_value(&value, &find_text, &replace_text);
            if next_title == title && next_value == value {
                continue;
            }
            conn.exec_drop(
                r#"
                UPDATE material_items
                SET title = :title,
                    value = :value,
                    tags_json = :tags_json,
                    content_hash = SHA2(CONCAT(item_type, ':', :value), 256)
                WHERE id = :id AND deleted_at IS NULL
                "#,
                params! {
                    "title" => &next_title,
                    "value" => &next_value,
                    "tags_json" => tags_json(&[next_title.as_deref().unwrap_or(""), next_value.as_str()]),
                    "id" => id,
                },
            )
            .map_err(|err| format!("无法批量替换素材：{err}"))?;
            sync_item_tags(
                &mut conn,
                "material",
                id,
                &extract_tags(&[next_title.as_deref().unwrap_or(""), next_value.as_str()]),
            )?;
            changed_ids.push(id);
        }
        write_operation_journal(
            &mut conn,
            "batch_replace_items",
            "material_item",
            &format!("批量查找替换 {} 条素材", changed_ids.len()),
            Some(serde_json::json!({
                "groupId": group_id,
                "findText": find_text,
                "replaceText": replace_text,
            })),
            Some(serde_json::json!({ "itemIds": selected_ids })),
            Some(serde_json::json!({ "itemIds": changed_ids.clone() })),
        )
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交批量替换素材事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    Ok(MutationResult {
        message: format!("已替换 {} 条素材", changed_ids.len()),
        data: app_data(&app, active_group_id),
    })
}

#[tauri::command]
fn batch_update_item_weights(
    app: AppHandle,
    ids: Vec<u64>,
    group_id: Option<u64>,
    weight: f64,
) -> AppResult<MutationResult> {
    let ids = unique_ids(ids);
    if ids.is_empty() {
        return Err("请先选择素材".to_string());
    }
    let weight = normalized_weight(weight);
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let active_group_id = group_id.or(first_selected_group_id(&mut conn, &ids)?);
    let selected_ids = selected_material_ids(&mut conn, &ids, group_id)?;
    if selected_ids.is_empty() {
        return Ok(MutationResult {
            message: "没有可更新的素材".to_string(),
            data: app_data(&app, active_group_id),
        });
    }
    conn.exec_drop(
        format!(
            "UPDATE material_items SET weight = :weight WHERE id IN ({}) AND deleted_at IS NULL",
            id_list(&selected_ids)
        ),
        params! { "weight" => weight },
    )
    .map_err(|err| format!("无法批量调整权重：{err}"))?;
    let affected_rows = conn.affected_rows();
    Ok(MutationResult {
        message: format!("已调整 {} 条素材权重", affected_rows),
        data: app_data(&app, active_group_id),
    })
}

// 中文注释：是什么：batch_delete_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 batch_delete_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    let selected_ids: Vec<u64> = if let Some(group_id) = group_id {
        conn.exec_map(
            format!(
                "SELECT id FROM material_items WHERE id IN ({}) AND group_id = :group_id AND deleted_at IS NULL",
                id_list(&ids)
            ),
            params! { "group_id" => group_id },
            |id| id,
        )
    } else {
        conn.query_map(
            format!(
                "SELECT id FROM material_items WHERE id IN ({}) AND deleted_at IS NULL",
                id_list(&ids)
            ),
            |id| id,
        )
    }
    .map_err(|err| format!("无法读取已选素材：{err}"))?;
    let affected_rows = if selected_ids.is_empty() {
        0
    } else {
        begin_transaction(&mut conn, "无法开始批量删除素材事务")?;
        let result: AppResult<u64> = (|| {
            let deleted_count = soft_delete_rows(&mut conn, "material_items", &selected_ids)?;
            write_operation_journal(
                &mut conn,
                "batch_delete_items",
                "material_item",
                &format!("批量删除 {deleted_count} 条素材"),
                group_id.map(|group_id| serde_json::json!({ "groupId": group_id })),
                Some(serde_json::json!({ "itemIds": selected_ids.clone() })),
                Some(deleted_after_json()),
            )?;
            Ok(deleted_count)
        })();
        match result {
            Ok(deleted_count) => {
                commit_transaction(&mut conn, "无法提交批量删除素材事务")?;
                deleted_count
            }
            Err(error) => {
                rollback_transaction(&mut conn);
                return Err(error);
            }
        }
    };

    Ok(MutationResult {
        message: format!("已移入回收站 {} 条素材", affected_rows),
        data: app_data(&app, active_group_id),
    })
}

// 中文注释：是什么：move_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 move_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
                "UPDATE material_items SET group_id = :target_group_id WHERE id IN ({}) AND deleted_at IS NULL AND group_id = :group_id",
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
                "UPDATE material_items SET group_id = :target_group_id WHERE id IN ({}) AND deleted_at IS NULL",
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
fn move_items_to_new_group(
    app: AppHandle,
    ids: Vec<u64>,
    group_id: Option<u64>,
    name: String,
) -> AppResult<MutationResult> {
    let ids = unique_ids(ids);
    let name = non_empty_name(&name, "素材库名称")?;
    if ids.is_empty() {
        return Err("请先选择素材".to_string());
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let selected_ids = selected_material_ids(&mut conn, &ids, group_id)?;
    if selected_ids.is_empty() {
        return Ok(MutationResult {
            message: "没有可移动的素材".to_string(),
            data: app_data(&app, group_id),
        });
    }
    begin_transaction(&mut conn, "无法开始移动到新素材库事务")?;
    let result: AppResult<(u64, u64)> = (|| {
        conn.exec_drop(
            "INSERT INTO material_groups (name) VALUES (:name)",
            params! { "name" => &name },
        )
        .map_err(|err| format!("无法创建素材库：{err}"))?;
        let new_group_id = conn.last_insert_id();
        conn.exec_drop(
            format!(
                "UPDATE material_items SET group_id = :target_group_id WHERE id IN ({}) AND deleted_at IS NULL",
                id_list(&selected_ids)
            ),
            params! { "target_group_id" => new_group_id },
        )
        .map_err(|err| format!("无法移动素材：{err}"))?;
        let moved_count = conn.affected_rows();
        write_operation_journal(
            &mut conn,
            "move_items_to_new_group",
            "material_item",
            &format!("移动 {moved_count} 条素材到新素材库：{name}"),
            Some(serde_json::json!({ "sourceGroupId": group_id, "targetGroupId": new_group_id })),
            Some(serde_json::json!({ "itemIds": selected_ids })),
            None,
        )?;
        Ok((new_group_id, moved_count))
    })();
    match result {
        Ok((new_group_id, moved_count)) => {
            commit_transaction(&mut conn, "无法提交移动到新素材库事务")?;
            Ok(MutationResult {
                message: format!("已移动 {moved_count} 条素材到新素材库"),
                data: app_data(&app, Some(new_group_id)),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

// 中文注释：是什么：clear_group_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clear_group_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn clear_group_items(app: AppHandle, group_id: u64) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, group_id)? {
        return Err("素材库不存在".to_string());
    }
    let item_ids: Vec<u64> = conn
        .exec_map(
            "SELECT id FROM material_items WHERE group_id = :group_id AND deleted_at IS NULL",
            params! { "group_id" => group_id },
            |id| id,
        )
        .map_err(|err| format!("无法读取素材：{err}"))?;
    if !item_ids.is_empty() {
        begin_transaction(&mut conn, "无法开始清空素材事务")?;
        let result: AppResult<()> = (|| {
            let deleted_count = soft_delete_rows(&mut conn, "material_items", &item_ids)?;
            write_operation_journal(
                &mut conn,
                "clear_group_items",
                "material_item",
                &format!("清空素材 {deleted_count} 条"),
                Some(serde_json::json!({ "groupId": group_id })),
                Some(serde_json::json!({ "itemIds": item_ids })),
                Some(deleted_after_json()),
            )
        })();
        match result {
            Ok(()) => commit_transaction(&mut conn, "无法提交清空素材事务")?,
            Err(error) => {
                rollback_transaction(&mut conn);
                return Err(error);
            }
        }
    }
    Ok(MutationResult {
        message: "素材已移入回收站".to_string(),
        data: app_data(&app, Some(group_id)),
    })
}

// 中文注释：是什么：save_generation_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_generation_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    result_item_ids: Vec<u64>,
    result_meta: Option<HistoryPayloadMeta>,
    rule_snapshot: Option<serde_json::Value>,
) -> AppResult<SaveGenerationHistoryResult> {
    if result.trim().is_empty() {
        return Err("生成结果为空，无法保存历史".to_string());
    }
    if count_requested > MAX_GENERATION_COUNT {
        return Err(format!("生成数量不能超过 {MAX_GENERATION_COUNT} 条"));
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let source_label = optional_label(source_label);
    let stats_item_ids = result_item_ids.clone();
    let rule_snapshot_json = rule_snapshot.as_ref().map(|value| value.to_string());
    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("无法开始保存历史记录：{err}"))?;
    let save_result: AppResult<u64> = (|| {
        conn.exec_drop(
            r#"
            INSERT INTO generation_history
                (group_id, source_label, count_requested, allow_repeat, output_format, include_index, result, rule_snapshot)
            VALUES
                (:group_id, :source_label, :count_requested, :allow_repeat, :output_format, :include_index, :result, :rule_snapshot)
            "#,
            params! {
                "group_id" => group_id,
                "source_label" => source_label,
                "count_requested" => count_requested,
                "allow_repeat" => if allow_repeat { 1 } else { 0 },
                "output_format" => output_format,
                "include_index" => if include_index { 1 } else { 0 },
                "result" => result,
                "rule_snapshot" => rule_snapshot_json,
            },
        )
        .map_err(|err| format!("无法保存历史记录：{err}"))?;
        let history_id = conn.last_insert_id();
        if let Some(payload) =
            create_history_media_snapshot(&mut conn, history_id, result_item_ids, result_meta)?
        {
            conn.exec_drop(
                "UPDATE generation_history SET result_payload = :payload WHERE id = :id",
                params! { "payload" => payload, "id" => history_id },
            )
            .map_err(|err| format!("无法保存历史媒体：{err}"))?;
        }
        sync_random_item_stats(
            &mut conn,
            history_id,
            &stats_item_ids,
            rule_snapshot.as_ref(),
            group_id,
        )?;
        let settings = load_settings(&mut conn)?;
        if settings.memory_enabled && settings.memory_auto_add_history {
            create_memory_plan_for_history(
                &mut conn,
                history_id,
                settings.memory_desired_retention,
            )?;
        }
        Ok(history_id)
    })();
    match save_result {
        Ok(history_id) => {
            conn.query_drop("COMMIT")
                .map_err(|err| format!("无法提交历史记录：{err}"))?;
            Ok(SaveGenerationHistoryResult {
                history_id,
                data: app_data(&app, group_id),
            })
        }
        Err(error) => {
            let _ = conn.query_drop("ROLLBACK");
            Err(error)
        }
    }
}

// 中文注释：是什么：save_preset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_preset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：delete_preset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_preset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：load_history_result 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history_result 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：load_history_detail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history_detail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn load_history_detail(app: AppHandle, id: u64) -> AppResult<HistoryResultDetail> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let (text, raw_payload) = conn
        .exec_first::<(String, Option<String>), _, _>(
            "SELECT result, result_payload FROM generation_history WHERE id = :id",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取历史详情：{err}"))?
        .ok_or_else(|| "历史记录不存在".to_string())?;
    let payload = raw_payload.and_then(|value| serde_json::from_str(&value).ok());
    let rows: Vec<(u64, u64, String, String, String, u64, Option<String>, u64)> = conn
        .exec(
            r#"
            SELECT id, source_item_id, file_name, file_path, mime_type, file_size, thumbnail_path, sort_order
            FROM generation_history_assets
            WHERE history_id = :history_id
            ORDER BY source_item_id ASC, sort_order ASC, id ASC
            "#,
            params! { "history_id" => id },
        )
        .map_err(|err| format!("无法读取历史图片：{err}"))?;
    let assets = rows
        .into_iter()
        .map(
            |(asset_id, item_id, file_name, file_path, mime_type, file_size, thumbnail_path, sort_order)| {
                let url = material_asset_url(&app, &file_path);
                let thumbnail_url = thumbnail_path
                    .as_deref()
                    .and_then(|path| material_asset_url(&app, path));
                MaterialAsset {
                    id: asset_id,
                    item_id,
                    file_name,
                    mime_type,
                    file_size,
                    sort_order,
                    source_meta: None,
                    data_url: None,
                    url,
                    thumbnail_url,
                }
            },
        )
        .collect();
    Ok(HistoryResultDetail {
        text,
        payload,
        assets,
    })
}

// 中文注释：是什么：toggle_history_favorite 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toggle_history_favorite 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn toggle_history_favorite(
    app: AppHandle,
    id: u64,
    favorite: bool,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.exec_drop(
        "UPDATE generation_history SET favorite = :favorite WHERE id = :id",
        params! { "favorite" => if favorite { 1 } else { 0 }, "id" => id },
    )
    .map_err(|err| format!("无法更新历史收藏：{err}"))?;
    if conn.affected_rows() == 0 {
        return Err("历史记录不存在".to_string());
    }
    Ok(MutationResult {
        message: if favorite {
            "历史已收藏".to_string()
        } else {
            "历史已取消收藏".to_string()
        },
        data: app_data(&app, group_id),
    })
}

// 中文注释：是什么：backfill_memory_plans 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backfill_memory_plans 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：update_memory_review_status 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_memory_review_status 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：rate_memory_review 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rate_memory_review 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn rate_memory_review(
    app: AppHandle,
    id: u64,
    rating: String,
    request_id: String,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let rating = normalize_memory_rating(&rating)?.to_string();
    let request_id = request_id.trim().to_string();
    if request_id.is_empty() || request_id.len() > 64 {
        return Err("复习请求编号不正确".to_string());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("无法开始记忆事务：{err}"))?;

    let result = (|| -> AppResult<String> {
        let exists = conn
            .exec_first::<u64, _, _>(
                "SELECT id FROM memory_review_logs WHERE request_id = :request_id",
                params! { "request_id" => &request_id },
            )
            .map_err(|err| format!("无法检查复习请求：{err}"))?;
        if exists.is_some() {
            return Ok("本次复习已经记录".to_string());
        }

        let mut row = conn
            .exec_first::<Row, _, _>(
                r#"
                SELECT
                    r.plan_id, r.history_id, r.stage, r.status,
                    p.state, p.difficulty, p.stability_days, p.desired_retention,
                    p.review_count, p.lapse_count,
                    DATE_FORMAT(p.due_at, '%Y-%m-%d %H:%i:%s') AS previous_due_at,
                    GREATEST(0, TIMESTAMPDIFF(SECOND, COALESCE(p.last_reviewed_at, p.created_at), NOW())) / 86400 AS elapsed_days
                FROM memory_reviews r
                INNER JOIN memory_plans p ON p.id = r.plan_id
                WHERE r.id = :id AND p.enabled = 1
                FOR UPDATE
                "#,
                params! { "id" => id },
            )
            .map_err(|err| format!("无法读取复习任务：{err}"))?
            .ok_or_else(|| "复习任务不存在".to_string())?;

        let plan_id: u64 = row.take("plan_id").unwrap_or_default();
        let history_id: u64 = row.take("history_id").unwrap_or_default();
        let stage: u64 = row.take("stage").unwrap_or_default();
        let status: String = row.take("status").unwrap_or_default();
        if !matches!(status.as_str(), "pending" | "postponed") {
            return Err("该复习任务已经处理".to_string());
        }
        let previous_state: String = row.take("state").unwrap_or_else(|| "learning".to_string());
        let previous_difficulty: f64 = row.take("difficulty").unwrap_or(5.0);
        let previous_stability: f64 = row.take("stability_days").unwrap_or(1.0);
        let desired_retention: f64 = row.take("desired_retention").unwrap_or(0.9);
        let previous_review_count: u64 = row.take("review_count").unwrap_or_default();
        let previous_lapse_count: u64 = row.take("lapse_count").unwrap_or_default();
        let previous_due_at: Option<String> = row
            .take::<Option<String>, _>("previous_due_at")
            .unwrap_or(None);
        let elapsed_days: f64 = row.take("elapsed_days").unwrap_or_default();
        let outcome = adaptive_memory_outcome(
            previous_difficulty,
            previous_stability,
            desired_retention,
            previous_review_count,
            previous_lapse_count,
            elapsed_days,
            &rating,
        );
        let max_stage = conn
            .exec_first::<u64, _, _>(
                "SELECT COALESCE(MAX(stage), 0) FROM memory_reviews WHERE plan_id = :plan_id",
                params! { "plan_id" => plan_id },
            )
            .map_err(|err| format!("无法读取复习阶段：{err}"))?
            .unwrap_or_default();
        let next_stage = increment_memory_counter(max_stage)
            .max(increment_memory_counter(stage))
            .max(increment_memory_counter(outcome.review_count))
            .min(MAX_MYSQL_UNSIGNED_INT);

        conn.exec_drop(
            "UPDATE memory_reviews SET status = 'superseded', postponed_until = NULL WHERE plan_id = :plan_id AND id <> :id AND status IN ('pending', 'postponed')",
            params! { "plan_id" => plan_id, "id" => id },
        )
        .map_err(|err| format!("无法收敛旧复习节点：{err}"))?;
        conn.exec_drop(
            "UPDATE memory_reviews SET status = 'reviewed', reviewed_at = NOW(), postponed_until = NULL WHERE id = :id",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法完成复习节点：{err}"))?;
        conn.exec_drop(
            r#"
            INSERT INTO memory_reviews
                (plan_id, history_id, stage, interval_minutes, interval_label, due_at)
            VALUES
                (:plan_id, :history_id, :stage, :interval_minutes, :interval_label,
                 DATE_ADD(NOW(), INTERVAL :interval_for_due MINUTE))
            "#,
            params! {
                "plan_id" => plan_id,
                "history_id" => history_id,
                "stage" => next_stage,
                "interval_minutes" => outcome.interval_minutes,
                "interval_label" => &outcome.interval_label,
                "interval_for_due" => outcome.interval_minutes,
            },
        )
        .map_err(|err| format!("无法创建下次复习：{err}"))?;
        let next_review_id = conn.last_insert_id();

        conn.exec_drop(
            r#"
            UPDATE memory_plans SET
                state = :state,
                difficulty = :difficulty,
                stability_days = :stability_days,
                review_count = :review_count,
                lapse_count = :lapse_count,
                last_reviewed_at = NOW(),
                due_at = DATE_ADD(NOW(), INTERVAL :interval_minutes MINUTE),
                algorithm_version = :algorithm_version
            WHERE id = :plan_id
            "#,
            params! {
                "state" => outcome.state,
                "difficulty" => outcome.difficulty,
                "stability_days" => outcome.stability_days,
                "review_count" => outcome.review_count,
                "lapse_count" => outcome.lapse_count,
                "interval_minutes" => outcome.interval_minutes,
                "algorithm_version" => MEMORY_ALGORITHM_VERSION,
                "plan_id" => plan_id,
            },
        )
        .map_err(|err| format!("无法更新记忆状态：{err}"))?;

        conn.exec_drop(
            r#"
            INSERT INTO memory_review_logs
                (request_id, plan_id, review_id, next_review_id, history_id, rating, elapsed_days,
                 previous_state, previous_difficulty, previous_stability_days,
                 previous_review_count, previous_lapse_count, previous_due_at,
                 next_state, next_difficulty, next_stability_days, next_due_at)
            VALUES
                (:request_id, :plan_id, :review_id, :next_review_id, :history_id, :rating, :elapsed_days,
                 :previous_state, :previous_difficulty, :previous_stability_days,
                 :previous_review_count, :previous_lapse_count, :previous_due_at,
                 :next_state, :next_difficulty, :next_stability_days,
                 DATE_ADD(NOW(), INTERVAL :interval_minutes MINUTE))
            "#,
            params! {
                "request_id" => &request_id,
                "plan_id" => plan_id,
                "review_id" => id,
                "next_review_id" => next_review_id,
                "history_id" => history_id,
                "rating" => &rating,
                "elapsed_days" => normalize_memory_elapsed_days(elapsed_days),
                "previous_state" => &previous_state,
                "previous_difficulty" => normalize_memory_difficulty(previous_difficulty),
                "previous_stability_days" => normalize_memory_stability_days(previous_stability),
                "previous_review_count" => normalize_memory_counter(previous_review_count),
                "previous_lapse_count" => normalize_memory_counter(previous_lapse_count),
                "previous_due_at" => &previous_due_at,
                "next_state" => outcome.state,
                "next_difficulty" => outcome.difficulty,
                "next_stability_days" => outcome.stability_days,
                "interval_minutes" => outcome.interval_minutes,
            },
        )
        .map_err(|err| format!("无法记录记忆反馈：{err}"))?;

        Ok(format!(
            "已记录“{}”，下次复习：{}后",
            memory_rating_label(&rating),
            outcome.interval_label
        ))
    })();

    match result {
        Ok(message) => {
            conn.query_drop("COMMIT")
                .map_err(|err| format!("无法提交记忆事务：{err}"))?;
            Ok(MutationResult {
                message,
                data: app_data(&app, group_id),
            })
        }
        Err(error) => {
            let _ = conn.query_drop("ROLLBACK");
            Err(error)
        }
    }
}

// 中文注释：是什么：undo_last_memory_review 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 undo_last_memory_review 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn undo_last_memory_review(app: AppHandle, group_id: Option<u64>) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("无法开始撤销事务：{err}"))?;

    let result = (|| -> AppResult<String> {
        let mut log = conn
            .query_first::<Row, _>(
                "SELECT * FROM memory_review_logs WHERE undone = 0 ORDER BY reviewed_at DESC, id DESC LIMIT 1 FOR UPDATE",
            )
            .map_err(|err| format!("无法读取最近记忆反馈：{err}"))?
            .ok_or_else(|| "没有可以撤销的记忆反馈".to_string())?;
        let log_id: u64 = log.take("id").unwrap_or_default();
        let plan_id: u64 = log.take("plan_id").unwrap_or_default();
        let review_id: Option<u64> = log.take::<Option<u64>, _>("review_id").unwrap_or(None);
        let next_review_id: Option<u64> =
            log.take::<Option<u64>, _>("next_review_id").unwrap_or(None);
        let rating: String = log.take("rating").unwrap_or_default();
        let previous_state: String = log.take("previous_state").unwrap_or_default();
        let previous_difficulty: f64 = log.take("previous_difficulty").unwrap_or(5.0);
        let previous_stability: f64 = log.take("previous_stability_days").unwrap_or(1.0);
        let previous_review_count: u64 = log.take("previous_review_count").unwrap_or_default();
        let previous_lapse_count: u64 = log.take("previous_lapse_count").unwrap_or_default();
        let previous_due_at: Option<String> = log
            .take::<Option<String>, _>("previous_due_at")
            .unwrap_or(None);

        if let Some(next_review_id) = next_review_id {
            conn.exec_drop(
                "DELETE FROM memory_reviews WHERE id = :id AND status IN ('pending', 'postponed')",
                params! { "id" => next_review_id },
            )
            .map_err(|err| format!("无法移除下次复习：{err}"))?;
        }
        conn.exec_drop(
            r#"
            UPDATE memory_plans SET
                state = :state,
                difficulty = :difficulty,
                stability_days = :stability_days,
                review_count = :review_count,
                lapse_count = :lapse_count,
                last_reviewed_at = (
                    SELECT MAX(reviewed_at) FROM memory_review_logs
                    WHERE plan_id = :log_plan_id AND undone = 0 AND id <> :log_id
                ),
                due_at = :due_at
            WHERE id = :plan_id
            "#,
            params! {
                "state" => previous_state,
                "difficulty" => previous_difficulty,
                "stability_days" => previous_stability,
                "review_count" => previous_review_count,
                "lapse_count" => previous_lapse_count,
                "log_plan_id" => plan_id,
                "log_id" => log_id,
                "due_at" => &previous_due_at,
                "plan_id" => plan_id,
            },
        )
        .map_err(|err| format!("无法恢复记忆状态：{err}"))?;
        if let Some(review_id) = review_id {
            conn.exec_drop(
                "UPDATE memory_reviews SET status = 'pending', reviewed_at = NULL, postponed_until = NULL WHERE id = :id",
                params! { "id" => review_id },
            )
            .map_err(|err| format!("无法恢复复习任务：{err}"))?;
        }
        conn.exec_drop(
            "UPDATE memory_review_logs SET undone = 1 WHERE id = :id",
            params! { "id" => log_id },
        )
        .map_err(|err| format!("无法标记撤销记录：{err}"))?;
        Ok(format!("已撤销“{}”反馈", memory_rating_label(&rating)))
    })();

    match result {
        Ok(message) => {
            conn.query_drop("COMMIT")
                .map_err(|err| format!("无法提交撤销事务：{err}"))?;
            Ok(MutationResult {
                message,
                data: app_data(&app, group_id),
            })
        }
        Err(error) => {
            let _ = conn.query_drop("ROLLBACK");
            Err(error)
        }
    }
}

// 中文注释：是什么：load_memory_timeline 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_memory_timeline 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn load_memory_timeline(app: AppHandle, history_id: u64) -> AppResult<Vec<MemoryReview>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    load_memory_reviews_with_history(&mut conn, history_id)
}

// 中文注释：是什么：delete_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn delete_history(app: AppHandle, id: u64, group_id: Option<u64>) -> AppResult<AppData> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    begin_transaction(&mut conn, "无法开始删除历史事务")?;
    let result: AppResult<()> = (|| {
        let deleted_count = soft_delete_rows(&mut conn, "generation_history", &[id])?;
        if deleted_count == 0 {
            return Err("历史记录不存在".to_string());
        }
        write_operation_journal(
            &mut conn,
            "delete_history",
            "history",
            "删除历史记录",
            None,
            Some(serde_json::json!({ "historyIds": [id] })),
            Some(deleted_after_json()),
        )
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交删除历史事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    Ok(app_data(&app, group_id))
}

// 中文注释：是什么：clear_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clear_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn clear_history(
    app: AppHandle,
    group_id: Option<u64>,
    group_filter: Option<String>,
    selected_group_id: Option<u64>,
    search_term: Option<String>,
    date: Option<String>,
    favorite_only: Option<bool>,
    sort_mode: Option<String>,
) -> AppResult<AppData> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let query = normalize_history_query(
        group_filter,
        selected_group_id,
        search_term,
        date,
        favorite_only,
        sort_mode,
        None,
        None,
    );
    let (where_sql, params) = history_where_clause(&query);
    let history_ids: Vec<u64> = conn
        .exec_map(
            format!(
                r#"
                SELECT h.id
                FROM generation_history h
                LEFT JOIN material_groups g ON g.id = h.group_id
                {where_sql}
                "#
            ),
            Params::Positional(params.clone()),
            |id| id,
        )
        .map_err(|err| format!("无法读取历史记录：{err}"))?;
    if !history_ids.is_empty() {
        begin_transaction(&mut conn, "无法开始清空历史事务")?;
        let result: AppResult<()> = (|| {
            let mut update_params = vec![Value::from(DESKTOP_ACTOR_LABEL)];
            update_params.extend(params.clone());
            conn.exec_drop(
                format!(
                    r#"
                    UPDATE generation_history h
                    LEFT JOIN material_groups g ON g.id = h.group_id
                    SET h.deleted_at = CURRENT_TIMESTAMP, h.deleted_by = ?
                    {where_sql}
                    "#
                ),
                Params::Positional(update_params),
            )
            .map_err(|err| format!("无法清空历史记录：{err}"))?;
            let deleted_count = conn.affected_rows();
            write_operation_journal(
                &mut conn,
                "clear_history",
                "history",
                &format!("清空历史 {deleted_count} 条"),
                None,
                Some(serde_json::json!({ "historyIds": history_ids })),
                Some(deleted_after_json()),
            )
        })();
        match result {
            Ok(()) => commit_transaction(&mut conn, "无法提交清空历史事务")?,
            Err(error) => {
                rollback_transaction(&mut conn);
                return Err(error);
            }
        }
    }
    Ok(app_data(&app, group_id))
}

// 中文注释：是什么：create_backup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_backup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn create_backup(app: AppHandle) -> AppResult<BackupData> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    create_backup_data(&app, &mut conn)
}

// 中文注释：是什么：restore_backup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restore_backup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
fn restore_backup(app: AppHandle, backup: BackupData) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let default_group_id = restore_backup_data(&app, &mut conn, backup)?;
    Ok(MutationResult {
        message: "备份已恢复".to_string(),
        data: app_data(&app, default_group_id),
    })
}

// 中文注释：是什么：import_text_file 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 import_text_file 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：export_text_file 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 export_text_file 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
// 中文注释：是什么：run 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 run 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
            start_import_queue(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_app_data,
            check_import_capacity,
            list_import_sessions,
            create_import_session,
            stage_import_item_asset,
            get_import_item_asset,
            cleanup_import_session_staging,
            cleanup_import_sessions,
            enqueue_import_session,
            update_import_session_priority,
            pause_import_session,
            cancel_import_session,
            retry_failed_import_items,
            retry_import_item,
            commit_import_session,
            upsert_import_items,
            update_import_session,
            update_import_items,
            rollback_import_session,
            load_tag_center,
            rename_tag,
            merge_tags,
            delete_tag,
            load_history,
            load_history_page,
            load_material_page,
            list_background_assets,
            pick_background_asset,
            upload_background_asset,
            update_background_asset,
            delete_background_asset,
            initialize_database,
            test_connection,
            save_app_settings,
            create_group,
            copy_group,
            rename_group,
            save_group_display_config,
            archive_group,
            merge_groups,
            record_display_observation,
            delete_group,
            create_quote_group,
            rename_quote_group,
            delete_quote_group,
            add_quotes,
            update_quote,
            record_quote_click,
            delete_quote,
            load_items_for_groups,
            generate_random_selection,
            load_random_stats,
            clear_random_stats,
            add_items,
            add_complex_items,
            get_material_detail,
            update_complex_item,
            update_item,
            update_item_meta,
            delete_item,
            batch_update_items,
            batch_replace_items,
            batch_update_item_weights,
            batch_delete_items,
            move_items,
            move_items_to_new_group,
            clear_group_items,
            save_generation_history,
            save_preset,
            delete_preset,
            load_history_result,
            load_history_detail,
            toggle_history_favorite,
            backfill_memory_plans,
            update_memory_review_status,
            rate_memory_review,
            undo_last_memory_review,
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
