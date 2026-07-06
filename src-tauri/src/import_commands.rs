use super::*;

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn stage_import_item_asset(
    app: AppHandle,
    session_id: u64,
    client_item_id: String,
    asset_index: Option<u64>,
    file_name: String,
    mime_type: String,
    data_base64: String,
    thumbnail_mime_type: Option<String>,
    thumbnail_data_base64: Option<String>,
    image_width: Option<u64>,
    image_height: Option<u64>,
) -> AppResult<serde_json::Value> {
    let client_item_id = client_item_id.trim().chars().take(120).collect::<String>();
    if client_item_id.is_empty() {
        return Err("导入明细不存在".to_string());
    }
    let image = decode_image_upload_full(&MaterialImageUpload {
        file_name,
        mime_type,
        data_base64,
        thumbnail_mime_type,
        thumbnail_data_base64,
    })?;
    let required_bytes = image.bytes.len() as u64
        + image.thumbnail.as_ref().map(|thumbnail| thumbnail.bytes.len() as u64).unwrap_or_default();
    let status = import_storage_status(&app, required_bytes)?;
    if status.get("ok").and_then(serde_json::Value::as_bool).unwrap_or(true) == false {
        return Err(status.get("warning").and_then(serde_json::Value::as_str).unwrap_or("磁盘剩余空间不足").to_string());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let session = load_import_session(&mut conn, session_id)?;
    let item_id = conn
        .exec_first::<u64, _, _>(
            "SELECT id FROM import_items WHERE session_id = :session_id AND client_item_id = :client_item_id LIMIT 1",
            params! { "session_id" => session_id, "client_item_id" => &client_item_id },
        )
        .map_err(|err| format!("无法读取导入明细：{err}"))?
        .ok_or_else(|| "导入明细不存在".to_string())?;
    let asset_index = asset_index.unwrap_or_default();
    let relative_path = import_staging_relative_path(&session.session_key, &client_item_id, asset_index, &image.mime_type, &image.content_hash)?;
    let thumbnail_relative_path = image.thumbnail.as_ref().map(|thumbnail| {
        import_staging_relative_path(&session.session_key, &client_item_id, asset_index, &thumbnail.mime_type, &sha256_hex(&thumbnail.bytes))
    }).transpose()?;
    let absolute_path = import_staging_asset_path(&app, &relative_path)?;
    if let Some(parent) = absolute_path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建导入暂存目录：{err}"))?;
    }
    fs::write(&absolute_path, &image.bytes).map_err(|err| format!("无法写入导入暂存图片：{err}"))?;
    if let (Some(thumbnail), Some(thumbnail_relative_path)) = (image.thumbnail.as_ref(), thumbnail_relative_path.as_ref()) {
        let thumbnail_path = import_staging_asset_path(&app, thumbnail_relative_path)?;
        if let Some(parent) = thumbnail_path.parent() {
            fs::create_dir_all(parent).map_err(|err| format!("无法创建导入暂存目录：{err}"))?;
        }
        fs::write(&thumbnail_path, &thumbnail.bytes).map_err(|err| format!("无法写入导入缩略图：{err}"))?;
    }

    let old_paths: Vec<Vec<String>> = conn.exec_map(
        "SELECT staging_file_path, thumbnail_staging_file_path FROM import_item_assets WHERE session_id = :session_id AND client_item_id = :client_item_id AND asset_index = :asset_index",
        params! { "session_id" => session_id, "client_item_id" => &client_item_id, "asset_index" => asset_index },
        |(file_path, thumbnail_path): (String, Option<String>)| {
            let mut paths = vec![file_path];
            if let Some(thumbnail_path) = thumbnail_path {
                paths.push(thumbnail_path);
            }
            paths
        },
    ).map_err(|err| format!("无法读取旧暂存图片：{err}"))?;
    conn.exec_drop(
        r#"
        INSERT INTO import_item_assets
            (session_id, item_id, client_item_id, asset_index, file_name, mime_type, file_size,
             content_hash, staging_file_path, thumbnail_staging_file_path, thumbnail_mime_type,
             thumbnail_size, image_width, image_height)
        VALUES
            (:session_id, :item_id, :client_item_id, :asset_index, :file_name, :mime_type, :file_size,
             :content_hash, :staging_file_path, :thumbnail_staging_file_path, :thumbnail_mime_type,
             :thumbnail_size, :image_width, :image_height)
        ON DUPLICATE KEY UPDATE
            item_id = VALUES(item_id),
            file_name = VALUES(file_name),
            mime_type = VALUES(mime_type),
            file_size = VALUES(file_size),
            content_hash = VALUES(content_hash),
            staging_file_path = VALUES(staging_file_path),
            thumbnail_staging_file_path = VALUES(thumbnail_staging_file_path),
            thumbnail_mime_type = VALUES(thumbnail_mime_type),
            thumbnail_size = VALUES(thumbnail_size),
            image_width = VALUES(image_width),
            image_height = VALUES(image_height)
        "#,
        params! {
            "session_id" => session_id,
            "item_id" => item_id,
            "client_item_id" => &client_item_id,
            "asset_index" => asset_index,
            "file_name" => image.file_name.trim().chars().take(255).collect::<String>(),
            "mime_type" => &image.mime_type,
            "file_size" => image.bytes.len() as u64,
            "content_hash" => &image.content_hash,
            "staging_file_path" => &relative_path,
            "thumbnail_staging_file_path" => thumbnail_relative_path.as_deref(),
            "thumbnail_mime_type" => image.thumbnail.as_ref().map(|thumbnail| thumbnail.mime_type.as_str()),
            "thumbnail_size" => image.thumbnail.as_ref().map(|thumbnail| thumbnail.bytes.len() as u64).unwrap_or_default(),
            "image_width" => image_width,
            "image_height" => image_height,
        },
    )
    .map_err(|err| format!("无法保存导入暂存记录：{err}"))?;
    conn.exec_drop(
        "UPDATE import_items SET status = 'uploaded', staging_file_path = COALESCE(staging_file_path, :path), compressed_size = GREATEST(compressed_size, :size) WHERE id = :id",
        params! { "path" => &relative_path, "size" => image.bytes.len() as u64, "id" => item_id },
    )
    .map_err(|err| format!("无法更新导入明细：{err}"))?;
    let keep_paths = [Some(relative_path.as_str()), thumbnail_relative_path.as_deref()];
    let removable = old_paths
        .into_iter()
        .flatten()
        .filter(|path| !keep_paths.iter().flatten().any(|keep| path.as_str() == *keep))
        .collect::<Vec<_>>();
    remove_import_staging_files(&app, &removable);
    write_import_audit(
        &mut conn,
        session_id,
        "stage_asset",
        None,
        Some("uploaded"),
        Some(serde_json::json!({ "clientItemId": client_item_id, "assetIndex": asset_index, "fileSize": image.bytes.len() })),
        Some(item_id),
    )?;
    Ok(serde_json::json!({
        "clientItemId": client_item_id,
        "assetIndex": asset_index,
        "fileName": &image.file_name,
        "mimeType": &image.mime_type,
        "fileSize": image.bytes.len(),
        "contentHash": &image.content_hash,
        "stagingFilePath": relative_path,
    }))
}
