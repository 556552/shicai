use serde::Serialize;
use std::{
    fs,
    net::TcpListener,
    sync::Mutex,
};
use tauri::{path::BaseDirectory, App, Manager, State};
use tauri_plugin_shell::{
    process::{CommandChild, CommandEvent},
    ShellExt,
};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DesktopServiceStatus {
    access_password: String,
    base_url: String,
    data_dir: String,
    pid: u32,
}

pub(crate) struct DesktopServiceState {
    status: DesktopServiceStatus,
    child: Mutex<Option<CommandChild>>,
}

impl Drop for DesktopServiceState {
    fn drop(&mut self) {
        if let Ok(mut slot) = self.child.lock() {
            if let Some(child) = slot.take() {
                let _ = child.kill();
            }
        }
    }
}

pub(crate) fn start(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    let port = available_loopback_port()?;
    let access_password = random_access_password()?;
    let base_url = format!("http://127.0.0.1:{port}");
    let app_data_dir = app.path().app_data_dir()?.join("local-service");
    let database_data_dir = app_data_dir.join("server-data");
    let backup_dir = app_data_dir.join("backups");
    fs::create_dir_all(&database_data_dir)?;
    fs::create_dir_all(&backup_dir)?;
    let service_bundle = app
        .path()
        .resolve("local-service.mjs", BaseDirectory::Resource)?;

    let command = app
        .shell()
        .sidecar("node-runtime")?
        .arg(&service_bundle)
        .env("LOCAL_DESKTOP", "1")
        .env("DESKTOP_ACCESS_PASSWORD", &access_password)
        .env("MOBILE_HOST", "127.0.0.1")
        .env("MOBILE_PORT", port.to_string())
        .env("APP_DATA_DIR", &database_data_dir)
        .env("BACKUP_DIR", &backup_dir)
        .env(
            "ACCESS_CONTROL_ALLOW_ORIGIN",
            "tauri://localhost,http://tauri.localhost,https://tauri.localhost",
        )
        .env("TAURI_PARENT_PID", std::process::id().to_string());
    let (mut events, child) = command.spawn()?;
    let pid = child.pid();

    app.manage(DesktopServiceState {
        status: DesktopServiceStatus {
            access_password,
            base_url,
            data_dir: database_data_dir.display().to_string(),
            pid,
        },
        child: Mutex::new(Some(child)),
    });

    tauri::async_runtime::spawn(async move {
        while let Some(event) = events.recv().await {
            match event {
                CommandEvent::Stdout(bytes) => {
                    log::info!("desktop service: {}", String::from_utf8_lossy(&bytes));
                }
                CommandEvent::Stderr(bytes) => {
                    log::warn!("desktop service: {}", String::from_utf8_lossy(&bytes));
                }
                CommandEvent::Error(error) => log::error!("desktop service: {error}"),
                CommandEvent::Terminated(payload) => {
                    log::warn!("desktop service stopped: {:?}", payload.code);
                    break;
                }
                _ => {}
            }
        }
    });
    Ok(())
}

#[tauri::command]
pub(crate) fn local_service_status(state: State<'_, DesktopServiceState>) -> DesktopServiceStatus {
    state.status.clone()
}

fn available_loopback_port() -> std::io::Result<u16> {
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let port = listener.local_addr()?.port();
    drop(listener);
    Ok(port)
}

fn random_access_password() -> std::io::Result<String> {
    let mut bytes = [0_u8; 32];
    getrandom::getrandom(&mut bytes)
        .map_err(|error| std::io::Error::other(format!("无法生成桌面访问密钥：{error}")))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}
