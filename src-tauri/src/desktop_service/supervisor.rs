use serde::Serialize;
use std::{
    collections::VecDeque,
    sync::Arc,
    time::{Duration, Instant},
};
use tauri::{async_runtime::Receiver, AppHandle, Emitter};
use tauri_plugin_shell::process::CommandEvent;

use crate::desktop_service_support::parse_ready_message;
use super::{
    launcher::{spawn_sidecar, DesktopServiceConfig},
    DesktopServiceShared, DesktopServiceStatus,
};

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

pub(super) async fn supervise_sidecar(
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

        if shared.manual_restart.swap(false, std::sync::atomic::Ordering::SeqCst) {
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

pub(super) fn arm_startup_timeout(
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

pub(super) fn update_status(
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
