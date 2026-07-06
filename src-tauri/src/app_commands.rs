use super::*;

// 中文注释：是什么：load_app_data 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_app_data 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
#[tauri::command]
pub(crate) fn load_app_data(app: AppHandle, group_id: Option<u64>) -> AppData {
    app_data(&app, group_id)
}
