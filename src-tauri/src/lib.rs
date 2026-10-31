use serde::{Deserialize, Serialize};

mod bootstrap;
#[cfg(desktop)]
mod desktop_feedback;
#[cfg(desktop)]
mod desktop_menu;
mod desktop_service;
mod desktop_service_support;
mod file_commands;
mod file_io;
mod library_file_download;
mod webview_download;

pub(crate) type AppResult<T> = Result<T, String>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ImportResult {
    file_name: String,
    content: String,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    bootstrap::run();
}
