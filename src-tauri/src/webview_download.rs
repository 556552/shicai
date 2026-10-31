use tauri::{webview::DownloadEvent, Url, WebviewWindowBuilder};

fn same_origin(left: &Url, right: &Url) -> bool {
    left.scheme() == right.scheme()
        && left.host_str().is_some()
        && left.host_str() == right.host_str()
        && left.port_or_known_default() == right.port_or_known_default()
        && left.username().is_empty()
        && left.password().is_none()
}

fn is_app_blob(url: &Url, page: &Url, dev_url: Option<&Url>) -> bool {
    let app_origin = (page.scheme() == "tauri" && page.host_str() == Some("localhost"))
        || (matches!(page.scheme(), "http" | "https") && page.host_str() == Some("tauri.localhost"))
        || dev_url.is_some_and(|dev| same_origin(page, dev));
    app_origin && url.scheme() == "blob"
        && Url::parse(url.path()).is_ok_and(|source| same_origin(&source, page))
}

fn safe_file_name(name: &str) -> &str {
    let name = name.rsplit(['/', '\\']).next().unwrap_or("").trim();
    if name.is_empty() || name == "." || name == ".." || name.chars().any(char::is_control) {
        "download.bin"
    } else {
        name
    }
}

pub(crate) fn create_main_window(app: &tauri::App) -> tauri::Result<()> {
    let config = app.config().app.windows.iter().find(|window| window.label == "main")
        .ok_or_else(|| std::io::Error::other("缺少主窗口配置"))?;
    let dev_url = if cfg!(debug_assertions) { app.config().build.dev_url.clone() } else { None };
    // WKWebView 默认取消 download 链接，必须在创建窗口时安装下载回调。
    WebviewWindowBuilder::from_config(app, config)?
        .on_download(move |webview, event| {
            match event {
                DownloadEvent::Requested { url, destination } => {
                    let Ok(page) = webview.url() else { return false; };
                    if !is_app_blob(&url, &page, dev_url.as_ref()) { return false; }
                    let suggested = destination.file_name().and_then(|name| name.to_str()).unwrap_or("");
                    // 仅给保存框传 basename；目标位置与覆盖确认交给系统对话框。
                    let Some(path) = rfd::FileDialog::new().set_file_name(safe_file_name(suggested)).save_file() else { return false; };
                    *destination = path;
                    true
                }
                DownloadEvent::Finished { success, .. } => {
                    if !success { log::warn!("WebView 文件下载未完成"); }
                    true
                }
                _ => false,
            }
        })
        .build()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn downloads_require_the_current_application_blob_origin() {
        let page = Url::parse("tauri://localhost/index.html").unwrap();
        assert!(is_app_blob(&Url::parse("blob:tauri://localhost/fixture").unwrap(), &page, None));
        for value in ["https://example.com/backup.zip", "blob:https://example.com/fixture", "blob:null/fixture"] {
            assert!(!is_app_blob(&Url::parse(value).unwrap(), &page, None));
        }
        let external = Url::parse("https://example.com/page").unwrap();
        assert!(!is_app_blob(&Url::parse("blob:https://example.com/fixture").unwrap(), &external, None));
        let dev = Url::parse("http://localhost:5173/").unwrap();
        assert!(is_app_blob(&Url::parse("blob:http://localhost:5173/fixture").unwrap(), &dev, Some(&dev)));
        assert!(!is_app_blob(&Url::parse("blob:http://localhost:5174/fixture").unwrap(), &dev, Some(&dev)));
    }

    #[test]
    fn suggested_download_names_cannot_select_directories() {
        assert_eq!(safe_file_name("../../backup.zip"), "backup.zip");
        assert_eq!(safe_file_name("C:\\private\\backup.zip"), "backup.zip");
        assert_eq!(safe_file_name("../.."), "download.bin");
        assert_eq!(safe_file_name("bad\n.zip"), "download.bin");
    }
}