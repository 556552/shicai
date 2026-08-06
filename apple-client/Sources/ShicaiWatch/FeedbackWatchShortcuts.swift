#if canImport(AppIntents)
import AppIntents
import ShicaiFeedbackWatchCore

struct FeedbackWatchShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: CaptureCurrentFeedbackSignalIntent(),
            phrases: [
                "用 \(.applicationName) 捕捉反馈",
                "在 \(.applicationName) 记录一个反馈信号",
            ],
            shortTitle: "捕捉反馈",
            systemImageName: "waveform.path.ecg"
        )
    }
}
#endif
