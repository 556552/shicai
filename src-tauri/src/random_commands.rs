use crate::{
    clear_random_stats_data, generate_random_selection_data, load_items_for_groups_data,
    load_random_stats_data, AppResult, ClearRandomStatsResult, MaterialItem, RandomPreviousPayload,
    RandomRulePayload, RandomSelectionResponse, RandomStatsRow,
};
use tauri::AppHandle;

// 中文注释：随机命令入口保持轻量，具体抽取、统计和素材加载逻辑继续复用 lib.rs 的领域函数。
#[tauri::command]
pub(crate) fn load_items_for_groups(
    app: AppHandle,
    group_ids: Vec<u64>,
) -> AppResult<Vec<MaterialItem>> {
    load_items_for_groups_data(app, group_ids)
}

#[tauri::command]
pub(crate) fn generate_random_selection(
    app: AppHandle,
    group_id: Option<u64>,
    group_ids: Option<Vec<u64>>,
    rule: Option<RandomRulePayload>,
    previous: Option<RandomPreviousPayload>,
    recent_history_limit: Option<u64>,
) -> AppResult<RandomSelectionResponse> {
    generate_random_selection_data(app, group_id, group_ids, rule, previous, recent_history_limit)
}

#[tauri::command]
pub(crate) fn load_random_stats(
    app: AppHandle,
    group_id: Option<u64>,
) -> AppResult<Vec<RandomStatsRow>> {
    load_random_stats_data(app, group_id)
}

#[tauri::command]
pub(crate) fn clear_random_stats(
    app: AppHandle,
    group_id: Option<u64>,
) -> AppResult<ClearRandomStatsResult> {
    clear_random_stats_data(app, group_id)
}
