use mysql::{prelude::Queryable, Params, PooledConn, Row, Value};
use serde::Serialize;
use std::collections::HashSet;
use tauri::AppHandle;

use crate::{
    history_like_pattern, mysql_conn, read_db_config, row_opt_string, row_string,
    run_schema_migrations, AppResult,
};

const GLOBAL_SEARCH_KINDS: [&str; 5] = ["material", "quote", "history", "import", "tag"];
const GLOBAL_SEARCH_MATERIAL_TYPES: [&str; 4] = ["text", "image", "gallery", "mixed"];
const PINYIN_BOUNDARIES: [(char, char); 23] = [
    ('a', '阿'),
    ('b', '八'),
    ('c', '嚓'),
    ('d', '咑'),
    ('e', '妸'),
    ('f', '发'),
    ('g', '旮'),
    ('h', '哈'),
    ('j', '讥'),
    ('k', '咔'),
    ('l', '垃'),
    ('m', '妈'),
    ('n', '拏'),
    ('o', '噢'),
    ('p', '妑'),
    ('q', '七'),
    ('r', '呥'),
    ('s', '仨'),
    ('t', '他'),
    ('w', '哇'),
    ('x', '夕'),
    ('y', '丫'),
    ('z', '帀'),
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSearchWeightFilter {
    operator: String,
    value: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSearchSyntax {
    terms: Vec<String>,
    tags: Vec<String>,
    kinds: Vec<String>,
    type_filter: Option<String>,
    weight: Option<GlobalSearchWeightFilter>,
}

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
    syntax: GlobalSearchSyntax,
    groups: Vec<GlobalSearchGroup>,
}

struct ParsedSearchQuery {
    query: String,
    syntax: GlobalSearchSyntax,
}

struct SearchItemDraft {
    kind: &'static str,
    target_id: u64,
    group_id: Option<u64>,
    title: String,
    subtitle: String,
    snippet: String,
    source_label: String,
    created_at: Option<String>,
    updated_at: Option<String>,
}

struct SearchCandidate {
    result: GlobalSearchResult,
    text: String,
}

fn search_item(draft: SearchItemDraft) -> GlobalSearchResult {
    GlobalSearchResult {
        id: format!("{}:{}", draft.kind, draft.target_id),
        kind: draft.kind.to_string(),
        title: draft.title,
        subtitle: draft.subtitle,
        snippet: draft.snippet,
        source_label: draft.source_label,
        target_id: draft.target_id,
        group_id: draft.group_id,
        created_at: draft.created_at,
        updated_at: draft.updated_at,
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

fn empty_syntax() -> GlobalSearchSyntax {
    GlobalSearchSyntax {
        terms: Vec::new(),
        tags: Vec::new(),
        kinds: Vec::new(),
        type_filter: None,
        weight: None,
    }
}

fn parse_search_query(value: &str) -> ParsedSearchQuery {
    let query = value.trim().chars().take(160).collect::<String>();
    let mut syntax = empty_syntax();
    for token in tokenize_search_query(&query) {
        let normalized = normalize_token(&token);
        if normalized.is_empty() {
            continue;
        }
        if let Some(tag) = strip_syntax_prefix(&normalized, &["tag:", "标签:"]) {
            push_unique(&mut syntax.tags, tag.trim_start_matches('#').to_string());
            continue;
        }
        if let Some(type_filter) = strip_syntax_prefix(&normalized, &["type:", "类型:"]) {
            syntax.type_filter = Some(type_filter.trim_start_matches('#').to_string());
            continue;
        }
        if let Some(kind_value) = strip_syntax_prefix(&normalized, &["kind:", "module:", "模块:"]) {
            if let Some(kind) = kind_alias(&kind_value) {
                push_unique(&mut syntax.kinds, kind.to_string());
            }
            continue;
        }
        if let Some(weight) = parse_weight_filter(&normalized) {
            syntax.weight = Some(weight);
            continue;
        }
        push_unique(
            &mut syntax.terms,
            normalized.trim_start_matches('#').to_string(),
        );
    }
    ParsedSearchQuery { query, syntax }
}

fn tokenize_search_query(query: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    for ch in query.chars() {
        if (ch == '"' || ch == '\'') && quote.is_none() {
            quote = Some(ch);
            continue;
        }
        if quote == Some(ch) {
            quote = None;
            if !current.trim().is_empty() {
                tokens.push(current.trim().to_string());
            }
            current.clear();
            continue;
        }
        if quote.is_none() && ch.is_whitespace() {
            if !current.trim().is_empty() {
                tokens.push(current.trim().to_string());
            }
            current.clear();
            continue;
        }
        current.push(ch);
    }
    if !current.trim().is_empty() {
        tokens.push(current.trim().to_string());
    }
    tokens
}

fn normalize_token(value: &str) -> String {
    value
        .trim()
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn strip_syntax_prefix(value: &str, prefixes: &[&str]) -> Option<String> {
    prefixes.iter().find_map(|prefix| {
        value
            .strip_prefix(prefix)
            .map(|rest| rest.trim().to_string())
            .filter(|rest| !rest.is_empty())
    })
}

fn parse_weight_filter(value: &str) -> Option<GlobalSearchWeightFilter> {
    let mut rest = value.strip_prefix("weight")?.trim_start_matches(':');
    for operator in [">=", "<=", ">", "<", "="] {
        if let Some(value_part) = rest.strip_prefix(operator) {
            let value = value_part.parse::<f64>().ok()?;
            return Some(GlobalSearchWeightFilter {
                operator: operator.to_string(),
                value,
            });
        }
        rest = value.strip_prefix("weight")?.trim_start_matches(':');
    }
    None
}

fn push_unique(values: &mut Vec<String>, value: String) {
    let value = value.trim().to_string();
    if !value.is_empty() && !values.iter().any(|item| item == &value) {
        values.push(value);
    }
}

fn kind_alias(value: &str) -> Option<&'static str> {
    match value {
        "material" | "materials" | "素材" | "素材库" => Some("material"),
        "quote" | "quotes" | "语录" | "语录库" => Some("quote"),
        "history" | "历史" => Some("history"),
        "import" | "imports" | "导入" | "导入任务" => Some("import"),
        "tag" | "tags" | "标签" => Some("tag"),
        _ => None,
    }
}

fn material_type_filter(syntax: &GlobalSearchSyntax) -> Option<String> {
    let value = syntax.type_filter.as_deref()?;
    if kind_alias(value).is_some() {
        return None;
    }
    if GLOBAL_SEARCH_MATERIAL_TYPES.contains(&value) {
        return Some(value.to_string());
    }
    Some(value.chars().take(40).collect())
}

fn kind_allowed(syntax: &GlobalSearchSyntax, kind: &str) -> bool {
    if !GLOBAL_SEARCH_KINDS.contains(&kind) {
        return false;
    }
    if !syntax.kinds.is_empty() && !syntax.kinds.iter().any(|item| item == kind) {
        return false;
    }
    if let Some(type_kind) = syntax.type_filter.as_deref().and_then(kind_alias) {
        if type_kind != kind {
            return false;
        }
    }
    if syntax.weight.is_some() && kind != "material" && kind != "quote" {
        return false;
    }
    if !syntax.tags.is_empty() && kind != "material" && kind != "quote" && kind != "tag" {
        return false;
    }
    if material_type_filter(syntax).is_some() && kind != "material" {
        return false;
    }
    true
}

fn add_weight_condition(
    conditions: &mut Vec<String>,
    values: &mut Vec<Value>,
    column: &str,
    syntax: &GlobalSearchSyntax,
) {
    let Some(weight) = syntax.weight.as_ref() else {
        return;
    };
    conditions.push(format!("{column} {} ?", weight.operator));
    values.push(Value::from(weight.value));
}

fn add_tag_conditions(
    conditions: &mut Vec<String>,
    values: &mut Vec<Value>,
    column: &str,
    syntax: &GlobalSearchSyntax,
) {
    for tag in &syntax.tags {
        conditions.push(format!("LOWER(COALESCE({column}, '')) LIKE ? ESCAPE '\\\\'"));
        values.push(Value::from(history_like_pattern(tag)));
    }
}

fn text_condition(
    columns: &[&str],
    fulltext_columns: Option<&str>,
    terms: &[String],
) -> Option<(String, Vec<Value>)> {
    if terms.is_empty() {
        return None;
    }
    let mut values = Vec::new();
    let clauses = terms
        .iter()
        .map(|term| {
            let keyword = history_like_pattern(term);
            let mut pieces = columns
                .iter()
                .map(|column| format!("LOWER({column}) LIKE ? ESCAPE '\\\\'"))
                .collect::<Vec<_>>();
            for _ in columns {
                values.push(Value::from(keyword.clone()));
            }
            if let (Some(match_columns), Some(boolean_query)) =
                (fulltext_columns, boolean_search_query(term))
            {
                pieces.push(format!(
                    "MATCH({match_columns}) AGAINST (? IN BOOLEAN MODE)"
                ));
                values.push(Value::from(boolean_query));
            }
            format!("({})", pieces.join(" OR "))
        })
        .collect::<Vec<_>>();
    Some((format!("({})", clauses.join(" AND ")), values))
}

fn boolean_search_query(term: &str) -> Option<String> {
    let value = normalize_token(term)
        .chars()
        .filter(|ch| ch.is_alphanumeric() || *ch == '_')
        .collect::<String>();
    if value.chars().count() < 2 {
        return None;
    }
    Some(format!("+{value}*"))
}

fn exec_rows(conn: &mut PooledConn, sql: String, values: Vec<Value>, message: &str) -> AppResult<Vec<Row>> {
    conn.exec(sql, Params::Positional(values))
        .map_err(|err| format!("{message}：{err}"))
}

fn load_material_candidates(
    conn: &mut PooledConn,
    syntax: &GlobalSearchSyntax,
    limit: u64,
    with_text: bool,
) -> AppResult<Vec<SearchCandidate>> {
    if !kind_allowed(syntax, "material") {
        return Ok(Vec::new());
    }
    let mut conditions = vec![
        "mi.deleted_at IS NULL".to_string(),
        "mg.deleted_at IS NULL".to_string(),
    ];
    let mut values = Vec::new();
    if let Some(type_filter) = material_type_filter(syntax) {
        conditions.push("LOWER(mi.item_type) = ?".to_string());
        values.push(Value::from(type_filter));
    }
    add_weight_condition(&mut conditions, &mut values, "mi.weight", syntax);
    add_tag_conditions(&mut conditions, &mut values, "mi.tags_json", syntax);
    if with_text {
        if let Some((sql, params)) = text_condition(
            &[
                "COALESCE(mi.title, '')",
                "mi.value",
                "COALESCE(mi.tags_json, '')",
                "COALESCE(mi.note, '')",
                "mg.name",
            ],
            Some("title, value, tags_json, note"),
            &syntax.terms,
        ) {
            conditions.push(sql);
            values.extend(params);
        }
    }
    values.push(Value::from(limit));
    let rows = exec_rows(
        conn,
        format!(
            r#"
            SELECT
                mi.id,
                mi.group_id,
                COALESCE(mi.title, '') AS title,
                mi.value,
                mi.item_type,
                COALESCE(mi.tags_json, '') AS tags_json,
                COALESCE(mi.note, '') AS note,
                mg.name AS group_name,
                DATE_FORMAT(mi.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(mi.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM material_items mi
            INNER JOIN material_groups mg ON mg.id = mi.group_id
            WHERE {}
            ORDER BY mi.updated_at DESC, mi.id DESC
            LIMIT ?
            "#,
            conditions.join(" AND ")
        ),
        values,
        "无法搜索素材",
    )?;
    Ok(rows
        .into_iter()
        .map(|row| {
            let value = row_string(&row, "value");
            let title = row_string(&row, "title");
            let group_name = row_string(&row, "group_name");
            let item_type = row_string(&row, "item_type");
            let result = search_item(SearchItemDraft {
                kind: "material",
                target_id: row.get::<u64, _>("id").unwrap_or_default(),
                group_id: row.get::<Option<u64>, _>("group_id").flatten(),
                title: if title.is_empty() {
                    let fallback = preview(&value, 48);
                    if fallback.is_empty() {
                        "未命名素材".to_string()
                    } else {
                        fallback
                    }
                } else {
                    title.clone()
                },
                subtitle: format!("{} · {}", group_name, item_type),
                snippet: preview(&value, 140),
                source_label: group_name.clone(),
                created_at: row_opt_string(&row, "created_at"),
                updated_at: row_opt_string(&row, "updated_at"),
            });
            SearchCandidate {
                result,
                text: format!(
                    "{} {} {} {} {} {}",
                    title,
                    value,
                    row_string(&row, "tags_json"),
                    row_string(&row, "note"),
                    item_type,
                    group_name
                ),
            }
        })
        .collect())
}

fn load_quote_candidates(
    conn: &mut PooledConn,
    syntax: &GlobalSearchSyntax,
    limit: u64,
    with_text: bool,
) -> AppResult<Vec<SearchCandidate>> {
    if !kind_allowed(syntax, "quote") {
        return Ok(Vec::new());
    }
    let mut conditions = vec![
        "qi.deleted_at IS NULL".to_string(),
        "qg.deleted_at IS NULL".to_string(),
    ];
    let mut values = Vec::new();
    add_weight_condition(&mut conditions, &mut values, "qi.weight", syntax);
    add_tag_conditions(&mut conditions, &mut values, "qi.tags_json", syntax);
    if with_text {
        if let Some((sql, params)) = text_condition(
            &["qi.value", "COALESCE(qi.tags_json, '')", "qg.name"],
            Some("value, tags_json"),
            &syntax.terms,
        ) {
            conditions.push(sql);
            values.extend(params);
        }
    }
    values.push(Value::from(limit));
    let rows = exec_rows(
        conn,
        format!(
            r#"
            SELECT
                qi.id,
                qi.group_id,
                qi.value,
                COALESCE(qi.tags_json, '') AS tags_json,
                qg.name AS group_name,
                DATE_FORMAT(qi.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(qi.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM quote_items qi
            INNER JOIN quote_groups qg ON qg.id = qi.group_id
            WHERE {}
            ORDER BY qi.updated_at DESC, qi.id DESC
            LIMIT ?
            "#,
            conditions.join(" AND ")
        ),
        values,
        "无法搜索语录",
    )?;
    Ok(rows
        .into_iter()
        .map(|row| {
            let value = row_string(&row, "value");
            let group_name = row_string(&row, "group_name");
            let result = search_item(SearchItemDraft {
                kind: "quote",
                target_id: row.get::<u64, _>("id").unwrap_or_default(),
                group_id: row.get::<Option<u64>, _>("group_id").flatten(),
                title: {
                    let title = preview(&value, 64);
                    if title.is_empty() {
                        "语录".to_string()
                    } else {
                        title
                    }
                },
                subtitle: group_name.clone(),
                snippet: preview(&value, 140),
                source_label: group_name.clone(),
                created_at: row_opt_string(&row, "created_at"),
                updated_at: row_opt_string(&row, "updated_at"),
            });
            SearchCandidate {
                result,
                text: format!("{} {} {}", value, row_string(&row, "tags_json"), group_name),
            }
        })
        .collect())
}

fn load_history_candidates(
    conn: &mut PooledConn,
    syntax: &GlobalSearchSyntax,
    limit: u64,
    with_text: bool,
) -> AppResult<Vec<SearchCandidate>> {
    if !kind_allowed(syntax, "history") {
        return Ok(Vec::new());
    }
    let mut conditions = vec!["h.deleted_at IS NULL".to_string()];
    let mut values = Vec::new();
    if with_text {
        if let Some((sql, params)) = text_condition(
            &[
                "COALESCE(h.result_name, '')",
                "COALESCE(h.source_label, g.name, '')",
                "h.result",
                "COALESCE(h.rule_snapshot, '')",
            ],
            Some("result_name, source_label, result, rule_snapshot"),
            &syntax.terms,
        ) {
            conditions.push(sql);
            values.extend(params);
        }
    }
    values.push(Value::from(limit));
    let rows = exec_rows(
        conn,
        format!(
            r#"
            SELECT
                h.id,
                h.group_id,
                COALESCE(h.result_name, '') AS result_name,
                COALESCE(h.source_label, g.name, '历史记录') AS source_label,
                h.result,
                COALESCE(h.rule_snapshot, '') AS rule_snapshot,
                DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
            FROM generation_history h
            LEFT JOIN material_groups g ON g.id = h.group_id
            WHERE {}
            ORDER BY h.created_at DESC, h.id DESC
            LIMIT ?
            "#,
            conditions.join(" AND ")
        ),
        values,
        "无法搜索历史",
    )?;
    Ok(rows
        .into_iter()
        .map(|row| {
            let result = row_string(&row, "result");
            let source_label = row_string(&row, "source_label");
            let result_name = row_string(&row, "result_name");
            let result_item = search_item(SearchItemDraft {
                kind: "history",
                target_id: row.get::<u64, _>("id").unwrap_or_default(),
                group_id: row.get::<Option<u64>, _>("group_id").flatten(),
                title: if result_name.is_empty() {
                    source_label.clone()
                } else {
                    result_name.clone()
                },
                subtitle: source_label.clone(),
                snippet: preview(&result, 140),
                source_label: source_label.clone(),
                created_at: row_opt_string(&row, "created_at"),
                updated_at: row_opt_string(&row, "created_at"),
            });
            SearchCandidate {
                result: result_item,
                text: format!(
                    "{} {} {} {}",
                    result_name,
                    source_label,
                    result,
                    row_string(&row, "rule_snapshot")
                ),
            }
        })
        .collect())
}

fn load_import_candidates(
    conn: &mut PooledConn,
    syntax: &GlobalSearchSyntax,
    limit: u64,
    with_text: bool,
) -> AppResult<Vec<SearchCandidate>> {
    if !kind_allowed(syntax, "import") {
        return Ok(Vec::new());
    }
    let mut conditions = vec!["s.deleted_at IS NULL".to_string()];
    let mut values = Vec::new();
    if with_text && !syntax.terms.is_empty() {
        let mut clauses = Vec::new();
        for term in &syntax.terms {
            let keyword = history_like_pattern(term);
            clauses.push(
                r#"
                (
                    CAST(s.id AS CHAR) LIKE ? ESCAPE '\\'
                    OR LOWER(s.session_key) LIKE ? ESCAPE '\\'
                    OR LOWER(s.status) LIKE ? ESCAPE '\\'
                    OR LOWER(COALESCE(s.source_file_name, '')) LIKE ? ESCAPE '\\'
                    OR LOWER(COALESCE(s.source_file_hash, '')) LIKE ? ESCAPE '\\'
                    OR LOWER(COALESCE(g.name, '')) LIKE ? ESCAPE '\\'
                    OR EXISTS (
                        SELECT 1 FROM import_items ii
                        WHERE ii.session_id = s.id
                            AND (
                                LOWER(ii.client_item_id) LIKE ? ESCAPE '\\'
                                OR LOWER(ii.status) LIKE ? ESCAPE '\\'
                                OR LOWER(COALESCE(ii.title, '')) LIKE ? ESCAPE '\\'
                                OR LOWER(COALESCE(ii.text_content, ii.text_preview, '')) LIKE ? ESCAPE '\\'
                                OR LOWER(COALESCE(ii.source_meta_json, '')) LIKE ? ESCAPE '\\'
                            )
                    )
                )
                "#
                .trim()
                .to_string(),
            );
            for _ in 0..11 {
                values.push(Value::from(keyword.clone()));
            }
        }
        conditions.push(clauses.join(" AND "));
    }
    values.push(Value::from(limit));
    let rows = exec_rows(
        conn,
        format!(
            r#"
            SELECT
                s.id,
                s.target_group_id,
                s.session_key,
                s.status,
                COALESCE(s.source_file_name, '') AS source_file_name,
                COALESCE(g.name, '') AS group_name,
                COALESCE((
                    SELECT CONCAT_WS(' ', ii.client_item_id, ii.status, ii.title, ii.text_preview, ii.source_meta_json)
                    FROM import_items ii
                    WHERE ii.session_id = s.id
                    ORDER BY ii.id ASC
                    LIMIT 1
                ), '') AS match_text,
                DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM import_sessions s
            LEFT JOIN material_groups g ON g.id = s.target_group_id
            WHERE {}
            ORDER BY s.updated_at DESC, s.id DESC
            LIMIT ?
            "#,
            conditions.join(" AND ")
        ),
        values,
        "无法搜索导入任务",
    )?;
    Ok(rows
        .into_iter()
        .map(|row| {
            let id = row.get::<u64, _>("id").unwrap_or_default();
            let file_name = row_string(&row, "source_file_name");
            let session_key = row_string(&row, "session_key");
            let group_name = row_string(&row, "group_name");
            let status = row_string(&row, "status");
            let title = if file_name.is_empty() {
                if session_key.is_empty() {
                    format!("导入任务 #{id}")
                } else {
                    session_key.clone()
                }
            } else {
                file_name.clone()
            };
            let result = search_item(SearchItemDraft {
                kind: "import",
                target_id: id,
                group_id: row.get::<Option<u64>, _>("target_group_id").flatten(),
                title,
                subtitle: if group_name.is_empty() {
                    status.clone()
                } else {
                    format!("{status} · {group_name}")
                },
                snippet: session_key.clone(),
                source_label: if group_name.is_empty() {
                    "导入任务".to_string()
                } else {
                    group_name.clone()
                },
                created_at: row_opt_string(&row, "created_at"),
                updated_at: row_opt_string(&row, "updated_at"),
            });
            SearchCandidate {
                result,
                text: format!(
                    "{} {} {} {} {} {}",
                    id,
                    session_key,
                    status,
                    file_name,
                    group_name,
                    row_string(&row, "match_text")
                ),
            }
        })
        .collect())
}

fn load_tag_candidates(
    conn: &mut PooledConn,
    syntax: &GlobalSearchSyntax,
    limit: u64,
    with_text: bool,
) -> AppResult<Vec<SearchCandidate>> {
    if !kind_allowed(syntax, "tag") {
        return Ok(Vec::new());
    }
    let mut conditions = Vec::new();
    let mut values = Vec::new();
    for tag in &syntax.tags {
        let keyword = history_like_pattern(tag);
        conditions.push("(LOWER(t.name) LIKE ? ESCAPE '\\\\' OR LOWER(COALESCE(t.group_name, '')) LIKE ? ESCAPE '\\\\')".to_string());
        values.push(Value::from(keyword.clone()));
        values.push(Value::from(keyword));
    }
    if with_text {
        if let Some((sql, params)) =
            text_condition(&["t.name", "COALESCE(t.group_name, '')"], None, &syntax.terms)
        {
            conditions.push(sql);
            values.extend(params);
        }
    }
    values.push(Value::from(limit));
    let where_sql = if conditions.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", conditions.join(" AND "))
    };
    let rows = exec_rows(
        conn,
        format!(
            r#"
            SELECT
                t.id,
                t.name,
                t.group_name,
                COUNT(it.item_id) AS total_count,
                DATE_FORMAT(t.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM tags t
            LEFT JOIN item_tags it ON it.tag_id = t.id
            {where_sql}
            GROUP BY t.id, t.name, t.group_name, t.updated_at
            ORDER BY total_count DESC, t.name ASC
            LIMIT ?
            "#
        ),
        values,
        "无法搜索标签",
    )?;
    Ok(rows
        .into_iter()
        .map(|row| {
            let id = row.get::<u64, _>("id").unwrap_or_default();
            let name = row_string(&row, "name");
            let group_name = row_opt_string(&row, "group_name").unwrap_or_else(|| "标签".to_string());
            let total_count = row.get::<u64, _>("total_count").unwrap_or_default();
            let result = search_item(SearchItemDraft {
                kind: "tag",
                target_id: id,
                group_id: None,
                title: format!("#{name}"),
                subtitle: group_name.clone(),
                snippet: format!("引用 {total_count} 次"),
                source_label: group_name.clone(),
                created_at: None,
                updated_at: row_opt_string(&row, "updated_at"),
            });
            SearchCandidate {
                result,
                text: format!("{name} {group_name}"),
            }
        })
        .collect())
}

fn merge_candidates(candidates: Vec<SearchCandidate>) -> Vec<SearchCandidate> {
    let mut seen = HashSet::new();
    let mut merged = Vec::new();
    for candidate in candidates {
        if seen.insert(candidate.result.id.clone()) {
            merged.push(candidate);
        }
    }
    merged
}

fn ranked_results(
    candidates: Vec<SearchCandidate>,
    syntax: &GlobalSearchSyntax,
    limit: usize,
) -> Vec<GlobalSearchResult> {
    let mut scored = candidates
        .into_iter()
        .enumerate()
        .filter_map(|(index, candidate)| {
            let score = search_score(&candidate.text, &syntax.terms);
            if !syntax.terms.is_empty() && score <= 0 {
                return None;
            }
            Some((candidate, score, index))
        })
        .collect::<Vec<_>>();
    scored.sort_by(|left, right| right.1.cmp(&left.1).then_with(|| left.2.cmp(&right.2)));
    scored
        .into_iter()
        .take(limit)
        .map(|(candidate, _, _)| candidate.result)
        .collect()
}

fn search_score(value: &str, terms: &[String]) -> i32 {
    if terms.is_empty() {
        return 1;
    }
    let text = normalize_search_text(value);
    let compact_text = text.split_whitespace().collect::<String>();
    let initials = pinyin_initials(value).split_whitespace().collect::<String>();
    let mut score = 0;
    for term in terms {
        let needle = normalize_search_text(term).split_whitespace().collect::<String>();
        if needle.is_empty() {
            continue;
        }
        if text.contains(&needle) || compact_text.contains(&needle) {
            score += 12 + needle.chars().count().min(8) as i32;
            continue;
        }
        if needle.chars().all(|ch| ch.is_ascii_alphanumeric()) && initials.contains(&needle) {
            score += 9 + needle.chars().count().min(6) as i32;
            continue;
        }
        if needle.chars().count() >= 2 && fuzzy_subsequence(&compact_text, &needle) {
            score += 3;
            continue;
        }
        return 0;
    }
    score
}

fn normalize_search_text(value: &str) -> String {
    value
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn pinyin_initials(value: &str) -> String {
    value.chars().filter_map(pinyin_initial).collect()
}

fn pinyin_initial(ch: char) -> Option<char> {
    if ch.is_ascii_alphanumeric() {
        return Some(ch.to_ascii_lowercase());
    }
    if ch.is_whitespace() {
        return Some(' ');
    }
    if !('\u{3400}'..='\u{9fff}').contains(&ch) {
        return None;
    }
    let mut initial = 'z';
    for (letter, boundary) in PINYIN_BOUNDARIES {
        if ch >= boundary {
            initial = letter;
        } else {
            break;
        }
    }
    Some(initial)
}

fn fuzzy_subsequence(text: &str, needle: &str) -> bool {
    let mut cursor = 0usize;
    let mut gap = 0usize;
    for ch in needle.chars() {
        let Some(offset) = text[cursor..].find(ch) else {
            return false;
        };
        gap += offset;
        cursor += offset + ch.len_utf8();
    }
    gap <= needle.chars().count().saturating_mul(2).max(2)
}

fn load_module_results(
    conn: &mut PooledConn,
    syntax: &GlobalSearchSyntax,
    candidate_limit: u64,
    result_limit: u64,
    loader: fn(&mut PooledConn, &GlobalSearchSyntax, u64, bool) -> AppResult<Vec<SearchCandidate>>,
) -> AppResult<Vec<GlobalSearchResult>> {
    let mut candidates = loader(conn, syntax, candidate_limit, true)?;
    if !syntax.terms.is_empty() {
        candidates.extend(loader(conn, syntax, candidate_limit, false)?);
    }
    Ok(ranked_results(merge_candidates(candidates), syntax, result_limit as usize))
}

fn load_results(
    conn: &mut PooledConn,
    query: &str,
    limit: u64,
) -> AppResult<GlobalSearchResponse> {
    let parsed = parse_search_query(query);
    let limit = limit.clamp(3, 12);
    if parsed.query.is_empty() {
        let groups = groups(vec![
            ("material", "素材", Vec::new()),
            ("quote", "语录", Vec::new()),
            ("history", "历史", Vec::new()),
            ("import", "导入任务", Vec::new()),
            ("tag", "标签", Vec::new()),
        ]);
        return Ok(GlobalSearchResponse {
            query: parsed.query,
            total: 0,
            syntax: parsed.syntax,
            groups,
        });
    }

    let candidate_limit = (limit * 32).max(120).min(500);
    let materials = load_module_results(conn, &parsed.syntax, candidate_limit, limit, load_material_candidates)?;
    let quotes = load_module_results(conn, &parsed.syntax, candidate_limit, limit, load_quote_candidates)?;
    let histories = load_module_results(conn, &parsed.syntax, candidate_limit, limit, load_history_candidates)?;
    let imports = load_module_results(conn, &parsed.syntax, candidate_limit, limit, load_import_candidates)?;
    let tags = load_module_results(conn, &parsed.syntax, candidate_limit, limit, load_tag_candidates)?;
    let groups = groups(vec![
        ("material", "素材", materials),
        ("quote", "语录", quotes),
        ("history", "历史", histories),
        ("import", "导入任务", imports),
        ("tag", "标签", tags),
    ]);
    let total = groups.iter().map(|group| group.count).sum();
    Ok(GlobalSearchResponse {
        query: parsed.query,
        total,
        syntax: parsed.syntax,
        groups,
    })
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
