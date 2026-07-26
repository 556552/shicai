use super::*;

// 中文注释：素材库名唯一键冲突（MySQL 1062）转成用户可读提示，避免把底层 Duplicate entry 抛给界面。
fn duplicate_group_name_error(err: &mysql::Error, context: &str) -> String {
    match err {
        mysql::Error::MySqlError(detail) if detail.code == 1062 => "素材库名称已存在".to_string(),
        other => format!("{context}：{other}"),
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn load_material_page(
    app: AppHandle,
    group_id: Option<u64>,
    search_term: Option<String>,
    status_filter: Option<String>,
    type_filter: Option<String>,
    weight_filter: Option<String>,
    tag_filter: Option<String>,
    source_filter: Option<String>,
    sort_mode: Option<String>,
    limit: Option<u64>,
    offset: Option<u64>,
) -> AppResult<PagedResult<MaterialItem>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let query = normalize_material_query(
        group_id,
        search_term,
        status_filter,
        type_filter,
        weight_filter,
        tag_filter,
        source_filter,
        sort_mode,
        limit,
        offset,
    );
    load_material_page_rows(&mut conn, &query)
}

#[tauri::command]
pub(crate) fn create_group(
    app: AppHandle,
    name: String,
    category_id: Option<u64>,
) -> AppResult<MutationResult> {
    let name = non_empty_name(&name, "素材库名称")?;
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if let Some(id) = category_id {
        if !material_category_exists(&mut conn, id)? {
            return Err("目标大类不存在".to_string());
        }
    }
    conn.exec_drop(
        "INSERT INTO material_groups (name, category_id) VALUES (:name, :category_id)",
        params! { "name" => &name, "category_id" => category_id },
    )
    .map_err(|err| duplicate_group_name_error(&err, "无法创建素材库"))?;
    Ok(MutationResult {
        message: format!("已创建素材库：{name}"),
        data: app_data(&app, Some(conn.last_insert_id())),
    })
}

fn material_category_exists(conn: &mut PooledConn, id: u64) -> AppResult<bool> {
    Ok(conn
        .exec_first::<u64, _, _>(
            "SELECT COUNT(*) FROM material_categories WHERE id = :id",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取素材库大类：{err}"))?
        .unwrap_or_default()
        > 0)
}

fn material_category_name_exists(
    conn: &mut PooledConn,
    name: &str,
    parent_id: Option<u64>,
    excluded_id: Option<u64>,
) -> AppResult<bool> {
    let count = if let Some(id) = excluded_id {
        conn.exec_first::<u64, _, _>(
            "SELECT COUNT(*) FROM material_categories WHERE name = :name AND parent_id <=> :parent_id AND id <> :id",
            params! { "name" => name, "parent_id" => parent_id, "id" => id },
        )
    } else {
        conn.exec_first::<u64, _, _>(
            "SELECT COUNT(*) FROM material_categories WHERE name = :name AND parent_id <=> :parent_id",
            params! { "name" => name, "parent_id" => parent_id },
        )
    }
    .map_err(|err| format!("无法检查大类名称：{err}"))?
    .unwrap_or_default();
    Ok(count > 0)
}

fn material_category_rows(conn: &mut PooledConn) -> AppResult<Vec<(u64, Option<u64>, u64)>> {
    conn.query("SELECT id, parent_id, sort_order FROM material_categories ORDER BY sort_order, id")
        .map_err(|err| format!("无法读取分类树：{err}"))
}

fn assert_material_category_parent(
    conn: &mut PooledConn,
    category_id: Option<u64>,
    parent_id: Option<u64>,
) -> AppResult<()> {
    let Some(parent_id) = parent_id else { return Ok(()) };
    if !material_category_exists(conn, parent_id)? {
        return Err("目标父分类不存在".to_string());
    }
    let parents = material_category_rows(conn)?
        .into_iter()
        .map(|(id, parent_id, _)| (id, parent_id))
        .collect::<HashMap<_, _>>();
    let mut current = Some(parent_id);
    let mut seen = HashSet::new();
    while let Some(id) = current {
        if category_id == Some(id) {
            return Err("分类不能移动到自己的子分类".to_string());
        }
        if !seen.insert(id) {
            return Err("分类层级存在循环，请先修复分类结构".to_string());
        }
        current = parents.get(&id).copied().flatten();
    }
    Ok(())
}

fn reorder_material_category_siblings(
    conn: &mut PooledConn,
    parent_id: Option<u64>,
    moving_id: u64,
    before_category_id: Option<u64>,
) -> AppResult<()> {
    let mut ids = conn
        .exec_map(
            "SELECT id FROM material_categories WHERE parent_id <=> :parent_id AND id <> :moving_id ORDER BY sort_order, id",
            params! { "parent_id" => parent_id, "moving_id" => moving_id },
            |id: u64| id,
        )
        .map_err(|err| format!("无法读取同级分类顺序：{err}"))?;
    let insert_index = before_category_id
        .and_then(|id| ids.iter().position(|candidate| *candidate == id))
        .unwrap_or(ids.len());
    ids.insert(insert_index, moving_id);
    write_material_category_order(conn, &ids)
}

fn write_material_category_order(conn: &mut PooledConn, ids: &[u64]) -> AppResult<()> {
    for (sort_order, id) in ids.iter().copied().enumerate() {
        conn.exec_drop(
            "UPDATE material_categories SET sort_order = :sort_order WHERE id = :id",
            params! { "sort_order" => sort_order as u64, "id" => id },
        )
        .map_err(|err| format!("无法更新分类顺序：{err}"))?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn create_material_category(
    app: AppHandle,
    name: String,
    parent_id: Option<u64>,
) -> AppResult<MutationResult> {
    let name = non_empty_name(&name, "大类名称")?;
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    assert_material_category_parent(&mut conn, None, parent_id)?;
    if material_category_name_exists(&mut conn, &name, parent_id, None)? {
        return Err("大类名称已存在".to_string());
    }
    let sort_order = conn
        .exec_first::<u64, _, _>(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM material_categories WHERE parent_id <=> :parent_id",
            params! { "parent_id" => parent_id },
        )
        .map_err(|err| format!("无法计算大类顺序：{err}"))?
        .unwrap_or_default();
    conn.exec_drop(
        "INSERT INTO material_categories (name, parent_id, sort_order) VALUES (:name, :parent_id, :sort_order)",
        params! { "name" => &name, "parent_id" => parent_id, "sort_order" => sort_order },
    )
    .map_err(|err| format!("无法创建大类：{err}"))?;
    Ok(MutationResult {
        message: format!("已创建大类：{name}"),
        data: app_data(&app, None),
    })
}

#[tauri::command]
pub(crate) fn rename_material_category(
    app: AppHandle,
    id: u64,
    name: String,
) -> AppResult<MutationResult> {
    let name = non_empty_name(&name, "大类名称")?;
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let category = conn
        .exec_first::<(String, Option<u64>), _, _>(
            "SELECT name, parent_id FROM material_categories WHERE id = :id",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取大类：{err}"))?;
    let Some((_, parent_id)) = category else {
        return Err("大类不存在".to_string());
    };
    if material_category_name_exists(&mut conn, &name, parent_id, Some(id))? {
        return Err("大类名称已存在".to_string());
    }
    conn.exec_drop(
        "UPDATE material_categories SET name = :name WHERE id = :id",
        params! { "name" => &name, "id" => id },
    )
    .map_err(|err| format!("无法重命名大类：{err}"))?;
    Ok(MutationResult {
        message: "大类已重命名".to_string(),
        data: app_data(&app, None),
    })
}

#[tauri::command]
pub(crate) fn move_material_category(
    app: AppHandle,
    id: u64,
    parent_id: Option<u64>,
    before_category_id: Option<u64>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let category = conn
        .exec_first::<(String, Option<u64>), _, _>(
            "SELECT name, parent_id FROM material_categories WHERE id = :id",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取大类：{err}"))?;
    let Some((name, previous_parent_id)) = category else {
        return Err("大类不存在".to_string());
    };
    assert_material_category_parent(&mut conn, Some(id), parent_id)?;
    if material_category_name_exists(&mut conn, &name, parent_id, Some(id))? {
        return Err("目标父分类下已有同名分类".to_string());
    }
    if let Some(before_id) = before_category_id {
        let valid = conn
            .exec_first::<u64, _, _>(
                "SELECT COUNT(*) FROM material_categories WHERE id = :id AND parent_id <=> :parent_id AND id <> :moving_id",
                params! { "id" => before_id, "parent_id" => parent_id, "moving_id" => id },
            )
            .map_err(|err| format!("无法检查分类排序位置：{err}"))?
            .unwrap_or_default()
            > 0;
        if !valid {
            return Err("目标排序位置不存在".to_string());
        }
    }
    begin_transaction(&mut conn, "无法开始移动分类事务")?;
    let result: AppResult<()> = (|| {
        conn.exec_drop(
            "UPDATE material_categories SET parent_id = :parent_id WHERE id = :id",
            params! { "parent_id" => parent_id, "id" => id },
        )
        .map_err(|err| format!("无法移动分类：{err}"))?;
        reorder_material_category_siblings(&mut conn, parent_id, id, before_category_id)?;
        if previous_parent_id != parent_id {
            let sibling_ids = conn
                .exec_map(
                    "SELECT id FROM material_categories WHERE parent_id <=> :parent_id ORDER BY sort_order, id",
                    params! { "parent_id" => previous_parent_id },
                    |id: u64| id,
                )
                .map_err(|err| format!("无法读取原分类顺序：{err}"))?;
            write_material_category_order(&mut conn, &sibling_ids)?;
        }
        Ok(())
    })();
    match result {
        Ok(()) => {
            commit_transaction(&mut conn, "无法提交移动分类事务")?;
            Ok(MutationResult {
                message: "分类位置已更新".to_string(),
                data: app_data(&app, None),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
pub(crate) fn delete_material_category(
    app: AppHandle,
    id: u64,
    strategy: Option<String>,
    target_category_id: Option<u64>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let category = conn
        .exec_first::<(String, Option<u64>), _, _>(
            "SELECT name, parent_id FROM material_categories WHERE id = :id",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取大类：{err}"))?;
    let Some((_, parent_id)) = category else {
        return Err("大类不存在".to_string());
    };
    let strategy = if strategy.as_deref() == Some("subtree") { "subtree" } else { "promote" };
    let target_category_id = target_category_id.or(parent_id);
    if let Some(target_id) = target_category_id {
        if !material_category_exists(&mut conn, target_id)? {
            return Err("素材库转移目标不存在".to_string());
        }
    }
    let rows = material_category_rows(&mut conn)?;
    let mut subtree = vec![(id, 0_u64)];
    let mut seen = HashSet::new();
    let mut index = 0;
    while index < subtree.len() {
        let (current, depth) = subtree[index];
        if !seen.insert(current) {
            return Err("分类层级存在循环，请先修复分类结构".to_string());
        }
        subtree.extend(
            rows.iter()
                .filter_map(|(category_id, category_parent_id, _)| {
                    (*category_parent_id == Some(current)).then_some((*category_id, depth + 1))
                }),
        );
        index += 1;
    }
    if target_category_id.is_some_and(|target_id| seen.contains(&target_id)) {
        return Err("不能把素材库转移到待删除的分类中".to_string());
    }
    if strategy == "promote" {
        let conflict = conn
            .exec_first::<String, _, _>(
                r#"
                SELECT child.name
                FROM material_categories child
                INNER JOIN material_categories sibling
                    ON sibling.name = child.name
                    AND sibling.parent_id <=> :parent_id
                    AND sibling.id <> :id
                WHERE child.parent_id = :id
                LIMIT 1
                "#,
                params! { "parent_id" => parent_id, "id" => id },
            )
            .map_err(|err| format!("无法检查子分类重名：{err}"))?;
        if let Some(name) = conflict {
            return Err(format!("子分类“{name}”与父级现有分类重名，请先重命名或移动后再删除"));
        }
    }
    let parent_sibling_ids = conn
        .exec_map(
            "SELECT id FROM material_categories WHERE parent_id <=> :parent_id ORDER BY sort_order, id",
            params! { "parent_id" => parent_id },
            |category_id: u64| category_id,
        )
        .map_err(|err| format!("无法读取父级分类顺序：{err}"))?;
    let promoted_child_ids = if strategy == "promote" {
        conn.exec_map(
            "SELECT id FROM material_categories WHERE parent_id = :id ORDER BY sort_order, id",
            params! { "id" => id },
            |category_id: u64| category_id,
        )
        .map_err(|err| format!("无法读取待提升子分类顺序：{err}"))?
    } else {
        Vec::new()
    };
    let mut final_sibling_order = Vec::new();
    for sibling_id in parent_sibling_ids {
        if sibling_id == id {
            final_sibling_order.extend(promoted_child_ids.iter().copied());
        } else {
            final_sibling_order.push(sibling_id);
        }
    }
    let affected_ids = if strategy == "subtree" {
        subtree.iter().map(|(category_id, _)| *category_id).collect::<Vec<_>>()
    } else {
        vec![id]
    };
    begin_transaction(&mut conn, "无法开始删除大类事务")?;
    let result: AppResult<()> = (|| {
        conn.exec_drop(
            format!(
                "UPDATE material_groups SET category_id = :target_category_id WHERE category_id IN ({}) AND deleted_at IS NULL",
                id_list(&affected_ids),
            ),
            params! { "target_category_id" => target_category_id },
        )
        .map_err(|err| format!("无法转移分类下的素材库：{err}"))?;
        if strategy == "subtree" {
            subtree.sort_by_key(|(_, depth)| std::cmp::Reverse(*depth));
            for (category_id, _) in &subtree {
                conn.exec_drop(
                    "DELETE FROM material_categories WHERE id = :id",
                    params! { "id" => category_id },
                )
                .map_err(|err| format!("无法删除分类树：{err}"))?;
            }
        } else {
            conn.exec_drop(
                "UPDATE material_categories SET parent_id = :parent_id WHERE parent_id = :id",
                params! { "parent_id" => parent_id, "id" => id },
            )
            .map_err(|err| format!("无法提升子分类：{err}"))?;
            conn.exec_drop(
                "DELETE FROM material_categories WHERE id = :id",
                params! { "id" => id },
            )
            .map_err(|err| format!("无法删除大类：{err}"))?;
        }
        write_material_category_order(&mut conn, &final_sibling_order)?;
        Ok(())
    })();
    match result {
        Ok(()) => {
            commit_transaction(&mut conn, "无法提交删除大类事务")?;
            Ok(MutationResult {
                message: if strategy == "subtree" {
                    "分类树已删除，素材库已安全转移".to_string()
                } else {
                    "分类已删除，子分类和素材库已安全转移".to_string()
                },
                data: app_data(&app, None),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
pub(crate) fn assign_groups_to_category(
    app: AppHandle,
    group_ids: Vec<u64>,
    category_id: Option<u64>,
) -> AppResult<MutationResult> {
    let group_ids = unique_ids(group_ids);
    if group_ids.is_empty() {
        return Err("请先选择素材库".to_string());
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if let Some(id) = category_id {
        if !material_category_exists(&mut conn, id)? {
            return Err("目标大类不存在".to_string());
        }
    }
    let group_id_list = id_list(&group_ids);
    let existing_count = conn
        .query_first::<u64, _>(format!(
            "SELECT COUNT(*) FROM material_groups WHERE id IN ({group_id_list}) AND deleted_at IS NULL AND archived = 0"
        ))
        .map_err(|err| format!("无法读取素材库：{err}"))?
        .unwrap_or_default();
    if existing_count != group_ids.len() as u64 {
        return Err("部分素材库不存在或已归档".to_string());
    }
    conn.exec_drop(
        format!("UPDATE material_groups SET category_id = :category_id WHERE id IN ({group_id_list}) AND deleted_at IS NULL AND archived = 0"),
        params! { "category_id" => category_id },
    )
    .map_err(|err| format!("无法整理素材库：{err}"))?;
    Ok(MutationResult {
        message: if category_id.is_some() {
            format!("已整理 {} 个素材库", group_ids.len())
        } else {
            format!("已将 {} 个素材库移到未分类", group_ids.len())
        },
        data: app_data(&app, None),
    })
}

// 中文注释：复制素材库时复用附件文件路径，只复制素材记录和附件引用，避免大图库执行重复文件写入。
fn material_group_copy_name(conn: &mut PooledConn, base_name: &str) -> AppResult<String> {
    let trimmed = non_empty_name(base_name, "素材库名称")?;
    let copy_base = format!("{trimmed} 副本");
    let exists = |conn: &mut PooledConn, name: &str| -> AppResult<bool> {
        Ok(conn
            .exec_first::<u64, _, _>(
                "SELECT COUNT(*) FROM material_groups WHERE name = :name AND deleted_at IS NULL",
                params! { "name" => name },
            )
            .map_err(|err| format!("无法检查素材库名称：{err}"))?
            .unwrap_or_default()
            > 0)
    };
    if !exists(conn, &copy_base)? {
        return Ok(copy_base);
    }
    for index in 2..1000 {
        let candidate = format!("{copy_base} {index}");
        if !exists(conn, &candidate)? {
            return Ok(candidate);
        }
    }
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    Ok(format!("{copy_base} {millis}"))
}

#[tauri::command]
pub(crate) fn copy_group(app: AppHandle, id: u64, name: Option<String>) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let (source_name, category_id, sort_order, display_config_json) = conn
        .exec_first::<(String, Option<u64>, u64, Option<String>), _, _>(
            "SELECT name, category_id, sort_order, display_config_json FROM material_groups WHERE id = :id AND deleted_at IS NULL AND archived = 0",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取素材库：{err}"))?
        .ok_or_else(|| "素材库不存在".to_string())?;
    let target_name = match name {
        Some(value) if !value.trim().is_empty() => non_empty_name(&value, "素材库名称")?,
        _ => material_group_copy_name(&mut conn, &source_name)?,
    };
    begin_transaction(&mut conn, "无法开始复制素材库事务")?;
    let result: AppResult<u64> = (|| {
        conn.exec_drop(
            "INSERT INTO material_groups (name, category_id, sort_order, display_config_json) VALUES (:name, :category_id, :sort_order, :display_config_json)",
            params! {
                "name" => &target_name,
                "category_id" => category_id,
                "sort_order" => sort_order,
                "display_config_json" => display_config_json,
            },
        )
        .map_err(|err| duplicate_group_name_error(&err, "无法复制素材库"))?;
        let new_group_id = conn.last_insert_id();
        let items: Vec<Row> = conn
            .exec(
                r#"
                SELECT id, item_type, title, value, tags_json, enabled, weight, content_hash,
                    note, favorite, pinned, source_meta_json, import_session_id
                FROM material_items
                WHERE group_id = :group_id AND deleted_at IS NULL
                ORDER BY id ASC
                "#,
                params! { "group_id" => id },
            )
            .map_err(|err| format!("无法读取待复制素材：{err}"))?;
        for mut item in items {
            let source_item_id = item.take::<u64, _>("id").unwrap_or_default();
            let tags_json = item.take::<Option<String>, _>("tags_json").flatten();
            conn.exec_drop(
                r#"
                INSERT INTO material_items
                    (group_id, item_type, title, value, tags_json, enabled, weight, content_hash,
                        note, favorite, pinned, source_meta_json, import_session_id)
                VALUES
                    (:group_id, :item_type, :title, :value, :tags_json, :enabled, :weight, :content_hash,
                        :note, :favorite, :pinned, :source_meta_json, :import_session_id)
                "#,
                params! {
                    "group_id" => new_group_id,
                    "item_type" => item.take::<String, _>("item_type").unwrap_or_else(|| "text".to_string()),
                    "title" => item.take::<Option<String>, _>("title").flatten(),
                    "value" => item.take::<String, _>("value").unwrap_or_default(),
                    "tags_json" => tags_json.as_deref(),
                    "enabled" => item.take::<u8, _>("enabled").unwrap_or(1),
                    "weight" => item.take::<f64, _>("weight").unwrap_or(1.0),
                    "content_hash" => item.take::<Option<String>, _>("content_hash").flatten(),
                    "note" => item.take::<Option<String>, _>("note").flatten(),
                    "favorite" => item.take::<u8, _>("favorite").unwrap_or_default(),
                    "pinned" => item.take::<u8, _>("pinned").unwrap_or_default(),
                    "source_meta_json" => item.take::<Option<String>, _>("source_meta_json").flatten(),
                    "import_session_id" => item.take::<Option<u64>, _>("import_session_id").flatten(),
                },
            )
            .map_err(|err| format!("无法复制素材：{err}"))?;
            let new_item_id = conn.last_insert_id();
            sync_item_tags(&mut conn, "material", new_item_id, &parse_json_string_array(tags_json))?;
            let assets: Vec<Row> = conn
                .exec(
                    r#"
                    SELECT asset_type, file_name, file_path, mime_type, file_size, content_hash,
                        thumbnail_path, thumbnail_mime_type, thumbnail_size, source_meta_json, sort_order
                    FROM material_assets
                    WHERE item_id = :item_id
                    ORDER BY sort_order ASC, id ASC
                    "#,
                    params! { "item_id" => source_item_id },
                )
                .map_err(|err| format!("无法读取素材附件：{err}"))?;
            for mut asset in assets {
                conn.exec_drop(
                    r#"
                    INSERT INTO material_assets
                        (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
                            thumbnail_path, thumbnail_mime_type, thumbnail_size, source_meta_json, sort_order)
                    VALUES
                        (:item_id, :asset_type, :file_name, :file_path, :mime_type, :file_size, :content_hash,
                            :thumbnail_path, :thumbnail_mime_type, :thumbnail_size, :source_meta_json, :sort_order)
                    "#,
                    params! {
                        "item_id" => new_item_id,
                        "asset_type" => asset.take::<String, _>("asset_type").unwrap_or_else(|| "image".to_string()),
                        "file_name" => asset.take::<String, _>("file_name").unwrap_or_default(),
                        "file_path" => asset.take::<String, _>("file_path").unwrap_or_default(),
                        "mime_type" => asset.take::<String, _>("mime_type").unwrap_or_default(),
                        "file_size" => asset.take::<u64, _>("file_size").unwrap_or_default(),
                        "content_hash" => asset.take::<Option<String>, _>("content_hash").flatten(),
                        "thumbnail_path" => asset.take::<Option<String>, _>("thumbnail_path").flatten(),
                        "thumbnail_mime_type" => asset.take::<Option<String>, _>("thumbnail_mime_type").flatten(),
                        "thumbnail_size" => asset.take::<Option<u64>, _>("thumbnail_size").flatten(),
                        "source_meta_json" => asset.take::<Option<String>, _>("source_meta_json").flatten(),
                        "sort_order" => asset.take::<u64, _>("sort_order").unwrap_or_default(),
                    },
                )
                .map_err(|err| format!("无法复制素材附件：{err}"))?;
            }
        }
        write_operation_journal(
            &mut conn,
            "copy_group",
            "material_group",
            &format!("复制素材库：{source_name} -> {target_name}"),
            Some(serde_json::json!({ "sourceGroupId": id, "targetGroupId": new_group_id })),
            None,
            None,
        )?;
        Ok(new_group_id)
    })();
    match result {
        Ok(new_group_id) => {
            commit_transaction(&mut conn, "无法提交复制素材库事务")?;
            Ok(MutationResult {
                message: format!("已复制素材库：{target_name}"),
                data: app_data(&app, Some(new_group_id)),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
pub(crate) fn rename_group(app: AppHandle, id: u64, name: String) -> AppResult<MutationResult> {
    let name = non_empty_name(&name, "素材库名称")?;
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, id)? {
        return Err("素材库不存在".to_string());
    }
    conn.exec_drop(
        "UPDATE material_groups SET name = :name WHERE id = :id",
        params! { "name" => &name, "id" => id },
    )
    .map_err(|err| duplicate_group_name_error(&err, "无法重命名素材库"))?;
    Ok(MutationResult {
        message: "素材库已重命名".to_string(),
        data: app_data(&app, Some(id)),
    })
}

#[tauri::command]
pub(crate) fn save_group_display_config(
    app: AppHandle,
    id: u64,
    display_config: MaterialGroupDisplayConfig,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, id)? {
        return Err("素材库不存在".to_string());
    }
    let display_config = normalize_group_display_config(display_config);
    let display_config_json = serde_json::to_string(&display_config)
        .map_err(|err| format!("无法保存素材库展示配置：{err}"))?;
    conn.exec_drop(
        "UPDATE material_groups SET display_config_json = :display_config_json WHERE id = :id",
        params! { "display_config_json" => display_config_json, "id" => id },
    )
    .map_err(|err| format!("无法保存素材库展示配置：{err}"))?;
    Ok(MutationResult {
        message: "素材库展示配置已保存".to_string(),
        data: app_data(&app, Some(id)),
    })
}

#[tauri::command]
pub(crate) fn archive_group(app: AppHandle, id: u64, archived: bool) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_name = conn
        .exec_first::<String, _, _>(
            "SELECT name FROM material_groups WHERE id = :id AND deleted_at IS NULL",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取素材库：{err}"))?
        .ok_or_else(|| "素材库不存在".to_string())?;
    if archived {
        let active_count = conn
            .query_first::<u64, _>(
                "SELECT COUNT(*) FROM material_groups WHERE deleted_at IS NULL AND archived = 0",
            )
            .map_err(|err| format!("无法读取素材库数量：{err}"))?
            .unwrap_or_default();
        if active_count <= 1 {
            return Err("至少需要保留一个未归档素材库".to_string());
        }
    }
    begin_transaction(&mut conn, "无法开始归档素材库事务")?;
    let result: AppResult<Option<u64>> = (|| {
        conn.exec_drop(
            r#"
            UPDATE material_groups
            SET archived = :archived,
                archived_at = CASE WHEN :archived = 1 THEN CURRENT_TIMESTAMP ELSE NULL END
            WHERE id = :id AND deleted_at IS NULL
            "#,
            params! { "archived" => if archived { 1 } else { 0 }, "id" => id },
        )
        .map_err(|err| format!("无法更新素材库归档状态：{err}"))?;
        let mut settings = load_settings(&mut conn).unwrap_or_default();
        let fallback_group_id = if archived {
            conn.exec_first::<u64, _, _>(
                "SELECT id FROM material_groups WHERE id <> :id AND deleted_at IS NULL AND archived = 0 ORDER BY id LIMIT 1",
                params! { "id" => id },
            )
            .map_err(|err| format!("无法读取备用素材库：{err}"))?
        } else {
            Some(id)
        };
        if archived && settings.default_group_id == Some(id) {
            settings.default_group_id = fallback_group_id;
            save_settings_to_db(&mut conn, &settings)?;
        }
        let summary = if archived {
            format!("归档素材库：{group_name}")
        } else {
            format!("取消归档素材库：{group_name}")
        };
        write_operation_journal(
            &mut conn,
            if archived { "archive_group" } else { "unarchive_group" },
            "material_group",
            &summary,
            Some(serde_json::json!({ "groupId": id, "archived": archived })),
            None,
            None,
        )?;
        Ok(fallback_group_id)
    })();
    match result {
        Ok(fallback_group_id) => {
            commit_transaction(&mut conn, "无法提交归档素材库事务")?;
            Ok(MutationResult {
                message: if archived {
                    "素材库已归档".to_string()
                } else {
                    "素材库已取消归档".to_string()
                },
                data: app_data(&app, fallback_group_id),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
pub(crate) fn merge_groups(
    app: AppHandle,
    source_group_ids: Vec<u64>,
    target_group_id: u64,
    archive_sources: bool,
) -> AppResult<MutationResult> {
    let source_group_ids = unique_ids(source_group_ids)
        .into_iter()
        .filter(|id| *id != target_group_id)
        .collect::<Vec<_>>();
    if source_group_ids.is_empty() {
        return Err("请选择要合并的来源素材库".to_string());
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, target_group_id)? {
        return Err("目标素材库不存在".to_string());
    }
    let source_id_list = id_list(&source_group_ids);
    let existing_source_count = conn
        .query_first::<u64, _>(format!(
            "SELECT COUNT(*) FROM material_groups WHERE id IN ({source_id_list}) AND deleted_at IS NULL AND archived = 0"
        ))
        .map_err(|err| format!("无法读取来源素材库：{err}"))?
        .unwrap_or_default();
    if existing_source_count != source_group_ids.len() as u64 {
        return Err("部分来源素材库不存在或已归档".to_string());
    }
    begin_transaction(&mut conn, "无法开始合并素材库事务")?;
    let result: AppResult<u64> = (|| {
        conn.exec_drop(
            format!(
                "UPDATE material_items SET group_id = :target_group_id WHERE group_id IN ({source_id_list}) AND deleted_at IS NULL"
            ),
            params! { "target_group_id" => target_group_id },
        )
        .map_err(|err| format!("无法合并素材：{err}"))?;
        let moved_count = conn.affected_rows();
        if archive_sources {
            conn.query_drop(format!(
                "UPDATE material_groups SET archived = 1, archived_at = CURRENT_TIMESTAMP WHERE id IN ({source_id_list}) AND deleted_at IS NULL"
            ))
            .map_err(|err| format!("无法归档来源素材库：{err}"))?;
            let mut settings = load_settings(&mut conn).unwrap_or_default();
            if settings
                .default_group_id
                .is_some_and(|default_id| source_group_ids.contains(&default_id))
            {
                settings.default_group_id = Some(target_group_id);
                save_settings_to_db(&mut conn, &settings)?;
            }
        }
        write_operation_journal(
            &mut conn,
            "merge_groups",
            "material_group",
            &format!("合并素材库 {} 个到 #{target_group_id}", source_group_ids.len()),
            Some(serde_json::json!({
                "sourceGroupIds": source_group_ids,
                "targetGroupId": target_group_id,
                "archiveSources": archive_sources,
                "movedCount": moved_count,
            })),
            None,
            None,
        )?;
        Ok(moved_count)
    })();
    match result {
        Ok(moved_count) => {
            commit_transaction(&mut conn, "无法提交合并素材库事务")?;
            Ok(MutationResult {
                message: format!("已合并 {moved_count} 条素材"),
                data: app_data(&app, Some(target_group_id)),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
pub(crate) fn record_display_observation(app: AppHandle, payload: DisplayObservationPayload) -> AppResult<bool> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let risk_flags_json = serde_json::to_string(&payload.risk_flags)
        .map_err(|err| format!("无法保存展示风险数据：{err}"))?;
    let rules_json = serde_json::to_string(&payload.rules)
        .map_err(|err| format!("无法保存展示规则数据：{err}"))?;
    let diagnostics_json = serde_json::to_string(&payload.diagnostics)
        .map_err(|err| format!("无法保存展示诊断数据：{err}"))?;
    conn.exec_drop(
        r#"
        INSERT INTO display_observations
            (event_type, item_key, kind, preferred_mode, layout_hint, quality_score, risk_flags_json, rules_json, diagnostics_json)
        VALUES
            (:event_type, :item_key, :kind, :preferred_mode, :layout_hint, :quality_score, :risk_flags_json, :rules_json, :diagnostics_json)
        "#,
        params! {
            "event_type" => trim_to_limit(&payload.event_type, 40),
            "item_key" => payload.item_key.as_deref().map(|value| trim_to_limit(value, 160)),
            "kind" => payload.kind.as_deref().map(|value| trim_to_limit(value, 40)),
            "preferred_mode" => payload.preferred_mode.as_deref().map(|value| trim_to_limit(value, 40)),
            "layout_hint" => payload.layout_hint.as_deref().map(|value| trim_to_limit(value, 40)),
            "quality_score" => payload.quality_score,
            "risk_flags_json" => risk_flags_json,
            "rules_json" => rules_json,
            "diagnostics_json" => diagnostics_json,
        },
    )
    .map_err(|err| format!("无法保存展示观测数据：{err}"))?;
    Ok(true)
}

#[tauri::command]
pub(crate) fn delete_group(app: AppHandle, id: u64) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_count = conn
        .query_first::<u64, _>("SELECT COUNT(*) FROM material_groups WHERE deleted_at IS NULL AND archived = 0")
        .map_err(|err| format!("无法读取素材库数量：{err}"))?
        .unwrap_or(0);
    if group_count <= 1 {
        return Err("至少需要保留一个素材库".to_string());
    }
    let fallback_group_id = conn
        .exec_first::<u64, _, _>(
            "SELECT id FROM material_groups WHERE id <> :id AND deleted_at IS NULL AND archived = 0 ORDER BY id LIMIT 1",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取备用素材库：{err}"))?;
    let group_name = conn.exec_first::<String, _, _>(
        "SELECT name FROM material_groups WHERE id = :id AND deleted_at IS NULL AND archived = 0",
        params! { "id" => id },
    )
    .map_err(|err| format!("无法读取素材库：{err}"))?
    .ok_or_else(|| "素材库不存在".to_string())?;

    begin_transaction(&mut conn, "无法开始删除素材库事务")?;
    let result: AppResult<()> = (|| {
        let deleted_count = soft_delete_rows(&mut conn, "material_groups", &[id])?;
        if deleted_count == 0 {
            return Err("素材库不存在".to_string());
        }
        let mut settings = load_settings(&mut conn).unwrap_or_default();
        if settings.default_group_id == Some(id) {
            settings.default_group_id = fallback_group_id;
            save_settings_to_db(&mut conn, &settings)?;
        }
        write_operation_journal(
            &mut conn,
            "delete_group",
            "material_group",
            &format!("删除素材库：{group_name}"),
            None,
            Some(serde_json::json!({ "groupIds": [id] })),
            Some(deleted_after_json()),
        )
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交删除素材库事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    Ok(MutationResult {
        message: "素材库已移入回收站".to_string(),
        data: app_data(&app, fallback_group_id),
    })
}

#[tauri::command]
pub(crate) fn add_items(
    app: AppHandle,
    group_id: u64,
    raw_text: String,
    auto_deduplicate: bool,
) -> AppResult<MutationResult> {
    let lines = parse_lines(&raw_text);
    if lines.is_empty() {
        return Err("没有可保存的素材".to_string());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, group_id)? {
        return Err("素材库不存在".to_string());
    }
    let mut values = Vec::new();
    let mut seen_in_input = HashSet::new();

    if auto_deduplicate {
        let existing: Vec<String> = conn
            .exec_map(
                "SELECT value FROM material_items WHERE group_id = :group_id AND item_type = 'text' AND deleted_at IS NULL",
                params! { "group_id" => group_id },
                |value| value,
            )
            .map_err(|err| format!("无法读取已有素材：{err}"))?;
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
            message: "没有新增素材，重复内容已跳过".to_string(),
            data: app_data(&app, Some(group_id)),
        });
    }

    begin_transaction(&mut conn, "无法开始保存素材事务")?;
    let result: AppResult<Vec<u64>> = (|| {
        let mut inserted_ids = Vec::new();
        for value in &values {
            conn.exec_drop(
                "INSERT INTO material_items (group_id, item_type, title, value, tags_json, content_hash) VALUES (:group_id, 'text', NULL, :value, :tags_json, SHA2(CONCAT('text:', :value), 256))",
                params! {
                    "group_id" => group_id,
                    "value" => value,
                    "tags_json" => tags_json(&[value.as_str()]),
                },
            )
            .map_err(|err| format!("无法保存素材：{err}"))?;
            let item_id = conn.last_insert_id();
            sync_item_tags(&mut conn, "material", item_id, &extract_tags(&[value.as_str()]))?;
            inserted_ids.push(item_id);
        }
        write_operation_journal(
            &mut conn,
            "add_items",
            "material_item",
            &format!("新增 {} 条素材", inserted_ids.len()),
            Some(serde_json::json!({ "groupId": group_id })),
            None,
            Some(serde_json::json!({ "itemIds": inserted_ids.clone() })),
        )?;
        Ok(inserted_ids)
    })();
    match result {
        Ok(_) => commit_transaction(&mut conn, "无法提交保存素材事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }

    Ok(MutationResult {
        message: format!("已新增 {} 条素材", values.len()),
        data: app_data(&app, Some(group_id)),
    })
}

#[tauri::command]
pub(crate) fn add_complex_items(
    app: AppHandle,
    group_id: u64,
    entries: Vec<ComplexMaterialEntry>,
    auto_deduplicate: bool,
    request_id: Option<String>,
) -> AppResult<MutationResult> {
    if entries.is_empty() {
        return Err("没有可保存的复杂素材".to_string());
    }
    if entries.len() > MAX_COMPLEX_MATERIAL_ITEMS {
        return Err(format!(
            "一次最多保存 {MAX_COMPLEX_MATERIAL_ITEMS} 条复杂素材"
        ));
    }
    let upload_image_count = entries.iter().map(|entry| entry.images.len()).sum::<usize>();
    if upload_image_count > MAX_IMAGE_UPLOADS_PER_REQUEST {
        return Err(format!("单次最多上传 {MAX_IMAGE_UPLOADS_PER_REQUEST} 张图片，请分批保存"));
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, group_id)? {
        return Err("素材库不存在".to_string());
    }
    let existing: Vec<String> = conn
        .exec_map(
            "SELECT content_hash FROM material_items WHERE group_id = :group_id AND content_hash IS NOT NULL AND deleted_at IS NULL",
            params! { "group_id" => group_id },
            |value| value,
        )
        .map_err(|err| format!("无法读取已有素材哈希：{err}"))?;
    let mut seen: HashSet<String> = existing.into_iter().collect();
    let upload_dir = material_upload_dir(&app)?;
    let mut normalized = Vec::new();
    let mut request_entries = Vec::new();
    let mut duplicate_count = 0usize;

    for (request_index, entry) in entries.into_iter().enumerate() {
        let text = entry.text.trim().to_string();
        if text.is_empty() && entry.images.is_empty() {
            continue;
        }
        if entry.images.len() > MAX_IMAGES_PER_MATERIAL {
            return Err(format!("单条素材最多保存 {MAX_IMAGES_PER_MATERIAL} 张图片"));
        }

        let mut images = Vec::new();
        for image in &entry.images {
            let (bytes, mime_type, hash) = decode_image_upload(image)?;
            images.push((image.clone(), bytes, mime_type, hash));
        }
        let image_hashes = images
            .iter()
            .map(|(_, _, _, hash)| hash.clone())
            .collect::<Vec<_>>();
        let hash_source = serde_json::json!({
            "text": text,
            "imageHashes": image_hashes,
        })
        .to_string();
        let content_hash = sha256_hex(hash_source.as_bytes());

        let raw_title = entry.title.clone();
        let title = material_title(raw_title.clone(), &text, &entry.images);
        let value = if text.is_empty() {
            entry
                .images
                .iter()
                .map(|image| image.file_name.trim())
                .collect::<Vec<_>>()
                .join("\n")
        } else {
            text.clone()
        };
        let tags_json = merged_tags_json(&entry.tags, &[raw_title.as_deref().unwrap_or(""), &text]);
        request_entries.push(serde_json::json!({
            "requestIndex": request_index,
            "itemType": material_item_type(&text, entry.images.len()),
            "title": title.clone(),
            "value": value.clone(),
            "tagsJson": tags_json.clone(),
            "contentHash": content_hash.clone(),
            "imageHashes": image_hashes,
            "sourceMeta": entry.source_meta.clone(),
        }));
        if auto_deduplicate && !seen.insert(content_hash.clone()) {
            duplicate_count += 1;
            continue;
        }
        normalized.push((
            request_index as u64,
            material_item_type(&text, entry.images.len()).to_string(),
            title,
            value,
            tags_json,
            content_hash,
            entry.source_meta.clone(),
            images,
        ));
    }

    let request_id = normalize_client_request_id(request_id)?;
    let request_hash = request_id.as_ref().map(|_| {
        sha256_hex(
            serde_json::json!({
                "groupId": group_id,
                "autoDeduplicate": auto_deduplicate,
                "entries": request_entries,
            })
            .to_string()
            .as_bytes(),
        )
    });
    if let (Some(request_id), Some(request_hash)) = (&request_id, &request_hash) {
        let request_rows: Vec<(u64, Option<String>)> = conn
            .exec(
                "SELECT id, client_request_hash FROM material_items WHERE group_id = :group_id AND client_request_id = :request_id ORDER BY client_request_index ASC, id ASC",
                params! { "group_id" => group_id, "request_id" => request_id },
            )
            .map_err(|err| format!("无法读取保存请求：{err}"))?;
        if !request_rows.is_empty() {
            if request_rows
                .iter()
                .any(|(_, hash)| hash.as_deref() != Some(request_hash.as_str()))
            {
                return Err("保存请求编号已被不同内容使用".to_string());
            }
            return Ok(MutationResult {
                message: format!("已保存 {} 条素材", request_rows.len()),
                data: app_data(&app, Some(group_id)),
            });
        }
    }

    if normalized.is_empty() {
        let message = if duplicate_count > 0 {
            format!("没有新增素材，跳过重复 {duplicate_count} 条")
        } else {
            "没有可保存的素材".to_string()
        };
        return Ok(MutationResult {
            message,
            data: app_data(&app, Some(group_id)),
        });
    }

    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let mut written_paths = Vec::new();
    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("无法开始保存素材：{err}"))?;

    let save_result: AppResult<usize> = (|| {
        for (entry_index, (request_index, item_type, title, value, tags_json, content_hash, source_meta, images)) in
            normalized.iter().enumerate()
        {
            conn.exec_drop(
                "INSERT INTO material_items (group_id, item_type, title, value, tags_json, enabled, weight, content_hash, source_meta_json, client_request_id, client_request_hash, client_request_index) VALUES (:group_id, :item_type, :title, :value, :tags_json, 1, 1, :content_hash, :source_meta_json, :client_request_id, :client_request_hash, :client_request_index)",
                params! {
                    "group_id" => group_id,
                    "item_type" => item_type,
                    "title" => title,
                    "value" => value,
                    "tags_json" => tags_json,
                    "content_hash" => content_hash,
                    "source_meta_json" => json_text(source_meta.clone()),
                    "client_request_id" => request_id.as_deref(),
                    "client_request_hash" => request_hash.as_deref(),
                    "client_request_index" => request_id.as_ref().map(|_| *request_index),
                },
            )
            .map_err(|err| format!("无法保存复杂素材：{err}"))?;
            let item_id = conn.last_insert_id();

            for (image_index, (image, bytes, mime_type, image_hash)) in images.iter().enumerate() {
                let extension = image_extension(mime_type)?;
                let stored_name = format!(
                    "{}-{timestamp}-{entry_index}-{image_index}{extension}",
                    &image_hash[..24]
                );
                let absolute_path = upload_dir.join(&stored_name);
                fs::write(&absolute_path, bytes)
                    .map_err(|err| format!("无法保存图片 {}：{err}", image.file_name))?;
                written_paths.push(absolute_path);
                let relative_path = format!("uploads/materials/{stored_name}");
                conn.exec_drop(
                    "INSERT INTO material_assets (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash, source_meta_json, sort_order) VALUES (:item_id, 'image', :file_name, :file_path, :mime_type, :file_size, :content_hash, :source_meta_json, :sort_order)",
                    params! {
                        "item_id" => item_id,
                        "file_name" => image.file_name.trim(),
                        "file_path" => relative_path,
                        "mime_type" => mime_type,
                        "file_size" => bytes.len() as u64,
                        "content_hash" => image_hash,
                        "source_meta_json" => json_text(asset_source_meta(source_meta, image_index)),
                        "sort_order" => image_index as u64,
                    },
                )
                .map_err(|err| format!("无法保存图片记录：{err}"))?;
            }
        }
        Ok(normalized.len())
    })();

    match save_result {
        Ok(inserted_count) => {
            if let Err(error) = rebuild_tag_index(&mut conn) {
                let _ = conn.query_drop("ROLLBACK");
                for path in written_paths {
                    let _ = fs::remove_file(path);
                }
                return Err(error);
            }
            if let Err(err) = conn.query_drop("COMMIT") {
                let rolled_back = conn.query_drop("ROLLBACK").is_ok();
                if rolled_back {
                    for path in written_paths {
                        let _ = fs::remove_file(path);
                    }
                }
                return Err(format!("无法提交复杂素材：{err}"));
            }
            Ok(MutationResult {
                message: if duplicate_count > 0 {
                    format!("已新增 {inserted_count} 条复杂素材，跳过重复 {duplicate_count} 条")
                } else {
                    format!("已新增 {inserted_count} 条复杂素材")
                },
                data: app_data(&app, Some(group_id)),
            })
        }
        Err(error) => {
            let _ = conn.query_drop("ROLLBACK");
            for path in written_paths {
                let _ = fs::remove_file(path);
            }
            Err(error)
        }
    }
}

#[tauri::command]
#[allow(clippy::type_complexity)]
pub(crate) fn get_material_detail(app: AppHandle, id: u64) -> AppResult<MaterialDetail> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    let item = conn
        .exec_first::<Row, _, _>(
            r#"
            SELECT
                i.id,
                i.group_id,
                i.item_type,
                i.title,
                i.value,
                i.tags_json,
                i.enabled,
                i.weight,
                i.content_hash,
                i.note,
                i.favorite,
                i.pinned,
                i.source_meta_json,
                i.import_session_id,
                (SELECT COUNT(*) FROM material_assets a WHERE a.item_id = i.id) AS asset_count,
                DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM material_items i
            INNER JOIN material_groups g ON g.id = i.group_id
            WHERE i.id = :id AND i.deleted_at IS NULL AND g.deleted_at IS NULL AND g.archived = 0
            LIMIT 1
            "#,
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取素材：{err}"))?
        .map(material_item_from_row)
        .ok_or_else(|| "素材不存在".to_string())?;
    let rows: Vec<(u64, u64, String, String, String, u64, Option<String>, Option<String>, u64)> = conn
        .exec(
            r#"
            SELECT id, item_id, file_name, file_path, mime_type, file_size, thumbnail_path, source_meta_json, sort_order
            FROM material_assets
            WHERE item_id = :item_id
            ORDER BY sort_order ASC, id ASC
            "#,
            params! { "item_id" => id },
        )
        .map_err(|err| format!("无法读取素材图片：{err}"))?;
    let assets = rows
        .into_iter()
        .map(
            |(asset_id, item_id, file_name, file_path, mime_type, file_size, thumbnail_path, source_meta_json, sort_order)| {
                let url = material_asset_url(&app, &file_path);
                let thumbnail_url = thumbnail_path
                    .as_deref()
                    .and_then(|path| material_asset_url(&app, path));
                MaterialAsset {
                    id: asset_id,
                    item_id,
                    file_name,
                    mime_type,
                    file_size,
                    sort_order,
                    source_meta: parse_json_object_value(source_meta_json),
                    data_url: None,
                    url,
                    thumbnail_url,
                }
            },
        )
        .collect();
    Ok(MaterialDetail { item, assets })
}

fn version_json(value: Option<String>) -> serde_json::Value {
    value
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
        .filter(|value| value.is_object())
        .unwrap_or(serde_json::Value::Null)
}

#[tauri::command]
pub(crate) fn load_material_versions(
    app: AppHandle,
    target_type: Option<String>,
    target_id: u64,
    limit: Option<u64>,
) -> AppResult<Vec<serde_json::Value>> {
    if target_id == 0 {
        return Err("版本记录目标不存在".to_string());
    }
    let target_type = target_type.unwrap_or_else(|| "material_item".to_string()).trim().chars().take(40).collect::<String>();
    let limit = limit.unwrap_or(30).clamp(1, 80);
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let rows = conn
        .exec::<Row, _, _>(
            format!(
                r#"
                SELECT id, target_type, target_id, action, operation_key, actor_label, before_json, after_json,
                    DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
                FROM data_versions
                WHERE target_type = :target_type AND target_id = :target_id
                ORDER BY created_at DESC, id DESC
                LIMIT {limit}
                "#
            ),
            params! { "target_type" => &target_type, "target_id" => target_id },
        )
        .map_err(|err| format!("无法读取版本记录：{err}"))?;
    Ok(rows
        .into_iter()
        .map(|row| {
            serde_json::json!({
                "id": row.get::<u64, _>("id").unwrap_or_default(),
                "targetType": row_string(&row, "target_type"),
                "targetId": row.get::<u64, _>("target_id").unwrap_or_default(),
                "action": row_string(&row, "action"),
                "operationKey": row_opt_string(&row, "operation_key"),
                "actorLabel": row_opt_string(&row, "actor_label"),
                "before": version_json(row_opt_string(&row, "before_json")),
                "after": version_json(row_opt_string(&row, "after_json")),
                "createdAt": row_string(&row, "created_at"),
            })
        })
        .collect())
}

fn snapshot_string(snapshot: &serde_json::Value, key: &str) -> String {
    snapshot
        .get(key)
        .and_then(serde_json::Value::as_str)
        .unwrap_or_default()
        .to_string()
}

fn snapshot_optional_string(snapshot: &serde_json::Value, key: &str) -> Option<String> {
    snapshot
        .get(key)
        .and_then(serde_json::Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
}

fn snapshot_tags(snapshot: &serde_json::Value) -> Vec<String> {
    snapshot
        .get("tags")
        .and_then(serde_json::Value::as_array)
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|value| value.as_str().map(ToString::to_string))
        .collect()
}

fn snapshot_asset_ids(snapshot: &serde_json::Value) -> Vec<u64> {
    snapshot
        .get("assets")
        .and_then(serde_json::Value::as_array)
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|asset| asset.get("id").and_then(serde_json::Value::as_u64))
        .filter(|id| *id > 0)
        .collect()
}

fn load_material_version_snapshot(conn: &mut PooledConn, item_id: u64) -> AppResult<Option<serde_json::Value>> {
    let Some(row) = conn
        .exec_first::<Row, _, _>(
            r#"
            SELECT i.id, i.group_id, g.name AS group_name, i.item_type, i.title, i.value, i.tags_json,
                i.enabled, i.weight, i.content_hash, i.note, i.favorite, i.pinned, i.source_meta_json,
                i.import_session_id, i.client_request_id, i.client_request_hash, i.client_request_index,
                DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM material_items i
            LEFT JOIN material_groups g ON g.id = i.group_id
            WHERE i.id = :id
            LIMIT 1
            "#,
            params! { "id" => item_id },
        )
        .map_err(|err| format!("无法读取素材快照：{err}"))?
    else {
        return Ok(None);
    };
    let asset_rows = conn
        .exec::<Row, _, _>(
            r#"
            SELECT id, item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
                source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order,
                DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
            FROM material_assets
            WHERE item_id = :item_id
            ORDER BY sort_order ASC, id ASC
            "#,
            params! { "item_id" => item_id },
        )
        .map_err(|err| format!("无法读取素材图片快照：{err}"))?;
    let assets = asset_rows
        .iter()
        .map(|asset| {
            serde_json::json!({
                "id": asset.get::<u64, _>("id").unwrap_or_default(),
                "itemId": asset.get::<u64, _>("item_id").unwrap_or_default(),
                "assetType": row_string(asset, "asset_type"),
                "fileName": row_string(asset, "file_name"),
                "filePath": row_string(asset, "file_path"),
                "mimeType": row_string(asset, "mime_type"),
                "fileSize": asset.get::<u64, _>("file_size").unwrap_or_default(),
                "contentHash": row_opt_string(asset, "content_hash"),
                "sourceMeta": parse_json_object_value(row_opt_string(asset, "source_meta_json")),
                "thumbnailPath": row_opt_string(asset, "thumbnail_path"),
                "thumbnailMimeType": row_opt_string(asset, "thumbnail_mime_type"),
                "thumbnailSize": asset.get::<u64, _>("thumbnail_size").unwrap_or_default(),
                "sortOrder": asset.get::<u64, _>("sort_order").unwrap_or_default(),
                "createdAt": row_string(asset, "created_at"),
            })
        })
        .collect::<Vec<_>>();
    Ok(Some(serde_json::json!({
        "id": row.get::<u64, _>("id").unwrap_or_default(),
        "groupId": row.get::<u64, _>("group_id").unwrap_or_default(),
        "groupName": row_opt_string(&row, "group_name"),
        "itemType": row_string(&row, "item_type"),
        "title": row_opt_string(&row, "title"),
        "value": row_string(&row, "value"),
        "tags": parse_json_string_array(row_opt_string(&row, "tags_json")),
        "enabled": row.get::<u8, _>("enabled").unwrap_or_default() != 0,
        "weight": row.get::<f64, _>("weight").unwrap_or(1.0),
        "contentHash": row_opt_string(&row, "content_hash"),
        "note": row_opt_string(&row, "note"),
        "favorite": row.get::<u8, _>("favorite").unwrap_or_default() != 0,
        "pinned": row.get::<u8, _>("pinned").unwrap_or_default() != 0,
        "sourceMeta": parse_json_object_value(row_opt_string(&row, "source_meta_json")),
        "importSessionId": row.get::<Option<u64>, _>("import_session_id").flatten(),
        "clientRequestId": row_opt_string(&row, "client_request_id"),
        "clientRequestHash": row_opt_string(&row, "client_request_hash"),
        "clientRequestIndex": row.get::<Option<u64>, _>("client_request_index").flatten(),
        "assetCount": assets.len(),
        "createdAt": row_string(&row, "created_at"),
        "updatedAt": row_string(&row, "updated_at"),
        "assets": assets,
    })))
}

#[tauri::command]
pub(crate) fn restore_material_version(
    app: AppHandle,
    version_id: u64,
    target_id: u64,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    if version_id == 0 || target_id == 0 {
        return Err("版本记录目标不存在".to_string());
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let active_group_id = item_group_id(&mut conn, target_id)?;
    let before_json = conn
        .exec_first::<Option<String>, _, _>(
            "SELECT before_json FROM data_versions WHERE id = :id AND target_type = 'material_item' AND target_id = :target_id LIMIT 1",
            params! { "id" => version_id, "target_id" => target_id },
        )
        .map_err(|err| format!("无法读取版本记录：{err}"))?
        .flatten()
        .ok_or_else(|| "版本记录不存在".to_string())?;
    let snapshot = version_json(Some(before_json));
    if snapshot.is_null() || snapshot.get("id").and_then(serde_json::Value::as_u64) != Some(target_id) {
        return Err("版本快照和当前素材不一致".to_string());
    }
    if snapshot.get("deletedAt").is_some_and(|value| !value.is_null()) {
        return Err("不能直接恢复已删除状态的版本快照".to_string());
    }
    let restore_asset_ids = snapshot_asset_ids(&snapshot);
    let existing_assets = conn
        .exec::<Row, _, _>(
            "SELECT id, file_path, thumbnail_path FROM material_assets WHERE item_id = :item_id ORDER BY sort_order ASC, id ASC",
            params! { "item_id" => target_id },
        )
        .map_err(|err| format!("无法读取素材图片：{err}"))?;
    let existing_asset_ids = existing_assets
        .iter()
        .filter_map(|row| row.get::<u64, _>("id"))
        .collect::<HashSet<_>>();
    let missing_count = restore_asset_ids
        .iter()
        .filter(|asset_id| !existing_asset_ids.contains(asset_id))
        .count();
    if missing_count > 0 {
        return Err(format!("旧版本引用的 {missing_count} 张图片已不在当前素材中，不能安全恢复"));
    }
    let restore_asset_set = restore_asset_ids.iter().copied().collect::<HashSet<_>>();
    let removed_paths = existing_assets
        .iter()
        .filter(|row| {
            row.get::<u64, _>("id")
                .is_some_and(|asset_id| !restore_asset_set.contains(&asset_id))
        })
        .flat_map(|row| [row_string(row, "file_path"), row_opt_string(row, "thumbnail_path").unwrap_or_default()])
        .filter(|path| !path.is_empty())
        .collect::<Vec<_>>();
    let value = snapshot_string(&snapshot, "value");
    if value.trim().is_empty() && restore_asset_ids.is_empty() {
        return Err("旧版本没有可恢复内容".to_string());
    }
    let tags = normalize_backup_tags(&snapshot_tags(&snapshot), &[]);
    let tags_json = serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_string());
    let before = load_material_version_snapshot(&mut conn, target_id)?;
    begin_transaction(&mut conn, "无法开始版本恢复事务")?;
    let result = (|| -> AppResult<()> {
        conn.exec_drop(
            r#"
            UPDATE material_items
            SET item_type = :item_type, title = :title, value = :value, tags_json = :tags_json,
                enabled = :enabled, weight = :weight, content_hash = :content_hash, note = :note,
                favorite = :favorite, pinned = :pinned, source_meta_json = :source_meta_json
            WHERE id = :id AND deleted_at IS NULL
            "#,
            params! {
                "item_type" => snapshot_optional_string(&snapshot, "itemType").unwrap_or_else(|| "text".to_string()),
                "title" => snapshot_optional_string(&snapshot, "title"),
                "value" => &value,
                "tags_json" => &tags_json,
                "enabled" => if snapshot.get("enabled").and_then(serde_json::Value::as_bool).unwrap_or(true) { 1 } else { 0 },
                "weight" => normalized_weight(snapshot.get("weight").and_then(serde_json::Value::as_f64).unwrap_or(1.0)),
                "content_hash" => snapshot_optional_string(&snapshot, "contentHash"),
                "note" => snapshot_optional_string(&snapshot, "note").map(|value| value.chars().take(2000).collect::<String>()),
                "favorite" => if snapshot.get("favorite").and_then(serde_json::Value::as_bool).unwrap_or(false) { 1 } else { 0 },
                "pinned" => if snapshot.get("pinned").and_then(serde_json::Value::as_bool).unwrap_or(false) { 1 } else { 0 },
                "source_meta_json" => json_text(snapshot.get("sourceMeta").cloned().filter(|value| value.is_object())),
                "id" => target_id,
            },
        )
        .map_err(|err| format!("无法恢复素材版本：{err}"))?;
        for (sort_order, asset_id) in restore_asset_ids.iter().enumerate() {
            conn.exec_drop(
                "UPDATE material_assets SET sort_order = :sort_order WHERE id = :id AND item_id = :item_id",
                params! { "sort_order" => sort_order as u64, "id" => asset_id, "item_id" => target_id },
            )
            .map_err(|err| format!("无法恢复图片顺序：{err}"))?;
        }
        if !restore_asset_set.is_empty() && existing_asset_ids.len() > restore_asset_set.len() {
            let removed_ids = existing_asset_ids
                .iter()
                .copied()
                .filter(|asset_id| !restore_asset_set.contains(asset_id))
                .collect::<Vec<_>>();
            if !removed_ids.is_empty() {
                conn.query_drop(format!(
                    "DELETE FROM material_assets WHERE item_id = {target_id} AND id IN ({})",
                    id_list(&removed_ids)
                ))
                .map_err(|err| format!("无法清理当前图片：{err}"))?;
            }
        } else if restore_asset_set.is_empty() && !existing_asset_ids.is_empty() {
            conn.exec_drop(
                "DELETE FROM material_assets WHERE item_id = :item_id",
                params! { "item_id" => target_id },
            )
            .map_err(|err| format!("无法清理当前图片：{err}"))?;
        }
        sync_item_tags(&mut conn, "material", target_id, &tags)?;
        let after = load_material_version_snapshot(&mut conn, target_id)?;
        write_data_version(&mut conn, "material_item", target_id, "restore_material_version", before.clone(), after.clone())?;
        write_operation_journal(
            &mut conn,
            "restore_material_version",
            "material_item",
            "恢复素材版本",
            Some(serde_json::json!({ "versionId": version_id, "targetId": target_id })),
            before,
            after,
        )
    })();
    match result {
        Ok(()) => {
            commit_transaction(&mut conn, "无法提交版本恢复")?;
            if !removed_paths.is_empty() {
                if let Err(error) = remove_unreferenced_material_files(&mut conn, &app, &removed_paths) {
                    eprintln!("清理版本恢复旧图片失败：{error}");
                }
            }
            Ok(MutationResult {
                message: "素材版本已恢复".to_string(),
                data: app_data(&app, group_id.or(Some(active_group_id))),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments, clippy::type_complexity)]
pub(crate) fn update_complex_item(
    app: AppHandle,
    id: u64,
    title: Option<String>,
    text: String,
    enabled: bool,
    weight: f64,
    keep_asset_ids: Vec<u64>,
    new_images: Vec<MaterialImageUpload>,
    auto_deduplicate: bool,
) -> AppResult<MutationResult> {
    let text = text.trim().to_string();
    let weight = normalized_weight(weight);
    let keep_asset_ids = keep_asset_ids
        .into_iter()
        .filter(|asset_id| *asset_id > 0)
        .collect::<Vec<_>>();
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_id = item_group_id(&mut conn, id)?;
    let existing_tag_row = conn
        .exec_first::<Row, _, _>(
            "SELECT title, value, tags_json FROM material_items WHERE id = :id AND deleted_at IS NULL LIMIT 1",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取素材标签：{err}"))?
        .ok_or_else(|| "素材不存在".to_string())?;
    let old_title = row_opt_string(&existing_tag_row, "title").unwrap_or_default();
    let old_value = row_string(&existing_tag_row, "value");
    let existing_tags_json = row_opt_string(&existing_tag_row, "tags_json");
    let existing_assets: Vec<(u64, String, String, String, u64, Option<String>, u64)> = conn
        .exec(
            r#"
            SELECT id, file_name, file_path, mime_type, file_size, content_hash, sort_order
            FROM material_assets
            WHERE item_id = :item_id
            ORDER BY sort_order ASC, id ASC
            "#,
            params! { "item_id" => id },
        )
        .map_err(|err| format!("无法读取素材图片：{err}"))?;
    let existing_by_id = existing_assets
        .iter()
        .map(|asset| (asset.0, asset.clone()))
        .collect::<HashMap<_, _>>();
    if keep_asset_ids
        .iter()
        .any(|asset_id| !existing_by_id.contains_key(asset_id))
    {
        return Err("素材图片已发生变化，请重新打开后再保存".to_string());
    }
    let kept_assets = keep_asset_ids
        .iter()
        .filter_map(|asset_id| existing_by_id.get(asset_id).cloned())
        .collect::<Vec<_>>();

    if new_images.len() > MAX_IMAGE_UPLOADS_PER_REQUEST {
        return Err(format!("单次最多上传 {MAX_IMAGE_UPLOADS_PER_REQUEST} 张图片，请分批保存"));
    }
    let mut decoded_images = Vec::new();
    for image in new_images {
        let (bytes, mime_type, hash) = decode_image_upload(&image)?;
        decoded_images.push((image, bytes, mime_type, hash));
    }
    if kept_assets.len() + decoded_images.len() > MAX_IMAGES_PER_MATERIAL {
        return Err(format!("单条素材最多保存 {MAX_IMAGES_PER_MATERIAL} 张图片"));
    }
    if text.is_empty() && kept_assets.is_empty() && decoded_images.is_empty() {
        return Err("素材必须包含文本或图片".to_string());
    }

    let image_names = kept_assets
        .iter()
        .map(|asset| asset.1.clone())
        .chain(
            decoded_images
                .iter()
                .map(|(image, _, _, _)| image.file_name.clone()),
        )
        .collect::<Vec<_>>();
    let image_hashes = kept_assets
        .iter()
        .filter_map(|asset| asset.5.clone())
        .chain(decoded_images.iter().map(|(_, _, _, hash)| hash.clone()))
        .collect::<Vec<_>>();
    let content_hash = sha256_hex(
        serde_json::json!({ "text": text, "imageHashes": image_hashes })
            .to_string()
            .as_bytes(),
    );
    if auto_deduplicate {
        let duplicate = conn
            .exec_first::<u64, _, _>(
                "SELECT id FROM material_items WHERE group_id = :group_id AND content_hash = :content_hash AND id <> :id AND deleted_at IS NULL LIMIT 1",
                params! {
                    "group_id" => group_id,
                    "content_hash" => &content_hash,
                    "id" => id,
                },
            )
            .map_err(|err| format!("无法检查重复素材：{err}"))?;
        if duplicate.is_some() {
            return Err("当前素材库已存在相同内容".to_string());
        }
    }

    let item_type = material_item_type(&text, image_names.len());
    let title = material_title_from_names(title, &text, &image_names);
    let value = if text.is_empty() {
        image_names.join("\n")
    } else {
        text.clone()
    };
    let next_tags = merged_updated_tags(
        existing_tags_json,
        &[old_title.as_str(), old_value.as_str()],
        &[title.as_deref().unwrap_or(""), value.as_str()],
    );
    let next_tags_json = serde_json::to_string(&next_tags).unwrap_or_else(|_| "[]".to_string());
    let removed_assets = existing_assets
        .iter()
        .filter(|asset| !keep_asset_ids.contains(&asset.0))
        .cloned()
        .collect::<Vec<_>>();
    let upload_dir = material_upload_dir(&app)?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let mut written_paths = Vec::new();

    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("无法开始更新素材：{err}"))?;
    let save_result: AppResult<()> = (|| {
        let mut sort_order = 0u64;
        for asset in &kept_assets {
            conn.exec_drop(
                "UPDATE material_assets SET sort_order = :sort_order WHERE id = :id AND item_id = :item_id",
                params! { "sort_order" => sort_order, "id" => asset.0, "item_id" => id },
            )
            .map_err(|err| format!("无法更新图片顺序：{err}"))?;
            sort_order += 1;
        }

        for (image_index, (image, bytes, mime_type, image_hash)) in
            decoded_images.iter().enumerate()
        {
            let extension = image_extension(mime_type)?;
            let stored_name = format!(
                "{}-{timestamp}-edit-{image_index}{extension}",
                &image_hash[..24]
            );
            let absolute_path = upload_dir.join(&stored_name);
            fs::write(&absolute_path, bytes)
                .map_err(|err| format!("无法保存图片 {}：{err}", image.file_name))?;
            written_paths.push(absolute_path);
            conn.exec_drop(
                "INSERT INTO material_assets (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash, source_meta_json, sort_order) VALUES (:item_id, 'image', :file_name, :file_path, :mime_type, :file_size, :content_hash, :source_meta_json, :sort_order)",
                params! {
                    "item_id" => id,
                    "file_name" => image.file_name.trim(),
                    "file_path" => format!("uploads/materials/{stored_name}"),
                    "mime_type" => mime_type,
                    "file_size" => bytes.len() as u64,
                    "content_hash" => image_hash,
                    "source_meta_json" => Option::<String>::None,
                    "sort_order" => sort_order,
                },
            )
            .map_err(|err| format!("无法保存图片记录：{err}"))?;
            sort_order += 1;
        }

        if !removed_assets.is_empty() {
            conn.query_drop(format!(
                "DELETE FROM material_assets WHERE item_id = {id} AND id IN ({})",
                id_list(
                    &removed_assets
                        .iter()
                        .map(|asset| asset.0)
                        .collect::<Vec<_>>()
                )
            ))
            .map_err(|err| format!("无法删除旧图片记录：{err}"))?;
        }
        conn.exec_drop(
            "UPDATE material_items SET item_type = :item_type, title = :title, value = :value, tags_json = :tags_json, enabled = :enabled, weight = :weight, content_hash = :content_hash WHERE id = :id AND deleted_at IS NULL",
            params! {
                "item_type" => item_type,
                "title" => &title,
                "value" => &value,
                "tags_json" => &next_tags_json,
                "enabled" => if enabled { 1 } else { 0 },
                "weight" => weight,
                "content_hash" => content_hash,
                "id" => id,
            },
        )
        .map_err(|err| format!("无法更新复杂素材：{err}"))?;
        sync_item_tags(
            &mut conn,
            "material",
            id,
            &next_tags,
        )?;
        Ok(())
    })();

    match save_result {
        Ok(()) => {
            if let Err(err) = conn.query_drop("COMMIT") {
                let rolled_back = conn.query_drop("ROLLBACK").is_ok();
                if rolled_back {
                    for path in written_paths {
                        let _ = fs::remove_file(path);
                    }
                }
                return Err(format!("无法提交复杂素材更新：{err}"));
            }
            if let Err(error) = remove_unreferenced_material_files(
                &mut conn,
                &app,
                &removed_assets
                    .iter()
                    .map(|asset| asset.2.clone())
                    .collect::<Vec<_>>(),
            ) {
                eprintln!("清理复杂素材旧图片失败：{error}");
            }
            Ok(MutationResult {
                message: "复杂素材已更新".to_string(),
                data: app_data(&app, Some(group_id)),
            })
        }
        Err(error) => {
            let _ = conn.query_drop("ROLLBACK");
            for path in written_paths {
                let _ = fs::remove_file(path);
            }
            Err(error)
        }
    }
}

#[tauri::command]
pub(crate) fn update_item(
    app: AppHandle,
    id: u64,
    value: String,
    enabled: bool,
    weight: f64,
) -> AppResult<MutationResult> {
    let value = non_empty_name(&value, "素材内容")?;
    let weight = normalized_weight(weight);
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_id = item_group_id(&mut conn, id)?;
    begin_transaction(&mut conn, "无法开始素材更新事务")?;
    let result: AppResult<()> = (|| {
        let existing_tag_row = conn
            .exec_first::<Row, _, _>(
                "SELECT title, value, tags_json FROM material_items WHERE id = :id AND deleted_at IS NULL LIMIT 1",
                params! { "id" => id },
            )
            .map_err(|err| format!("无法读取素材标签：{err}"))?
            .ok_or_else(|| "素材不存在".to_string())?;
        let old_title = row_opt_string(&existing_tag_row, "title").unwrap_or_default();
        let old_value = row_string(&existing_tag_row, "value");
        let existing_tags_json = row_opt_string(&existing_tag_row, "tags_json");
        let next_tags = merged_updated_tags(existing_tags_json, &[old_title.as_str(), old_value.as_str()], &[old_title.as_str(), value.as_str()]);
        let next_tags_json = serde_json::to_string(&next_tags).unwrap_or_else(|_| "[]".to_string());
        conn.exec_drop(
            "UPDATE material_items SET value = :value, tags_json = :tags_json, enabled = :enabled, weight = :weight, content_hash = CASE WHEN item_type = 'text' THEN SHA2(CONCAT('text:', :value), 256) ELSE content_hash END WHERE id = :id AND deleted_at IS NULL",
            params! {
                "value" => &value,
                "tags_json" => &next_tags_json,
                "enabled" => if enabled { 1 } else { 0 },
                "weight" => weight,
                "id" => id,
            },
        )
        .map_err(|err| format!("无法更新素材：{err}"))?;
        sync_item_tags(&mut conn, "material", id, &next_tags)?;
        Ok(())
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交素材更新事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    Ok(MutationResult {
        message: "素材已更新".to_string(),
        data: app_data(&app, Some(group_id)),
    })
}

#[tauri::command]
pub(crate) fn update_item_meta(
    app: AppHandle,
    id: u64,
    note: Option<String>,
    favorite: Option<bool>,
    pinned: Option<bool>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_id = item_group_id(&mut conn, id)?;
    if note.is_none() && favorite.is_none() && pinned.is_none() {
        return Ok(MutationResult {
            message: "素材元信息无变化".to_string(),
            data: app_data(&app, Some(group_id)),
        });
    }
    let note_present = note.is_some();
    let normalized_note = note.and_then(|value| {
        let value = value.trim().chars().take(2000).collect::<String>();
        if value.is_empty() { None } else { Some(value) }
    });
    conn.exec_drop(
        r#"
        UPDATE material_items
        SET note = IF(:note_present = 1, :note_value, note),
            favorite = COALESCE(:favorite_value, favorite),
            pinned = COALESCE(:pinned_value, pinned)
        WHERE id = :id AND deleted_at IS NULL
        "#,
        params! {
            "note_present" => if note_present { 1 } else { 0 },
            "note_value" => normalized_note,
            "favorite_value" => favorite.map(|value| if value { 1 } else { 0 }),
            "pinned_value" => pinned.map(|value| if value { 1 } else { 0 }),
            "id" => id,
        },
    )
    .map_err(|err| format!("无法更新素材元信息：{err}"))?;
    Ok(MutationResult {
        message: "素材元信息已更新".to_string(),
        data: app_data(&app, Some(group_id)),
    })
}

#[tauri::command]
pub(crate) fn delete_item(app: AppHandle, id: u64) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let group_id = item_group_id(&mut conn, id)?;
    begin_transaction(&mut conn, "无法开始删除素材事务")?;
    let result: AppResult<()> = (|| {
        let deleted_count = soft_delete_rows(&mut conn, "material_items", &[id])?;
        if deleted_count == 0 {
            return Err("素材不存在".to_string());
        }
        write_operation_journal(
            &mut conn,
            "delete_item",
            "material_item",
            "删除素材",
            None,
            Some(serde_json::json!({ "itemIds": [id] })),
            Some(deleted_after_json()),
        )
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交删除素材事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    Ok(MutationResult {
        message: "素材已移入回收站".to_string(),
        data: app_data(&app, Some(group_id)),
    })
}

fn first_selected_group_id(conn: &mut PooledConn, ids: &[u64]) -> AppResult<Option<u64>> {
    if ids.is_empty() {
        return Ok(None);
    }

    conn.query_first::<u64, _>(format!(
        r#"
        SELECT i.group_id
        FROM material_items i
        INNER JOIN material_groups g ON g.id = i.group_id
        WHERE i.id IN ({}) AND i.deleted_at IS NULL AND g.deleted_at IS NULL AND g.archived = 0
        LIMIT 1
        "#,
        id_list(ids)
    ))
    .map_err(|err| format!("无法读取已选素材：{err}"))
}

fn selected_material_ids(
    conn: &mut PooledConn,
    ids: &[u64],
    group_id: Option<u64>,
) -> AppResult<Vec<u64>> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let list = id_list(ids);
    let base_where = format!(
        r#"
        i.id IN ({list}) AND i.deleted_at IS NULL
            AND EXISTS (
                SELECT 1 FROM material_groups g
                WHERE g.id = i.group_id AND g.deleted_at IS NULL AND g.archived = 0
            )
        "#
    );
    if let Some(group_id) = group_id {
        conn.exec_map(
            format!("SELECT i.id FROM material_items i WHERE {base_where} AND i.group_id = :group_id"),
            params! { "group_id" => group_id },
            |id| id,
        )
    } else {
        conn.query_map(
            format!("SELECT i.id FROM material_items i WHERE {base_where}"),
            |id| id,
        )
    }
    .map_err(|err| format!("无法读取已选素材：{err}"))
}

fn replace_text_value(value: &str, find_text: &str, replace_text: &str) -> String {
    if find_text.is_empty() {
        value.to_string()
    } else {
        value.replace(find_text, replace_text)
    }
}

#[tauri::command]
pub(crate) fn batch_update_items(
    app: AppHandle,
    ids: Vec<u64>,
    enabled: bool,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let ids = unique_ids(ids);
    if ids.is_empty() {
        return Err("请先选择素材".to_string());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let active_group_id = group_id.or(first_selected_group_id(&mut conn, &ids)?);
    if let Some(group_id) = group_id {
        conn.exec_drop(
            format!(
                "UPDATE material_items SET enabled = :enabled WHERE id IN ({}) AND deleted_at IS NULL AND group_id = :group_id",
                id_list(&ids)
            ),
            params! {
                "enabled" => if enabled { 1 } else { 0 },
                "group_id" => group_id,
            },
        )
        .map_err(|err| format!("无法批量更新素材：{err}"))?;
    } else {
        conn.exec_drop(
            format!(
                "UPDATE material_items SET enabled = :enabled WHERE id IN ({}) AND deleted_at IS NULL",
                id_list(&ids)
            ),
            params! {
                "enabled" => if enabled { 1 } else { 0 },
            },
        )
        .map_err(|err| format!("无法批量更新素材：{err}"))?;
    }
    let affected_rows = conn.affected_rows();

    Ok(MutationResult {
        message: format!(
            "已{} {} 条素材",
            if enabled { "启用" } else { "停用" },
            affected_rows
        ),
        data: app_data(&app, active_group_id),
    })
}

#[tauri::command]
pub(crate) fn batch_replace_items(
    app: AppHandle,
    ids: Vec<u64>,
    group_id: Option<u64>,
    find_text: String,
    replace_text: Option<String>,
) -> AppResult<MutationResult> {
    let ids = unique_ids(ids);
    let find_text = find_text.trim().to_string();
    if ids.is_empty() {
        return Err("请先选择素材".to_string());
    }
    if find_text.is_empty() {
        return Err("请输入要查找的内容".to_string());
    }
    let replace_text = replace_text.unwrap_or_default();
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let active_group_id = group_id.or(first_selected_group_id(&mut conn, &ids)?);
    let selected_ids = selected_material_ids(&mut conn, &ids, group_id)?;
    if selected_ids.is_empty() {
        return Ok(MutationResult {
            message: "没有可替换的素材".to_string(),
            data: app_data(&app, active_group_id),
        });
    }
    let rows: Vec<Row> = conn
        .query(format!(
            "SELECT id, title, value, tags_json FROM material_items WHERE id IN ({}) AND deleted_at IS NULL",
            id_list(&selected_ids)
        ))
        .map_err(|err| format!("无法读取待替换素材：{err}"))?;
    let mut changed_ids = Vec::new();
    begin_transaction(&mut conn, "无法开始批量替换素材事务")?;
    let result: AppResult<()> = (|| {
        for mut row in rows {
            let id = row.take::<u64, _>("id").unwrap_or_default();
            let title = row.take::<Option<String>, _>("title").flatten();
            let value = row.take::<String, _>("value").unwrap_or_default();
            let existing_tags_json = row.take::<Option<String>, _>("tags_json").flatten();
            let next_title = title
                .as_ref()
                .map(|title| replace_text_value(title, &find_text, &replace_text));
            let next_value = replace_text_value(&value, &find_text, &replace_text);
            if next_title == title && next_value == value {
                continue;
            }
            let next_tags = merged_updated_tags(
                existing_tags_json,
                &[title.as_deref().unwrap_or(""), value.as_str()],
                &[next_title.as_deref().unwrap_or(""), next_value.as_str()],
            );
            let next_tags_json = serde_json::to_string(&next_tags).unwrap_or_else(|_| "[]".to_string());
            conn.exec_drop(
                r#"
                UPDATE material_items
                SET title = :title,
                    value = :value,
                    tags_json = :tags_json,
                    content_hash = SHA2(CONCAT(item_type, ':', :value), 256)
                WHERE id = :id AND deleted_at IS NULL
                "#,
                params! {
                    "title" => &next_title,
                    "value" => &next_value,
                    "tags_json" => &next_tags_json,
                    "id" => id,
                },
            )
            .map_err(|err| format!("无法批量替换素材：{err}"))?;
            sync_item_tags(&mut conn, "material", id, &next_tags)?;
            changed_ids.push(id);
        }
        write_operation_journal(
            &mut conn,
            "batch_replace_items",
            "material_item",
            &format!("批量查找替换 {} 条素材", changed_ids.len()),
            Some(serde_json::json!({
                "groupId": group_id,
                "findText": find_text,
                "replaceText": replace_text,
            })),
            Some(serde_json::json!({ "itemIds": selected_ids })),
            Some(serde_json::json!({ "itemIds": changed_ids.clone() })),
        )
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交批量替换素材事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    Ok(MutationResult {
        message: format!("已替换 {} 条素材", changed_ids.len()),
        data: app_data(&app, active_group_id),
    })
}

#[tauri::command]
pub(crate) fn batch_update_item_weights(
    app: AppHandle,
    ids: Vec<u64>,
    group_id: Option<u64>,
    weight: f64,
) -> AppResult<MutationResult> {
    let ids = unique_ids(ids);
    if ids.is_empty() {
        return Err("请先选择素材".to_string());
    }
    let weight = normalized_weight(weight);
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let active_group_id = group_id.or(first_selected_group_id(&mut conn, &ids)?);
    let selected_ids = selected_material_ids(&mut conn, &ids, group_id)?;
    if selected_ids.is_empty() {
        return Ok(MutationResult {
            message: "没有可更新的素材".to_string(),
            data: app_data(&app, active_group_id),
        });
    }
    begin_transaction(&mut conn, "无法开始批量调整权重事务")?;
    let result: AppResult<u64> = (|| {
        conn.exec_drop(
            format!(
                "UPDATE material_items SET weight = :weight WHERE id IN ({}) AND deleted_at IS NULL",
                id_list(&selected_ids)
            ),
            params! { "weight" => weight },
        )
        .map_err(|err| format!("无法批量调整权重：{err}"))?;
        let affected_rows = conn.affected_rows();
        write_operation_journal(
            &mut conn,
            "batch_update_item_weights",
            "material_item",
            &format!("批量调整权重 {affected_rows} 条素材"),
            Some(serde_json::json!({ "groupId": group_id, "weight": weight })),
            Some(serde_json::json!({ "itemIds": selected_ids })),
            Some(serde_json::json!({ "weight": weight, "updatedCount": affected_rows })),
        )?;
        Ok(affected_rows)
    })();
    let affected_rows = match result {
        Ok(affected_rows) => {
            commit_transaction(&mut conn, "无法提交批量调整权重事务")?;
            affected_rows
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    };
    Ok(MutationResult {
        message: format!("已调整 {} 条素材权重", affected_rows),
        data: app_data(&app, active_group_id),
    })
}

#[tauri::command]
pub(crate) fn batch_delete_items(
    app: AppHandle,
    ids: Vec<u64>,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let ids = unique_ids(ids);
    if ids.is_empty() {
        return Err("请先选择素材".to_string());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let active_group_id = group_id.or(first_selected_group_id(&mut conn, &ids)?);
    let selected_ids: Vec<u64> = if let Some(group_id) = group_id {
        conn.exec_map(
            format!(
                "SELECT id FROM material_items WHERE id IN ({}) AND group_id = :group_id AND deleted_at IS NULL",
                id_list(&ids)
            ),
            params! { "group_id" => group_id },
            |id| id,
        )
    } else {
        conn.query_map(
            format!(
                "SELECT id FROM material_items WHERE id IN ({}) AND deleted_at IS NULL",
                id_list(&ids)
            ),
            |id| id,
        )
    }
    .map_err(|err| format!("无法读取已选素材：{err}"))?;
    let affected_rows = if selected_ids.is_empty() {
        0
    } else {
        begin_transaction(&mut conn, "无法开始批量删除素材事务")?;
        let result: AppResult<u64> = (|| {
            let deleted_count = soft_delete_rows(&mut conn, "material_items", &selected_ids)?;
            write_operation_journal(
                &mut conn,
                "batch_delete_items",
                "material_item",
                &format!("批量删除 {deleted_count} 条素材"),
                group_id.map(|group_id| serde_json::json!({ "groupId": group_id })),
                Some(serde_json::json!({ "itemIds": selected_ids.clone() })),
                Some(deleted_after_json()),
            )?;
            Ok(deleted_count)
        })();
        match result {
            Ok(deleted_count) => {
                commit_transaction(&mut conn, "无法提交批量删除素材事务")?;
                deleted_count
            }
            Err(error) => {
                rollback_transaction(&mut conn);
                return Err(error);
            }
        }
    };

    Ok(MutationResult {
        message: format!("已移入回收站 {} 条素材", affected_rows),
        data: app_data(&app, active_group_id),
    })
}

#[tauri::command]
pub(crate) fn move_items(
    app: AppHandle,
    ids: Vec<u64>,
    target_group_id: u64,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let ids = unique_ids(ids);
    if ids.is_empty() {
        return Err("请先选择素材".to_string());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, target_group_id)? {
        return Err("目标素材库不存在".to_string());
    }

    begin_transaction(&mut conn, "无法开始移动素材事务")?;
    let result: AppResult<u64> = (|| {
        if let Some(group_id) = group_id {
            conn.exec_drop(
                format!(
                    "UPDATE material_items SET group_id = :target_group_id WHERE id IN ({}) AND deleted_at IS NULL AND group_id = :group_id",
                    id_list(&ids)
                ),
                params! {
                    "target_group_id" => target_group_id,
                    "group_id" => group_id,
                },
            )
            .map_err(|err| format!("无法移动素材：{err}"))?;
        } else {
            conn.exec_drop(
                format!(
                    "UPDATE material_items SET group_id = :target_group_id WHERE id IN ({}) AND deleted_at IS NULL",
                    id_list(&ids)
                ),
                params! {
                    "target_group_id" => target_group_id,
                },
            )
            .map_err(|err| format!("无法移动素材：{err}"))?;
        }
        let affected_rows = conn.affected_rows();
        rebuild_tag_index(&mut conn)?;
        write_operation_journal(
            &mut conn,
            "move_items",
            "material_item",
            &format!("移动 {affected_rows} 条素材"),
            Some(serde_json::json!({ "sourceGroupId": group_id, "targetGroupId": target_group_id })),
            Some(serde_json::json!({ "itemIds": ids })),
            Some(serde_json::json!({ "targetGroupId": target_group_id, "movedCount": affected_rows })),
        )?;
        Ok(affected_rows)
    })();
    let affected_rows = match result {
        Ok(affected_rows) => {
            commit_transaction(&mut conn, "无法提交移动素材事务")?;
            affected_rows
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    };

    Ok(MutationResult {
        message: format!("已移动 {} 条素材", affected_rows),
        data: app_data(&app, group_id.or(Some(target_group_id))),
    })
}

#[tauri::command]
pub(crate) fn move_items_to_new_group(
    app: AppHandle,
    ids: Vec<u64>,
    group_id: Option<u64>,
    name: String,
) -> AppResult<MutationResult> {
    let ids = unique_ids(ids);
    let name = non_empty_name(&name, "素材库名称")?;
    if ids.is_empty() {
        return Err("请先选择素材".to_string());
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let selected_ids = selected_material_ids(&mut conn, &ids, group_id)?;
    if selected_ids.is_empty() {
        return Ok(MutationResult {
            message: "没有可移动的素材".to_string(),
            data: app_data(&app, group_id),
        });
    }
    let category_id = if let Some(source_group_id) = group_id {
        conn.exec_first::<Option<u64>, _, _>(
            "SELECT category_id FROM material_groups WHERE id = :id AND deleted_at IS NULL",
            params! { "id" => source_group_id },
        )
        .map_err(|err| format!("无法读取素材库大类：{err}"))?
        .flatten()
    } else {
        None
    };
    begin_transaction(&mut conn, "无法开始移动到新素材库事务")?;
    let result: AppResult<(u64, u64)> = (|| {
        conn.exec_drop(
            "INSERT INTO material_groups (name, category_id) VALUES (:name, :category_id)",
            params! { "name" => &name, "category_id" => category_id },
        )
        .map_err(|err| duplicate_group_name_error(&err, "无法创建素材库"))?;
        let new_group_id = conn.last_insert_id();
        conn.exec_drop(
            format!(
                "UPDATE material_items SET group_id = :target_group_id WHERE id IN ({}) AND deleted_at IS NULL",
                id_list(&selected_ids)
            ),
            params! { "target_group_id" => new_group_id },
        )
        .map_err(|err| format!("无法移动素材：{err}"))?;
        let moved_count = conn.affected_rows();
        write_operation_journal(
            &mut conn,
            "move_items_to_new_group",
            "material_item",
            &format!("移动 {moved_count} 条素材到新素材库：{name}"),
            Some(serde_json::json!({ "sourceGroupId": group_id, "targetGroupId": new_group_id })),
            Some(serde_json::json!({ "itemIds": selected_ids })),
            None,
        )?;
        Ok((new_group_id, moved_count))
    })();
    match result {
        Ok((new_group_id, moved_count)) => {
            commit_transaction(&mut conn, "无法提交移动到新素材库事务")?;
            Ok(MutationResult {
                message: format!("已移动 {moved_count} 条素材到新素材库"),
                data: app_data(&app, Some(new_group_id)),
            })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
pub(crate) fn clear_group_items(app: AppHandle, group_id: u64) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    if !group_exists(&mut conn, group_id)? {
        return Err("素材库不存在".to_string());
    }
    let item_ids: Vec<u64> = conn
        .exec_map(
            "SELECT id FROM material_items WHERE group_id = :group_id AND deleted_at IS NULL",
            params! { "group_id" => group_id },
            |id| id,
        )
        .map_err(|err| format!("无法读取素材：{err}"))?;
    if !item_ids.is_empty() {
        begin_transaction(&mut conn, "无法开始清空素材事务")?;
        let result: AppResult<()> = (|| {
            let deleted_count = soft_delete_rows(&mut conn, "material_items", &item_ids)?;
            write_operation_journal(
                &mut conn,
                "clear_group_items",
                "material_item",
                &format!("清空素材 {deleted_count} 条"),
                Some(serde_json::json!({ "groupId": group_id })),
                Some(serde_json::json!({ "itemIds": item_ids })),
                Some(deleted_after_json()),
            )
        })();
        match result {
            Ok(()) => commit_transaction(&mut conn, "无法提交清空素材事务")?,
            Err(error) => {
                rollback_transaction(&mut conn);
                return Err(error);
            }
        }
    }
    Ok(MutationResult {
        message: "素材已移入回收站".to_string(),
        data: app_data(&app, Some(group_id)),
    })
}
