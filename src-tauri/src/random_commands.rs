use crate::{
    clear_random_stats_data, generate_random_selection_data, id_list, load_items_for_groups_data,
    load_random_stats_data, unique_ids, AppResult, ClearRandomStatsResult, MaterialItem,
    RandomPreviousPayload, RandomRulePayload, RandomSelectionResponse, RandomStatsRow,
};
use mysql::{params, prelude::Queryable, PooledConn};
use serde::Deserialize;
use std::collections::HashSet;
use tauri::AppHandle;

const RANDOM_STATS_BATCH_SIZE: usize = 1_000;

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum GenerationSourcePayload {
    Group { group_id: u64 },
    Category {
        #[serde(default)]
        category_id: Option<u64>,
    },
    Custom {
        #[serde(default)]
        group_ids: Vec<u64>,
    },
}

pub(crate) fn resolve_generation_source(
    conn: &mut PooledConn,
    source: Option<GenerationSourcePayload>,
    group_id: Option<u64>,
    group_ids: Option<Vec<u64>>,
) -> AppResult<(Option<u64>, Vec<u64>, bool)> {
    let legacy_group_ids = unique_ids(group_ids.unwrap_or_default());
    match source {
        Some(GenerationSourcePayload::Group { group_id }) => Ok((Some(group_id), Vec::new(), false)),
        Some(GenerationSourcePayload::Category { category_id }) => {
            let rows = if let Some(category_id) = category_id {
                let category_rows = conn
                    .query::<(u64, Option<u64>), _>("SELECT id, parent_id FROM material_categories")
                    .map_err(|err| format!("无法读取生成分类树：{err}"))?;
                if !category_rows.iter().any(|(id, _)| *id == category_id) {
                    return Ok((None, Vec::new(), true));
                }
                let mut descendants = vec![category_id];
                let mut seen = HashSet::new();
                let mut index = 0;
                while index < descendants.len() {
                    let current = descendants[index];
                    if !seen.insert(current) {
                        return Err("分类层级存在循环，无法安全生成".to_string());
                    }
                    descendants.extend(
                        category_rows
                            .iter()
                            .filter_map(|(id, parent_id)| (*parent_id == Some(current)).then_some(*id)),
                    );
                    index += 1;
                }
                conn.query_map(
                    format!(
                        "SELECT id FROM material_groups WHERE deleted_at IS NULL AND archived = 0 AND category_id IN ({}) ORDER BY sort_order ASC, id ASC",
                        id_list(&descendants),
                    ),
                    |id: u64| id,
                )
                .map_err(|err| format!("无法读取生成分类：{err}"))?
            } else {
                conn.query_map(
                    r#"
                    SELECT id
                    FROM material_groups
                    WHERE deleted_at IS NULL
                        AND archived = 0
                        AND category_id IS NULL
                    ORDER BY sort_order ASC, id ASC
                    "#,
                    |id: u64| id,
                )
                .map_err(|err| format!("无法读取未分类生成来源：{err}"))?
            };
            Ok((None, unique_ids(rows), true))
        }
        Some(GenerationSourcePayload::Custom { group_ids }) => Ok((None, unique_ids(group_ids), true)),
        None => {
            let has_multiple_groups = !legacy_group_ids.is_empty();
            Ok((group_id, legacy_group_ids, has_multiple_groups))
        }
    }
}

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
            return unique_ids(
                values
                    .iter()
                    .filter_map(|value| value.as_u64())
                    .filter(|id| *id > 0)
                    .collect(),
            );
        }
    }
    group_id.filter(|id| *id > 0).into_iter().collect()
}

pub(crate) fn sync_random_item_stats(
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

    let mut missed_ids = candidate_ids
        .into_iter()
        .filter(|id| !selected_set.contains(id))
        .collect::<Vec<_>>();
    missed_ids.sort_unstable();
    // 中文注释：批量更新大素材库的未命中统计，避免每个候选执行一次数据库往返。
    for missed_id_batch in missed_ids.chunks(RANDOM_STATS_BATCH_SIZE) {
        conn.query_drop(format!(
            r#"
            INSERT INTO random_item_stats (item_id, group_id, unique_key, hit_count, miss_rounds)
            SELECT id, group_id, COALESCE(NULLIF(content_hash, ''), CONCAT(item_type, ':', value)), 0, 1
            FROM material_items
            WHERE id IN ({})
            ON DUPLICATE KEY UPDATE
                group_id = VALUES(group_id),
                unique_key = VALUES(unique_key),
                miss_rounds = miss_rounds + 1,
                updated_at = CURRENT_TIMESTAMP
            "#,
            id_list(missed_id_batch),
        ))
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
    source: Option<GenerationSourcePayload>,
    rule: Option<RandomRulePayload>,
    previous: Option<RandomPreviousPayload>,
    recent_history_limit: Option<u64>,
) -> AppResult<RandomSelectionResponse> {
    generate_random_selection_data(
        app,
        group_id,
        group_ids,
        source,
        rule,
        previous,
        recent_history_limit,
    )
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

#[cfg(test)]
mod tests {
    use super::random_stats_group_ids;
    use serde_json::json;

    #[test]
    fn random_stats_group_ids_prefers_unique_mixed_groups() {
        let snapshot = json!({
            "useMixedGroups": true,
            "activeMixedGroupIds": [3, 2, 3, 0, null]
        });

        assert_eq!(random_stats_group_ids(Some(9), Some(&snapshot)), vec![2, 3]);
        assert_eq!(random_stats_group_ids(Some(9), None), vec![9]);
    }
}
