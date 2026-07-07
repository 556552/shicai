use super::*;

const AUTO_TAG_SOURCE_TYPES: [&str; 3] = ["all", "material", "quote"];
const AUTO_TAG_MATCH_MODES: [&str; 5] = ["contains", "starts_with", "ends_with", "equals", "tagless"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TagCenterEntry {
    id: u64,
    name: String,
    color: Option<String>,
    group_name: Option<String>,
    material_count: u64,
    quote_count: u64,
    material_group_count: u64,
    quote_group_count: u64,
    total_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TagCenterSummary {
    material_count: u64,
    quote_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TagCenterResult {
    tags: Vec<TagCenterEntry>,
    total: u64,
    summary: TagCenterSummary,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AutoTagRule {
    id: u64,
    name: String,
    source_type: String,
    match_mode: String,
    pattern: String,
    target_tags: Vec<String>,
    enabled: bool,
    priority: i64,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone)]
struct AffectedTagItem {
    target_type: String,
    item_id: u64,
    tags: Vec<String>,
}

#[derive(Debug, Clone)]
struct AutoTagItem {
    target_type: String,
    item_id: u64,
    title: String,
    value: String,
    tags: Vec<String>,
}

// 中文注释：是什么：load_tag_center_rows 的函数实现；为什么：标签中心需要跨素材和语录读取完整统计；用处：桌面端标签搜索、筛选和健康度概览；目的：避免只依赖首屏 AppData 的截断 tagStats。
fn load_tag_center_rows(
    conn: &mut PooledConn,
    search_term: Option<String>,
    source: Option<String>,
    limit: Option<u64>,
) -> AppResult<TagCenterResult> {
    let limit = limit.unwrap_or(240).clamp(1, 500);
    let search = search_term
        .unwrap_or_default()
        .trim()
        .trim_start_matches('#')
        .to_lowercase()
        .chars()
        .take(64)
        .collect::<String>();
    let source = match source.unwrap_or_else(|| "all".to_string()).as_str() {
        "material" => "material",
        "quote" => "quote",
        "mixed" => "mixed",
        "unused" => "unused",
        _ => "all",
    };
    let search_sql = if search.is_empty() {
        ""
    } else {
        "WHERE LOWER(t.name) LIKE :search ESCAPE '\\\\'"
    };
    let source_having = match source {
        "material" => "material_count > 0",
        "quote" => "quote_count > 0",
        "mixed" => "material_count > 0 AND quote_count > 0",
        "unused" => "material_count = 0 AND quote_count = 0",
        _ => "1 = 1",
    };
    let summary_sql = format!(
        r#"
        SELECT
            t.id,
            t.name,
            t.color,
            t.group_name,
            CAST(COUNT(DISTINCT CASE WHEN it.target_type = 'material' AND mg.id IS NOT NULL THEN mi.id END) AS UNSIGNED) AS material_count,
            CAST(COUNT(DISTINCT CASE WHEN it.target_type = 'quote' AND qg.id IS NOT NULL THEN qi.id END) AS UNSIGNED) AS quote_count,
            CAST(COUNT(DISTINCT CASE WHEN it.target_type = 'material' AND mg.id IS NOT NULL THEN mi.group_id END) AS UNSIGNED) AS material_group_count,
            CAST(COUNT(DISTINCT CASE WHEN it.target_type = 'quote' AND qg.id IS NOT NULL THEN qi.group_id END) AS UNSIGNED) AS quote_group_count
        FROM tags t
        LEFT JOIN item_tags it ON it.tag_id = t.id
        LEFT JOIN material_items mi ON mi.id = it.item_id AND it.target_type = 'material' AND mi.deleted_at IS NULL
        LEFT JOIN material_groups mg ON mg.id = mi.group_id AND mg.deleted_at IS NULL
        LEFT JOIN quote_items qi ON qi.id = it.item_id AND it.target_type = 'quote' AND qi.deleted_at IS NULL
        LEFT JOIN quote_groups qg ON qg.id = qi.group_id AND qg.deleted_at IS NULL
        {search_sql}
        GROUP BY t.id, t.name, t.color, t.group_name
        "#
    );
    let filtered_sql = format!(
        "SELECT * FROM ({summary_sql}) tag_summary WHERE {source_having}"
    );
    let query_params = if search.is_empty() {
        Params::Empty
    } else {
        params! { "search" => format!("%{}%", escape_like(&search)) }
    };
    let count_row = conn
        .exec_first::<Row, _, _>(
            format!(
                r#"
                SELECT
                    CAST(COUNT(*) AS UNSIGNED) AS total,
                    CAST(COALESCE(SUM(material_count), 0) AS UNSIGNED) AS material_count,
                    CAST(COALESCE(SUM(quote_count), 0) AS UNSIGNED) AS quote_count
                FROM ({filtered_sql}) tag_count
                "#
            ),
            query_params.clone(),
        )
        .map_err(|err| format!("无法读取标签统计：{err}"))?;
    let rows = conn
        .exec::<Row, _, _>(
            format!(
                r#"
                SELECT *
                FROM ({filtered_sql}) tag_rows
                ORDER BY material_count + quote_count DESC, name ASC
                LIMIT {limit}
                "#
            ),
            query_params,
        )
        .map_err(|err| format!("无法读取标签列表：{err}"))?;
    let tags = rows
        .into_iter()
        .map(|row| {
            let material_count = row.get::<u64, _>("material_count").unwrap_or_default();
            let quote_count = row.get::<u64, _>("quote_count").unwrap_or_default();
            TagCenterEntry {
                id: row.get::<u64, _>("id").unwrap_or_default(),
                name: row_string(&row, "name"),
                color: row_opt_string(&row, "color"),
                group_name: row_opt_string(&row, "group_name"),
                material_count,
                quote_count,
                material_group_count: row
                    .get::<u64, _>("material_group_count")
                    .unwrap_or_default(),
                quote_group_count: row
                    .get::<u64, _>("quote_group_count")
                    .unwrap_or_default(),
                total_count: material_count + quote_count,
            }
        })
        .collect::<Vec<_>>();
    Ok(TagCenterResult {
        tags,
        total: count_row
            .as_ref()
            .and_then(|row| row.get::<u64, _>("total"))
            .unwrap_or_default(),
        summary: TagCenterSummary {
            material_count: count_row
                .as_ref()
                .and_then(|row| row.get::<u64, _>("material_count"))
                .unwrap_or_default(),
            quote_count: count_row
                .as_ref()
                .and_then(|row| row.get::<u64, _>("quote_count"))
                .unwrap_or_default(),
        },
    })
}

fn load_auto_tag_rules_rows(conn: &mut PooledConn) -> AppResult<Vec<AutoTagRule>> {
    let rows = conn
        .query::<Row, _>(
            r#"
            SELECT id, name, source_type, match_mode, pattern, target_tags_json, enabled, priority, created_at, updated_at
            FROM auto_tag_rules
            ORDER BY priority ASC, id ASC
            "#,
        )
        .map_err(|err| format!("无法读取自动打标签规则：{err}"))?;
    Ok(rows
        .into_iter()
        .map(|row| AutoTagRule {
            id: row.get::<u64, _>("id").unwrap_or_default(),
            name: row_string(&row, "name"),
            source_type: row_string(&row, "source_type"),
            match_mode: row_string(&row, "match_mode"),
            pattern: row_opt_string(&row, "pattern").unwrap_or_default(),
            target_tags: parse_json_string_array(row_opt_string(&row, "target_tags_json")),
            enabled: row.get::<u8, _>("enabled").unwrap_or_default() != 0,
            priority: row.get::<i64, _>("priority").unwrap_or(100),
            created_at: row_string(&row, "created_at"),
            updated_at: row_string(&row, "updated_at"),
        })
        .collect())
}

fn normalize_tag_name(value: &str, field: &str) -> AppResult<String> {
    let name = value.trim().trim_start_matches('#').to_lowercase();
    let length = name.chars().count();
    let valid = length > 0
        && length <= 32
        && name
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' || ('\u{4e00}'..='\u{9fa5}').contains(&ch));
    if !valid {
        return Err(format!("{field}格式不正确"));
    }
    Ok(name)
}

fn normalize_tag_color(value: Option<String>) -> AppResult<Option<String>> {
    let text = value.unwrap_or_default().trim().to_string();
    if text.is_empty() {
        return Ok(None);
    }
    let normalized = if text.starts_with('#') {
        text.to_lowercase()
    } else {
        format!("#{text}").to_lowercase()
    };
    let hex = normalized.trim_start_matches('#');
    let valid_len = hex.len() == 3 || hex.len() == 6;
    let valid = valid_len && hex.chars().all(|ch| ch.is_ascii_hexdigit());
    if !valid {
        return Err("标签颜色格式不正确".to_string());
    }
    Ok(Some(normalized))
}

fn normalize_tag_group(value: Option<String>) -> AppResult<Option<String>> {
    let group_name = value.unwrap_or_default().trim().to_string();
    if group_name.is_empty() {
        return Ok(None);
    }
    if group_name.chars().count() > 64 {
        return Err("标签分组不能超过 64 个字符".to_string());
    }
    Ok(Some(group_name))
}

fn normalize_auto_tag_source(value: Option<String>) -> String {
    let source_type = value.unwrap_or_else(|| "all".to_string());
    if AUTO_TAG_SOURCE_TYPES.contains(&source_type.as_str()) {
        source_type
    } else {
        "all".to_string()
    }
}

fn normalize_auto_tag_match_mode(value: Option<String>) -> String {
    let match_mode = value.unwrap_or_else(|| "contains".to_string());
    if AUTO_TAG_MATCH_MODES.contains(&match_mode.as_str()) {
        match_mode
    } else {
        "contains".to_string()
    }
}

fn normalize_auto_tag_pattern(value: Option<String>, match_mode: &str) -> AppResult<String> {
    let pattern = value.unwrap_or_default().trim().chars().take(241).collect::<String>();
    if match_mode != "tagless" && pattern.is_empty() {
        return Err("匹配内容不能为空".to_string());
    }
    if pattern.chars().count() > 240 {
        return Err("匹配内容不能超过 240 个字符".to_string());
    }
    Ok(if match_mode == "tagless" {
        String::new()
    } else {
        pattern
    })
}

fn normalize_auto_tag_targets(target_tags: Vec<String>) -> AppResult<Vec<String>> {
    let mut values = Vec::new();
    for value in target_tags {
        for part in value.split(|ch: char| ch.is_whitespace() || ch == ',' || ch == '，' || ch == ';' || ch == '；') {
            let tag = part.trim().trim_start_matches('#');
            if !tag.is_empty() {
                values.push(tag.to_string());
            }
        }
    }
    let tags = normalize_backup_tags(&values, &[]);
    if tags.is_empty() {
        return Err("目标标签不能为空".to_string());
    }
    Ok(tags)
}

fn tag_exists(conn: &mut PooledConn, name: &str) -> AppResult<bool> {
    let count = conn
        .exec_first::<u64, _, _>(
            "SELECT COUNT(*) FROM tags WHERE name = :name",
            params! { "name" => name },
        )
        .map_err(|err| format!("无法读取标签：{err}"))?
        .unwrap_or_default();
    Ok(count > 0)
}

fn auto_tag_rule_exists(conn: &mut PooledConn, id: u64) -> AppResult<bool> {
    let count = conn
        .exec_first::<u64, _, _>(
            "SELECT COUNT(*) FROM auto_tag_rules WHERE id = :id",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取自动打标签规则：{err}"))?
        .unwrap_or_default();
    Ok(count > 0)
}

fn assert_tag_exists(conn: &mut PooledConn, name: &str) -> AppResult<()> {
    if tag_exists(conn, name)? {
        Ok(())
    } else {
        Err(format!("标签不存在：#{name}"))
    }
}

fn load_affected_tag_items(
    conn: &mut PooledConn,
    tag_names: &[String],
) -> AppResult<Vec<AffectedTagItem>> {
    if tag_names.is_empty() {
        return Ok(Vec::new());
    }
    let placeholders = vec!["?"; tag_names.len()].join(",");
    let values = tag_names
        .iter()
        .cloned()
        .map(Value::from)
        .collect::<Vec<_>>();
    let rows = conn
        .exec::<Row, _, _>(
            format!(
                r#"
                SELECT all_it.target_type, all_it.item_id, all_t.name
                FROM item_tags matched_it
                INNER JOIN tags matched_t ON matched_t.id = matched_it.tag_id AND matched_t.name IN ({placeholders})
                INNER JOIN item_tags all_it ON all_it.target_type = matched_it.target_type AND all_it.item_id = matched_it.item_id
                INNER JOIN tags all_t ON all_t.id = all_it.tag_id
                LEFT JOIN material_items mi ON mi.id = all_it.item_id AND all_it.target_type = 'material' AND mi.deleted_at IS NULL
                LEFT JOIN material_groups mg ON mg.id = mi.group_id AND mg.deleted_at IS NULL
                LEFT JOIN quote_items qi ON qi.id = all_it.item_id AND all_it.target_type = 'quote' AND qi.deleted_at IS NULL
                LEFT JOIN quote_groups qg ON qg.id = qi.group_id AND qg.deleted_at IS NULL
                WHERE (all_it.target_type = 'material' AND mg.id IS NOT NULL)
                   OR (all_it.target_type = 'quote' AND qg.id IS NOT NULL)
                GROUP BY all_it.target_type, all_it.item_id, all_t.name
                ORDER BY all_it.target_type, all_it.item_id, all_t.name
                "#
            ),
            Params::Positional(values),
        )
        .map_err(|err| format!("无法读取标签关联项：{err}"))?;
    let mut by_item: HashMap<String, AffectedTagItem> = HashMap::new();
    for row in rows {
        let target_type = row_string(&row, "target_type");
        let item_id = row.get::<u64, _>("item_id").unwrap_or_default();
        let key = format!("{target_type}:{item_id}");
        let entry = by_item.entry(key).or_insert_with(|| AffectedTagItem {
            target_type,
            item_id,
            tags: Vec::new(),
        });
        entry.tags.push(row_string(&row, "name"));
    }
    Ok(by_item
        .into_values()
        .map(|mut item| {
            item.tags = normalize_backup_tags(&item.tags, &[]);
            item
        })
        .collect())
}

fn rewrite_affected_tag_items<F>(
    conn: &mut PooledConn,
    affected_items: &[AffectedTagItem],
    transform: F,
) -> AppResult<u64>
where
    F: Fn(&[String]) -> Vec<String>,
{
    let mut changed_count = 0;
    for item in affected_items {
        let next_tags = transform(&item.tags);
        let table = if item.target_type == "quote" {
            "quote_items"
        } else {
            "material_items"
        };
        conn.exec_drop(
            format!("UPDATE {table} SET tags_json = :tags_json WHERE id = :id"),
            params! {
                "tags_json" => serde_json::to_string(&next_tags).unwrap_or_else(|_| "[]".to_string()),
                "id" => item.item_id,
            },
        )
        .map_err(|err| format!("无法更新标签来源：{err}"))?;
        sync_item_tags(conn, &item.target_type, item.item_id, &next_tags)?;
        changed_count += 1;
    }
    Ok(changed_count)
}

fn rewrite_auto_tag_rule_targets<F>(conn: &mut PooledConn, transform: F) -> AppResult<u64>
where
    F: Fn(&[String]) -> Vec<String>,
{
    let rows = conn
        .query::<Row, _>("SELECT id, target_tags_json FROM auto_tag_rules")
        .map_err(|err| format!("无法读取自动打标签规则：{err}"))?;
    let mut changed_count = 0;
    for row in rows {
        let id = row.get::<u64, _>("id").unwrap_or_default();
        let current_tags = normalize_backup_tags(
            &parse_json_string_array(row_opt_string(&row, "target_tags_json")),
            &[],
        );
        let next_tags = normalize_backup_tags(&transform(&current_tags), &[]);
        if current_tags == next_tags {
            continue;
        }
        conn.exec_drop(
            "UPDATE auto_tag_rules SET target_tags_json = :target_tags_json WHERE id = :id",
            params! {
                "target_tags_json" => serde_json::to_string(&next_tags).unwrap_or_else(|_| "[]".to_string()),
                "id" => id,
            },
        )
        .map_err(|err| format!("无法更新自动打标签规则：{err}"))?;
        changed_count += 1;
    }
    Ok(changed_count)
}

fn load_auto_tag_items(conn: &mut PooledConn, target_type: &str) -> AppResult<Vec<AutoTagItem>> {
    let sql = if target_type == "quote" {
        r#"
        SELECT i.id, NULL AS title, i.value, i.tags_json
        FROM quote_items i
        INNER JOIN quote_groups g ON g.id = i.group_id AND g.deleted_at IS NULL
        WHERE i.deleted_at IS NULL
        "#
    } else {
        r#"
        SELECT i.id, i.title, i.value, i.tags_json
        FROM material_items i
        INNER JOIN material_groups g ON g.id = i.group_id AND g.deleted_at IS NULL
        WHERE i.deleted_at IS NULL
        "#
    };
    let rows = conn
        .query::<Row, _>(sql)
        .map_err(|err| format!("无法读取自动打标签内容：{err}"))?;
    Ok(rows
        .into_iter()
        .map(|row| {
            let title = row_opt_string(&row, "title").unwrap_or_default();
            let value = row_string(&row, "value");
            let tags = normalize_backup_tags(
                &parse_json_string_array(row_opt_string(&row, "tags_json")),
                &[title.as_str(), value.as_str()],
            );
            AutoTagItem {
                target_type: target_type.to_string(),
                item_id: row.get::<u64, _>("id").unwrap_or_default(),
                title,
                value,
                tags,
            }
        })
        .collect())
}

fn auto_tag_rule_matches(rule: &AutoTagRule, item: &AutoTagItem) -> bool {
    if rule.match_mode == "tagless" {
        return item.tags.is_empty();
    }
    let pattern = rule.pattern.trim().to_lowercase();
    if pattern.is_empty() {
        return false;
    }
    let text = format!("{}\n{}", item.title, item.value).to_lowercase();
    match rule.match_mode.as_str() {
        "starts_with" => text.starts_with(&pattern),
        "ends_with" => text.ends_with(&pattern),
        "equals" => text.trim() == pattern,
        _ => text.contains(&pattern),
    }
}

fn apply_auto_tag_rules_to_items(
    conn: &mut PooledConn,
    rules: &[AutoTagRule],
) -> AppResult<(u64, u64)> {
    let mut changed_item_count = 0;
    let mut added_tag_count = 0;
    for target_type in ["material", "quote"] {
        let target_rules = rules
            .iter()
            .filter(|rule| rule.source_type == "all" || rule.source_type == target_type)
            .collect::<Vec<_>>();
        if target_rules.is_empty() {
            continue;
        }
        for item in load_auto_tag_items(conn, target_type)? {
            let mut tags_to_add = Vec::new();
            for rule in &target_rules {
                if auto_tag_rule_matches(rule, &item) {
                    tags_to_add.extend(rule.target_tags.iter().cloned());
                }
            }
            if tags_to_add.is_empty() {
                continue;
            }
            let mut combined = item.tags.clone();
            combined.extend(tags_to_add);
            let next_tags = normalize_backup_tags(&combined, &[]);
            if next_tags == item.tags {
                continue;
            }
            let table = if item.target_type == "quote" {
                "quote_items"
            } else {
                "material_items"
            };
            conn.exec_drop(
                format!("UPDATE {table} SET tags_json = :tags_json WHERE id = :id"),
                params! {
                    "tags_json" => serde_json::to_string(&next_tags).unwrap_or_else(|_| "[]".to_string()),
                    "id" => item.item_id,
                },
            )
            .map_err(|err| format!("无法应用自动打标签规则：{err}"))?;
            sync_item_tags(conn, &item.target_type, item.item_id, &next_tags)?;
            changed_item_count += 1;
            added_tag_count += next_tags.len().saturating_sub(item.tags.len()) as u64;
        }
    }
    Ok((changed_item_count, added_tag_count))
}

fn escape_like(value: &str) -> String {
    value
        .chars()
        .flat_map(|ch| match ch {
            '\\' | '%' | '_' => vec!['\\', ch],
            _ => vec![ch],
        })
        .collect()
}

// 中文注释：是什么：load_tag_center 的 Tauri 命令；为什么：桌面端也需要全局标签中心；用处：读取跨素材/语录的标签统计；目的：保持 Browser 与 Tauri 后端能力一致。
#[tauri::command]
pub(crate) fn load_tag_center(
    app: AppHandle,
    search_term: Option<String>,
    source: Option<String>,
    limit: Option<u64>,
) -> AppResult<TagCenterResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    load_tag_center_rows(&mut conn, search_term, source, limit)
}

#[tauri::command]
pub(crate) fn load_tag_suggestions(
    app: AppHandle,
    search_term: Option<String>,
    limit: Option<u64>,
) -> AppResult<Vec<TagCenterEntry>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    Ok(load_tag_center_rows(&mut conn, search_term, Some("all".to_string()), limit.or(Some(40)))?.tags)
}

// 中文注释：是什么：rename_tag 的 Tauri 命令；为什么：标签中心需要统一重命名标签并同步索引；用处：避免公共产品标签越用越乱；目的：在桌面端保持与浏览器端相同的数据治理能力。
#[tauri::command]
pub(crate) fn rename_tag(
    app: AppHandle,
    name: String,
    new_name: String,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let name = normalize_tag_name(&name, "原标签")?;
    let new_name = normalize_tag_name(&new_name, "新标签")?;
    if name == new_name {
        return Ok(MutationResult {
            message: "标签名称没有变化".to_string(),
            data: app_data(&app, group_id),
        });
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    begin_transaction(&mut conn, "无法开始标签重命名事务")?;
    let result: AppResult<(String, u64, u64)> = (|| {
        rebuild_tag_index(&mut conn)?;
        assert_tag_exists(&mut conn, &name)?;
        if tag_exists(&mut conn, &new_name)? {
            return Err(format!("标签已存在：#{new_name}"));
        }
        let affected_items = load_affected_tag_items(&mut conn, std::slice::from_ref(&name))?;
        conn.exec_drop(
            "UPDATE tags SET name = :new_name WHERE name = :name",
            params! { "new_name" => &new_name, "name" => &name },
        )
        .map_err(|err| format!("无法重命名标签：{err}"))?;
        let changed_count = rewrite_affected_tag_items(&mut conn, &affected_items, |tags| {
            normalize_backup_tags(
                &tags
                    .iter()
                    .map(|tag| if tag == &name { new_name.clone() } else { tag.clone() })
                    .collect::<Vec<_>>(),
                &[],
            )
        })?;
        let changed_rule_count = rewrite_auto_tag_rule_targets(&mut conn, |tags| {
            tags
                .iter()
                .map(|tag| if tag == &name { new_name.clone() } else { tag.clone() })
                .collect::<Vec<_>>()
        })?;
        write_operation_journal(
            &mut conn,
            "rename_tag",
            "tag",
            &format!("标签 #{name} 已重命名为 #{new_name}"),
            None,
            Some(serde_json::json!({ "name": &name })),
            Some(serde_json::json!({ "name": &new_name, "changedItemCount": changed_count, "changedRuleCount": changed_rule_count })),
        )?;
        Ok((format!("标签已重命名：#{new_name}"), changed_count, changed_rule_count))
    })();
    match result {
        Ok((message, _, _)) => {
            commit_transaction(&mut conn, "无法提交标签重命名事务")?;
            Ok(MutationResult {
                message,
                data: app_data(&app, group_id),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

// 中文注释：是什么：merge_tags 的 Tauri 命令；为什么：标签中心需要把同义标签合并到一个标准标签；用处：减少重复标签；目的：保持 tags_json 和 item_tags 同步。
#[tauri::command]
pub(crate) fn merge_tags(
    app: AppHandle,
    source_name: Option<String>,
    name: Option<String>,
    target_name: String,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let source_name = normalize_tag_name(
        &source_name.or(name).unwrap_or_default(),
        "源标签",
    )?;
    let target_name = normalize_tag_name(&target_name, "目标标签")?;
    if source_name == target_name {
        return Ok(MutationResult {
            message: "源标签和目标标签相同".to_string(),
            data: app_data(&app, group_id),
        });
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    begin_transaction(&mut conn, "无法开始标签合并事务")?;
    let result: AppResult<String> = (|| {
        rebuild_tag_index(&mut conn)?;
        assert_tag_exists(&mut conn, &source_name)?;
        conn.exec_drop(
            r#"
            INSERT IGNORE INTO tags (name, color, group_name)
            SELECT :target_name, color, group_name FROM tags WHERE name = :source_name
            "#,
            params! { "target_name" => &target_name, "source_name" => &source_name },
        )
        .map_err(|err| format!("无法创建目标标签：{err}"))?;
        let affected_items = load_affected_tag_items(&mut conn, std::slice::from_ref(&source_name))?;
        let changed_count = rewrite_affected_tag_items(&mut conn, &affected_items, |tags| {
            normalize_backup_tags(
                &tags
                    .iter()
                    .map(|tag| if tag == &source_name { target_name.clone() } else { tag.clone() })
                    .collect::<Vec<_>>(),
                &[],
            )
        })?;
        let changed_rule_count = rewrite_auto_tag_rule_targets(&mut conn, |tags| {
            tags
                .iter()
                .map(|tag| if tag == &source_name { target_name.clone() } else { tag.clone() })
                .collect::<Vec<_>>()
        })?;
        conn.exec_drop(
            "DELETE FROM tags WHERE name = :name",
            params! { "name" => &source_name },
        )
        .map_err(|err| format!("无法删除源标签：{err}"))?;
        write_operation_journal(
            &mut conn,
            "merge_tags",
            "tag",
            &format!("标签 #{source_name} 已合并到 #{target_name}"),
            None,
            Some(serde_json::json!({ "name": &source_name })),
            Some(serde_json::json!({ "name": &target_name, "changedItemCount": changed_count, "changedRuleCount": changed_rule_count })),
        )?;
        Ok(format!("标签已合并到 #{target_name}"))
    })();
    match result {
        Ok(message) => {
            commit_transaction(&mut conn, "无法提交标签合并事务")?;
            Ok(MutationResult {
                message,
                data: app_data(&app, group_id),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

// 中文注释：是什么：delete_tag 的 Tauri 命令；为什么：标签中心需要全局删除废弃标签；用处：同时清理 tags_json 和 item_tags；目的：避免删除后重建索引又恢复旧标签。
#[tauri::command]
pub(crate) fn delete_tag(app: AppHandle, name: String, group_id: Option<u64>) -> AppResult<MutationResult> {
    let name = normalize_tag_name(&name, "标签")?;
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    begin_transaction(&mut conn, "无法开始标签删除事务")?;
    let result: AppResult<String> = (|| {
        rebuild_tag_index(&mut conn)?;
        assert_tag_exists(&mut conn, &name)?;
        let affected_items = load_affected_tag_items(&mut conn, std::slice::from_ref(&name))?;
        let changed_count = rewrite_affected_tag_items(&mut conn, &affected_items, |tags| {
            normalize_backup_tags(
                &tags
                    .iter()
                    .filter(|tag| *tag != &name)
                    .cloned()
                    .collect::<Vec<_>>(),
                &[],
            )
        })?;
        let changed_rule_count = rewrite_auto_tag_rule_targets(&mut conn, |tags| {
            tags
                .iter()
                .filter(|tag| *tag != &name)
                .cloned()
                .collect::<Vec<_>>()
        })?;
        conn.exec_drop(
            "DELETE FROM tags WHERE name = :name",
            params! { "name" => &name },
        )
        .map_err(|err| format!("无法删除标签：{err}"))?;
        write_operation_journal(
            &mut conn,
            "delete_tag",
            "tag",
            &format!("标签 #{name} 已删除"),
            None,
            Some(serde_json::json!({ "name": &name, "changedItemCount": changed_count, "changedRuleCount": changed_rule_count })),
            Some(serde_json::json!({ "deleted": true })),
        )?;
        Ok(format!("标签已删除：#{name}"))
    })();
    match result {
        Ok(message) => {
            commit_transaction(&mut conn, "无法提交标签删除事务")?;
            Ok(MutationResult {
                message,
                data: app_data(&app, group_id),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
pub(crate) fn update_tag_meta(
    app: AppHandle,
    name: String,
    color: Option<String>,
    group_name: Option<String>,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let name = normalize_tag_name(&name, "标签")?;
    let color = normalize_tag_color(color)?;
    let group_name = normalize_tag_group(group_name)?;
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    begin_transaction(&mut conn, "无法开始标签元信息事务")?;
    let result: AppResult<String> = (|| {
        assert_tag_exists(&mut conn, &name)?;
        conn.exec_drop(
            "UPDATE tags SET color = :color, group_name = :group_name WHERE name = :name",
            params! { "color" => &color, "group_name" => &group_name, "name" => &name },
        )
        .map_err(|err| format!("无法更新标签元信息：{err}"))?;
        write_operation_journal(
            &mut conn,
            "update_tag_meta",
            "tag",
            &format!("标签 #{name} 元信息已更新"),
            None,
            Some(serde_json::json!({ "name": &name })),
            Some(serde_json::json!({ "color": &color, "groupName": &group_name })),
        )?;
        Ok(format!("标签元信息已更新：#{name}"))
    })();
    match result {
        Ok(message) => {
            commit_transaction(&mut conn, "无法提交标签元信息事务")?;
            Ok(MutationResult {
                message,
                data: app_data(&app, group_id),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
pub(crate) fn cleanup_unused_tags(app: AppHandle, group_id: Option<u64>) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    begin_transaction(&mut conn, "无法开始未使用标签清理事务")?;
    let result: AppResult<(u64, u64)> = (|| {
        conn.query_drop(
            r#"
            DELETE it FROM item_tags it
            LEFT JOIN material_items mi ON mi.id = it.item_id AND it.target_type = 'material' AND mi.deleted_at IS NULL
            LEFT JOIN material_groups mg ON mg.id = mi.group_id AND mg.deleted_at IS NULL
            LEFT JOIN quote_items qi ON qi.id = it.item_id AND it.target_type = 'quote' AND qi.deleted_at IS NULL
            LEFT JOIN quote_groups qg ON qg.id = qi.group_id AND qg.deleted_at IS NULL
            WHERE (it.target_type = 'material' AND (mi.id IS NULL OR mg.id IS NULL))
               OR (it.target_type = 'quote' AND (qi.id IS NULL OR qg.id IS NULL))
               OR it.target_type NOT IN ('material', 'quote')
            "#,
        )
        .map_err(|err| format!("无法清理失效标签索引：{err}"))?;
        let stale_reference_count = conn.affected_rows();
        conn.query_drop(
            r#"
            DELETE t FROM tags t
            LEFT JOIN item_tags it ON it.tag_id = t.id
            WHERE it.tag_id IS NULL
            "#,
        )
        .map_err(|err| format!("无法清理未使用标签：{err}"))?;
        let deleted_count = conn.affected_rows();
        write_operation_journal(
            &mut conn,
            "cleanup_unused_tags",
            "tag",
            &format!("已清理 {deleted_count} 个未使用标签"),
            None,
            Some(serde_json::json!({ "staleReferenceCount": stale_reference_count })),
            Some(serde_json::json!({ "deletedCount": deleted_count })),
        )?;
        Ok((deleted_count, stale_reference_count))
    })();
    match result {
        Ok((deleted_count, _)) => {
            commit_transaction(&mut conn, "无法提交未使用标签清理事务")?;
            Ok(MutationResult {
                message: format!("已清理 {deleted_count} 个未使用标签"),
                data: app_data(&app, group_id),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
pub(crate) fn list_auto_tag_rules(app: AppHandle) -> AppResult<Vec<AutoTagRule>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    load_auto_tag_rules_rows(&mut conn)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn save_auto_tag_rule(
    app: AppHandle,
    id: Option<u64>,
    name: String,
    source_type: Option<String>,
    match_mode: Option<String>,
    pattern: Option<String>,
    target_tags: Vec<String>,
    enabled: Option<bool>,
    priority: Option<i64>,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let name = name.trim().to_string();
    if name.is_empty() || name.chars().count() > 120 {
        return Err("规则名称不能为空且不能超过 120 个字符".to_string());
    }
    let source_type = normalize_auto_tag_source(source_type);
    let match_mode = normalize_auto_tag_match_mode(match_mode);
    let pattern = normalize_auto_tag_pattern(pattern, &match_mode)?;
    let target_tags = normalize_auto_tag_targets(target_tags)?;
    let enabled = enabled.unwrap_or(true);
    let priority = priority.unwrap_or(100).clamp(0, 10_000);
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    begin_transaction(&mut conn, "无法开始保存自动打标签规则事务")?;
    let result: AppResult<String> = (|| {
        let rule_id = if let Some(id) = id {
            if !auto_tag_rule_exists(&mut conn, id)? {
                return Err("自动打标签规则不存在".to_string());
            }
            conn.exec_drop(
                r#"
                UPDATE auto_tag_rules
                SET name = :name, source_type = :source_type, match_mode = :match_mode,
                    pattern = :pattern, target_tags_json = :target_tags_json, enabled = :enabled, priority = :priority
                WHERE id = :id
                "#,
                params! {
                    "id" => id,
                    "name" => &name,
                    "source_type" => &source_type,
                    "match_mode" => &match_mode,
                    "pattern" => &pattern,
                    "target_tags_json" => serde_json::to_string(&target_tags).unwrap_or_else(|_| "[]".to_string()),
                    "enabled" => if enabled { 1 } else { 0 },
                    "priority" => priority,
                },
            )
            .map_err(|err| format!("无法保存自动打标签规则：{err}"))?;
            id
        } else {
            conn.exec_drop(
                r#"
                INSERT INTO auto_tag_rules (name, source_type, match_mode, pattern, target_tags_json, enabled, priority)
                VALUES (:name, :source_type, :match_mode, :pattern, :target_tags_json, :enabled, :priority)
                "#,
                params! {
                    "name" => &name,
                    "source_type" => &source_type,
                    "match_mode" => &match_mode,
                    "pattern" => &pattern,
                    "target_tags_json" => serde_json::to_string(&target_tags).unwrap_or_else(|_| "[]".to_string()),
                    "enabled" => if enabled { 1 } else { 0 },
                    "priority" => priority,
                },
            )
            .map_err(|err| format!("无法保存自动打标签规则：{err}"))?;
            conn.last_insert_id()
        };
        write_operation_journal(
            &mut conn,
            "save_auto_tag_rule",
            "tag",
            &format!("自动打标签规则已保存：{name}"),
            None,
            Some(serde_json::json!({ "id": id })),
            Some(serde_json::json!({
                "id": rule_id,
                "name": &name,
                "sourceType": &source_type,
                "matchMode": &match_mode,
                "pattern": &pattern,
                "targetTags": &target_tags,
                "enabled": enabled,
                "priority": priority,
            })),
        )?;
        Ok(format!("自动打标签规则已保存：{name}"))
    })();
    match result {
        Ok(message) => {
            commit_transaction(&mut conn, "无法提交保存自动打标签规则事务")?;
            Ok(MutationResult {
                message,
                data: app_data(&app, group_id),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
pub(crate) fn delete_auto_tag_rule(
    app: AppHandle,
    id: u64,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    begin_transaction(&mut conn, "无法开始删除自动打标签规则事务")?;
    let result: AppResult<String> = (|| {
        conn.exec_drop(
            "DELETE FROM auto_tag_rules WHERE id = :id",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法删除自动打标签规则：{err}"))?;
        if conn.affected_rows() == 0 {
            return Err("自动打标签规则不存在".to_string());
        }
        write_operation_journal(
            &mut conn,
            "delete_auto_tag_rule",
            "tag",
            &format!("自动打标签规则已删除：{id}"),
            None,
            Some(serde_json::json!({ "id": id })),
            Some(serde_json::json!({ "deleted": true })),
        )?;
        Ok("自动打标签规则已删除".to_string())
    })();
    match result {
        Ok(message) => {
            commit_transaction(&mut conn, "无法提交删除自动打标签规则事务")?;
            Ok(MutationResult {
                message,
                data: app_data(&app, group_id),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
pub(crate) fn apply_auto_tag_rules(app: AppHandle, group_id: Option<u64>) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    begin_transaction(&mut conn, "无法开始应用自动打标签规则事务")?;
    let result: AppResult<(u64, u64, u64)> = (|| {
        let rules = load_auto_tag_rules_rows(&mut conn)?
            .into_iter()
            .filter(|rule| rule.enabled && !rule.target_tags.is_empty())
            .collect::<Vec<_>>();
        let rule_count = rules.len() as u64;
        let (changed_item_count, added_tag_count) = apply_auto_tag_rules_to_items(&mut conn, &rules)?;
        write_operation_journal(
            &mut conn,
            "apply_auto_tag_rules",
            "tag",
            &format!("自动打标签已应用到 {changed_item_count} 条内容"),
            None,
            Some(serde_json::json!({ "ruleCount": rule_count })),
            Some(serde_json::json!({
                "changedItemCount": changed_item_count,
                "addedTagCount": added_tag_count,
                "ruleCount": rule_count,
            })),
        )?;
        Ok((changed_item_count, added_tag_count, rule_count))
    })();
    match result {
        Ok((changed_item_count, _, _)) => {
            commit_transaction(&mut conn, "无法提交应用自动打标签规则事务")?;
            Ok(MutationResult {
                message: format!("自动打标签已应用到 {changed_item_count} 条内容"),
                data: app_data(&app, group_id),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}
