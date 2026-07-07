use super::{AppResult, DESKTOP_ACTOR_LABEL};
use mysql::{params, prelude::Queryable, PooledConn};
use std::time::{SystemTime, UNIX_EPOCH};

fn operation_json(value: serde_json::Value) -> String {
    value.to_string()
}

fn new_operation_key(action: &str) -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    format!("tauri-{action}-{nanos}")
}

fn operation_supports_undo(action: &str) -> bool {
    matches!(
        action,
        "add_items"
            | "add_complex_items"
            | "commit_import_session"
            | "add_quotes"
            | "delete_item"
            | "batch_delete_items"
            | "clear_group_items"
            | "rollback_import_session"
            | "delete_group"
            | "delete_quote_group"
            | "delete_quote"
            | "delete_history"
            | "clear_history"
            | "delete_background_asset"
    )
}

pub(crate) fn write_operation_journal(
    conn: &mut PooledConn,
    action: &str,
    target_type: &str,
    summary: &str,
    payload: Option<serde_json::Value>,
    before: Option<serde_json::Value>,
    after: Option<serde_json::Value>,
) -> AppResult<()> {
    let reversible = operation_supports_undo(action);
    conn.exec_drop(
        r#"
        INSERT INTO operation_journal
            (operation_key, action, target_type, actor_label, reversible, summary, payload_json, before_json, after_json)
        VALUES
            (:operation_key, :action, :target_type, :actor_label, :reversible, :summary, :payload_json, :before_json, :after_json)
        "#,
        params! {
            "operation_key" => new_operation_key(action),
            "action" => action,
            "target_type" => target_type,
            "actor_label" => DESKTOP_ACTOR_LABEL,
            "reversible" => if reversible { 1 } else { 0 },
            "summary" => summary,
            "payload_json" => payload.map(operation_json),
            "before_json" => before.map(operation_json),
            "after_json" => after.map(operation_json),
        },
    )
    .map_err(|err| format!("无法写入操作日志：{err}"))
}

pub(crate) fn write_data_version(
    conn: &mut PooledConn,
    target_type: &str,
    target_id: u64,
    action: &str,
    before: Option<serde_json::Value>,
    after: Option<serde_json::Value>,
) -> AppResult<()> {
    conn.exec_drop(
        r#"
        INSERT INTO data_versions
            (target_type, target_id, action, operation_key, actor_label, before_json, after_json)
        VALUES
            (:target_type, :target_id, :action, NULL, :actor_label, :before_json, :after_json)
        "#,
        params! {
            "target_type" => target_type,
            "target_id" => target_id,
            "action" => action,
            "actor_label" => DESKTOP_ACTOR_LABEL,
            "before_json" => before.map(operation_json),
            "after_json" => after.map(operation_json),
        },
    )
    .map_err(|err| format!("无法写入版本记录：{err}"))
}

pub(crate) fn deleted_after_json() -> serde_json::Value {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    serde_json::json!({ "deletedAt": format!("unix:{seconds}") })
}
