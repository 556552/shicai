use super::*;

pub(crate) fn initialize_database_data(app: AppHandle, config: DbConfig) -> AppResult<AppData> {
    let config = merge_saved_password(&app, config);
    ensure_database(&config)?;
    write_db_config(&app, &config)?;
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
