#[cfg(desktop)]
use tauri::Manager;

pub(crate) fn run() {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }));
    let builder = builder.plugin(tauri_plugin_shell::init());
    let builder = builder.plugin(tauri_plugin_notification::init());
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_window_state::Builder::default().build());

    builder
        .setup(|app| {
            crate::webview_download::create_main_window(app)?;
            app.handle().plugin(
                tauri_plugin_log::Builder::default()
                    .level(log::LevelFilter::Info)
                    .max_file_size(5_000_000)
                    .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepSome(3))
                    .build(),
            )?;
            #[cfg(desktop)]
            crate::desktop_menu::install(app)?;
            #[cfg(desktop)]
            crate::desktop_feedback::install(app);
            crate::desktop_service::start(app)
                .map_err(|error| std::io::Error::other(error.to_string()))?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            crate::desktop_service::local_service_status,
            crate::desktop_service::restart_local_service,
            crate::file_commands::import_text_file,
            crate::file_commands::export_text_file,
            crate::library_file_download::open_library_file_download
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
