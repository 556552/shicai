use crate::{
    initialize_database_data, save_app_settings_data, test_connection_status, AppData, AppResult,
    AppSettings, ConnectionStatus, DbConfig,
};
use tauri::AppHandle;

// 中文注释：系统命令入口只负责 Tauri 参数边界，数据库初始化、连接测试和设置保存逻辑仍由 lib.rs 的可复用函数承载。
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
