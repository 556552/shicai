use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque,
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Condvar, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{
    async_runtime::Receiver, path::BaseDirectory, App, AppHandle, Emitter, Manager, State,
};
use tauri_plugin_shell::{
    process::{CommandChild, CommandEvent},
    ShellExt,
};

use crate::desktop_service_support::{env_duration, env_number, random_access_password};

const READY_PREFIX: &str = "SHICAI_DESKTOP_READY ";
const DEFAULT_STARTUP_TIMEOUT_MS: u64 = 20_000;
const DEFAULT_MAX_RESTARTS: usize = 4;
const DEFAULT_RESTART_WINDOW_MS: u64 = 60_000;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DesktopServiceStatus {
    phase: String,
    access_password: String,
    base_url: String,
    data_dir: String,
    pid: Option<u32>,
    restart_count: u32,
    generation: u64,
    last_error: Option<String>,
    protocol_version: Option<u32>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopServicePublicStatus {
    phase: String,
    base_url: String,
    pid: Option<u32>,
    restart_count: u32,
    generation: u64,
    last_error: Option<String>,
    protocol_version: Option<u32>,
}

impl From<&DesktopServiceStatus> for DesktopServicePublicStatus {
    fn from(status: &DesktopServiceStatus) -> Self {
        Self {
            phase: status.phase.clone(),
            base_url: status.base_url.clone(),
            pid: status.pid,
            restart_count: status.restart_count,
            generation: status.generation,
            last_error: status.last_error.clone(),
            protocol_version: status.protocol_version,
        }
    }
}

struct DesktopServiceShared {
    status: Mutex<DesktopServiceStatus>,
    changed: Condvar,
    child: Mutex<Option<CommandChild>>,
    manual_restart: AtomicBool,
}

pub(crate) struct DesktopServiceState {
    shared: Arc<DesktopServiceShared>,
    config: DesktopServiceConfig,
    startup_timeout: Duration,
}

#[derive(Clone)]
struct DesktopServiceConfig {
    service_bundle: PathBuf,
    database_data_dir: PathBuf,
    backup_dir: PathBuf,
    app_version: String,
    access_password: String,
    startup_timeout: Duration,
    max_restarts: usize,
    restart_window: Duration,
}

#[derive(Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct ReadyMessage {
    port: u16,
    protocol_version: u32,
}

pub(crate) fn start(app: &mut App) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let access_password = random_access_password()?;
    let app_data_dir = app.path().app_data_dir()?.join("local-service");
    let database_data_dir = app_data_dir.join("server-data");
    let backup_dir = app_data_dir.join("backups");
    fs::create_dir_all(&database_data_dir)?;
    fs::create_dir_all(&backup_dir)?;

    let config = DesktopServiceConfig {
        service_bundle: app
            .path()
            .resolve("local-service.mjs", BaseDirectory::Resource)?,
        database_data_dir: database_data_dir.clone(),
        backup_dir,
        app_version: app.package_info().version.to_string(),
        access_password: access_password.clone(),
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
    };
    let shared = Arc::new(DesktopServiceShared {
        status: Mutex::new(DesktopServiceStatus {
            phase: "starting".into(),
            access_password,
            base_url: String::new(),
            data_dir: database_data_dir.display().to_string(),
            pid: None,
            restart_count: 0,
            generation: 0,
            last_error: None,
            protocol_version: None,
        }),
        changed: Condvar::new(),
        child: Mutex::new(None),
        manual_restart: AtomicBool::new(false),
    });

    let app_handle = app.handle().clone();
    let events = spawn_sidecar(&app_handle, &config, &shared)?;
    arm_startup_timeout(&app_handle, &shared, config.startup_timeout);
    app.manage(DesktopServiceState {
        shared: Arc::clone(&shared),
        config: config.clone(),
        startup_timeout: config.startup_timeout,
    });
    tauri::async_runtime::spawn(supervise_sidecar(app_handle, config, shared, events));
    Ok(())
}

#[tauri::command]
pub(crate) async fn local_service_status(
    state: State<'_, DesktopServiceState>,
) -> crate::AppResult<DesktopServiceStatus> {
    let shared = Arc::clone(&state.shared);
    let startup_timeout = state.startup_timeout;
    tauri::async_runtime::spawn_blocking(move || wait_for_service(shared, startup_timeout))
        .await
        .map_err(|error| format!("无法读取桌面本地服务状态：{error}"))?
}

fn wait_for_service(
    shared: Arc<DesktopServiceShared>,
    startup_timeout: Duration,
) -> crate::AppResult<DesktopServiceStatus> {
    let started = Instant::now();
    let mut status = shared
        .status
        .lock()
        .map_err(|_| "桌面本地服务状态不可用".to_string())?;
    loop {
        match status.phase.as_str() {
            "ready" => return Ok(status.clone()),
            "failed" => {
                return Err(status
                    .last_error
                    .clone()
                    .unwrap_or_else(|| "桌面本地服务启动失败".into()))
            }
            _ => {}
        }
        let remaining = startup_timeout
            .checked_sub(started.elapsed())
            .ok_or_else(|| "桌面本地数据服务启动超时，请重启应用".to_string())?;
        let waited = shared
            .changed
            .wait_timeout(status, remaining)
            .map_err(|_| "桌面本地服务状态不可用".to_string())?;
        status = waited.0;
        if waited.1.timed_out() {
            return Err("桌面本地数据服务启动超时，请重启应用".into());
        }
    }
}

#[tauri::command]
pub(crate) fn restart_local_service(
    app: AppHandle,
    state: State<'_, DesktopServiceState>,
) -> crate::AppResult<()> {
    let child = state
        .shared
        .child
        .lock()
        .map_err(|_| "桌面本地服务进程状态不可用".to_string())?
        .take();
    if let Some(child) = child {
        state.shared.manual_restart.store(true, Ordering::SeqCst);
        return child
            .kill()
            .map_err(|error| format!("无法重启桌面本地服务：{error}"));
    }

    let phase = state
        .shared
        .status
        .lock()
        .map_err(|_| "桌面本地服务状态不可用".to_string())?
        .phase
        .clone();
    if phase != "failed" {
        return Err("桌面本地服务正在自动恢复，请稍候".into());
    }

    update_status(&app, &state.shared, |status| {
        status.phase = "restarting".into();
        status.restart_count = 0;
        status.last_error = None;
    });
    let events = match spawn_sidecar(&app, &state.config, &state.shared) {
        Ok(events) => events,
        Err(error) => {
            let message = format!("无法重新启动桌面本地服务：{error}");
            update_status(&app, &state.shared, |status| {
                status.phase = "failed".into();
                status.last_error = Some(message.clone());
            });
            return Err(message);
        }
    };
    arm_startup_timeout(&app, &state.shared, state.startup_timeout);
    tauri::async_runtime::spawn(supervise_sidecar(
        app,
        state.config.clone(),
        Arc::clone(&state.shared),
        events,
    ));
    Ok(())
}

async fn supervise_sidecar(
    app: AppHandle,
    config: DesktopServiceConfig,
    shared: Arc<DesktopServiceShared>,
    mut events: Receiver<CommandEvent>,
) {
    let mut failures = VecDeque::new();
    loop {
        while let Some(event) = events.recv().await {
            match event {
                CommandEvent::Stdout(bytes) => {
                    handle_stdout(&app, &shared, &String::from_utf8_lossy(&bytes));
                }
                CommandEvent::Stderr(bytes) => {
                    log::warn!(
                        "desktop service: {}",
                        String::from_utf8_lossy(&bytes).trim()
                    );
                }
                CommandEvent::Error(error) => log::error!("desktop service: {error}"),
                CommandEvent::Terminated(payload) => {
                    log::warn!("desktop service stopped: {:?}", payload.code);
                    break;
                }
                _ => {}
            }
        }
        if let Ok(mut slot) = shared.child.lock() {
            slot.take();
        }

        if shared.manual_restart.swap(false, Ordering::SeqCst) {
            failures.clear();
        } else {
            let now = Instant::now();
            failures.push_back(now);
            while failures
                .front()
                .is_some_and(|started| now.duration_since(*started) > config.restart_window)
            {
                failures.pop_front();
            }
        }
        if failures.len() > config.max_restarts {
            update_status(&app, &shared, |status| {
                status.phase = "failed".into();
                status.pid = None;
                status.last_error = Some(format!(
                    "桌面本地服务在 {} 秒内连续退出，已停止自动重启",
                    config.restart_window.as_secs()
                ));
            });
            return;
        }

        let restart_count = failures.len() as u32;
        update_status(&app, &shared, |status| {
            status.phase = "restarting".into();
            status.base_url.clear();
            status.pid = None;
            status.restart_count = restart_count;
            status.last_error = Some("桌面本地服务异常退出，正在恢复".into());
            status.protocol_version = None;
        });
        let backoff = Duration::from_millis(
            250_u64
                .saturating_mul(2_u64.saturating_pow(restart_count.saturating_sub(1)))
                .min(4_000),
        );
        let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(backoff)).await;

        loop {
            match spawn_sidecar(&app, &config, &shared) {
                Ok(next_events) => {
                    events = next_events;
                    arm_startup_timeout(&app, &shared, config.startup_timeout);
                    break;
                }
                Err(error) => {
                    let message = format!("无法启动桌面本地服务：{error}");
                    drop(error);
                    log::error!("{message}");
                    failures.push_back(Instant::now());
                    if failures.len() > config.max_restarts {
                        update_status(&app, &shared, |status| {
                            status.phase = "failed".into();
                            status.pid = None;
                            status.last_error = Some(message.clone());
                        });
                        return;
                    }
                    update_status(&app, &shared, |status| {
                        status.phase = "restarting".into();
                        status.last_error = Some(message.clone());
                        status.restart_count = failures.len() as u32;
                    });
                    let _ = tauri::async_runtime::spawn_blocking(|| {
                        std::thread::sleep(Duration::from_secs(1))
                    })
                    .await;
                }
            }
        }
    }
}

fn spawn_sidecar(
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

fn handle_stdout(app: &AppHandle, shared: &Arc<DesktopServiceShared>, output: &str) {
    for line in output.lines() {
        let line = line.trim();
        if let Some(message) = parse_ready_message(line) {
            match message {
                Ok(message) => {
                    update_status(app, shared, |status| {
                        status.phase = "ready".into();
                        status.base_url = format!("http://127.0.0.1:{}", message.port);
                        status.generation = status.generation.saturating_add(1);
                        status.last_error = None;
                        status.protocol_version = Some(message.protocol_version);
                    });
                }
                Err(error) => log::error!("invalid desktop service ready message: {error}"),
            }
        } else if !line.is_empty() {
            log::info!("desktop service: {line}");
        }
    }
}

fn parse_ready_message(line: &str) -> Option<Result<ReadyMessage, serde_json::Error>> {
    line.strip_prefix(READY_PREFIX).map(serde_json::from_str)
}

fn arm_startup_timeout(
    app: &AppHandle,
    shared: &Arc<DesktopServiceShared>,
    startup_timeout: Duration,
) {
    let app = app.clone();
    let shared = Arc::clone(shared);
    let pid = shared.status.lock().ok().and_then(|status| status.pid);
    std::thread::spawn(move || {
        std::thread::sleep(startup_timeout);
        let timed_out = shared
            .status
            .lock()
            .is_ok_and(|status| status.phase == "starting" && status.pid == pid);
        if !timed_out {
            return;
        }
        update_status(&app, &shared, |status| {
            status.last_error = Some("桌面本地数据服务启动超时，正在自动恢复".into());
        });
        if let Ok(mut slot) = shared.child.lock() {
            if let Some(child) = slot.take() {
                let _ = child.kill();
            }
        }
    });
}

fn update_status(
    app: &AppHandle,
    shared: &Arc<DesktopServiceShared>,
    update: impl FnOnce(&mut DesktopServiceStatus),
) {
    let public_status = if let Ok(mut status) = shared.status.lock() {
        update(&mut status);
        shared.changed.notify_all();
        Some(DesktopServicePublicStatus::from(&*status))
    } else {
        None
    };
    if let Some(status) = public_status {
        let _ = app.emit("shicai://service-status", status);
    }
}

#[cfg(test)]
mod tests {
    use super::{parse_ready_message, ReadyMessage};

    #[test]
    fn parses_desktop_ready_message() {
        let message =
            parse_ready_message(r#"SHICAI_DESKTOP_READY {"port":4174,"protocolVersion":1}"#)
                .expect("ready prefix")
                .expect("ready payload");
        assert_eq!(
            message,
            ReadyMessage {
                port: 4174,
                protocol_version: 1,
            }
        );
    }

    #[test]
    fn ignores_regular_sidecar_output() {
        assert!(parse_ready_message("desktop service started").is_none());
    }
}
