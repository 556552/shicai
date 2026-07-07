use super::*;

// 中文注释：是什么：check_import_capacity 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 check_import_capacity 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn load_history(
    app: AppHandle,
    group_filter: Option<String>,
    selected_group_id: Option<u64>,
    search_term: Option<String>,
    date: Option<String>,
    before_date: Option<String>,
    favorite_only: Option<bool>,
    sort_mode: Option<String>,
    limit: Option<u64>,
    offset: Option<u64>,
) -> AppResult<Vec<GenerationHistory>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let query = normalize_history_query(
        group_filter,
        selected_group_id,
        search_term,
        date,
        before_date,
        favorite_only,
        sort_mode,
        limit,
        offset,
    );
    load_history_rows(&mut conn, &query)
}

// 中文注释：是什么：load_history_page 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history_page 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn load_history_page(
    app: AppHandle,
    group_filter: Option<String>,
    selected_group_id: Option<u64>,
    search_term: Option<String>,
    date: Option<String>,
    before_date: Option<String>,
    favorite_only: Option<bool>,
    sort_mode: Option<String>,
    limit: Option<u64>,
    offset: Option<u64>,
) -> AppResult<PagedResult<GenerationHistory>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let query = normalize_history_query(
        group_filter,
        selected_group_id,
        search_term,
        date,
        before_date,
        favorite_only,
        sort_mode,
        limit,
        offset,
    );
    load_history_page_rows(&mut conn, &query)
}

// 中文注释：是什么：save_generation_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_generation_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn save_generation_history(
    app: AppHandle,
    group_id: Option<u64>,
    source_label: Option<String>,
    result_name: Option<String>,
    result_set: Option<bool>,
    favorite: Option<bool>,
    count_requested: u64,
    allow_repeat: bool,
    output_format: String,
    include_index: bool,
    result: String,
    result_item_ids: Vec<u64>,
    result_meta: Option<HistoryPayloadMeta>,
    rule_snapshot: Option<serde_json::Value>,
) -> AppResult<SaveGenerationHistoryResult> {
    if result.trim().is_empty() {
        return Err("生成结果为空，无法保存历史".to_string());
    }
    if count_requested > MAX_GENERATION_COUNT {
        return Err(format!("生成数量不能超过 {MAX_GENERATION_COUNT} 条"));
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let source_label = optional_label(source_label);
    let result_name = optional_label(result_name);
    let stats_item_ids = result_item_ids.clone();
    let rule_snapshot_json = rule_snapshot.as_ref().map(|value| value.to_string());
    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("无法开始保存历史记录：{err}"))?;
    let save_result: AppResult<u64> = (|| {
        conn.exec_drop(
            r#"
            INSERT INTO generation_history
                (group_id, source_label, result_name, result_set, count_requested, allow_repeat, output_format, include_index, result, rule_snapshot, favorite)
            VALUES
                (:group_id, :source_label, :result_name, :result_set, :count_requested, :allow_repeat, :output_format, :include_index, :result, :rule_snapshot, :favorite)
            "#,
            params! {
                "group_id" => group_id,
                "source_label" => source_label,
                "result_name" => result_name,
                "result_set" => if result_set.unwrap_or(false) { 1 } else { 0 },
                "count_requested" => count_requested,
                "allow_repeat" => if allow_repeat { 1 } else { 0 },
                "output_format" => output_format,
                "include_index" => if include_index { 1 } else { 0 },
                "result" => result,
                "rule_snapshot" => rule_snapshot_json,
                "favorite" => if favorite.unwrap_or(false) { 1 } else { 0 },
            },
        )
        .map_err(|err| format!("无法保存历史记录：{err}"))?;
        let history_id = conn.last_insert_id();
        if let Some(payload) =
            create_history_media_snapshot(&mut conn, history_id, result_item_ids, result_meta)?
        {
            conn.exec_drop(
                "UPDATE generation_history SET result_payload = :payload WHERE id = :id",
                params! { "payload" => payload, "id" => history_id },
            )
            .map_err(|err| format!("无法保存历史媒体：{err}"))?;
        }
        sync_random_item_stats(
            &mut conn,
            history_id,
            &stats_item_ids,
            rule_snapshot.as_ref(),
            group_id,
        )?;
        let settings = load_settings(&mut conn)?;
        if settings.memory_enabled && settings.memory_auto_add_history {
            create_memory_plan_for_history(&mut conn, history_id, &settings)?;
        }
        Ok(history_id)
    })();
    match save_result {
        Ok(history_id) => {
            conn.query_drop("COMMIT")
                .map_err(|err| format!("无法提交历史记录：{err}"))?;
            Ok(SaveGenerationHistoryResult {
                history_id,
                data: app_data(&app, group_id),
            })
        }
        Err(error) => {
            let _ = conn.query_drop("ROLLBACK");
            Err(error)
        }
    }
}

// 中文注释：是什么：save_preset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_preset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn save_preset(
    app: AppHandle,
    name: String,
    count_requested: u64,
    allow_repeat: bool,
    output_format: String,
    output_template: String,
    include_index: bool,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let name = non_empty_name(&name, "预设名称")?;
    let count_requested = count_requested.clamp(1, MAX_GENERATION_COUNT);
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.exec_drop(
        r#"
        INSERT INTO generation_presets
            (name, count_requested, allow_repeat, output_format, output_template, include_index)
        VALUES
            (:name, :count_requested, :allow_repeat, :output_format, :output_template, :include_index)
        ON DUPLICATE KEY UPDATE
            count_requested = VALUES(count_requested),
            allow_repeat = VALUES(allow_repeat),
            output_format = VALUES(output_format),
            output_template = VALUES(output_template),
            include_index = VALUES(include_index)
        "#,
        params! {
            "name" => &name,
            "count_requested" => count_requested,
            "allow_repeat" => if allow_repeat { 1 } else { 0 },
            "output_format" => output_format,
            "output_template" => output_template,
            "include_index" => if include_index { 1 } else { 0 },
        },
    )
    .map_err(|err| format!("无法保存规则预设：{err}"))?;
    Ok(MutationResult {
        message: format!("规则预设已保存：{name}"),
        data: app_data(&app, group_id),
    })
}

// 中文注释：是什么：delete_preset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_preset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn delete_preset(app: AppHandle, id: u64, group_id: Option<u64>) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.exec_drop(
        "DELETE FROM generation_presets WHERE id = :id",
        params! { "id" => id },
    )
    .map_err(|err| format!("无法删除规则预设：{err}"))?;
    if conn.affected_rows() == 0 {
        return Err("规则预设不存在".to_string());
    }
    Ok(MutationResult {
        message: "规则预设已删除".to_string(),
        data: app_data(&app, group_id),
    })
}

// 中文注释：是什么：load_history_result 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history_result 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn load_history_result(app: AppHandle, id: u64) -> AppResult<String> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.exec_first::<String, _, _>(
        "SELECT result FROM generation_history WHERE id = :id AND deleted_at IS NULL",
        params! { "id" => id },
    )
    .map_err(|err| format!("无法读取历史详情：{err}"))?
    .ok_or_else(|| "历史记录不存在".to_string())
}

// 中文注释：是什么：load_history_detail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history_detail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
#[allow(clippy::type_complexity)]
pub(crate) fn load_history_detail(app: AppHandle, id: u64) -> AppResult<HistoryResultDetail> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let (text, raw_payload) = conn
        .exec_first::<(String, Option<String>), _, _>(
            "SELECT result, result_payload FROM generation_history WHERE id = :id AND deleted_at IS NULL",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取历史详情：{err}"))?
        .ok_or_else(|| "历史记录不存在".to_string())?;
    let payload = raw_payload.and_then(|value| serde_json::from_str(&value).ok());
    let rows: Vec<(u64, u64, String, String, String, u64, Option<String>, u64)> = conn
        .exec(
            r#"
            SELECT id, source_item_id, file_name, file_path, mime_type, file_size, thumbnail_path, sort_order
            FROM generation_history_assets
            WHERE history_id = :history_id
            ORDER BY source_item_id ASC, sort_order ASC, id ASC
            "#,
            params! { "history_id" => id },
        )
        .map_err(|err| format!("无法读取历史图片：{err}"))?;
    let assets = rows
        .into_iter()
        .map(
            |(asset_id, item_id, file_name, file_path, mime_type, file_size, thumbnail_path, sort_order)| {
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
                    source_meta: None,
                    data_url: None,
                    url,
                    thumbnail_url,
                }
            },
        )
        .collect();
    Ok(HistoryResultDetail {
        text,
        payload,
        assets,
    })
}

// 中文注释：是什么：toggle_history_favorite 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toggle_history_favorite 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn toggle_history_favorite(
    app: AppHandle,
    id: u64,
    favorite: bool,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    conn.exec_drop(
        "UPDATE generation_history SET favorite = :favorite WHERE id = :id AND deleted_at IS NULL",
        params! { "favorite" => if favorite { 1 } else { 0 }, "id" => id },
    )
    .map_err(|err| format!("无法更新历史收藏：{err}"))?;
    if conn.affected_rows() == 0 {
        return Err("历史记录不存在".to_string());
    }
    Ok(MutationResult {
        message: if favorite {
            "历史已收藏".to_string()
        } else {
            "历史已取消收藏".to_string()
        },
        data: app_data(&app, group_id),
    })
}

// 中文注释：是什么：delete_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn delete_history(app: AppHandle, id: u64, group_id: Option<u64>) -> AppResult<AppData> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    begin_transaction(&mut conn, "无法开始删除历史事务")?;
    let result: AppResult<()> = (|| {
        let deleted_count = soft_delete_rows(&mut conn, "generation_history", &[id])?;
        if deleted_count == 0 {
            return Err("历史记录不存在".to_string());
        }
        write_operation_journal(
            &mut conn,
            "delete_history",
            "history",
            "删除历史记录",
            None,
            Some(serde_json::json!({ "historyIds": [id] })),
            Some(deleted_after_json()),
        )
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交删除历史事务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    Ok(app_data(&app, group_id))
}

// 中文注释：是什么：clear_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clear_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn clear_history(
    app: AppHandle,
    group_id: Option<u64>,
    group_filter: Option<String>,
    selected_group_id: Option<u64>,
    search_term: Option<String>,
    date: Option<String>,
    before_date: Option<String>,
    favorite_only: Option<bool>,
    sort_mode: Option<String>,
) -> AppResult<AppData> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let query = normalize_history_query(
        group_filter,
        selected_group_id,
        search_term,
        date,
        before_date,
        favorite_only,
        sort_mode,
        None,
        None,
    );
    let (where_sql, params) = history_where_clause(&query);
    let history_ids: Vec<u64> = conn
        .exec_map(
            format!(
                r#"
                SELECT h.id
                FROM generation_history h
                LEFT JOIN material_groups g ON g.id = h.group_id
                {where_sql}
                "#
            ),
            Params::Positional(params.clone()),
            |id| id,
        )
        .map_err(|err| format!("无法读取历史记录：{err}"))?;
    if !history_ids.is_empty() {
        begin_transaction(&mut conn, "无法开始清空历史事务")?;
        let result: AppResult<()> = (|| {
            let mut update_params = vec![Value::from(DESKTOP_ACTOR_LABEL)];
            update_params.extend(params.clone());
            conn.exec_drop(
                format!(
                    r#"
                    UPDATE generation_history h
                    LEFT JOIN material_groups g ON g.id = h.group_id
                    SET h.deleted_at = CURRENT_TIMESTAMP, h.deleted_by = ?
                    {where_sql}
                    "#
                ),
                Params::Positional(update_params),
            )
            .map_err(|err| format!("无法清空历史记录：{err}"))?;
            let deleted_count = conn.affected_rows();
            write_operation_journal(
                &mut conn,
                "clear_history",
                "history",
                &format!("清空历史 {deleted_count} 条"),
                None,
                Some(serde_json::json!({ "historyIds": history_ids })),
                Some(deleted_after_json()),
            )
        })();
        match result {
            Ok(()) => commit_transaction(&mut conn, "无法提交清空历史事务")?,
            Err(error) => {
                rollback_transaction(&mut conn);
                return Err(error);
            }
        }
    }
    Ok(app_data(&app, group_id))
}
