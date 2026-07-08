use std::fs;

use crate::{AppResult, ImportResult};

const TEXT_IMPORT_MAX_BYTES: u64 = 8 * 1024 * 1024;

#[tauri::command]
pub(crate) fn import_text_file() -> AppResult<Option<ImportResult>> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("Text / JSON", &["txt", "csv", "json"])
        .pick_file()
    else {
        return Ok(None);
    };

    let metadata = fs::metadata(&path).map_err(|err| format!("无法读取文件信息：{err}"))?;
    if metadata.len() > TEXT_IMPORT_MAX_BYTES {
        return Err("文本文件超过 8MB，请拆分后导入".to_string());
    }
    let content = fs::read_to_string(&path).map_err(|err| format!("无法读取文件：{err}"))?;
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("import.txt")
        .to_string();

    Ok(Some(ImportResult { file_name, content }))
}

#[tauri::command]
pub(crate) fn export_text_file(file_name: String, content: String) -> AppResult<Option<String>> {
    let name = if file_name.trim().is_empty() {
        "random-results.txt".to_string()
    } else {
        file_name.trim().to_string()
    };
    let Some(path) = rfd::FileDialog::new().set_file_name(&name).save_file() else {
        return Ok(None);
    };
    fs::write(&path, content).map_err(|err| format!("无法导出文件：{err}"))?;
    Ok(Some(path.display().to_string()))
}
