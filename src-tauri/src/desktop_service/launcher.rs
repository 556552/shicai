use std::{fs, path::PathBuf, sync::Arc, time::Duration};
use tauri::{async_runtime::Receiver, path::BaseDirectory, App, AppHandle, Manager};
use tauri_plugin_shell::{process::CommandEvent, ShellExt};

use crate::desktop_service_support::{env_duration, env_number, random_access_password};

use super::{supervisor::update_status, DesktopServiceShared};

const DEFAULT_STARTUP_TIMEOUT_MS: u64 = 20_000;
const DEFAULT_MAX_RESTARTS: usize = 4;
const DEFAULT_RESTART_WINDOW_MS: u64 = 60_000;

#[derive(Clone)]
pub(super) struct DesktopServiceConfig {
    pub(super) service_bundle: PathBuf,
    pub(super) database_data_dir: PathBuf,
    pub(super) backup_dir: PathBuf,
    pub(super) app_version: String,
    pub(super) access_password: String,
    pub(super) startup_timeout: Duration,
    pub(super) max_restarts: usize,
    pub(super) restart_window: Duration,
}

pub(super) fn prepare_config(
    app: &App,
) -> Result<DesktopServiceConfig, Box<dyn std::error::Error + Send + Sync>> {
    let access_password = random_access_password()?;
    let app_data_dir = app.path().app_data_dir()?.join("local-service");
    let database_data_dir = app_data_dir.join("server-data");
    let backup_dir = app_data_dir.join("backups");
    fs::create_dir_all(&database_data_dir)?;
    fs::create_dir_all(&backup_dir)?;

    Ok(DesktopServiceConfig {
        service_bundle: app
            .path()
            .resolve("local-service.mjs", BaseDirectory::Resource)?,
        database_data_dir,
        backup_dir,
        app_version: app.package_info().version.to_string(),
        access_password,
        startup_timeout: env_duration(
            "SHICAI_SIDECAR_STARTUP_TIMEOUT_MS",
            DEFAULT_STARTUP_TIMEOUT_MS,
            1_000,
            120_000,
        ),
        max_restarts: env_number("SHICAI_SIDECAR_MAX_RESTARTS", DEFAULT_MAX_RESTARTS, 0, 20),
        restart_window: env_duration(
            "SHICAI_SIDECAR_RESTART_WINDOW_MS",
            DEFAULT_RESTART_WINDOW_MS,
            5_000,
            600_000,
        ),
    })
}

pub(super) fn spawn_sidecar(
    app: &AppHandle,
    config: &DesktopServiceConfig,
    shared: &Arc<DesktopServiceShared>,
) -> Result<Receiver<CommandEvent>, Box<dyn std::error::Error + Send + Sync>> {
    let command = app
        .shell()
        .sidecar("node-runtime")?
        .arg(&config.service_bundle)
        .env("LOCAL_DESKTOP", "1")
        .env("DESKTOP_ACCESS_PASSWORD", &config.access_password)
        .env("MOBILE_HOST", "127.0.0.1")
        // 由 Node 在 listen 时原子分配端口，避免“先探测、后占用”的竞态。
        .env("MOBILE_PORT", "0")
        .env("APP_DATA_DIR", &config.database_data_dir)
        .env("BACKUP_DIR", &config.backup_dir)
        // 打包后不依赖源码 package.json，版本号以桌面应用清单为准。
        .env("APP_CURRENT_VERSION", &config.app_version)
        .env(
            "ACCESS_CONTROL_ALLOW_ORIGIN",
            "tauri://localhost,http://tauri.localhost,https://tauri.localhost",
        )
        .env("TAURI_PARENT_PID", std::process::id().to_string());
    let (events, child) = command.spawn()?;
    let pid = child.pid();
    *shared
        .child
        .lock()
        .map_err(|_| std::io::Error::other("桌面本地服务进程状态不可用"))? = Some(child);
    update_status(app, shared, |status| {
        status.phase = "starting".into();
        status.base_url.clear();
        status.pid = Some(pid);
        status.last_error = None;
        status.protocol_version = None;
    });
    Ok(events)
}
