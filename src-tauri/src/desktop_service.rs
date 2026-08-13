use serde::Serialize;
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Condvar, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{App, AppHandle, Manager, State};
use tauri_plugin_shell::process::CommandChild;

mod launcher;
mod supervisor;
use launcher::{prepare_config, spawn_sidecar, DesktopServiceConfig};
use supervisor::{arm_startup_timeout, supervise_sidecar, update_status};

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

pub(crate) fn start(app: &mut App) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let config = prepare_config(app)?;
    let shared = Arc::new(DesktopServiceShared {
        status: Mutex::new(DesktopServiceStatus {
            phase: "starting".into(),
            access_password: config.access_password.clone(),
            base_url: String::new(),
            data_dir: config.database_data_dir.display().to_string(),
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
