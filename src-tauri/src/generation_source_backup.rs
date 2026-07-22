use std::collections::HashMap;

// 中文注释：生成来源使用稳定 backupId，恢复后不会因数据库主键变化而指向其他素材库。
pub(crate) fn backup_generation_source_scope(
    scope: Option<serde_json::Value>,
    category_ids: &HashMap<u64, String>,
    group_ids: &HashMap<u64, String>,
) -> Option<serde_json::Value> {
    let scope = scope?;
    match scope.get("kind")?.as_str()? {
        "category" => match scope.get("categoryId").and_then(serde_json::Value::as_u64) {
            Some(category_id) => category_ids.get(&category_id).map(|backup_id| {
                serde_json::json!({
                    "kind": "category",
                    "categoryBackupId": backup_id,
                })
            }),
            None => Some(serde_json::json!({ "kind": "category", "categoryBackupId": null })),
        },
        "group" => {
            let group_id = scope.get("groupId")?.as_u64()?;
            let group_backup_id = group_ids.get(&group_id)?;
            let category_backup_id = scope
                .get("categoryId")
                .and_then(serde_json::Value::as_u64)
                .and_then(|category_id| category_ids.get(&category_id));
            Some(serde_json::json!({
                "kind": "group",
                "categoryBackupId": category_backup_id,
                "groupBackupId": group_backup_id,
            }))
        }
        "custom" => {
            let backup_ids = scope
                .get("groupIds")
                .and_then(serde_json::Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(serde_json::Value::as_u64)
                .filter_map(|group_id| group_ids.get(&group_id).cloned())
                .collect::<Vec<_>>();
            Some(serde_json::json!({ "kind": "custom", "groupBackupIds": backup_ids }))
        }
        _ => None,
    }
}

pub(crate) fn restore_generation_source_scope(
    scope: Option<serde_json::Value>,
    category_ids: &HashMap<String, u64>,
    group_ids: &HashMap<String, u64>,
) -> Option<serde_json::Value> {
    let scope = scope?;
    let kind = scope.get("kind")?.as_str()?;
    let category_key = scope
        .get("categoryBackupId")
        .and_then(serde_json::Value::as_str)
        .map(str::to_string)
        .or_else(|| {
            scope
                .get("categoryId")
                .and_then(serde_json::Value::as_u64)
                .map(|id| format!("category-{id}"))
        });
    let category_id = category_key
        .as_deref()
        .and_then(|key| category_ids.get(key).copied());
    match kind {
        "category" => {
            let had_category_reference = scope
                .get("categoryBackupId")
                .is_some_and(|value| !value.is_null())
                || scope
                    .get("categoryId")
                    .is_some_and(|value| !value.is_null());
            (!had_category_reference || category_id.is_some())
                .then(|| serde_json::json!({ "kind": "category", "categoryId": category_id }))
        }
        "group" => {
            let group_key = scope
                .get("groupBackupId")
                .and_then(serde_json::Value::as_str)
                .map(str::to_string)
                .or_else(|| {
                    scope
                        .get("groupId")
                        .and_then(serde_json::Value::as_u64)
                        .map(|id| format!("group-{id}"))
                })?;
            let group_id = group_ids.get(&group_key).copied()?;
            Some(
                serde_json::json!({ "kind": "group", "categoryId": category_id, "groupId": group_id }),
            )
        }
        "custom" => {
            let values = scope
                .get("groupBackupIds")
                .or_else(|| scope.get("groupIds"))
                .and_then(serde_json::Value::as_array)?;
            let restored_ids = values
                .iter()
                .filter_map(|value| {
                    value
                        .as_str()
                        .map(str::to_string)
                        .or_else(|| value.as_u64().map(|id| format!("group-{id}")))
                })
                .filter_map(|key| group_ids.get(&key).copied())
                .collect::<Vec<_>>();
            Some(serde_json::json!({ "kind": "custom", "groupIds": restored_ids }))
        }
        _ => None,
    }
}
