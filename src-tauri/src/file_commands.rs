use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use std::sync::mpsc;

use tauri::AppHandle;

use crate::{AppResult, ImportResult};

const TEXT_IMPORT_MAX_BYTES: u64 = 8 * 1024 * 1024;

fn pick_import_path() -> Option<PathBuf> {
    rfd::FileDialog::new()
        .add_filter("Text / JSON", &["txt", "csv", "json"])
        .pick_file()
}

fn pick_export_path(name: &str) -> Option<PathBuf> {
    rfd::FileDialog::new().set_file_name(name).save_file()
}

async fn dialog_on_main<T: Send + 'static>(
    app: AppHandle,
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    let (tx, rx) = mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(work());
    })
    .map_err(|err| format!("无法在主线程打开对话框：{err}"))?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv().map_err(|_| "主线程对话框已取消".to_string())
    })
    .await
    .map_err(|err| format!("无法打开对话框：{err}"))?
}

#[tauri::command]
pub(crate) async fn import_text_file(app: AppHandle) -> AppResult<Option<ImportResult>> {
    let Some(path) = dialog_on_main(app, pick_import_path).await? else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || {
        let metadata = fs::metadata(&path).map_err(|err| format!("无法读取文件信息：{err}"))?;
        if metadata.len() > TEXT_IMPORT_MAX_BYTES {
            return Err("文本文件超过 8MB，请拆分后导入".to_string());
        }
        let bytes = fs::read(&path).map_err(|err| format!("无法读取文件：{err}"))?;
        // 中文注释：明确区分编码问题与 IO 问题，GBK 等非 UTF-8 文件给出可操作的提示。
        let content = String::from_utf8(bytes)
            .map_err(|_| "文件不是 UTF-8 编码，请先在编辑器中另存为 UTF-8 后再导入".to_string())?;
        let file_name = path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("import.txt")
            .to_string();

        Ok(Some(ImportResult { file_name, content }))
    })
    .await
    .map_err(|err| format!("读取文件失败：{err}"))?
}

#[tauri::command]
pub(crate) async fn export_text_file(
    app: AppHandle,
    file_name: String,
    content: String,
) -> AppResult<Option<String>> {
    let name = if file_name.trim().is_empty() {
        "random-results.txt".to_string()
    } else {
        file_name.trim().to_string()
    };
    let Some(path) = dialog_on_main(app, move || pick_export_path(&name)).await? else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || {
        let file_name = path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("export.txt");
        let tmp = path.with_file_name(format!(".{}.tmp-{}", file_name, std::process::id()));
        if let Err(err) = (|| {
            let mut file = File::create(&tmp)?;
            file.write_all(content.as_bytes())?;
            file.sync_all()
        })() {
            let _ = fs::remove_file(&tmp);
            return Err(format!("无法导出文件：{err}"));
        }
        if let Err(err) = fs::rename(&tmp, &path) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("无法导出文件：{err}"));
        }
        Ok(Some(path.display().to_string()))
    })
    .await
    .map_err(|err| format!("写入文件失败：{err}"))?
}