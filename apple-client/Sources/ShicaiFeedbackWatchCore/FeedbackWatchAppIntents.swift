#if canImport(AppIntents)
import AppIntents
#if canImport(WidgetKit)
import WidgetKit
#endif

private enum FeedbackWatchIntentSubmission {
    case full
    case queued
    case storageUnavailable
    case synced
}

private actor FeedbackWatchIntentSync {
    static let shared = FeedbackWatchIntentSync()

    func submit(_ action: FeedbackWatchAction) async -> FeedbackWatchIntentSubmission {
        switch FeedbackWatchStorage.tryEnqueue(action) {
        case .full: return .full
        case .storageUnavailable: return .storageUnavailable
        case .accepted, .duplicate: break
        }
        defer {
            NotificationCenter.default.post(name: .shicaiFeedbackWatchSyncRequested, object: nil)
            #if canImport(WidgetKit)
            WidgetCenter.shared.reloadAllTimelines()
            #endif
        }
        let completed = await FeedbackWatchDirectOutboxSync.shared.synchronize()
        return completed.contains(action.id) ? .synced : .queued
    }
}

extension FeedbackWatchSignalType: AppEnum {
    public static let typeDisplayRepresentation: TypeDisplayRepresentation = "反馈信号"
    public static let caseDisplayRepresentations: [Self: DisplayRepresentation] = [
        .blocked: "卡住了",
        .deviation: "出现偏差",
        .externalFeedback: "外部反馈",
        .opportunity: "发现机会",
        .surprise: "意外结果",
        .uncertain: "不确定",
    ]
}

/// A single reusable intent powers Siri, Shortcuts, Action Button and interactive Watch widgets.
public struct CaptureCurrentFeedbackSignalIntent: AppIntent {
    public static let title: LocalizedStringResource = "捕捉反馈信号"
    public static let description = IntentDescription("在当前场景中保存一个反馈信号，离线时也不会丢失。")
    public static let openAppWhenRun = false

    @Parameter(title: "信号") public var signal: FeedbackWatchSignalType

    public init() {}

    public init(signal: FeedbackWatchSignalType) {
        self.signal = signal
    }

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        let action = FeedbackWatchAction.signal(signal, context: FeedbackWatchStorage.currentContext())
        switch await FeedbackWatchIntentSync.shared.submit(action) {
        case .synced:
            return .result(dialog: "反馈信号已安全同步")
        case .queued:
            return .result(dialog: "反馈信号已离线保存，恢复连接后自动同步")
        case .full:
            return .result(dialog: "待同步记录已满，请先打开蓍蔡反馈完成同步")
        case .storageUnavailable:
            return .result(dialog: "手表暂时无法保存，请检查可用空间")
        }
    }
}
#endif
