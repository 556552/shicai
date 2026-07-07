use super::{id_list, row_string, unique_ids, AppResult, RandomPreviousPayload};
use mysql::{prelude::Queryable, Params, PooledConn, Row, Value};
use std::collections::HashSet;

fn parse_recent_history_sequence(value: &str) -> Vec<u64> {
    serde_json::from_str::<serde_json::Value>(value)
        .ok()
        .and_then(|payload| payload.get("sequence").and_then(serde_json::Value::as_array).cloned())
        .unwrap_or_default()
        .into_iter()
        .filter_map(|value| value.as_u64())
        .filter(|id| *id > 0)
        .collect()
}

fn previous_item_key(value: &serde_json::Value) -> Option<String> {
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

pub(crate) fn append_previous_item_ids(previous: &mut RandomPreviousPayload, item_ids: Vec<u64>) {
    let mut seen = previous
        .selected_item_ids
        .iter()
        .filter_map(previous_item_key)
        .collect::<HashSet<_>>();
    for item_id in item_ids {
        let key = item_id.to_string();
        if seen.insert(key) {
            previous.selected_item_ids.push(serde_json::Value::from(item_id));
        }
    }
}

pub(crate) fn load_recent_history_item_ids(
    conn: &mut PooledConn,
    group_id: Option<u64>,
    group_ids: &[u64],
    limit: Option<u64>,
    candidate_ids: &[u64],
) -> AppResult<Vec<u64>> {
    let recent_limit = limit.unwrap_or(0).min(50);
    if recent_limit == 0 || candidate_ids.is_empty() {
        return Ok(Vec::new());
    }
    let candidate_id_set = candidate_ids.iter().copied().filter(|id| *id > 0).collect::<HashSet<_>>();
    if candidate_id_set.is_empty() {
        return Ok(Vec::new());
    }

    let mut conditions = vec![
        "h.deleted_at IS NULL".to_string(),
        "h.result_payload IS NOT NULL".to_string(),
    ];
    let mut params = Vec::new();
    let valid_group_ids = unique_ids(group_ids.to_vec());
    if !valid_group_ids.is_empty() {
        conditions.push(format!("(h.group_id IN ({}) OR h.source_label IS NOT NULL)", id_list(&valid_group_ids)));
    } else if let Some(group_id) = group_id.filter(|id| *id > 0) {
        conditions.push("h.group_id = ?".to_string());
        params.push(Value::from(group_id));
    }

    let rows = conn
        .exec::<Row, _, _>(
            format!(
                r#"
                SELECT h.result_payload
                FROM generation_history h
                WHERE {}
                ORDER BY h.created_at DESC, h.id DESC
                LIMIT {recent_limit}
                "#,
                conditions.join(" AND ")
            ),
            Params::Positional(params),
        )
        .map_err(|err| format!("无法读取近期随机历史：{err}"))?;
    let mut selected = Vec::new();
    let mut seen = HashSet::new();
    for row in rows {
        for id in parse_recent_history_sequence(&row_string(&row, "result_payload")) {
            if candidate_id_set.contains(&id) && seen.insert(id) {
                selected.push(id);
            }
        }
    }
    Ok(selected)
}
