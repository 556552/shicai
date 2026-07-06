use super::*;

const CONFIG_TEMPLATE_TYPES: [&str; 3] = ["random", "display", "import"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ConfigTemplate {
    id: u64,
    template_type: String,
    name: String,
    description: Option<String>,
    config: serde_json::Value,
    source_group_id: Option<u64>,
    created_at: Option<String>,
    updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ConfigTemplateMutationResult {
    message: String,
    templates: Vec<ConfigTemplate>,
}

fn normalize_config_template_type(value: String) -> AppResult<String> {
    let template_type = value.trim().to_string();
    if CONFIG_TEMPLATE_TYPES.contains(&template_type.as_str()) {
        Ok(template_type)
    } else {
        Err("模板类型不支持".to_string())
    }
}

fn normalize_config_template_name(value: String) -> AppResult<String> {
    let name = value
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(120)
        .collect::<String>();
    if name.is_empty() {
        Err("模板名称不能为空".to_string())
    } else {
        Ok(name)
    }
}

fn normalize_config_template_description(value: Option<String>) -> Option<String> {
    let description = value
        .unwrap_or_default()
        .trim()
        .chars()
        .take(500)
        .collect::<String>()
        .trim()
        .to_string();
    if description.is_empty() {
        None
    } else {
        Some(description)
    }
}

fn current_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0)
}

fn normalize_config_template_config(
    template_type: &str,
    config: serde_json::Value,
) -> AppResult<serde_json::Value> {
    if template_type == "display" {
        let display_config = serde_json::from_value::<MaterialGroupDisplayConfig>(config)
            .unwrap_or_default();
        return serde_json::to_value(normalize_group_display_config(display_config))
            .map_err(|err| format!("无法整理展示模板：{err}"));
    }
    if config.is_object() {
        Ok(config)
    } else {
        Ok(serde_json::json!({}))
    }
}

fn config_template_from_row(row: Row) -> ConfigTemplate {
    let raw_config = row_string(&row, "config_json");
    let config = serde_json::from_str::<serde_json::Value>(&raw_config)
        .ok()
        .filter(|value| value.is_object())
        .unwrap_or_else(|| serde_json::json!({}));
    ConfigTemplate {
        id: row.get("id").unwrap_or_default(),
        template_type: row_string(&row, "template_type"),
        name: row_string(&row, "name"),
        description: row_opt_string(&row, "description"),
        config,
        source_group_id: row.get::<Option<u64>, _>("source_group_id").flatten(),
        created_at: row_opt_string(&row, "created_at"),
        updated_at: row_opt_string(&row, "updated_at"),
    }
}

fn load_config_templates_from_conn(conn: &mut PooledConn) -> AppResult<Vec<ConfigTemplate>> {
    conn.query_map(
        r#"
        SELECT
            id,
            template_type,
            name,
            description,
            config_json,
            source_group_id,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
        FROM config_templates
        ORDER BY FIELD(template_type, 'random', 'display', 'import'), updated_at DESC, id DESC
        "#,
        config_template_from_row,
    )
    .map_err(|err| format!("无法读取配置模板：{err}"))
}

fn config_template_mutation(
    conn: &mut PooledConn,
    message: &str,
) -> AppResult<ConfigTemplateMutationResult> {
    Ok(ConfigTemplateMutationResult {
        message: message.to_string(),
        templates: load_config_templates_from_conn(conn)?,
    })
}

fn next_config_template_copy_name(
    conn: &mut PooledConn,
    template_type: &str,
    source_name: &str,
) -> AppResult<String> {
    let base_name = source_name
        .trim()
        .split(" 副本")
        .next()
        .unwrap_or("配置模板")
        .chars()
        .take(100)
        .collect::<String>();
    let base_name = if base_name.trim().is_empty() {
        "配置模板".to_string()
    } else {
        base_name.trim().to_string()
    };
    for index in 1..=100 {
        let name = if index == 1 {
            format!("{base_name} 副本")
        } else {
            format!("{base_name} 副本 {index}")
        };
        let existing = conn
            .exec_first::<u64, _, _>(
                "SELECT id FROM config_templates WHERE template_type = :template_type AND name = :name LIMIT 1",
                params! { "template_type" => template_type, "name" => &name },
            )
            .map_err(|err| format!("无法检查模板名称：{err}"))?;
        if existing.is_none() {
            return Ok(name);
        }
    }
    Ok(format!("{base_name} 副本 {}", current_millis()))
}

#[tauri::command]
pub(crate) fn load_config_templates(app: AppHandle) -> AppResult<Vec<ConfigTemplate>> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    run_schema_migrations(&mut conn)?;
    load_config_templates_from_conn(&mut conn)
}

#[tauri::command]
pub(crate) fn save_config_template(
    app: AppHandle,
    template_type: String,
    name: String,
    description: Option<String>,
    config: serde_json::Value,
    source_group_id: Option<u64>,
) -> AppResult<ConfigTemplateMutationResult> {
    let template_type = normalize_config_template_type(template_type)?;
    let name = normalize_config_template_name(name)?;
    let description = normalize_config_template_description(description).filter(|value| !value.is_empty());
    let config = normalize_config_template_config(&template_type, config)?;
    let config_json = serde_json::to_string(&config)
        .map_err(|err| format!("无法保存配置模板：{err}"))?;
    let db_config = read_db_config(&app);
    let mut conn = mysql_conn(&db_config)?;
    run_schema_migrations(&mut conn)?;
    if let Some(group_id) = source_group_id {
        if !group_exists(&mut conn, group_id)? {
            return Err("来源素材库不存在".to_string());
        }
    }
    conn.exec_drop(
        r#"
        INSERT INTO config_templates
            (template_type, name, description, config_json, source_group_id)
        VALUES
            (:template_type, :name, :description, :config_json, :source_group_id)
        ON DUPLICATE KEY UPDATE
            description = VALUES(description),
            config_json = VALUES(config_json),
            source_group_id = VALUES(source_group_id)
        "#,
        params! {
            "template_type" => &template_type,
            "name" => &name,
            "description" => &description,
            "config_json" => &config_json,
            "source_group_id" => source_group_id,
        },
    )
    .map_err(|err| format!("无法保存配置模板：{err}"))?;
    config_template_mutation(&mut conn, "模板已保存")
}

#[tauri::command]
pub(crate) fn copy_config_template(
    app: AppHandle,
    id: u64,
) -> AppResult<ConfigTemplateMutationResult> {
    let db_config = read_db_config(&app);
    let mut conn = mysql_conn(&db_config)?;
    run_schema_migrations(&mut conn)?;
    let row = conn
        .exec_first::<Row, _, _>(
            "SELECT * FROM config_templates WHERE id = :id LIMIT 1",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取配置模板：{err}"))?
        .ok_or_else(|| "模板不存在".to_string())?;
    let template_type = row_string(&row, "template_type");
    let name = next_config_template_copy_name(&mut conn, &template_type, &row_string(&row, "name"))?;
    conn.exec_drop(
        r#"
        INSERT INTO config_templates
            (template_type, name, description, config_json, source_group_id)
        VALUES
            (:template_type, :name, :description, :config_json, :source_group_id)
        "#,
        params! {
            "template_type" => &template_type,
            "name" => &name,
            "description" => row_opt_string(&row, "description"),
            "config_json" => row_string(&row, "config_json"),
            "source_group_id" => row.get::<Option<u64>, _>("source_group_id").flatten(),
        },
    )
    .map_err(|err| format!("无法复制配置模板：{err}"))?;
    config_template_mutation(&mut conn, "模板已复制")
}

#[tauri::command]
pub(crate) fn delete_config_template(
    app: AppHandle,
    id: u64,
) -> AppResult<ConfigTemplateMutationResult> {
    let db_config = read_db_config(&app);
    let mut conn = mysql_conn(&db_config)?;
    run_schema_migrations(&mut conn)?;
    conn.exec_drop(
        "DELETE FROM config_templates WHERE id = :id",
        params! { "id" => id },
    )
        .map_err(|err| format!("无法删除配置模板：{err}"))?;
    if conn.affected_rows() == 0 {
        return Err("模板不存在".to_string());
    }
    config_template_mutation(&mut conn, "模板已删除")
}

#[tauri::command]
pub(crate) fn apply_config_template(
    app: AppHandle,
    id: u64,
    target_group_id: Option<u64>,
    group_id: Option<u64>,
) -> AppResult<MutationResult> {
    let db_config = read_db_config(&app);
    let mut conn = mysql_conn(&db_config)?;
    run_schema_migrations(&mut conn)?;
    let row = conn
        .exec_first::<Row, _, _>(
            "SELECT * FROM config_templates WHERE id = :id LIMIT 1",
            params! { "id" => id },
        )
        .map_err(|err| format!("无法读取配置模板：{err}"))?
        .ok_or_else(|| "模板不存在".to_string())?;
    let template_type = row_string(&row, "template_type");
    if template_type == "display" {
        let target_group_id = target_group_id.ok_or_else(|| "请选择要应用的素材库".to_string())?;
        if !group_exists(&mut conn, target_group_id)? {
            return Err("目标素材库不存在".to_string());
        }
        let raw_config = serde_json::from_str::<serde_json::Value>(&row_string(&row, "config_json"))
            .unwrap_or_else(|_| serde_json::json!({}));
        let config = normalize_config_template_config("display", raw_config)?;
        let config_json = serde_json::to_string(&config)
            .map_err(|err| format!("无法应用展示模板：{err}"))?;
        conn.exec_drop(
            "UPDATE material_groups SET display_config_json = :display_config_json WHERE id = :id",
            params! { "display_config_json" => config_json, "id" => target_group_id },
        )
        .map_err(|err| format!("无法应用展示模板：{err}"))?;
        return Ok(MutationResult {
            message: "展示模板已应用".to_string(),
            data: app_data(&app, Some(target_group_id)),
        });
    }
    Ok(MutationResult {
        message: if template_type == "random" {
            "随机模板已准备应用".to_string()
        } else {
            "导入模板已准备应用".to_string()
        },
        data: app_data(&app, target_group_id.or(group_id)),
    })
}
