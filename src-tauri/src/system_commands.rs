use super::*;

pub(crate) fn initialize_database_data(app: AppHandle, config: DbConfig) -> AppResult<AppData> {
    let config = merge_saved_password(&app, config);
    ensure_database(&config)?;
    write_db_config(&app, &config)?;
    // 中文注释：进程级统计缓存不含数据库身份，切换连接后必须清空，避免读到旧库数据。
    clear_background_summary_cache();
    Ok(app_data(&app, None))
}

pub(crate) fn test_connection_status(app: AppHandle, config: DbConfig) -> ConnectionStatus {
    let config = merge_saved_password(&app, config);
    match test_mysql_connection(&config) {
        Ok(message) => ConnectionStatus { ok: true, message },
        Err(err) => ConnectionStatus {
            ok: false,
            message: err,
        },
    }
}

pub(crate) fn save_app_settings_data(app: AppHandle, settings: AppSettings) -> AppResult<AppData> {
    let config = read_db_config(&app);
    let mut conn = mysql_conn(&config)?;
    begin_transaction(&mut conn, "无法开始保存设置事务")?;
    let result = (|| -> AppResult<()> {
        save_settings_to_db(&mut conn, &settings)?;
        conn.exec_drop(
            "UPDATE memory_plans SET desired_retention = :retention, algorithm_version = :algorithm_version WHERE enabled = 1",
            params! {
                "retention" => normalize_desired_retention(settings.memory_desired_retention),
                "algorithm_version" => memory_algorithm_version(&settings.memory_algorithm_mode),
            },
        )
        .map_err(|err| format!("无法更新目标记忆率：{err}"))?;
        Ok(())
    })();
    match result {
        Ok(()) => commit_transaction(&mut conn, "无法提交设置保存")?,
        Err(err) => {
            rollback_transaction(&mut conn);
            return Err(err);
        }
    }
    Ok(app_data(&app, settings.default_group_id))
}

#[tauri::command]
pub(crate) fn initialize_database(app: AppHandle, config: DbConfig) -> AppResult<AppData> {
    initialize_database_data(app, config)
}

#[tauri::command]
pub(crate) fn test_connection(app: AppHandle, config: DbConfig) -> ConnectionStatus {
    test_connection_status(app, config)
}

#[tauri::command]
pub(crate) fn save_app_settings(app: AppHandle, settings: AppSettings) -> AppResult<AppData> {
    save_app_settings_data(app, settings)
}
