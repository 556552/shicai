use super::*;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TagCenterEntry {
    name: String,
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
        _ => "1 = 1",
    };
    let summary_sql = format!(
        r#"
        SELECT
            t.id,
            t.name,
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
        GROUP BY t.id, t.name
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
                name: row_string(&row, "name"),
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

#[derive(Debug, Clone)]
struct AffectedTagItem {
    target_type: String,
    item_id: u64,
    tags: Vec<String>,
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
    let result: AppResult<(String, u64)> = (|| {
        assert_tag_exists(&mut conn, &name)?;
        if tag_exists(&mut conn, &new_name)? {
            return Err(format!("标签已存在：#{new_name}"));
        }
        let affected_items = load_affected_tag_items(&mut conn, &[name.clone()])?;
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
        write_operation_journal(
            &mut conn,
            "rename_tag",
            "tag",
            &format!("标签 #{name} 已重命名为 #{new_name}"),
            None,
            Some(serde_json::json!({ "name": &name })),
            Some(serde_json::json!({ "name": &new_name, "changedItemCount": changed_count })),
        )?;
        Ok((format!("标签已重命名：#{new_name}"), changed_count))
    })();
    match result {
        Ok((message, _)) => {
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
        assert_tag_exists(&mut conn, &source_name)?;
        conn.exec_drop(
            "INSERT IGNORE INTO tags (name) VALUES (:name)",
            params! { "name" => &target_name },
        )
        .map_err(|err| format!("无法创建目标标签：{err}"))?;
        let affected_items = load_affected_tag_items(&mut conn, &[source_name.clone()])?;
        let changed_count = rewrite_affected_tag_items(&mut conn, &affected_items, |tags| {
            normalize_backup_tags(
                &tags
                    .iter()
                    .map(|tag| if tag == &source_name { target_name.clone() } else { tag.clone() })
                    .collect::<Vec<_>>(),
                &[],
            )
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
            Some(serde_json::json!({ "name": &target_name, "changedItemCount": changed_count })),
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
        assert_tag_exists(&mut conn, &name)?;
        let affected_items = load_affected_tag_items(&mut conn, &[name.clone()])?;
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
            Some(serde_json::json!({ "name": &name, "changedItemCount": changed_count })),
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
