use super::*;

pub(crate) fn list_background_assets_data(
    app: AppHandle,
    search_term: Option<String>,
    status_filter: Option<String>,
    motion_filter: Option<String>,
    sort_mode: Option<String>,
    limit: Option<u64>,
    offset: Option<u64>,
) -> AppResult<BackgroundAssetPage> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    let query = normalize_background_query(
        search_term,
        status_filter,
        motion_filter,
        sort_mode,
        limit,
        offset,
    );
    load_background_page_rows(&app, &mut conn, &query)
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn upload_background_asset_data(
    app: AppHandle,
    title: Option<String>,
    image: MaterialImageUpload,
    palette: Option<serde_json::Value>,
    tags: Option<Vec<String>>,
    weight: Option<f64>,
    enabled: Option<bool>,
    motion_preset: Option<String>,
) -> AppResult<BackgroundAsset> {
    let decoded = decode_image_upload_full(&image)?;
    let title = optional_title(title).unwrap_or_else(|| {
        decoded
            .file_name
            .rsplit_once('.')
            .map(|(name, _)| name)
            .unwrap_or(decoded.file_name.as_str())
            .chars()
            .take(200)
            .collect()
    });
    let (file_path, thumbnail_path) = save_background_asset(&app, &decoded)?;
    let written_paths = [Some(file_path.clone()), thumbnail_path.clone()]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>();
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    let result = conn.exec_drop(
        r#"
        INSERT INTO background_assets
            (title, file_name, file_path, mime_type, file_size, content_hash,
             thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
             weight, enabled, motion_preset)
        VALUES
            (:title, :file_name, :file_path, :mime_type, :file_size, :content_hash,
             :thumbnail_path, :thumbnail_mime_type, :thumbnail_size, :palette_json, :tags_json,
             :weight, :enabled, :motion_preset)
        "#,
        params! {
            "title" => title,
            "file_name" => decoded.file_name,
            "file_path" => file_path,
            "mime_type" => decoded.mime_type,
            "file_size" => decoded.bytes.len() as u64,
            "content_hash" => decoded.content_hash,
            "thumbnail_path" => thumbnail_path,
            "thumbnail_mime_type" => decoded.thumbnail.as_ref().map(|thumbnail| thumbnail.mime_type.as_str()),
            "thumbnail_size" => decoded.thumbnail.as_ref().map(|thumbnail| thumbnail.bytes.len() as u64).unwrap_or(0),
            "palette_json" => json_text(normalize_background_palette(palette)),
            "tags_json" => serde_json::to_string(&normalize_backup_tags(&tags.unwrap_or_default(), &[])).unwrap_or_else(|_| "[]".to_string()),
            "weight" => normalized_weight(weight.unwrap_or(1.0)),
            "enabled" => if enabled.unwrap_or(true) { 1 } else { 0 },
            "motion_preset" => normalize_background_motion_preset(motion_preset),
        },
    );
    if let Err(err) = result {
        remove_material_files(&app, &written_paths);
        return Err(format!("无法保存背景图片：{err}"));
    }
    clear_background_summary_cache();
    let id = conn.last_insert_id();
    load_background_asset_by_id(&app, &mut conn, id)?.ok_or_else(|| "背景图片不存在".to_string())
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn update_background_asset_data(
    app: AppHandle,
    id: u64,
    title: Option<String>,
    enabled: Option<bool>,
    weight: Option<f64>,
    motion_preset: Option<String>,
    palette: Option<serde_json::Value>,
    tags: Option<Vec<String>>,
) -> AppResult<BackgroundAsset> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    let mut fields = Vec::new();
    let mut params = Vec::new();
    if let Some(title) = title {
        fields.push("title = ?");
        params.push(Value::from(optional_title(Some(title))));
    }
    if let Some(enabled) = enabled {
        fields.push("enabled = ?");
        params.push(Value::from(if enabled { 1 } else { 0 }));
    }
    if let Some(weight) = weight {
        fields.push("weight = ?");
        params.push(Value::from(normalized_weight(weight)));
    }
    if let Some(motion_preset) = motion_preset {
        fields.push("motion_preset = ?");
        params.push(Value::from(normalize_background_motion_preset(Some(motion_preset))));
    }
    if let Some(palette) = palette {
        fields.push("palette_json = ?");
        params.push(Value::from(json_text(normalize_background_palette(Some(palette)))));
    }
    if let Some(tags) = tags {
        fields.push("tags_json = ?");
        params.push(Value::from(
            serde_json::to_string(&normalize_backup_tags(&tags, &[])).unwrap_or_else(|_| "[]".to_string()),
        ));
    }
    if !fields.is_empty() {
        params.push(Value::from(id));
        conn.exec_drop(
            format!("UPDATE background_assets SET {} WHERE id = ? AND deleted_at IS NULL", fields.join(", ")),
            Params::Positional(params),
        )
        .map_err(|err| format!("无法更新背景图片：{err}"))?;
        clear_background_summary_cache();
    }
    load_background_asset_by_id(&app, &mut conn, id)?.ok_or_else(|| "背景图片不存在".to_string())
}

pub(crate) fn delete_background_asset_data(app: AppHandle, id: u64) -> AppResult<serde_json::Value> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    let row = conn
        .exec_first::<(Option<String>, String), _, _>(
            "SELECT title, file_name FROM background_assets WHERE id = :id AND deleted_at IS NULL",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取背景图片：{err}"))?;
    let Some((title, file_name)) = row else {
        return Ok(serde_json::json!({ "deletedCount": 0, "message": "背景图片不存在" }));
    };
    begin_transaction(&mut conn, "无法开始删除背景图片事务")?;
    let result: AppResult<u64> = (|| {
        let deleted_count = soft_delete_rows(&mut conn, "background_assets", &[id])?;
        if deleted_count > 0 {
            write_operation_journal(
                &mut conn,
                "delete_background_asset",
                "background_asset",
                &format!("删除背景图片：{}", title.unwrap_or(file_name)),
                Some(serde_json::json!({ "backgroundId": id })),
                Some(serde_json::json!({ "backgroundIds": [id] })),
                Some(deleted_after_json()),
            )?;
        }
        Ok(deleted_count)
    })();
    let deleted_count = match result {
        Ok(deleted_count) => {
            commit_transaction(&mut conn, "无法提交背景图片删除")?;
            deleted_count
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    };
    clear_background_summary_cache();
    Ok(serde_json::json!({ "deletedCount": deleted_count, "message": if deleted_count > 0 { "已移入回收站" } else { "背景图片不存在" } }))
}

pub(crate) fn pick_background_asset_data(
    app: AppHandle,
    previous_id: Option<u64>,
    seed: Option<String>,
) -> AppResult<Option<BackgroundAsset>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    let mut rows: Vec<(u64, f64)> = conn
        .exec(
            r#"
            SELECT id, weight
            FROM background_assets
            WHERE enabled = 1 AND weight > 0 AND deleted_at IS NULL AND (:previous_id IS NULL OR id <> :previous_id)
            ORDER BY id ASC
            "#,
            params! { "previous_id" => previous_id },
        )
        .map_err(|err| format!("无法读取背景随机池：{err}"))?;
    if rows.is_empty() && previous_id.is_some() {
        rows = conn
            .query("SELECT id, weight FROM background_assets WHERE enabled = 1 AND weight > 0 AND deleted_at IS NULL ORDER BY id ASC")
            .map_err(|err| format!("无法读取背景随机池：{err}"))?;
    }
    if rows.is_empty() {
        return Ok(None);
    }
    let total_weight = rows
        .iter()
        .map(|(_, weight)| weight.max(0.0))
        .sum::<f64>();
    if total_weight <= 0.0 {
        return Ok(None);
    }
    let mut random = RandomNumberSource::new(seed.as_deref());
    let mut cursor = random.next_f64() * total_weight;
    let mut selected_id = rows[0].0;
    for (id, weight) in rows {
        cursor -= weight.max(0.0);
        if cursor <= 0.0 {
            selected_id = id;
            break;
        }
    }
    load_background_asset_by_id(&app, &mut conn, selected_id)
}

#[tauri::command]
pub(crate) fn list_background_assets(
    app: AppHandle,
    search_term: Option<String>,
    status_filter: Option<String>,
    motion_filter: Option<String>,
    sort_mode: Option<String>,
    limit: Option<u64>,
    offset: Option<u64>,
) -> AppResult<BackgroundAssetPage> {
    list_background_assets_data(app, search_term, status_filter, motion_filter, sort_mode, limit, offset)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn upload_background_asset(
    app: AppHandle,
    title: Option<String>,
    image: MaterialImageUpload,
    palette: Option<serde_json::Value>,
    tags: Option<Vec<String>>,
    weight: Option<f64>,
    enabled: Option<bool>,
    motion_preset: Option<String>,
) -> AppResult<BackgroundAsset> {
    upload_background_asset_data(app, title, image, palette, tags, weight, enabled, motion_preset)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn update_background_asset(
    app: AppHandle,
    id: u64,
    title: Option<String>,
    enabled: Option<bool>,
    weight: Option<f64>,
    motion_preset: Option<String>,
    palette: Option<serde_json::Value>,
    tags: Option<Vec<String>>,
) -> AppResult<BackgroundAsset> {
    update_background_asset_data(app, id, title, enabled, weight, motion_preset, palette, tags)
}

#[tauri::command]
pub(crate) fn delete_background_asset(
    app: AppHandle,
    id: u64,
) -> AppResult<serde_json::Value> {
    delete_background_asset_data(app, id)
}

#[tauri::command]
pub(crate) fn pick_background_asset(
    app: AppHandle,
    previous_id: Option<u64>,
    seed: Option<String>,
) -> AppResult<Option<BackgroundAsset>> {
    pick_background_asset_data(app, previous_id, seed)
}
