use super::*;

#[tauri::command]
pub(crate) fn load_app_data(app: AppHandle, group_id: Option<u64>) -> AppData {
    app_data(&app, group_id)
}
