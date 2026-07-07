use super::{AppResult, DESKTOP_ACTOR_LABEL};
use mysql::{params, prelude::Queryable, PooledConn};
use std::collections::HashSet;

pub(crate) fn begin_transaction(conn: &mut PooledConn, message: &str) -> AppResult<()> {
    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("{message}：{err}"))
}

pub(crate) fn commit_transaction(conn: &mut PooledConn, message: &str) -> AppResult<()> {
    conn.query_drop("COMMIT")
        .map_err(|err| format!("{message}：{err}"))
}

pub(crate) fn rollback_transaction(conn: &mut PooledConn) {
    let _ = conn.query_drop("ROLLBACK");
}

pub(crate) fn unique_ids(ids: Vec<u64>) -> Vec<u64> {
    let mut ids: Vec<u64> = ids
        .into_iter()
        .filter(|id| *id > 0)
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    ids.sort_unstable();
    ids
}

pub(crate) fn id_list(ids: &[u64]) -> String {
    ids.iter().map(u64::to_string).collect::<Vec<_>>().join(",")
}

pub(crate) fn soft_delete_rows(conn: &mut PooledConn, table: &str, ids: &[u64]) -> AppResult<u64> {
    if ids.is_empty() {
        return Ok(0);
    }
    match table {
        "material_groups" | "material_items" | "quote_groups" | "quote_items" | "generation_history" | "background_assets" => {}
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
