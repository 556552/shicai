use super::*;

// 中文注释：是什么：create_quote_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_quote_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn create_quote_group(
    app: AppHandle,
    name: String,
    material_group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let name = non_empty_name(&name, "语录库名称")?;
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.exec_drop(
        "INSERT INTO quote_groups (name) VALUES (:name)",
        params! { "name" => &name },
    )
    .map_err(|err| format!("无法创建语录库：{err}"))?;
    Ok(MutationResult {
        message: format!("已创建语录库：{name}"),
        data: app_data(&app, material_group_id),
    })
}

// 中文注释：是什么：rename_quote_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rename_quote_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn rename_quote_group(
    app: AppHandle,
    id: u64,
    name: String,
    material_group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let name = non_empty_name(&name, "语录库名称")?;
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !quote_group_exists(&mut conn, id)? {
        return Err("语录库不存在".to_string());
    }
    conn.exec_drop(
        "UPDATE quote_groups SET name = :name WHERE id = :id",
        params! { "name" => &name, "id" => id },
    )
    .map_err(|err| format!("无法重命名语录库：{err}"))?;
    Ok(MutationResult {
        message: "语录库已重命名".to_string(),
        data: app_data(&app, material_group_id),
    })
}

// 中文注释：是什么：delete_quote_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_quote_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn delete_quote_group(
    app: AppHandle,
    id: u64,
    material_group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_count = conn
        .query_first::<u64, _>("SELECT COUNT(*) FROM quote_groups WHERE deleted_at IS NULL")
        .map_err(|err| format!("无法读取语录库数量：{err}"))?
        .unwrap_or(0);
    if group_count <= 1 {
        return Err("至少需要保留一个语录库".to_string());
    }
    let group_name = conn.exec_first::<String, _, _>(
        "SELECT name FROM quote_groups WHERE id = :id AND deleted_at IS NULL",
        params! { "id" => id },
    )
    .map_err(|err| format!("无法读取语录库：{err}"))?
    .ok_or_else(|| "语录库不存在".to_string())?;

    begin_transaction(&mut conn, "无法开始删除语录库事务")?;
    let result: AppResult<()> = (|| {
        let deleted_count = soft_delete_rows(&mut conn, "quote_groups", &[id])?;
        if deleted_count == 0 {
            return Err("语录库不存在".to_string());
        }
        write_operation_journal(
            &mut conn,
            "delete_quote_group",
            "quote_group",
            &format!("删除语录库：{group_name}"),
            None,
            Some(serde_json::json!({ "groupIds": [id] })),
            Some(deleted_after_json()),
        )
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交删除语录库事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    Ok(MutationResult {
        message: "语录库已移入回收站".to_string(),
        data: app_data(&app, material_group_id),
    })
}

// 中文注释：是什么：add_quotes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_quotes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn add_quotes(
    app: AppHandle,
    group_id: u64,
    raw_text: String,
    auto_deduplicate: bool,
    material_group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let lines = parse_lines(&raw_text);
    if lines.is_empty() {
        return Err("没有可保存的语录".to_string());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !quote_group_exists(&mut conn, group_id)? {
        return Err("语录库不存在".to_string());
    }

    let mut values = Vec::new();
    let mut seen_in_input = HashSet::new();
    if auto_deduplicate {
        let existing: Vec<String> = conn
            .exec_map(
                "SELECT value FROM quote_items WHERE group_id = :group_id AND deleted_at IS NULL",
                params! { "group_id" => group_id },
                |value| value,
            )
            .map_err(|err| format!("无法读取已有语录：{err}"))?;
        let mut seen: HashSet<String> = existing.into_iter().collect();
        for line in lines {
            if seen.insert(line.clone()) && seen_in_input.insert(line.clone()) {
                values.push(line);
            }
        }
    } else {
        values = lines;
    }

    if values.is_empty() {
        return Ok(MutationResult {
            message: "没有新增语录，重复内容已跳过".to_string(),
            data: app_data(&app, material_group_id),
        });
    }

    begin_transaction(&mut conn, "无法开始保存语录事务")?;
    let result: AppResult<Vec<u64>> = (|| {
        let mut inserted_ids = Vec::new();
        for value in &values {
            conn.exec_drop(
                "INSERT INTO quote_items (group_id, value, tags_json) VALUES (:group_id, :value, :tags_json)",
                params! {
                    "group_id" => group_id,
                    "value" => value,
                    "tags_json" => tags_json(&[value.as_str()]),
                },
            )
            .map_err(|err| format!("无法保存语录：{err}"))?;
            let item_id = conn.last_insert_id();
            sync_item_tags(&mut conn, "quote", item_id, &extract_tags(&[value.as_str()]))?;
            inserted_ids.push(item_id);
        }
        write_operation_journal(
            &mut conn,
            "add_quotes",
            "quote_item",
            &format!("新增 {} 条语录", inserted_ids.len()),
            Some(serde_json::json!({ "groupId": group_id })),
            None,
            Some(serde_json::json!({ "itemIds": inserted_ids.clone() })),
        )?;
        Ok(inserted_ids)
    })();
    match result {
        Ok(_) => commit_transaction(&mut conn, "无法提交保存语录事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }

    Ok(MutationResult {
        message: format!("已新增 {} 条语录", values.len()),
        data: app_data(&app, material_group_id),
    })
}

// 中文注释：是什么：update_quote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_quote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn update_quote(
    app: AppHandle,
    id: u64,
    value: String,
    enabled: bool,
    weight: f64,
    pinned: bool,
    material_group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let value = non_empty_name(&value, "语录内容")?;
    let weight = normalized_weight(weight);
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    quote_group_id(&mut conn, id)?;
    begin_transaction(&mut conn, "无法开始语录更新事务")?;
    let result: AppResult<()> = (|| {
        let existing_tag_row = conn
            .exec_first::<Row, _, _>(
                "SELECT value, tags_json FROM quote_items WHERE id = :id AND deleted_at IS NULL LIMIT 1",
                params! { "id" => id },
            )
            .map_err(|err| format!("无法读取语录标签：{err}"))?
            .ok_or_else(|| "语录不存在".to_string())?;
        let old_value = row_string(&existing_tag_row, "value");
        let existing_tags_json = row_opt_string(&existing_tag_row, "tags_json");
        let next_tags = merged_updated_tags(existing_tags_json, &[old_value.as_str()], &[value.as_str()]);
        let next_tags_json = serde_json::to_string(&next_tags).unwrap_or_else(|_| "[]".to_string());
        conn.exec_drop(
            "UPDATE quote_items SET value = :value, tags_json = :tags_json, enabled = :enabled, weight = :weight, pinned = :pinned WHERE id = :id AND deleted_at IS NULL",
            params! {
                "value" => &value,
                "tags_json" => &next_tags_json,
                "enabled" => if enabled { 1 } else { 0 },
                "weight" => weight,
                "pinned" => if pinned { 1 } else { 0 },
                "id" => id,
            },
        )
        .map_err(|err| format!("无法更新语录：{err}"))?;
        sync_item_tags(&mut conn, "quote", id, &next_tags)?;
        Ok(())
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交语录更新事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    Ok(MutationResult {
        message: "语录已更新".to_string(),
        data: app_data(&app, material_group_id),
    })
}

// 中文注释：是什么：record_quote_click 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 record_quote_click 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn record_quote_click(app: AppHandle, id: u64) -> AppResult<QuoteClickResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    quote_group_id(&mut conn, id)?;
    conn.exec_drop(
        r#"
        UPDATE quote_items
        SET click_count = click_count + 1,
            last_clicked_at = CURRENT_TIMESTAMP
        WHERE id = :id AND deleted_at IS NULL
        "#,
        params! { "id" => id },
    )
    .map_err(|err| format!("无法记录语录点击：{err}"))?;

    conn.exec_first::<(u64, u64, Option<String>), _, _>(
        r#"
        SELECT
            id,
            click_count,
            DATE_FORMAT(last_clicked_at, '%Y-%m-%d %H:%i:%s') AS last_clicked_at
        FROM quote_items
        WHERE id = :id AND deleted_at IS NULL
        "#,
        params! { "id" => id },
    )
    .map_err(|err| format!("无法读取语录点击次数：{err}"))?
    .map(|(id, click_count, last_clicked_at)| QuoteClickResult {
        id,
        click_count,
        last_clicked_at,
    })
    .ok_or_else(|| "语录不存在".to_string())
}

// 中文注释：是什么：delete_quote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_quote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn delete_quote(
    app: AppHandle,
    id: u64,
    material_group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    quote_group_id(&mut conn, id)?;
    begin_transaction(&mut conn, "无法开始删除语录事务")?;
    let result: AppResult<()> = (|| {
        let deleted_count = soft_delete_rows(&mut conn, "quote_items", &[id])?;
        if deleted_count == 0 {
            return Err("语录不存在".to_string());
        }
        write_operation_journal(
            &mut conn,
            "delete_quote",
            "quote_item",
            "删除语录",
            None,
            Some(serde_json::json!({ "itemIds": [id] })),
            Some(deleted_after_json()),
        )
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交删除语录事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    Ok(MutationResult {
        message: "语录已移入回收站".to_string(),
        data: app_data(&app, material_group_id),
    })
}
