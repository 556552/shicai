use super::*;

const IMPORT_SESSION_LIST_ITEM_LIMIT: u64 = 24;
const IMPORT_QUEUE_MAX_RETRIES: u64 = 5;
static IMPORT_QUEUE_WORKER_ID: OnceLock<String> = OnceLock::new();

fn import_queue_worker_id() -> &'static str {
    IMPORT_QUEUE_WORKER_ID.get_or_init(|| {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        format!("tauri-{}-{nonce:x}", std::process::id())
            .chars()
            .take(80)
            .collect()
    })
}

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
        + image
            .thumbnail
            .as_ref()
            .map(|thumbnail| thumbnail.bytes.len() as u64)
            .unwrap_or_default();
    let status = import_storage_status(&app, required_bytes, true)?;
    if !status
        .get("ok")
        .and_then(serde_json::Value::as_bool)
        .unwrap_or(true)
    {
        return Err(status
            .get("warning")
            .and_then(serde_json::Value::as_str)
            .unwrap_or("磁盘剩余空间不足")
            .to_string());
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let session = load_import_session(&mut conn, session_id)?;
    if !matches!(
        session.status.as_str(),
        "pending" | "preparing" | "failed" | "paused"
    ) {
        return Err("导入任务已经进入保存阶段，不能继续追加图片".to_string());
    }
    let item_id = conn
        .exec_first::<u64, _, _>(
            "SELECT id FROM import_items WHERE session_id = :session_id AND client_item_id = :client_item_id LIMIT 1",
            params! { "session_id" => session_id, "client_item_id" => &client_item_id },
        )
        .map_err(|err| format!("无法读取导入明细：{err}"))?
        .ok_or_else(|| "导入明细不存在".to_string())?;
    let asset_index = asset_index.unwrap_or_default();
    let old_paths: Vec<Vec<String>> = conn
        .exec_map(
            "SELECT staging_file_path, thumbnail_staging_file_path FROM import_item_assets WHERE session_id = :session_id AND client_item_id = :client_item_id AND asset_index = :asset_index",
            params! { "session_id" => session_id, "client_item_id" => &client_item_id, "asset_index" => asset_index },
            |(file_path, thumbnail_path): (String, Option<String>)| {
                let mut paths = vec![file_path];
                if let Some(thumbnail_path) = thumbnail_path {
                    paths.push(thumbnail_path);
                }
                paths
            },
        )
        .map_err(|err| format!("无法读取旧暂存图片：{err}"))?;
    let old_path_set = old_paths.iter().flatten().cloned().collect::<HashSet<_>>();
    let relative_path = import_staging_relative_path(
        &session.session_key,
        &client_item_id,
        asset_index,
        &image.mime_type,
        &image.content_hash,
    )?;
    let thumbnail_relative_path = image
        .thumbnail
        .as_ref()
        .map(|thumbnail| {
            import_staging_relative_path(
                &session.session_key,
                &client_item_id,
                asset_index,
                &thumbnail.mime_type,
                &sha256_hex(&thumbnail.bytes),
            )
        })
        .transpose()?;
    let cleanup_new_paths = [
        Some(relative_path.as_str()),
        thumbnail_relative_path.as_deref(),
    ]
    .into_iter()
    .flatten()
    .filter(|path| !old_path_set.contains(*path))
    .map(ToString::to_string)
    .collect::<Vec<_>>();
    let absolute_path = import_staging_asset_path(&app, &relative_path)?;
    write_import_staging_file(&absolute_path, &image.bytes)?;
    if let (Some(thumbnail), Some(thumbnail_relative_path)) =
        (image.thumbnail.as_ref(), thumbnail_relative_path.as_ref())
    {
        let thumbnail_path = match import_staging_asset_path(&app, thumbnail_relative_path) {
            Ok(path) => path,
            Err(err) => {
                remove_import_staging_files(&app, &cleanup_new_paths);
                return Err(err);
            }
        };
        if let Err(err) = write_import_staging_file(&thumbnail_path, &thumbnail.bytes) {
            remove_import_staging_files(&app, &cleanup_new_paths);
            return Err(err);
        }
    }

    if let Err(err) = conn.query_drop("START TRANSACTION") {
        remove_import_staging_files(&app, &cleanup_new_paths);
        return Err(format!("无法开始导入暂存事务：{err}"));
    }
    let persist_result: AppResult<()> = (|| {
        let locked_status = conn
            .exec_first::<String, _, _>(
                "SELECT status FROM import_sessions WHERE id = :id FOR UPDATE",
                params! { "id" => session_id },
            )
            .map_err(|err| format!("无法锁定导入任务：{err}"))?
            .ok_or_else(|| "导入任务不存在".to_string())?;
        if !matches!(
            locked_status.as_str(),
            "pending" | "preparing" | "failed" | "paused"
        ) {
            return Err("导入任务已经进入保存阶段，不能继续追加图片".to_string());
        }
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
        write_import_audit(
            &mut conn,
            session_id,
            "stage_asset",
            None,
            Some("uploaded"),
            Some(
                serde_json::json!({ "clientItemId": client_item_id, "assetIndex": asset_index, "fileSize": image.bytes.len() }),
            ),
            Some(item_id),
        )?;
        Ok(())
    })();
    if let Err(err) = persist_result {
        let _ = conn.query_drop("ROLLBACK");
        remove_import_staging_files(&app, &cleanup_new_paths);
        return Err(err);
    }
    if let Err(err) = conn.query_drop("COMMIT") {
        let _ = conn.query_drop("ROLLBACK");
        remove_import_staging_files(&app, &cleanup_new_paths);
        return Err(format!("无法提交导入暂存事务：{err}"));
    }
    let keep_paths = [
        Some(relative_path.as_str()),
        thumbnail_relative_path.as_deref(),
    ];
    let removable = old_paths
        .into_iter()
        .flatten()
        .filter(|path| {
            !keep_paths
                .iter()
                .flatten()
                .any(|keep| path.as_str() == *keep)
        })
        .collect::<Vec<_>>();
    remove_import_staging_files(&app, &removable);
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
#[tauri::command]
pub(crate) fn check_import_capacity(
    app: AppHandle,
    estimated_bytes: Option<u64>,
    required_bytes: Option<u64>,
) -> AppResult<serde_json::Value> {
    import_storage_status(
        &app,
        estimated_bytes.or(required_bytes).unwrap_or_default(),
        false,
    )
}

#[tauri::command]
pub(crate) fn list_import_sessions(
    app: AppHandle,
    limit: Option<u64>,
    search_term: Option<String>,
) -> AppResult<Vec<ImportSessionWithItems>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let limit = limit.unwrap_or(30).clamp(1, 100);
    let search = search_term
        .unwrap_or_default()
        .trim()
        .to_lowercase()
        .chars()
        .take(120)
        .collect::<String>();
    let mut search_sql = String::new();
    let mut query_params: Vec<Value> = Vec::new();
    if !search.is_empty() {
        let keyword = history_like_pattern(&search);
        search_sql = r#"
            AND (
                CAST(s.id AS CHAR) LIKE ? ESCAPE '\\'
                OR LOWER(s.session_key) LIKE ? ESCAPE '\\'
                OR LOWER(s.status) LIKE ? ESCAPE '\\'
                OR LOWER(COALESCE(s.source_file_name, '')) LIKE ? ESCAPE '\\'
                OR LOWER(COALESCE(s.source_file_hash, '')) LIKE ? ESCAPE '\\'
                OR LOWER(COALESCE(g.name, '')) LIKE ? ESCAPE '\\'
                OR EXISTS (
                    SELECT 1
                    FROM import_items ii
                    WHERE ii.session_id = s.id
                      AND (
                        LOWER(ii.client_item_id) LIKE ? ESCAPE '\\'
                        OR LOWER(ii.status) LIKE ? ESCAPE '\\'
                        OR LOWER(COALESCE(ii.title, '')) LIKE ? ESCAPE '\\'
                        OR LOWER(COALESCE(ii.text_content, ii.text_preview, '')) LIKE ? ESCAPE '\\'
                        OR LOWER(COALESCE(ii.source_meta_json, '')) LIKE ? ESCAPE '\\'
                        OR CAST(COALESCE(ii.material_item_id, 0) AS CHAR) LIKE ? ESCAPE '\\'
                      )
                )
            )
        "#
        .to_string();
        for _ in 0..12 {
            query_params.push(Value::from(keyword.clone()));
        }
    }
    query_params.push(Value::from(limit));
    let rows: Vec<Row> = conn
        .exec(
            format!(
                r#"
            SELECT
                s.*,
                g.name AS target_group_name,
                DATE_FORMAT(s.started_at, '%Y-%m-%d %H:%i:%s') AS started_at,
                DATE_FORMAT(s.completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at,
                DATE_FORMAT(s.locked_at, '%Y-%m-%d %H:%i:%s') AS locked_at,
                DATE_FORMAT(s.heartbeat_at, '%Y-%m-%d %H:%i:%s') AS heartbeat_at,
                DATE_FORMAT(s.next_retry_at, '%Y-%m-%d %H:%i:%s') AS next_retry_at,
                DATE_FORMAT(s.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at,
                DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM import_sessions s
            LEFT JOIN material_groups g ON g.id = s.target_group_id
            WHERE s.deleted_at IS NULL
            {search_sql}
            ORDER BY s.updated_at DESC, s.id DESC
            LIMIT ?
            "#
            ),
            Params::Positional(query_params),
        )
        .map_err(|err| format!("无法读取导入任务：{err}"))?;
    let sessions = rows
        .into_iter()
        .map(import_session_from_row)
        .collect::<Vec<_>>();
    if sessions.is_empty() {
        return Ok(Vec::new());
    }
    let session_ids = sessions
        .iter()
        .map(|session| session.id)
        .collect::<Vec<_>>();
    let mut items_by_session: HashMap<u64, Vec<ImportItem>> = HashMap::new();
    for session_id in &session_ids {
        let item_rows: Vec<Row> = conn
            .exec(
                r#"
                SELECT
                    *,
                    DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                    DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
                FROM import_items
                WHERE session_id = :session_id
                ORDER BY
                    CASE
                        WHEN status = 'failed' THEN 0
                        WHEN status IN ('draft', 'rendered', 'compressed', 'uploaded') THEN 1
                        ELSE 2
                    END,
                    sort_order ASC,
                    id ASC
                LIMIT :item_limit
                "#,
                params! { "session_id" => session_id, "item_limit" => IMPORT_SESSION_LIST_ITEM_LIMIT },
            )
            .map_err(|err| format!("无法读取导入明细：{err}"))?;
        items_by_session.insert(
            *session_id,
            item_rows.into_iter().map(import_item_from_row).collect(),
        );
    }
    Ok(sessions
        .into_iter()
        .map(|session| ImportSessionWithItems {
            items: items_by_session.remove(&session.id).unwrap_or_default(),
            items_partial: session.total_count > IMPORT_SESSION_LIST_ITEM_LIMIT,
            item_preview_count: session.total_count.min(IMPORT_SESSION_LIST_ITEM_LIMIT),
            session,
        })
        .collect())
}

#[tauri::command]
pub(crate) fn load_import_session_detail(
    app: AppHandle,
    id: u64,
) -> AppResult<ImportSessionWithItems> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let session = load_import_session(&mut conn, id)?;
    let rows: Vec<Row> = conn
        .exec(
            r#"
            SELECT
                *,
                DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM import_items
            WHERE session_id = :session_id
            ORDER BY sort_order ASC, id ASC
            "#,
            params! { "session_id" => id },
        )
        .map_err(|err| format!("无法读取导入明细：{err}"))?;
    let items = rows
        .into_iter()
        .map(import_item_from_row)
        .collect::<Vec<_>>();
    Ok(ImportSessionWithItems {
        item_preview_count: items.len() as u64,
        items,
        items_partial: false,
        session,
    })
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn create_import_session(
    app: AppHandle,
    session_key: String,
    target_group_id: Option<u64>,
    status: Option<String>,
    source_type: Option<String>,
    source_file_name: Option<String>,
    source_file_size: Option<u64>,
    source_file_hash: Option<String>,
    config: Option<serde_json::Value>,
    target_policy: Option<serde_json::Value>,
    total_count: Option<u64>,
    estimated_bytes: Option<u64>,
    checkpoint: Option<serde_json::Value>,
) -> AppResult<ImportSession> {
    let session_key = normalize_session_key(&session_key)?;
    let db_config = read_db_config(&app);
    let mut conn = mysql_conn(&db_config)?;
    if let Some(group_id) = target_group_id {
        if !group_exists(&mut conn, group_id)? {
            return Err("目标素材库不存在".to_string());
        }
    }
    let status = normalize_import_status(status, "pending");
    let source_type = normalize_short_label(source_type, "document", 24);
    let source_file_name = source_file_name
        .map(|value| value.trim().chars().take(255).collect::<String>())
        .filter(|value| !value.is_empty());
    let source_file_size = source_file_size.unwrap_or_default();
    let source_file_hash = source_file_hash
        .unwrap_or_default()
        .trim()
        .chars()
        .take(64)
        .collect::<String>();
    let total_count = total_count.unwrap_or_default();
    let ensure_identity = |existing: &ImportSession| -> AppResult<()> {
        if existing.target_group_id != target_group_id
            || existing.source_file_name != source_file_name.clone().unwrap_or_default()
            || existing.source_type != source_type
            || existing.source_file_size != source_file_size
            || existing.source_file_hash != source_file_hash
            || existing.total_count != total_count
        {
            return Err("导入任务编号已被不同内容使用".to_string());
        }
        Ok(())
    };
    if let Some(existing_id) = conn
        .exec_first::<u64, _, _>(
            "SELECT id FROM import_sessions WHERE session_key = :session_key LIMIT 1",
            params! { "session_key" => &session_key },
        )
        .map_err(|err| format!("无法读取导入任务：{err}"))?
    {
        let existing = load_import_session(&mut conn, existing_id)?;
        ensure_identity(&existing)?;
        return Ok(existing);
    }
    conn.exec_drop(
        r#"
        INSERT IGNORE INTO import_sessions
            (session_key, target_group_id, status, source_type, source_file_name, source_file_size,
             source_file_hash, config_json, target_policy_json, total_count, estimated_bytes, checkpoint_json)
        VALUES
            (:session_key, :target_group_id, :status, :source_type, :source_file_name, :source_file_size,
             :source_file_hash, :config_json, :target_policy_json, :total_count, :estimated_bytes, :checkpoint_json)
        "#,
        params! {
            "session_key" => &session_key,
            "target_group_id" => target_group_id,
            "status" => &status,
            "source_type" => &source_type,
            "source_file_name" => source_file_name.as_deref(),
            "source_file_size" => source_file_size,
            "source_file_hash" => &source_file_hash,
            "config_json" => json_text(config.clone()),
            "target_policy_json" => json_text(target_policy.clone()),
            "total_count" => total_count,
            "estimated_bytes" => estimated_bytes.unwrap_or_default(),
            "checkpoint_json" => json_text(checkpoint.clone()),
        },
    )
    .map_err(|err| format!("无法创建导入任务：{err}"))?;
    let inserted = conn.affected_rows() > 0;
    let session_id = conn
        .exec_first::<u64, _, _>(
            "SELECT id FROM import_sessions WHERE session_key = :session_key LIMIT 1",
            params! { "session_key" => &session_key },
        )
        .map_err(|err| format!("无法读取导入任务：{err}"))?
        .ok_or_else(|| "导入任务不存在".to_string())?;
    let session = load_import_session(&mut conn, session_id)?;
    ensure_identity(&session)?;
    if !inserted {
        return Ok(session);
    }
    write_import_audit(
        &mut conn,
        session_id,
        "create",
        None,
        Some(&status),
        Some(serde_json::json!({ "sessionKey": session_key })),
        None,
    )?;
    Ok(session)
}

#[tauri::command]
pub(crate) fn get_import_item_asset(
    app: AppHandle,
    session_id: u64,
    client_item_id: String,
) -> AppResult<serde_json::Value> {
    let client_item_id = client_item_id.trim().chars().take(120).collect::<String>();
    if client_item_id.is_empty() {
        return Err("导入明细不存在".to_string());
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let _ = load_import_session(&mut conn, session_id)?;
    let rows: Vec<Row> = conn
        .exec(
            r#"
            SELECT file_name, mime_type, file_size, content_hash, staging_file_path, asset_index
            FROM import_item_assets
            WHERE session_id = :session_id AND client_item_id = :client_item_id
            ORDER BY asset_index ASC, id ASC
            "#,
            params! { "session_id" => session_id, "client_item_id" => &client_item_id },
        )
        .map_err(|err| format!("无法读取导入暂存图片：{err}"))?;
    let mut assets = Vec::new();
    for row in rows {
        let mime_type = row_string(&row, "mime_type");
        let staging_file_path = row_string(&row, "staging_file_path");
        let content = fs::read(import_staging_asset_path(&app, &staging_file_path)?)
            .map_err(|err| format!("无法读取导入暂存图片：{err}"))?;
        assets.push(serde_json::json!({
            "fileName": row_string(&row, "file_name"),
            "mimeType": mime_type,
            "fileSize": row.get::<u64, _>("file_size").unwrap_or_default(),
            "contentHash": row_opt_string(&row, "content_hash").unwrap_or_default(),
            "assetIndex": row.get::<u64, _>("asset_index").unwrap_or_default(),
            "dataUrl": format!("data:{mime_type};base64,{}", BASE64_STANDARD.encode(content)),
        }));
    }
    Ok(serde_json::json!({ "assets": assets }))
}

fn assert_import_session_ready(
    app: &AppHandle,
    conn: &mut PooledConn,
    current: &ImportSession,
) -> AppResult<()> {
    let item_rows: Vec<Row> = conn
        .exec(
            "SELECT client_item_id, item_type, source_meta_json FROM import_items WHERE session_id = :session_id",
            params! { "session_id" => current.id },
        )
        .map_err(|err| format!("无法校验导入明细：{err}"))?;
    if item_rows.len() as u64 != current.total_count {
        return Err(format!(
            "导入明细不完整：应有 {} 条，当前 {} 条",
            current.total_count,
            item_rows.len()
        ));
    }
    let asset_rows: Vec<Row> = conn
        .exec(
            r#"
            SELECT client_item_id, file_name, file_size, staging_file_path,
                   thumbnail_size, thumbnail_staging_file_path
            FROM import_item_assets
            WHERE session_id = :session_id
            "#,
            params! { "session_id" => current.id },
        )
        .map_err(|err| format!("无法校验导入暂存图片：{err}"))?;
    let mut asset_counts: HashMap<String, u64> = HashMap::new();
    for row in asset_rows {
        let client_item_id = row_string(&row, "client_item_id");
        let file_name = row_string(&row, "file_name");
        let file_size = row.get::<u64, _>("file_size").unwrap_or_default();
        let staging_file_path = row_string(&row, "staging_file_path");
        let metadata = fs::metadata(import_staging_asset_path(app, &staging_file_path)?)
            .map_err(|_| format!("导入暂存文件缺失：{file_name}"))?;
        if !metadata.is_file()
            || metadata.len() == 0
            || (file_size > 0 && metadata.len() != file_size)
        {
            return Err(format!("导入暂存文件无效：{file_name}"));
        }
        if let Some(thumbnail_path) = row_opt_string(&row, "thumbnail_staging_file_path") {
            let thumbnail_size = row.get::<u64, _>("thumbnail_size").unwrap_or_default();
            let thumbnail_metadata = fs::metadata(import_staging_asset_path(app, &thumbnail_path)?)
                .map_err(|_| format!("导入暂存缩略图缺失：{file_name}"))?;
            if !thumbnail_metadata.is_file()
                || thumbnail_metadata.len() == 0
                || (thumbnail_size > 0 && thumbnail_metadata.len() != thumbnail_size)
            {
                return Err(format!("导入暂存缩略图无效：{file_name}"));
            }
        }
        *asset_counts.entry(client_item_id).or_default() += 1;
    }
    for row in item_rows {
        let item_type = row_string(&row, "item_type");
        if item_type == "text" {
            continue;
        }
        let client_item_id = row_string(&row, "client_item_id");
        let expected_count = row_opt_string(&row, "source_meta_json")
            .and_then(|value| serde_json::from_str::<serde_json::Value>(&value).ok())
            .and_then(|value| value.get("imageCount").and_then(serde_json::Value::as_u64))
            .unwrap_or(1)
            .max(1);
        let actual_count = asset_counts
            .get(&client_item_id)
            .copied()
            .unwrap_or_default();
        if actual_count < expected_count {
            return Err(format!(
                "导入图片暂存不完整：{client_item_id} 应有 {expected_count} 张，当前 {actual_count} 张"
            ));
        }
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn cleanup_import_session_staging(
    app: AppHandle,
    session_id: u64,
) -> AppResult<serde_json::Value> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    // Cancelled sessions are resumable, so their staged files must remain intact.
    if !matches!(current.status.as_str(), "completed" | "rolled_back") {
        return Err("导入任务尚未结束，暂存文件需要保留以便继续或重试".to_string());
    }
    remove_import_session_staging(&mut conn, &app, session_id)?;
    cleanup_expired_import_staging(&app);
    write_import_audit(
        &mut conn,
        session_id,
        "cleanup_staging",
        None,
        None,
        None,
        None,
    )?;
    Ok(serde_json::json!({ "ok": true }))
}

#[tauri::command]
pub(crate) fn cleanup_import_sessions(
    app: AppHandle,
    statuses: Option<Vec<String>>,
    older_than_days: Option<u64>,
    include_staging: Option<bool>,
) -> AppResult<serde_json::Value> {
    let statuses = normalize_import_cleanup_statuses(statuses);
    let older_than_days = older_than_days.unwrap_or_default();
    let include_staging = include_staging.unwrap_or(true);
    let placeholders = vec!["?"; statuses.len()].join(",");
    let mut where_sql = format!("deleted_at IS NULL AND status IN ({placeholders})");
    let mut params = statuses
        .iter()
        .cloned()
        .map(Value::from)
        .collect::<Vec<_>>();
    if older_than_days > 0 {
        where_sql.push_str(" AND updated_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)");
        params.push(Value::from(older_than_days));
    }

    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let query =
        format!("SELECT id FROM import_sessions WHERE {where_sql} ORDER BY updated_at ASC, id ASC");
    let rows: Vec<Row> = conn
        .exec(query, Params::Positional(params))
        .map_err(|err| format!("无法读取可清理导入任务：{err}"))?;
    let session_ids = rows
        .into_iter()
        .filter_map(|row| row.get::<u64, _>("id"))
        .collect::<Vec<_>>();
    if session_ids.is_empty() {
        return Ok(serde_json::json!({
            "deletedCount": 0,
            "message": "没有可清理的导入任务",
        }));
    }
    let status_placeholders = vec!["?"; statuses.len()].join(",");
    let mut deleted_session_ids = Vec::new();
    for session_id in &session_ids {
        let mut update_params = vec![Value::from(*session_id)];
        update_params.extend(statuses.iter().cloned().map(Value::from));
        conn.exec_drop(
            format!(
                "UPDATE import_sessions SET deleted_at = CURRENT_TIMESTAMP, locked_by = NULL, locked_at = NULL, heartbeat_at = NULL WHERE id = ? AND deleted_at IS NULL AND status IN ({status_placeholders})"
            ),
            Params::Positional(update_params),
        )
        .map_err(|err| format!("无法清理导入任务：{err}"))?;
        if conn.affected_rows() == 0 {
            continue;
        }
        if include_staging {
            remove_import_session_staging(&mut conn, &app, *session_id)?;
        }
        write_import_audit(
            &mut conn,
            *session_id,
            "cleanup_session",
            None,
            None,
            Some(serde_json::json!({
                "statuses": statuses.clone(),
                "olderThanDays": older_than_days,
                "includeStaging": include_staging,
            })),
            None,
        )?;
        deleted_session_ids.push(*session_id);
    }
    let message = if deleted_session_ids.is_empty() {
        "没有可清理的导入任务".to_string()
    } else {
        format!("已清理 {} 个导入任务", deleted_session_ids.len())
    };
    Ok(serde_json::json!({
        "deletedCount": deleted_session_ids.len(),
        "message": message,
    }))
}

#[tauri::command]
pub(crate) fn enqueue_import_session(
    app: AppHandle,
    session_id: u64,
    priority: Option<u64>,
) -> AppResult<ImportSession> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    if matches!(current.status.as_str(), "queued" | "running" | "completed") {
        return Ok(current);
    }
    if !matches!(
        current.status.as_str(),
        "pending" | "preparing" | "paused" | "failed" | "cancelled"
    ) {
        return Err("导入任务状态已变化，请刷新后重试".to_string());
    }
    begin_transaction(&mut conn, "无法开始加入导入队列事务")?;
    let enqueue_result: AppResult<()> = (|| {
        let locked_status = conn
            .exec_first::<String, _, _>(
                "SELECT status FROM import_sessions WHERE id = :id FOR UPDATE",
                params! { "id" => session_id },
            )
            .map_err(|err| format!("无法锁定导入任务：{err}"))?
            .ok_or_else(|| "导入任务不存在".to_string())?;
        if matches!(locked_status.as_str(), "queued" | "running" | "completed") {
            return Ok(());
        }
        if locked_status != current.status {
            return Err("导入任务状态已变化，请刷新后重试".to_string());
        }
        assert_import_session_ready(&app, &mut conn, &current)?;
        conn.exec_drop(
            r#"
        UPDATE import_sessions
        SET status = 'queued',
            priority = :priority,
            pause_requested = 0,
            cancel_requested = 0,
            locked_by = NULL,
            locked_at = NULL,
            heartbeat_at = NULL,
            error_message = NULL,
            next_retry_at = NULL
        WHERE id = :id AND status = :current_status
        "#,
            params! {
                "id" => session_id,
                "priority" => priority.unwrap_or_default(),
                "current_status" => &current.status,
            },
        )
        .map_err(|err| format!("无法加入导入队列：{err}"))?;
        if conn.affected_rows() == 0 {
            return Err("导入任务状态已变化，请刷新后重试".to_string());
        }
        write_import_audit(
            &mut conn,
            session_id,
            "enqueue",
            Some(&current.status),
            Some("queued"),
            None,
            None,
        )?;
        Ok(())
    })();
    match enqueue_result {
        Ok(()) => commit_transaction(&mut conn, "无法提交导入队列任务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    load_import_session(&mut conn, session_id)
}

#[tauri::command]
pub(crate) fn update_import_session_priority(
    app: AppHandle,
    session_id: u64,
    priority: Option<u64>,
) -> AppResult<ImportSession> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    let priority = priority.unwrap_or_default();
    if matches!(current.status.as_str(), "completed" | "rolled_back") {
        return Ok(current);
    }
    conn.exec_drop(
        "UPDATE import_sessions SET priority = :priority WHERE id = :id AND status = :current_status",
        params! { "id" => session_id, "priority" => priority, "current_status" => &current.status },
    )
    .map_err(|err| format!("无法更新导入优先级：{err}"))?;
    if conn.affected_rows() == 0 {
        return load_import_session(&mut conn, session_id);
    }
    write_import_audit(
        &mut conn,
        session_id,
        "update_priority",
        Some(&current.status),
        Some(&current.status),
        Some(serde_json::json!({ "priority": priority })),
        None,
    )?;
    load_import_session(&mut conn, session_id)
}

#[tauri::command]
pub(crate) fn pause_import_session(app: AppHandle, session_id: u64) -> AppResult<ImportSession> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    if matches!(
        current.status.as_str(),
        "completed" | "rolled_back" | "cancelled" | "paused"
    ) {
        return Ok(current);
    }
    conn.exec_drop(
        "UPDATE import_sessions SET status = 'paused', pause_requested = 1, locked_by = NULL, locked_at = NULL, heartbeat_at = NULL WHERE id = :id AND status = :current_status",
        params! { "id" => session_id, "current_status" => &current.status },
    )
    .map_err(|err| format!("无法暂停导入任务：{err}"))?;
    if conn.affected_rows() == 0 {
        return load_import_session(&mut conn, session_id);
    }
    write_import_audit(
        &mut conn,
        session_id,
        "pause",
        Some(&current.status),
        Some("paused"),
        None,
        None,
    )?;
    load_import_session(&mut conn, session_id)
}

#[tauri::command]
pub(crate) fn cancel_import_session(app: AppHandle, session_id: u64) -> AppResult<ImportSession> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    if matches!(
        current.status.as_str(),
        "completed" | "rolled_back" | "cancelled"
    ) {
        return Ok(current);
    }
    conn.exec_drop(
        r#"
        UPDATE import_sessions
        SET status = 'cancelled',
            cancel_requested = 1,
            locked_by = NULL,
            locked_at = NULL,
            heartbeat_at = NULL,
            completed_at = CURRENT_TIMESTAMP
        WHERE id = :id AND status = :current_status
        "#,
        params! { "id" => session_id, "current_status" => &current.status },
    )
    .map_err(|err| format!("无法取消导入任务：{err}"))?;
    if conn.affected_rows() == 0 {
        return load_import_session(&mut conn, session_id);
    }
    write_import_audit(
        &mut conn,
        session_id,
        "cancel",
        Some(&current.status),
        Some("cancelled"),
        None,
        None,
    )?;
    load_import_session(&mut conn, session_id)
}

#[tauri::command]
pub(crate) fn retry_failed_import_items(
    app: AppHandle,
    session_id: u64,
) -> AppResult<ImportSession> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    if !matches!(current.status.as_str(), "failed" | "paused" | "cancelled") {
        return Err("当前导入任务不需要重试".to_string());
    }
    begin_transaction(&mut conn, "无法开始重试导入事务")?;
    let retry_result: AppResult<()> = (|| {
        let locked_status = conn
            .exec_first::<String, _, _>(
                "SELECT status FROM import_sessions WHERE id = :id FOR UPDATE",
                params! { "id" => session_id },
            )
            .map_err(|err| format!("无法锁定导入任务：{err}"))?
            .ok_or_else(|| "导入任务不存在".to_string())?;
        if locked_status != current.status {
            return Err("导入任务状态已变化，请刷新后重试".to_string());
        }
        assert_import_session_ready(&app, &mut conn, &current)?;
        conn.exec_drop(
            "UPDATE import_items SET status = CASE WHEN item_type = 'text' THEN 'draft' ELSE 'uploaded' END, error_message = NULL WHERE session_id = :session_id AND status = 'failed'",
            params! { "session_id" => session_id },
        )
        .map_err(|err| format!("无法重置失败项：{err}"))?;
        if conn.affected_rows() == 0 {
            return Err("当前导入任务没有失败项".to_string());
        }
        conn.exec_drop(
            r#"
            UPDATE import_sessions
            SET status = 'queued',
                failed_count = 0,
                error_message = NULL,
                pause_requested = 0,
                cancel_requested = 0,
                retry_count = retry_count + 1,
                next_retry_at = NULL,
                completed_at = NULL
            WHERE id = :id AND status = :current_status
            "#,
            params! { "id" => session_id, "current_status" => &current.status },
        )
        .map_err(|err| format!("无法重试导入任务：{err}"))?;
        if conn.affected_rows() == 0 {
            return Err("导入任务状态已变化，请刷新后重试".to_string());
        }
        write_import_audit(
            &mut conn,
            session_id,
            "retry_failed",
            Some(&current.status),
            Some("queued"),
            None,
            None,
        )?;
        Ok(())
    })();
    match retry_result {
        Ok(()) => commit_transaction(&mut conn, "无法提交重试导入任务")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    load_import_session(&mut conn, session_id)
}

#[tauri::command]
pub(crate) fn retry_import_item(
    app: AppHandle,
    session_id: u64,
    item_id: u64,
) -> AppResult<ImportSession> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    if !matches!(current.status.as_str(), "failed" | "paused" | "cancelled") {
        return Err("当前导入任务不需要重试".to_string());
    }
    begin_transaction(&mut conn, "无法开始重试导入明细事务")?;
    let retry_result: AppResult<u64> = (|| {
        let locked_status = conn
            .exec_first::<String, _, _>(
                "SELECT status FROM import_sessions WHERE id = :id FOR UPDATE",
                params! { "id" => session_id },
            )
            .map_err(|err| format!("无法锁定导入任务：{err}"))?
            .ok_or_else(|| "导入任务不存在".to_string())?;
        if locked_status != current.status {
            return Err("导入任务状态已变化，请刷新后重试".to_string());
        }
        assert_import_session_ready(&app, &mut conn, &current)?;
        conn.exec_drop(
            r#"
            UPDATE import_items
            SET status = CASE WHEN item_type = 'text' THEN 'draft' ELSE 'uploaded' END,
                error_message = NULL
            WHERE session_id = :session_id AND id = :item_id AND status = 'failed'
            "#,
            params! { "session_id" => session_id, "item_id" => item_id },
        )
        .map_err(|err| format!("无法重置失败项：{err}"))?;
        if conn.affected_rows() == 0 {
            return Err("该失败项已不存在或不需要重试".to_string());
        }
        let failed_count = conn
            .exec_first::<Option<u64>, _, _>(
                "SELECT COUNT(*) AS failed_count FROM import_items WHERE session_id = :session_id AND status = 'failed'",
                params! { "session_id" => session_id },
            )
            .map_err(|err| format!("无法统计失败项：{err}"))?
            .flatten()
            .unwrap_or(0);
        conn.exec_drop(
            r#"
            UPDATE import_sessions
            SET status = 'queued',
                failed_count = :failed_count,
                error_message = CASE WHEN :failed_count_for_error = 0 THEN NULL ELSE error_message END,
                pause_requested = 0,
                cancel_requested = 0,
                retry_count = retry_count + 1,
                next_retry_at = NULL,
                completed_at = NULL
            WHERE id = :id AND status = :current_status
            "#,
            params! {
                "id" => session_id,
                "failed_count" => failed_count,
                "failed_count_for_error" => failed_count,
                "current_status" => &current.status,
            },
        )
        .map_err(|err| format!("无法重试导入明细：{err}"))?;
        if conn.affected_rows() == 0 {
            return Err("导入任务状态已变化，请刷新后重试".to_string());
        }
        write_import_audit(
            &mut conn,
            session_id,
            "retry_item",
            Some(&current.status),
            Some("queued"),
            None,
            None,
        )?;
        Ok(failed_count)
    })();
    match retry_result {
        Ok(_) => commit_transaction(&mut conn, "无法提交重试导入明细")?,
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    }
    load_import_session(&mut conn, session_id)
}

fn heartbeat_import_lease(
    conn: &mut PooledConn,
    session_id: u64,
    worker_id: &str,
) -> AppResult<()> {
    conn.exec_drop(
        r#"
        UPDATE import_sessions
        SET heartbeat_at = CURRENT_TIMESTAMP,
            started_at = COALESCE(started_at, CURRENT_TIMESTAMP)
        WHERE id = :id AND status = 'running' AND locked_by = :worker_id
        "#,
        params! { "id" => session_id, "worker_id" => worker_id },
    )
    .map_err(|err| format!("无法更新导入队列心跳：{err}"))?;
    let owns_lease = conn.affected_rows() > 0
        || conn
            .exec_first::<u8, _, _>(
                "SELECT 1 FROM import_sessions WHERE id = :id AND status = 'running' AND locked_by = :worker_id LIMIT 1",
                params! { "id" => session_id, "worker_id" => worker_id },
            )
            .map_err(|err| format!("无法校验导入队列执行权：{err}"))?
            .is_some();
    if !owns_lease {
        return Err("导入任务执行权已变化，当前批次已停止".to_string());
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn commit_import_session(
    app: AppHandle,
    session_id: u64,
    client_item_ids: Option<Vec<String>>,
    auto_deduplicate: Option<bool>,
    default_group_id: Option<u64>,
    request_id: Option<String>,
) -> AppResult<serde_json::Value> {
    let _ = (
        app,
        session_id,
        client_item_ids,
        auto_deduplicate,
        default_group_id,
        request_id,
    );
    Err("导入保存只能由后台队列执行，请先将任务加入队列".to_string())
}

fn commit_import_session_with_lease(
    app: AppHandle,
    session_id: u64,
    client_item_ids: Option<Vec<String>>,
    auto_deduplicate: Option<bool>,
    default_group_id: Option<u64>,
    request_id: Option<String>,
    expected_worker_id: &str,
) -> AppResult<serde_json::Value> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let session = load_import_session(&mut conn, session_id)?;
    if session.status != "running" || session.locked_by.as_deref() != Some(expected_worker_id) {
        return Err("导入任务执行权已变化，当前批次已停止".to_string());
    }
    let queue_worker_id = expected_worker_id.to_string();
    let default_group_id = default_group_id.or(session.target_group_id);
    let requested_ids = client_item_ids
        .unwrap_or_default()
        .into_iter()
        .map(|id| id.trim().chars().take(120).collect::<String>())
        .filter(|id| !id.is_empty())
        .collect::<Vec<_>>();
    let request_id = normalize_client_request_id(
        request_id.or_else(|| Some(format!("{}-commit", session.session_key))),
    )?;
    let filter = if requested_ids.is_empty() {
        String::new()
    } else {
        let values = requested_ids
            .iter()
            .map(|id| format!("'{}'", id.replace('\'', "''")))
            .collect::<Vec<_>>()
            .join(",");
        format!(" AND client_item_id IN ({values})")
    };
    let item_rows: Vec<Row> = conn
        .query(format!(
            r#"
            SELECT
                *,
                DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM import_items
            WHERE session_id = {session_id}
                AND status IN ('draft', 'rendered', 'compressed', 'uploaded')
                {filter}
            ORDER BY sort_order ASC, id ASC
            "#
        ))
        .map_err(|err| format!("无法读取导入明细：{err}"))?;
    if item_rows.is_empty() {
        return Ok(serde_json::json!({
            "message": "没有需要继续保存的导入项",
            "data": app_data(&app, default_group_id),
            "savedItems": [],
            "skippedItems": [],
            "failedItems": [],
            "savedCount": session.saved_count,
            "skippedCount": session.skipped_count,
            "failedCount": session.failed_count,
        }));
    }
    let items = item_rows
        .into_iter()
        .map(import_item_from_row)
        .collect::<Vec<_>>();
    let item_client_ids = items
        .iter()
        .map(|item| item.client_item_id.clone())
        .collect::<Vec<_>>();
    let assets_by_client_id = load_import_assets(&mut conn, session_id, &item_client_ids)?;
    let target_group_ids = items
        .iter()
        .filter_map(|item| item.target_group_id.or(default_group_id))
        .collect::<HashSet<_>>();
    for group_id in &target_group_ids {
        if !group_exists(&mut conn, *group_id)? {
            return Err(format!("目标素材库不存在：{group_id}"));
        }
    }
    let mut seen_by_group = HashMap::new();
    for group_id in &target_group_ids {
        let hashes: Vec<String> = conn
            .exec_map(
                "SELECT content_hash FROM material_items WHERE group_id = :group_id AND content_hash IS NOT NULL AND deleted_at IS NULL",
                params! { "group_id" => group_id },
                |hash| hash,
            )
            .map_err(|err| format!("无法读取已有素材哈希：{err}"))?;
        seen_by_group.insert(*group_id, hashes.into_iter().collect::<HashSet<_>>());
    }

    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let upload_dir = material_upload_dir(&app)?;
    let mut written_paths = Vec::new();
    let mut saved_items = Vec::new();
    let mut skipped_items = Vec::new();
    let mut failed_items = Vec::new();
    let mut committed = false;
    let mut lease_conn = mysql_conn(&config)?;
    heartbeat_import_lease(&mut lease_conn, session_id, &queue_worker_id)?;
    conn.query_drop("START TRANSACTION")
        .map_err(|err| format!("无法开始导入提交：{err}"))?;
    let save_result: AppResult<()> = (|| {
        for item in &items {
            heartbeat_import_lease(&mut lease_conn, session_id, &queue_worker_id)?;
            let savepoint = format!("import_item_{}", item.id);
            conn.query_drop(format!("SAVEPOINT {savepoint}"))
                .map_err(|err| format!("无法创建导入明细回滚点：{err}"))?;
            let mut item_written_paths = Vec::new();
            let item_result: AppResult<()> = (|| {
                let target_group_id = item
                    .target_group_id
                    .or(default_group_id)
                    .ok_or_else(|| "导入项缺少目标素材库".to_string())?;
                let assets = assets_by_client_id
                    .get(&item.client_item_id)
                    .cloned()
                    .unwrap_or_default();
                if item.item_type != "text" && assets.is_empty() {
                    return Err("图片暂存文件缺失，请重新导入该项".to_string());
                }
                let text = item
                    .text_content
                    .as_deref()
                    .unwrap_or(&item.text_preview)
                    .trim()
                    .to_string();
                if text.is_empty() && assets.is_empty() {
                    conn.exec_drop(
                        "UPDATE import_items SET status = 'skipped', error_message = NULL WHERE id = :id",
                        params! { "id" => item.id },
                    )
                    .map_err(|err| format!("无法更新导入明细：{err}"))?;
                    skipped_items.push(serde_json::json!({
                        "clientItemId": item.client_item_id,
                        "status": "skipped",
                        "targetGroupId": target_group_id,
                    }));
                    return Ok(());
                }
                let image_hashes = assets
                    .iter()
                    .map(|asset| asset.content_hash.clone())
                    .collect::<Vec<_>>();
                let content_hash = sha256_hex(
                    serde_json::json!({ "text": text, "imageHashes": image_hashes })
                        .to_string()
                        .as_bytes(),
                );
                if auto_deduplicate.unwrap_or(true)
                    && seen_by_group
                        .get(&target_group_id)
                        .map(|seen| seen.contains(&content_hash))
                        .unwrap_or(false)
                {
                    conn.exec_drop(
                        "UPDATE import_items SET status = 'skipped', error_message = NULL WHERE id = :id",
                        params! { "id" => item.id },
                    )
                    .map_err(|err| format!("无法更新导入明细：{err}"))?;
                    skipped_items.push(serde_json::json!({
                        "clientItemId": item.client_item_id,
                        "status": "skipped",
                        "targetGroupId": target_group_id,
                    }));
                    return Ok(());
                }
                let image_names = assets
                    .iter()
                    .map(|asset| asset.file_name.clone())
                    .collect::<Vec<_>>();
                let title = material_title_from_names(
                    optional_title(Some(item.title.clone())),
                    &text,
                    &image_names,
                );
                let value = if text.is_empty() {
                    image_names.join("\n")
                } else {
                    text.clone()
                };
                let item_type = material_item_type(&text, assets.len()).to_string();
                let mut tags = item.tags.clone();
                tags.extend(import_source_tags(&item.source_meta));
                let normalized_tags =
                    normalize_backup_tags(&tags, &[title.as_deref().unwrap_or(""), value.as_str()]);
                let tags_json =
                    serde_json::to_string(&normalized_tags).unwrap_or_else(|_| "[]".to_string());
                let source_meta = serde_json::json!({
                    "source": item.source_meta.clone().unwrap_or(serde_json::Value::Null),
                    "importSessionId": session_id,
                    "importSessionKey": session.session_key.clone(),
                    "sourceFileName": session.source_file_name.clone(),
                });
                let request_hash = request_id.as_ref().map(|_| {
                    sha256_hex(
                        serde_json::json!({
                            "sessionId": session_id,
                            "targetGroupId": target_group_id,
                            "clientItemId": item.client_item_id,
                            "contentHash": content_hash,
                        })
                        .to_string()
                        .as_bytes(),
                    )
                });
                let insert_result = conn.exec_drop(
                    "INSERT INTO material_items (group_id, item_type, title, value, tags_json, enabled, weight, content_hash, source_meta_json, import_session_id, client_request_id, client_request_hash, client_request_index) VALUES (:group_id, :item_type, :title, :value, :tags_json, 1, 1, :content_hash, :source_meta_json, :import_session_id, :client_request_id, :client_request_hash, :client_request_index)",
                    params! {
                        "group_id" => target_group_id,
                        "item_type" => &item_type,
                        "title" => &title,
                        "value" => &value,
                        "tags_json" => &tags_json,
                        "content_hash" => &content_hash,
                        "source_meta_json" => source_meta.to_string(),
                        "import_session_id" => session_id,
                        "client_request_id" => request_id.as_deref(),
                        "client_request_hash" => request_hash.as_deref(),
                        "client_request_index" => request_id.as_ref().map(|_| item.sort_order),
                    },
                );
                let mut existing_request = false;
                let item_id = match insert_result {
                    Ok(()) => conn.last_insert_id(),
                    Err(mysql::Error::MySqlError(err)) if err.code == 1062 => {
                        existing_request = true;
                        conn.exec_first::<u64, _, _>(
                            "SELECT id
	                             FROM material_items
	                             WHERE client_request_id = :request_id
	                               AND client_request_index = :request_index
	                               AND client_request_hash = :request_hash
	                               AND import_session_id = :import_session_id
	                               AND deleted_at IS NULL
	                             LIMIT 1",
                            params! {
                                "request_id" => request_id.as_deref(),
                                "request_index" => item.sort_order,
                                "request_hash" => request_hash.as_deref(),
                                "import_session_id" => session_id,
                            },
                        )
                        .map_err(|err| format!("无法读取已保存素材：{err}"))?
                        .ok_or_else(|| "保存请求编号已被不同内容使用".to_string())?
                    }
                    Err(err) => return Err(format!("无法保存导入素材：{err}")),
                };
                if !existing_request {
                    for (image_index, asset) in assets.iter().enumerate() {
                        heartbeat_import_lease(&mut lease_conn, session_id, &queue_worker_id)?;
                        let bytes =
                            fs::read(import_staging_asset_path(&app, &asset.staging_file_path)?)
                                .map_err(|err| {
                                    format!("无法读取暂存图片 {}：{err}", asset.file_name)
                                })?;
                        if bytes.is_empty() {
                            return Err(format!("暂存图片为空：{}", asset.file_name));
                        }
                        if bytes.len() > MAX_IMAGE_BYTES {
                            return Err(format!("图片超过 10MB：{}", asset.file_name));
                        }
                        let content_hash = if asset.content_hash.is_empty() {
                            sha256_hex(&bytes)
                        } else {
                            asset.content_hash.clone()
                        };
                        let extension = image_extension(&asset.mime_type)?;
                        let stored_name = format!(
                            "{}-{timestamp}-{}-{}{}",
                            &content_hash[..24],
                            item.sort_order,
                            image_index,
                            extension
                        );
                        let absolute_path = upload_dir.join(&stored_name);
                        fs::write(&absolute_path, &bytes)
                            .map_err(|err| format!("无法保存图片 {}：{err}", asset.file_name))?;
                        item_written_paths.push(absolute_path);
                        let mut thumbnail_path: Option<String> = None;
                        let mut thumbnail_mime_type: Option<String> = None;
                        let mut thumbnail_size = 0_u64;
                        if let (Some(staging_path), Some(mime_type)) = (
                            asset.thumbnail_staging_file_path.as_ref(),
                            asset.thumbnail_mime_type.as_ref(),
                        ) {
                            let thumbnail_bytes =
                                fs::read(import_staging_asset_path(&app, staging_path)?).map_err(
                                    |err| format!("无法读取暂存缩略图 {}：{err}", asset.file_name),
                                )?;
                            if !thumbnail_bytes.is_empty() {
                                let thumbnail_hash = sha256_hex(&thumbnail_bytes);
                                let thumbnail_extension = image_extension(mime_type)?;
                                let thumbnail_name = format!(
                                    "{}-{timestamp}-{}-{}-thumb{}",
                                    &thumbnail_hash[..24],
                                    item.sort_order,
                                    image_index,
                                    thumbnail_extension
                                );
                                let thumbnail_absolute_path = upload_dir.join(&thumbnail_name);
                                fs::write(&thumbnail_absolute_path, &thumbnail_bytes).map_err(
                                    |err| format!("无法保存缩略图 {}：{err}", asset.file_name),
                                )?;
                                item_written_paths.push(thumbnail_absolute_path);
                                thumbnail_path =
                                    Some(format!("uploads/materials/{thumbnail_name}"));
                                thumbnail_mime_type = Some(mime_type.clone());
                                thumbnail_size = thumbnail_bytes.len() as u64;
                            }
                        }
                        conn.exec_drop(
                            "INSERT INTO material_assets (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash, source_meta_json, sort_order, thumbnail_path, thumbnail_mime_type, thumbnail_size) VALUES (:item_id, 'image', :file_name, :file_path, :mime_type, :file_size, :content_hash, :source_meta_json, :sort_order, :thumbnail_path, :thumbnail_mime_type, :thumbnail_size)",
                            params! {
                                "item_id" => item_id,
                                "file_name" => asset.file_name.trim(),
                                "file_path" => format!("uploads/materials/{stored_name}"),
                                "mime_type" => &asset.mime_type,
                                "file_size" => bytes.len() as u64,
                                "content_hash" => &content_hash,
                                "source_meta_json" => json_text(asset_source_meta(&item.source_meta, image_index)),
                                "sort_order" => asset.sort_order,
                                "thumbnail_path" => thumbnail_path,
                                "thumbnail_mime_type" => thumbnail_mime_type,
                                "thumbnail_size" => thumbnail_size,
                            },
                        )
                        .map_err(|err| format!("无法保存图片记录：{err}"))?;
                    }
                    sync_item_tags(&mut conn, "material", item_id, &normalized_tags)?;
                }
                conn.exec_drop(
                    "UPDATE import_items SET status = 'saved', material_item_id = :material_item_id, target_group_id = :target_group_id, error_message = NULL WHERE id = :id",
                    params! {
                        "material_item_id" => item_id,
                        "target_group_id" => target_group_id,
                        "id" => item.id,
                    },
                )
                .map_err(|err| format!("无法更新导入明细：{err}"))?;
                seen_by_group
                    .entry(target_group_id)
                    .or_insert_with(HashSet::new)
                    .insert(content_hash.clone());
                saved_items.push(serde_json::json!({
                    "clientItemId": item.client_item_id,
                    "materialItemId": item_id,
                    "status": "saved",
                    "targetGroupId": target_group_id,
                }));
                Ok(())
            })();
            match item_result {
                Ok(()) => {
                    conn.query_drop(format!("RELEASE SAVEPOINT {savepoint}"))
                        .map_err(|err| format!("无法释放导入明细回滚点：{err}"))?;
                    written_paths.extend(item_written_paths);
                }
                Err(err) => {
                    let _ = conn.query_drop(format!("ROLLBACK TO SAVEPOINT {savepoint}"));
                    let _ = conn.query_drop(format!("RELEASE SAVEPOINT {savepoint}"));
                    for path in item_written_paths {
                        let _ = fs::remove_file(path);
                    }
                    conn.exec_drop(
                        "UPDATE import_items SET status = 'failed', error_message = :error_message, retry_count = retry_count + 1 WHERE id = :id",
                        params! {
                            "error_message" => err.chars().take(2000).collect::<String>(),
                            "id" => item.id,
                        },
                    )
                    .map_err(|update_err| format!("无法更新导入失败项：{update_err}"))?;
                    failed_items.push(serde_json::json!({
                        "clientItemId": item.client_item_id,
                        "status": "failed",
                        "errorMessage": err,
                    }));
                }
            }
        }
        let count_row = conn
            .exec_first::<Row, _, _>(
                r#"
                SELECT
                    SUM(status = 'saved') AS saved_count,
                    SUM(status = 'skipped') AS skipped_count,
                    SUM(status = 'failed') AS failed_count,
                    MAX(CASE WHEN status = 'failed' THEN error_message END) AS failure_message,
                    SUM(status IN ('draft', 'rendered', 'compressed', 'uploaded')) AS processable_count,
                    SUM(status NOT IN ('saved', 'skipped', 'rolled_back')) AS remaining_count
                FROM import_items
                WHERE session_id = :session_id
                "#,
                params! { "session_id" => session_id },
            )
            .map_err(|err| format!("无法统计导入任务：{err}"))?
            .ok_or_else(|| "导入任务不存在".to_string())?;
        let saved_count = count_row
            .get::<Option<u64>, _>("saved_count")
            .flatten()
            .unwrap_or(0);
        let skipped_count = count_row
            .get::<Option<u64>, _>("skipped_count")
            .flatten()
            .unwrap_or(0);
        let failed_count = count_row
            .get::<Option<u64>, _>("failed_count")
            .flatten()
            .unwrap_or(0);
        let failure_message = failed_items
            .first()
            .and_then(|item| item.get("errorMessage"))
            .and_then(serde_json::Value::as_str)
            .map(ToString::to_string)
            .or_else(|| row_opt_string(&count_row, "failure_message"));
        let processable_count = count_row
            .get::<Option<u64>, _>("processable_count")
            .flatten()
            .unwrap_or(0);
        let remaining_count = count_row
            .get::<Option<u64>, _>("remaining_count")
            .flatten()
            .unwrap_or(0);
        let next_status = if processable_count > 0 && failed_items.is_empty() {
            "running"
        } else if failed_count > 0 {
            "failed"
        } else {
            "completed"
        };
        conn.exec_drop(
            r#"
            UPDATE import_sessions
            SET status = :status,
                uploaded_count = GREATEST(uploaded_count, :uploaded_count),
                saved_count = :saved_count,
                skipped_count = :skipped_count,
                failed_count = :failed_count,
                checkpoint_json = :checkpoint_json,
                error_message = :error_message,
                locked_by = CASE WHEN :status_for_lock = 'running' THEN locked_by ELSE NULL END,
                locked_at = CASE WHEN :status_for_lock = 'running' THEN locked_at ELSE NULL END,
                heartbeat_at = CASE WHEN :status_for_lock = 'running' THEN heartbeat_at ELSE NULL END,
                completed_at = CASE WHEN :status_for_complete IN ('completed', 'failed') THEN CURRENT_TIMESTAMP ELSE completed_at END
            WHERE id = :id
              AND status = 'running'
              AND locked_by = :lease_guard
            "#,
            params! {
                "status" => next_status,
                "uploaded_count" => saved_count + skipped_count + failed_count,
                "saved_count" => saved_count,
                "skipped_count" => skipped_count,
                "failed_count" => failed_count,
                "checkpoint_json" => serde_json::json!({
                    "savedCount": saved_count,
                    "skippedCount": skipped_count,
                    "failedCount": failed_count,
                    "remainingCount": remaining_count,
                }).to_string(),
                "error_message" => failure_message.as_deref(),
                "status_for_lock" => next_status,
                "status_for_complete" => next_status,
                "id" => session_id,
                "lease_guard" => &queue_worker_id,
            },
        )
        .map_err(|err| format!("无法更新导入任务：{err}"))?;
        if conn.affected_rows() == 0 {
            return Err("导入任务执行权已变化，当前批次已回滚".to_string());
        }
        if !saved_items.is_empty() {
            let item_ids = saved_items
                .iter()
                .filter_map(|item| {
                    item.get("materialItemId")
                        .and_then(serde_json::Value::as_u64)
                })
                .collect::<Vec<_>>();
            write_operation_journal(
                &mut conn,
                "commit_import_session",
                "material_item",
                &format!("导入保存 {} 条素材", saved_items.len()),
                Some(serde_json::json!({
                    "sessionId": session_id,
                    "sessionKey": session.session_key.clone(),
                })),
                None,
                Some(serde_json::json!({ "itemIds": item_ids })),
            )?;
        }
        write_import_audit(
            &mut conn,
            session_id,
            "commit",
            Some(&session.status),
            Some(next_status),
            Some(serde_json::json!({
                "requestedCount": items.len(),
                "savedCount": saved_items.len(),
                "skippedCount": skipped_items.len(),
                "failedCount": failed_items.len(),
            })),
            None,
        )?;
        conn.query_drop("COMMIT")
            .map_err(|err| format!("无法提交导入任务：{err}"))?;
        committed = true;
        if next_status == "completed" {
            let _ = remove_import_session_staging(&mut conn, &app, session_id);
        }
        Ok(())
    })();

    if let Err(err) = save_result {
        if !committed {
            let rolled_back = conn.query_drop("ROLLBACK").is_ok();
            if rolled_back {
                for path in &written_paths {
                    let _ = fs::remove_file(path);
                }
            }
        }
        return Err(err);
    }
    let message = if failed_items.is_empty() {
        format!(
            "已保存 {} 条，跳过 {} 条",
            saved_items.len(),
            skipped_items.len()
        )
    } else {
        format!(
            "已保存 {} 条，跳过 {} 条，失败 {} 条",
            saved_items.len(),
            skipped_items.len(),
            failed_items.len()
        )
    };
    let saved_count = saved_items.len() as u64;
    let skipped_count = skipped_items.len() as u64;
    let failed_count = failed_items.len() as u64;
    Ok(serde_json::json!({
        "message": message,
        "data": app_data(&app, default_group_id),
        "savedItems": saved_items,
        "skippedItems": skipped_items,
        "failedItems": failed_items,
        "savedCount": saved_count,
        "skippedCount": skipped_count,
        "failedCount": failed_count,
    }))
}

fn recover_stale_import_sessions(conn: &mut PooledConn) -> AppResult<()> {
    let worker_id = import_queue_worker_id();
    conn.exec_drop(
        r#"
        UPDATE import_sessions
        SET status = 'queued',
            locked_by = NULL,
            locked_at = NULL,
            heartbeat_at = NULL,
            error_message = '导入队列心跳超时，已自动恢复排队',
            retry_count = retry_count + 1
        WHERE status = 'running'
            AND (
                (heartbeat_at IS NOT NULL AND heartbeat_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL :stale_seconds SECOND))
                OR (heartbeat_at IS NULL AND locked_at IS NOT NULL AND locked_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL :stale_seconds_fallback SECOND))
                OR locked_by = :worker_id
            )
        "#,
        params! {
            "stale_seconds" => IMPORT_QUEUE_STALE_SECS,
            "stale_seconds_fallback" => IMPORT_QUEUE_STALE_SECS,
            "worker_id" => worker_id,
        },
    )
    .map_err(|err| format!("无法恢复超时导入任务：{err}"))
}

fn claim_queued_import_session(app: &AppHandle) -> AppResult<Option<ImportSession>> {
    let config = read_db_config(app);
    let mut conn = mysql_conn(&config)?;
    recover_stale_import_sessions(&mut conn)?;
    let row: Option<Row> = conn
        .exec_first(
            r#"
            SELECT
                s.*,
                g.name AS target_group_name,
                DATE_FORMAT(s.started_at, '%Y-%m-%d %H:%i:%s') AS started_at,
                DATE_FORMAT(s.completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at,
                DATE_FORMAT(s.locked_at, '%Y-%m-%d %H:%i:%s') AS locked_at,
                DATE_FORMAT(s.heartbeat_at, '%Y-%m-%d %H:%i:%s') AS heartbeat_at,
                DATE_FORMAT(s.next_retry_at, '%Y-%m-%d %H:%i:%s') AS next_retry_at,
                DATE_FORMAT(s.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at,
                DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
                DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
            FROM import_sessions s
            LEFT JOIN material_groups g ON g.id = s.target_group_id
            WHERE s.status = 'queued'
                AND s.pause_requested = 0
                AND s.cancel_requested = 0
                AND (s.next_retry_at IS NULL OR s.next_retry_at <= CURRENT_TIMESTAMP)
            ORDER BY s.priority DESC, s.updated_at ASC, s.id ASC
            LIMIT 1
            "#,
            (),
        )
        .map_err(|err| format!("无法读取导入队列：{err}"))?;
    let Some(row) = row else {
        return Ok(None);
    };
    let session = import_session_from_row(row);
    let worker_id = import_queue_worker_id();
    conn.exec_drop(
        r#"
        UPDATE import_sessions
        SET status = 'running',
            locked_by = :worker_id,
            locked_at = CURRENT_TIMESTAMP,
            heartbeat_at = CURRENT_TIMESTAMP,
            started_at = COALESCE(started_at, CURRENT_TIMESTAMP)
        WHERE id = :id AND status = 'queued'
        "#,
        params! { "id" => session.id, "worker_id" => worker_id },
    )
    .map_err(|err| format!("无法领取导入任务：{err}"))?;
    if conn.affected_rows() == 0 {
        return Ok(None);
    }
    Ok(Some(session))
}

fn next_queued_import_batch(
    app: &AppHandle,
    session_id: u64,
    worker_id: &str,
    limit: u64,
) -> AppResult<Option<(ImportSession, Vec<String>)>> {
    let config = read_db_config(app);
    let mut conn = mysql_conn(&config)?;
    let session = load_import_session(&mut conn, session_id)?;
    let controls: Option<Row> = conn
        .exec_first(
            "SELECT pause_requested, cancel_requested FROM import_sessions WHERE id = :id LIMIT 1",
            params! { "id" => session_id },
        )
        .map_err(|err| format!("无法读取导入控制状态：{err}"))?;
    let pause_requested = controls
        .as_ref()
        .and_then(|row| row.get::<u64, _>("pause_requested"))
        .unwrap_or(0);
    let cancel_requested = controls
        .as_ref()
        .and_then(|row| row.get::<u64, _>("cancel_requested"))
        .unwrap_or(0);
    if cancel_requested > 0 {
        conn.exec_drop(
            "UPDATE import_sessions SET status = 'cancelled', locked_by = NULL, locked_at = NULL, completed_at = CURRENT_TIMESTAMP WHERE id = :id",
            params! { "id" => session_id },
        )
        .map_err(|err| format!("无法取消导入任务：{err}"))?;
        return Ok(None);
    }
    if pause_requested > 0 {
        conn.exec_drop(
            "UPDATE import_sessions SET status = 'paused', locked_by = NULL, locked_at = NULL WHERE id = :id",
            params! { "id" => session_id },
        )
        .map_err(|err| format!("无法暂停导入任务：{err}"))?;
        return Ok(None);
    }
    conn.exec_drop(
        "UPDATE import_sessions SET heartbeat_at = CURRENT_TIMESTAMP WHERE id = :id AND status = 'running' AND locked_by = :worker_id",
        params! { "id" => session_id, "worker_id" => worker_id },
    )
    .map_err(|err| format!("无法更新导入队列心跳：{err}"))?;
    let owns_lease = conn.affected_rows() > 0
        || conn
            .exec_first::<u8, _, _>(
                "SELECT 1 FROM import_sessions WHERE id = :id AND status = 'running' AND locked_by = :worker_id LIMIT 1",
                params! { "id" => session_id, "worker_id" => worker_id },
            )
            .map_err(|err| format!("无法校验导入队列执行权：{err}"))?
            .is_some();
    if !owns_lease {
        return Ok(None);
    }
    let client_item_ids: Vec<String> = conn
        .exec_map(
            r#"
            SELECT client_item_id
            FROM import_items
            WHERE session_id = :session_id
                AND status IN ('draft', 'rendered', 'compressed', 'uploaded')
            ORDER BY sort_order ASC, id ASC
            LIMIT :limit
            "#,
            params! { "session_id" => session_id, "limit" => limit },
            |client_item_id| client_item_id,
        )
        .map_err(|err| format!("无法读取导入批次：{err}"))?;
    if client_item_ids.is_empty() {
        conn.exec_drop(
            r#"
            UPDATE import_sessions s
            SET status = CASE
                    WHEN EXISTS (
                        SELECT 1 FROM import_items failed
                        WHERE failed.session_id = s.id AND failed.status = 'failed'
                    ) THEN 'failed'
                    ELSE 'completed'
                END,
                failed_count = (
                    SELECT COUNT(*) FROM import_items failed
                    WHERE failed.session_id = s.id AND failed.status = 'failed'
                ),
                error_message = CASE
                    WHEN EXISTS (
                        SELECT 1 FROM import_items failed
                        WHERE failed.session_id = s.id AND failed.status = 'failed'
                    ) THEN COALESCE(error_message, '部分导入项失败，可在任务报告中单独重试')
                    ELSE NULL
                END,
                locked_by = NULL,
                locked_at = NULL,
                heartbeat_at = NULL,
                completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP)
            WHERE s.id = :id
                AND s.status = 'running'
                AND s.locked_by = :worker_id
                AND NOT EXISTS (
                    SELECT 1
                    FROM import_items ii
                    WHERE ii.session_id = s.id
                        AND ii.status IN ('draft', 'rendered', 'compressed', 'uploaded')
                )
            "#,
            params! { "id" => session_id, "worker_id" => worker_id },
        )
        .map_err(|err| format!("无法完成空导入任务：{err}"))?;
        Ok(None)
    } else {
        Ok(Some((session, client_item_ids)))
    }
}

fn commit_queued_import_session(
    app: AppHandle,
    session: ImportSession,
    worker_id: &str,
) -> AppResult<()> {
    loop {
        let Some((latest, client_item_ids)) =
            next_queued_import_batch(&app, session.id, worker_id, IMPORT_QUEUE_BATCH_LIMIT)?
        else {
            return Ok(());
        };
        let result = commit_import_session_with_lease(
            app.clone(),
            latest.id,
            Some(client_item_ids),
            Some(true),
            latest.target_group_id,
            Some(format!("{}-commit", latest.session_key)),
            worker_id,
        )?;
        if result
            .get("failedItems")
            .and_then(serde_json::Value::as_array)
            .map(|items| !items.is_empty())
            .unwrap_or(false)
        {
            return Ok(());
        }
    }
}

fn transient_import_queue_error(message: &str) -> bool {
    let normalized = message.to_lowercase();
    [
        "connection reset",
        "connection refused",
        "connection closed",
        "connection error",
        "could not connect",
        "server has gone away",
        "server disconnected",
        "lost connection",
        "broken pipe",
        "temporarily unavailable",
        "timed out",
        "timeout",
        "deadlock",
        "lock wait timeout",
        "连接中断",
        "连接超时",
        "数据库暂时不可用",
    ]
    .iter()
    .any(|pattern| normalized.contains(pattern))
}

fn fail_native_import_session(
    conn: &mut PooledConn,
    session_id: u64,
    worker_id: &str,
    error: &str,
) -> AppResult<()> {
    let retry_count = conn
        .exec_first::<u64, _, _>(
            "SELECT retry_count FROM import_sessions WHERE id = :id AND status = 'running' AND locked_by = :worker_id LIMIT 1",
            params! { "id" => session_id, "worker_id" => worker_id },
        )
        .map_err(|err| format!("无法读取导入重试状态：{err}"))?;
    let Some(retry_count) = retry_count else {
        return Ok(());
    };
    let next_retry_count = retry_count.saturating_add(1);
    let retryable =
        transient_import_queue_error(error) && next_retry_count <= IMPORT_QUEUE_MAX_RETRIES;
    let next_status = if retryable { "queued" } else { "failed" };
    let retry_delay_seconds = if retryable {
        (5_u64.saturating_mul(2_u64.saturating_pow(next_retry_count.saturating_sub(1) as u32)))
            .min(600)
    } else {
        0
    };
    conn.exec_drop(
        r#"
        UPDATE import_sessions
        SET status = :status,
            error_message = :error_message,
            locked_by = NULL,
            locked_at = NULL,
            heartbeat_at = NULL,
            next_retry_at = CASE
                WHEN :status_for_retry = 'queued'
                THEN DATE_ADD(CURRENT_TIMESTAMP, INTERVAL :retry_delay SECOND)
                ELSE NULL
            END,
            completed_at = CASE WHEN :status_for_complete = 'failed' THEN CURRENT_TIMESTAMP ELSE NULL END,
            retry_count = :retry_count
        WHERE id = :id AND status = 'running' AND locked_by = :worker_id
        "#,
        params! {
            "id" => session_id,
            "worker_id" => worker_id,
            "status" => next_status,
            "status_for_retry" => next_status,
            "status_for_complete" => next_status,
            "error_message" => error.chars().take(2000).collect::<String>(),
            "retry_delay" => retry_delay_seconds,
            "retry_count" => next_retry_count,
        },
    )
    .map_err(|err| format!("无法记录导入失败状态：{err}"))
}

fn run_import_queue_once(app: AppHandle) -> AppResult<()> {
    let Some(session) = claim_queued_import_session(&app)? else {
        return Ok(());
    };
    let session_id = session.id;
    let worker_id = import_queue_worker_id();
    if let Err(err) = commit_queued_import_session(app.clone(), session, worker_id) {
        let config = read_db_config(&app);
        let status_result = mysql_conn(&config).and_then(|mut conn| {
            fail_native_import_session(&mut conn, session_id, worker_id, &err)
        });
        return match status_result {
            Ok(()) => Err(err),
            Err(status_err) => Err(format!("{err}；{status_err}")),
        };
    }
    Ok(())
}

pub(crate) fn start_import_queue(app: AppHandle) {
    let poll_ms = read_u64_env("RTS_IMPORT_QUEUE_POLL_MS", 3000, 50);
    std::thread::spawn(move || loop {
        if let Err(err) = run_import_queue_once(app.clone()) {
            eprintln!("[import-queue] {err}");
        }
        std::thread::sleep(Duration::from_millis(poll_ms));
    });
}

#[tauri::command]
pub(crate) fn upsert_import_items(
    app: AppHandle,
    session_id: u64,
    items: Vec<ImportItemPayload>,
) -> AppResult<CountResult> {
    if items.is_empty() {
        return Ok(CountResult { saved_count: 0 });
    }
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let session = load_import_session(&mut conn, session_id)?;
    if !matches!(session.status.as_str(), "pending" | "preparing") {
        return Err("导入任务已经进入队列，不能覆盖导入明细".to_string());
    }
    begin_transaction(&mut conn, "无法开始保存导入明细事务")?;
    let result: AppResult<u64> = (|| {
        let locked_status = conn
            .exec_first::<String, _, _>(
                "SELECT status FROM import_sessions WHERE id = :id FOR UPDATE",
                params! { "id" => session_id },
            )
            .map_err(|err| format!("无法锁定导入任务：{err}"))?
            .ok_or_else(|| "导入任务不存在".to_string())?;
        if !matches!(locked_status.as_str(), "pending" | "preparing") {
            return Err("导入任务已经进入队列，不能覆盖导入明细".to_string());
        }
        for (index, item) in items.iter().enumerate() {
            let client_item_id =
                normalize_short_label(Some(item.client_item_id.clone()), "item", 120);
            let text_content = if item.text.trim().is_empty() {
                item.text_preview.trim()
            } else {
                item.text.trim()
            };
            let text_preview = import_text_preview(if item.text_preview.trim().is_empty() {
                text_content
            } else {
                item.text_preview.trim()
            });
            let tags_json = serde_json::to_string(&normalize_backup_tags(&item.tags, &[]))
                .unwrap_or_else(|_| "[]".to_string());
            conn.exec_drop(
                r#"
                INSERT INTO import_items
                    (session_id, client_item_id, target_group_id, status, item_type, title, text_preview, text_content,
                     tags_json, source_meta_json, content_hash, perceptual_hash, image_width, image_height,
                     original_size, compressed_size, staging_file_path, material_item_id, error_message,
                     retry_count, sort_order)
                VALUES
                    (:session_id, :client_item_id, :target_group_id, :status, :item_type, :title, :text_preview, :text_content,
                     :tags_json, :source_meta_json, :content_hash, :perceptual_hash, :image_width, :image_height,
                     :original_size, :compressed_size, :staging_file_path, :material_item_id, :error_message,
                     :retry_count, :sort_order)
                ON DUPLICATE KEY UPDATE
                    target_group_id = VALUES(target_group_id),
                    status = VALUES(status),
                    item_type = VALUES(item_type),
                    title = VALUES(title),
                    text_preview = VALUES(text_preview),
                    text_content = VALUES(text_content),
                    tags_json = VALUES(tags_json),
                    source_meta_json = VALUES(source_meta_json),
                    content_hash = VALUES(content_hash),
                    perceptual_hash = VALUES(perceptual_hash),
                    image_width = VALUES(image_width),
                    image_height = VALUES(image_height),
                    original_size = VALUES(original_size),
                    compressed_size = VALUES(compressed_size),
                    staging_file_path = VALUES(staging_file_path),
                    material_item_id = VALUES(material_item_id),
                    error_message = VALUES(error_message),
                    retry_count = VALUES(retry_count),
                    sort_order = VALUES(sort_order)
                "#,
                params! {
                    "session_id" => session_id,
                    "client_item_id" => client_item_id,
                    "target_group_id" => item.target_group_id,
                    "status" => normalize_import_item_status(Some(item.status.clone()), "draft"),
                    "item_type" => normalize_short_label(Some(item.item_type.clone()), "text", 24),
                    "title" => optional_title(item.title.clone()),
                    "text_preview" => if text_preview.is_empty() { None } else { Some(text_preview) },
                    "text_content" => if text_content.is_empty() { None } else { Some(text_content) },
                    "tags_json" => tags_json,
                    "source_meta_json" => json_text(item.source_meta.clone()),
                    "content_hash" => optional_label(Some(item.content_hash.clone())),
                    "perceptual_hash" => optional_label(Some(item.perceptual_hash.clone())),
                    "image_width" => item.image_width,
                    "image_height" => item.image_height,
                    "original_size" => item.original_size,
                    "compressed_size" => item.compressed_size,
                    "staging_file_path" => optional_label(Some(item.staging_file_path.clone())).map(|value| value.chars().take(512).collect::<String>()),
                    "material_item_id" => item.material_item_id,
                    "error_message" => optional_label(Some(item.error_message.clone())).map(|value| value.chars().take(2000).collect::<String>()),
                    "retry_count" => item.retry_count,
                    "sort_order" => if item.sort_order > 0 { item.sort_order } else { index as u64 },
                },
            )
            .map_err(|err| format!("无法保存导入明细：{err}"))?;
        }
        write_import_audit(
            &mut conn,
            session_id,
            "upsert_items",
            None,
            None,
            Some(serde_json::json!({ "count": items.len() })),
            None,
        )?;
        Ok(items.len() as u64)
    })();
    match result {
        Ok(saved_count) => {
            commit_transaction(&mut conn, "无法提交导入明细")?;
            Ok(CountResult { saved_count })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn update_import_session(
    app: AppHandle,
    session_id: u64,
    status: Option<String>,
    prepared_count: Option<u64>,
    uploaded_count: Option<u64>,
    saved_count: Option<u64>,
    skipped_count: Option<u64>,
    failed_count: Option<u64>,
    checkpoint: Option<serde_json::Value>,
    error_message: Option<String>,
) -> AppResult<ImportSession> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let current = load_import_session(&mut conn, session_id)?;
    let next_status = normalize_import_status(status, &current.status);
    if !matches!(current.status.as_str(), "pending" | "preparing") {
        return Ok(current);
    }
    if !matches!(
        next_status.as_str(),
        "pending" | "preparing" | "failed" | "cancelled"
    ) {
        return Err("导入准备接口不能修改后台队列状态".to_string());
    }
    conn.exec_drop(
        r#"
        UPDATE import_sessions
        SET status = :status,
            prepared_count = GREATEST(prepared_count, :prepared_count),
            uploaded_count = GREATEST(uploaded_count, :uploaded_count),
            saved_count = GREATEST(saved_count, :saved_count),
            skipped_count = GREATEST(skipped_count, :skipped_count),
            failed_count = GREATEST(failed_count, :failed_count),
            checkpoint_json = :checkpoint_json,
            error_message = :error_message,
            started_at = CASE WHEN :status_for_start = 'running' AND started_at IS NULL THEN CURRENT_TIMESTAMP ELSE started_at END,
            completed_at = CASE WHEN :status_for_complete IN ('completed', 'cancelled', 'failed', 'rolled_back') THEN CURRENT_TIMESTAMP ELSE completed_at END
        WHERE id = :id AND status = :current_status
        "#,
        params! {
            "id" => session_id,
            "status" => &next_status,
            "prepared_count" => prepared_count.unwrap_or(current.prepared_count),
            "uploaded_count" => uploaded_count.unwrap_or(current.uploaded_count),
            "saved_count" => saved_count.unwrap_or(current.saved_count),
            "skipped_count" => skipped_count.unwrap_or(current.skipped_count),
            "failed_count" => failed_count.unwrap_or(current.failed_count),
            "checkpoint_json" => json_text(checkpoint.or(current.checkpoint.clone())),
            "error_message" => optional_label(error_message).or_else(|| {
                if current.error_message.is_empty() { None } else { Some(current.error_message.clone()) }
            }),
            "status_for_start" => &next_status,
            "status_for_complete" => &next_status,
            "current_status" => &current.status,
        },
    )
    .map_err(|err| format!("无法更新导入任务：{err}"))?;
    if conn.affected_rows() == 0 {
        return load_import_session(&mut conn, session_id);
    }
    write_import_audit(
        &mut conn,
        session_id,
        "update_session",
        Some(&current.status),
        Some(&next_status),
        None,
        None,
    )?;
    load_import_session(&mut conn, session_id)
}

#[tauri::command]
pub(crate) fn update_import_items(
    app: AppHandle,
    session_id: u64,
    items: Vec<ImportItemPayload>,
) -> AppResult<UpdatedCountResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let _ = load_import_session(&mut conn, session_id)?;
    begin_transaction(&mut conn, "无法开始更新导入明细事务")?;
    let result: AppResult<u64> = (|| {
        let mut updated_count = 0;
        for item in items {
            let client_item_id = item
                .client_item_id
                .trim()
                .chars()
                .take(120)
                .collect::<String>();
            if client_item_id.is_empty() {
                continue;
            }
            conn.exec_drop(
                r#"
                UPDATE import_items
                SET status = :status,
                    material_item_id = :material_item_id,
                    target_group_id = COALESCE(:target_group_id, target_group_id),
                    error_message = :error_message,
                    retry_count = retry_count + :retry_delta
                WHERE session_id = :session_id AND client_item_id = :client_item_id
                "#,
                params! {
                    "session_id" => session_id,
                    "client_item_id" => client_item_id,
                    "status" => normalize_import_item_status(Some(item.status), "draft"),
                    "material_item_id" => item.material_item_id,
                    "target_group_id" => item.target_group_id,
                    "error_message" => optional_label(Some(item.error_message)).map(|value| value.chars().take(2000).collect::<String>()),
                    "retry_delta" => item.retry_delta,
                },
            )
            .map_err(|err| format!("无法更新导入明细：{err}"))?;
            updated_count += conn.affected_rows();
        }
        write_import_audit(
            &mut conn,
            session_id,
            "update_items",
            None,
            None,
            Some(serde_json::json!({ "count": updated_count })),
            None,
        )?;
        Ok(updated_count)
    })();
    match result {
        Ok(updated_count) => {
            commit_transaction(&mut conn, "无法提交导入明细更新")?;
            Ok(UpdatedCountResult { updated_count })
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            Err(error)
        }
    }
}

#[tauri::command]
pub(crate) fn rollback_import_session(
    app: AppHandle,
    session_id: u64,
) -> AppResult<MutationResult> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    let session = load_import_session(&mut conn, session_id)?;
    let ids: Vec<u64> = conn
        .exec_map(
            "SELECT material_item_id FROM import_items WHERE session_id = :session_id AND material_item_id IS NOT NULL",
            params! { "session_id" => session_id },
            |id: u64| id,
        )
        .map_err(|err| format!("无法读取导入素材：{err}"))?;
    let ids = unique_ids(ids);
    begin_transaction(&mut conn, "无法开始撤回导入事务")?;
    let result: AppResult<u64> = (|| {
        let mut deleted_count = 0;
        if !ids.is_empty() {
            deleted_count = soft_delete_rows(&mut conn, "material_items", &ids)?;
            write_operation_journal(
                &mut conn,
                "rollback_import_session",
                "material_item",
                &format!("撤回导入 {deleted_count} 条素材"),
                Some(
                    serde_json::json!({ "sessionId": session_id, "sessionKey": session.session_key.clone() }),
                ),
                Some(serde_json::json!({ "itemIds": ids })),
                Some(deleted_after_json()),
            )?;
        }
        conn.exec_drop(
            "UPDATE import_items SET status = 'rolled_back' WHERE session_id = :session_id AND material_item_id IS NOT NULL",
            params! { "session_id" => session_id },
        )
        .map_err(|err| format!("无法更新导入明细：{err}"))?;
        conn.exec_drop(
            "UPDATE import_sessions SET status = 'rolled_back', completed_at = CURRENT_TIMESTAMP WHERE id = :session_id",
            params! { "session_id" => session_id },
        )
        .map_err(|err| format!("无法更新导入任务：{err}"))?;
        write_import_audit(
            &mut conn,
            session_id,
            "rollback",
            Some(&session.status),
            Some("rolled_back"),
            Some(serde_json::json!({ "deletedCount": deleted_count })),
            None,
        )?;
        Ok(deleted_count)
    })();
    let deleted_count = match result {
        Ok(deleted_count) => {
            commit_transaction(&mut conn, "无法提交撤回导入事务")?;
            deleted_count
        }
        Err(error) => {
            rollback_transaction(&mut conn);
            return Err(error);
        }
    };
    remove_import_session_staging(&mut conn, &app, session_id)?;
    Ok(MutationResult {
        message: format!("已撤回 {} 条导入素材", deleted_count),
        data: app_data(&app, session.target_group_id),
    })
}
