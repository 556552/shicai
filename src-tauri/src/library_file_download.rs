use tauri::{AppHandle, Url};
use tauri_plugin_shell::ShellExt;

use crate::AppResult;

/// 与共享 payload 契约一致，在原生边界再次拒绝任意协议、用户凭据和非文件地址。
fn validated_download_url(source: &str) -> AppResult<Url> {
    if source.len() > 8192
        || source.chars().any(|character| character.is_ascii_control() || character.is_ascii_whitespace() || character == '\\')
    {
        return Err("文件下载地址包含非法字符".to_string());
    }
    let url = Url::parse(source).map_err(|_| "文件下载地址无效".to_string())?;
    let authority = source.split_once("://").map(|(_, rest)| rest.split(['/', '?', '#']).next().unwrap_or("")).unwrap_or("");
    let tickets: Vec<_> = url.query_pairs().filter(|(key, _)| key == "ticket").collect();
    let downloads: Vec<_> = url.query_pairs().filter(|(key, _)| key == "download").collect();
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || authority.contains('@')
        || !url.path().starts_with("/api/library-files/")
        || tickets.len() != 1
        || tickets[0].1.trim().is_empty()
        || downloads.len() != 1
        || downloads[0].1 != "1"
    {
        return Err("仅支持带短期票据的文件下载地址".to_string());
    }
    Ok(url)
}

/// 使用已安装的 shell 插件启动系统浏览器；服务验证票据并流式下载，壳不缓存文件内容。
#[allow(deprecated)]
#[tauri::command]
pub(crate) fn open_library_file_download(app: AppHandle, url: String) -> AppResult<()> {
    let download = validated_download_url(&url)?;
    app.shell().open(download.to_string(), None).map_err(|_| "无法打开系统浏览器，请稍后重试下载".to_string())
}