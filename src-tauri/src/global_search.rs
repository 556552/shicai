use mysql::{params, prelude::Queryable, PooledConn, Row};
use serde::Serialize;
use tauri::AppHandle;

use crate::{
    history_like_pattern, mysql_conn, read_db_config, row_opt_string, row_string,
    run_schema_migrations, AppResult,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSearchResult {
    id: String,
    kind: String,
    title: String,
    subtitle: String,
    snippet: String,
    source_label: String,
    target_id: u64,
    group_id: Option<u64>,
    created_at: Option<String>,
    updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSearchGroup {
    kind: String,
    label: String,
    count: usize,
    items: Vec<GlobalSearchResult>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSearchResponse {
    query: String,
    total: usize,
    groups: Vec<GlobalSearchGroup>,
}

fn search_item(
    kind: &str,
    target_id: u64,
    group_id: Option<u64>,
    title: String,
    subtitle: String,
    snippet: String,
    source_label: String,
    created_at: Option<String>,
    updated_at: Option<String>,
) -> GlobalSearchResult {
    GlobalSearchResult {
        id: format!("{kind}:{target_id}"),
        kind: kind.to_string(),
        title,
        subtitle,
        snippet,
        source_label,
        target_id,
        group_id,
        created_at,
        updated_at,
    }
}

fn preview(value: &str, max_chars: usize) -> String {
    let text = value.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.chars().count() <= max_chars {
        return text;
    }
    let mut preview = text
        .chars()
        .take(max_chars.saturating_sub(1).max(1))
        .collect::<String>();
    preview.push('…');
    preview
}

fn groups(groups: Vec<(&str, &str, Vec<GlobalSearchResult>)>) -> Vec<GlobalSearchGroup> {
    groups
        .into_iter()
        .map(|(kind, label, items)| GlobalSearchGroup {
            kind: kind.to_string(),
            label: label.to_string(),
            count: items.len(),
            items,
        })
        .collect()
}

fn load_results(
    conn: &mut PooledConn,
    query: &str,
    limit: u64,
) -> AppResult<GlobalSearchResponse> {
    let query = query.trim().to_lowercase().chars().take(120).collect::<String>();
    let limit = limit.clamp(3, 12);
    if query.is_empty() {
        let groups = groups(vec![
            ("material", "素材", Vec::new()),
            ("quote", "语录", Vec::new()),
            ("history", "历史", Vec::new()),
            ("import", "导入任务", Vec::new()),
            ("tag", "标签", Vec::new()),
        ]);
        return Ok(GlobalSearchResponse { query, total: 0, groups });
    }

    let keyword = history_like_pattern(&query);
    let material_rows: Vec<Row> = conn
        .exec(
            r#"
            SELECT
                mi.id,
                mi.group_id,
                COALESCE(mi.title, '') AS title,
                mi.value,
                mi.item_type,
                mg.name AS group_name,
                DATE_FORMAT(mi.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(mi.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM material_items mi
            INNER JOIN material_groups mg ON mg.id = mi.group_id
            WHERE mi.deleted_at IS NULL
                AND mg.deleted_at IS NULL
                AND (
                    LOWER(COALESCE(mi.title, '')) LIKE :keyword ESCAPE '\\'
                    OR LOWER(mi.value) LIKE :keyword ESCAPE '\\'
                    OR LOWER(COALESCE(mi.tags_json, '')) LIKE :keyword ESCAPE '\\'
                    OR LOWER(COALESCE(mi.note, '')) LIKE :keyword ESCAPE '\\'
                    OR LOWER(mg.name) LIKE :keyword ESCAPE '\\'
                )
            ORDER BY mi.updated_at DESC, mi.id DESC
            LIMIT :limit
            "#,
            params! { "keyword" => &keyword, "limit" => limit },
        )
        .map_err(|err| format!("无法搜索素材：{err}"))?;
    let quote_rows: Vec<Row> = conn
        .exec(
            r#"
            SELECT
                qi.id,
                qi.group_id,
                qi.value,
                qg.name AS group_name,
                DATE_FORMAT(qi.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(qi.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM quote_items qi
            INNER JOIN quote_groups qg ON qg.id = qi.group_id
            WHERE qi.deleted_at IS NULL
                AND qg.deleted_at IS NULL
                AND (
                    LOWER(qi.value) LIKE :keyword ESCAPE '\\'
                    OR LOWER(COALESCE(qi.tags_json, '')) LIKE :keyword ESCAPE '\\'
                    OR LOWER(qg.name) LIKE :keyword ESCAPE '\\'
                )
            ORDER BY qi.updated_at DESC, qi.id DESC
            LIMIT :limit
            "#,
            params! { "keyword" => &keyword, "limit" => limit },
        )
        .map_err(|err| format!("无法搜索语录：{err}"))?;
    let history_rows: Vec<Row> = conn
        .exec(
            r#"
            SELECT
                h.id,
                h.group_id,
                COALESCE(h.result_name, '') AS result_name,
                COALESCE(h.source_label, g.name, '历史记录') AS source_label,
                h.result,
                DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
            FROM generation_history h
            LEFT JOIN material_groups g ON g.id = h.group_id
            WHERE h.deleted_at IS NULL
                AND (
                    LOWER(COALESCE(h.result_name, '')) LIKE :keyword ESCAPE '\\'
                    OR LOWER(COALESCE(h.source_label, g.name, '')) LIKE :keyword ESCAPE '\\'
                    OR LOWER(h.result) LIKE :keyword ESCAPE '\\'
                    OR LOWER(COALESCE(h.rule_snapshot, '')) LIKE :keyword ESCAPE '\\'
                )
            ORDER BY h.created_at DESC, h.id DESC
            LIMIT :limit
            "#,
            params! { "keyword" => &keyword, "limit" => limit },
        )
        .map_err(|err| format!("无法搜索历史：{err}"))?;
    let import_rows: Vec<Row> = conn
        .exec(
            r#"
            SELECT
                s.id,
                s.target_group_id,
                s.session_key,
                s.status,
                COALESCE(s.source_file_name, '') AS source_file_name,
                COALESCE(g.name, '') AS group_name,
                DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM import_sessions s
            LEFT JOIN material_groups g ON g.id = s.target_group_id
            WHERE s.deleted_at IS NULL
                AND (
                    CAST(s.id AS CHAR) LIKE :keyword ESCAPE '\\'
                    OR LOWER(s.session_key) LIKE :keyword ESCAPE '\\'
                    OR LOWER(s.status) LIKE :keyword ESCAPE '\\'
                    OR LOWER(COALESCE(s.source_file_name, '')) LIKE :keyword ESCAPE '\\'
                    OR LOWER(COALESCE(s.source_file_hash, '')) LIKE :keyword ESCAPE '\\'
                    OR LOWER(COALESCE(g.name, '')) LIKE :keyword ESCAPE '\\'
                    OR EXISTS (
                        SELECT 1 FROM import_items ii
                        WHERE ii.session_id = s.id
                            AND (
                                LOWER(ii.client_item_id) LIKE :keyword ESCAPE '\\'
                                OR LOWER(ii.status) LIKE :keyword ESCAPE '\\'
                                OR LOWER(COALESCE(ii.title, '')) LIKE :keyword ESCAPE '\\'
                                OR LOWER(COALESCE(ii.text_content, ii.text_preview, '')) LIKE :keyword ESCAPE '\\'
                                OR LOWER(COALESCE(ii.source_meta_json, '')) LIKE :keyword ESCAPE '\\'
                            )
                    )
                )
            ORDER BY s.updated_at DESC, s.id DESC
            LIMIT :limit
            "#,
            params! { "keyword" => &keyword, "limit" => limit },
        )
        .map_err(|err| format!("无法搜索导入任务：{err}"))?;
    let tag_rows: Vec<Row> = conn
        .exec(
            r#"
            SELECT
                t.id,
                t.name,
                t.group_name,
                COUNT(it.item_id) AS total_count,
                DATE_FORMAT(t.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM tags t
            LEFT JOIN item_tags it ON it.tag_id = t.id
            WHERE LOWER(t.name) LIKE :keyword ESCAPE '\\'
                OR LOWER(COALESCE(t.group_name, '')) LIKE :keyword ESCAPE '\\'
            GROUP BY t.id, t.name, t.group_name, t.updated_at
            ORDER BY total_count DESC, t.name ASC
            LIMIT :limit
            "#,
            params! { "keyword" => &keyword, "limit" => limit },
        )
        .map_err(|err| format!("无法搜索标签：{err}"))?;

    let materials = material_rows
        .into_iter()
        .map(|row| {
            let value = row_string(&row, "value");
            let title = row_string(&row, "title");
            let group_name = row_string(&row, "group_name");
            search_item(
                "material",
                row.get::<u64, _>("id").unwrap_or_default(),
                row.get::<Option<u64>, _>("group_id").flatten(),
                if title.is_empty() { preview(&value, 48) } else { title },
                format!("{} · {}", group_name, row_string(&row, "item_type")),
                preview(&value, 140),
                group_name,
                row_opt_string(&row, "created_at"),
                row_opt_string(&row, "updated_at"),
            )
        })
        .collect::<Vec<_>>();
    let quotes = quote_rows
        .into_iter()
        .map(|row| {
            let value = row_string(&row, "value");
            let group_name = row_string(&row, "group_name");
            search_item(
                "quote",
                row.get::<u64, _>("id").unwrap_or_default(),
                row.get::<Option<u64>, _>("group_id").flatten(),
                preview(&value, 64),
                group_name.clone(),
                preview(&value, 140),
                group_name,
                row_opt_string(&row, "created_at"),
                row_opt_string(&row, "updated_at"),
            )
        })
        .collect::<Vec<_>>();
    let histories = history_rows
        .into_iter()
        .map(|row| {
            let result = row_string(&row, "result");
            let source_label = row_string(&row, "source_label");
            let result_name = row_string(&row, "result_name");
            search_item(
                "history",
                row.get::<u64, _>("id").unwrap_or_default(),
                row.get::<Option<u64>, _>("group_id").flatten(),
                if result_name.is_empty() { source_label.clone() } else { result_name },
                source_label.clone(),
                preview(&result, 140),
                source_label,
                row_opt_string(&row, "created_at"),
                row_opt_string(&row, "created_at"),
            )
        })
        .collect::<Vec<_>>();
    let imports = import_rows
        .into_iter()
        .map(|row| {
            let id = row.get::<u64, _>("id").unwrap_or_default();
            let file_name = row_string(&row, "source_file_name");
            let session_key = row_string(&row, "session_key");
            let group_name = row_string(&row, "group_name");
            let status = row_string(&row, "status");
            search_item(
                "import",
                id,
                row.get::<Option<u64>, _>("target_group_id").flatten(),
                if file_name.is_empty() { format!("导入任务 #{id}") } else { file_name },
                if group_name.is_empty() { status } else { format!("{status} · {group_name}") },
                session_key,
                if group_name.is_empty() { "导入任务".to_string() } else { group_name },
                row_opt_string(&row, "created_at"),
                row_opt_string(&row, "updated_at"),
            )
        })
        .collect::<Vec<_>>();
    let tags = tag_rows
        .into_iter()
        .map(|row| {
            let id = row.get::<u64, _>("id").unwrap_or_default();
            let name = row_string(&row, "name");
            let group_name = row_opt_string(&row, "group_name").unwrap_or_else(|| "标签".to_string());
            let total_count = row.get::<u64, _>("total_count").unwrap_or_default();
            search_item(
                "tag",
                id,
                None,
                format!("#{name}"),
                group_name.clone(),
                format!("引用 {total_count} 次"),
                group_name,
                None,
                row_opt_string(&row, "updated_at"),
            )
        })
        .collect::<Vec<_>>();
    let groups = groups(vec![
        ("material", "素材", materials),
        ("quote", "语录", quotes),
        ("history", "历史", histories),
        ("import", "导入任务", imports),
        ("tag", "标签", tags),
    ]);
    let total = groups.iter().map(|group| group.count).sum();
    Ok(GlobalSearchResponse { query, total, groups })
}

#[tauri::command]
pub fn global_search(
    app: AppHandle,
    query: String,
    limit: Option<u64>,
) -> AppResult<GlobalSearchResponse> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    load_results(&mut conn, &query, limit.unwrap_or(8))
}
