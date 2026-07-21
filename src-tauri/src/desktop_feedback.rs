use tauri::{Listener, Manager};

const FRONTEND_HAPTIC_EVENT: &str = "shicai://haptic";

pub(crate) fn install(app: &mut tauri::App) {
    let handle = app.handle().clone();
    app.listen(FRONTEND_HAPTIC_EVENT, move |event| {
        let kind = event.payload().trim_matches('"').to_owned();
        let _ = handle.run_on_main_thread(move || perform_feedback(&kind));
    });
}

#[cfg(target_os = "macos")]
fn perform_feedback(kind: &str) {
    use objc2_app_kit::{
        NSHapticFeedbackManager, NSHapticFeedbackPattern, NSHapticFeedbackPerformanceTime,
        NSHapticFeedbackPerformer,
    };

    let pattern = match kind {
        "selection" => NSHapticFeedbackPattern::Alignment,
        "level-change" => NSHapticFeedbackPattern::LevelChange,
        _ => NSHapticFeedbackPattern::Generic,
    };
    NSHapticFeedbackManager::defaultPerformer()
        .performFeedbackPattern_performanceTime(pattern, NSHapticFeedbackPerformanceTime::Now);
}

#[cfg(not(target_os = "macos"))]
fn perform_feedback(_kind: &str) {}
