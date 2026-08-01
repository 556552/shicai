import Foundation
import ShicaiFeedbackWatchCore
import WatchConnectivity
import WidgetKit
import WatchKit

@MainActor
final class FeedbackWatchStore: NSObject, ObservableObject {
    @Published private(set) var projection = FeedbackWatchStorage.projection()
    @Published private(set) var pendingCount = FeedbackWatchStorage.pendingActions().count
    @Published private(set) var lastAction: FeedbackWatchAction?
    @Published private(set) var status = "正在连接 iPhone…"
    @Published var context: FeedbackWatchContext {
        didSet { FeedbackWatchStorage.sharedDefaults.set(context.rawValue, forKey: Self.contextKey) }
    }

    private static let contextKey = "feedback.watch.context.v1"
    private let session: WCSession?
    private var undoTask: Task<Void, Never>?

    override init() {
        let savedContext = FeedbackWatchStorage.sharedDefaults.string(forKey: Self.contextKey)
        context = FeedbackWatchContext(rawValue: savedContext ?? "") ?? .work
        session = WCSession.isSupported() ? .default : nil
        super.init()
    }

    func activate() {
        guard let session else {
            status = "此设备不支持同步"
            return
        }
        session.delegate = self
        session.activate()
    }

    func capture(_ signal: FeedbackWatchSignalType) {
        submit(.signal(signal, context: context))
    }

    func answer(_ prompt: FeedbackWatchPrompt, value: String) {
        submit(FeedbackWatchAction(
            id: "watch-answer-\(UUID().uuidString.lowercased())",
            kind: prompt.kind == .verification ? .verification : .outcome,
            loopID: prompt.id,
            context: prompt.context,
            value: value
        ))
    }

    func undoLastAction() {
        guard let lastAction else { return }
        undoTask?.cancel()
        FeedbackWatchStorage.remove([lastAction.id])
        self.lastAction = nil
        refreshPendingCount()
        status = "已撤销"
        WKInterfaceDevice.current().play(.directionDown)
    }

    private func submit(_ action: FeedbackWatchAction) {
        FeedbackWatchStorage.enqueue(action)
        lastAction = action
        refreshPendingCount()
        status = "已保存在手表"
        WKInterfaceDevice.current().play(.success)
        undoTask?.cancel()
        undoTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 5_000_000_000)
            guard !Task.isCancelled else { return }
            self?.lastAction = nil
            self?.flush()
        }
    }

    private func flush() {
        guard let session, session.activationState == .activated else { return }
        for action in FeedbackWatchStorage.actionsReadyForTransfer() {
            let message: [String: Any] = [
                FeedbackWatchMessage.typeKey: FeedbackWatchMessage.action,
                FeedbackWatchMessage.actionKey: action.dictionary,
            ]
            if session.isReachable {
                session.sendMessage(message) { [weak self] reply in
                    Task { @MainActor in self?.consume(reply) }
                } errorHandler: { [weak self] _ in
                    Task { @MainActor in self?.transfer(message, actionID: action.id) }
                }
            } else {
                transfer(message, actionID: action.id)
            }
        }
    }

    private func transfer(_ message: [String: Any], actionID: String) {
        guard let session, session.activationState == .activated else { return }
        FeedbackWatchStorage.markTransferAttempt(actionID)
        session.transferUserInfo(message)
        status = "等待 iPhone 同步"
    }

    private func consume(_ message: [String: Any]) {
        if let data = message[FeedbackWatchMessage.projectionKey] as? Data,
           let projection = try? JSONDecoder().decode(FeedbackWatchProjection.self, from: data) {
            self.projection = projection
            FeedbackWatchStorage.saveProjection(projection)
            WidgetCenter.shared.reloadAllTimelines()
        }
        if message[FeedbackWatchMessage.typeKey] as? String == "feedback-error" {
            status = message["message"] as? String ?? "同步失败，稍后重试"
            return
        }
        guard message[FeedbackWatchMessage.typeKey] as? String == FeedbackWatchMessage.acknowledgement,
              let actionIDs = message[FeedbackWatchMessage.actionIDsKey] as? [String] else { return }
        FeedbackWatchStorage.remove(actionIDs)
        if let lastAction, actionIDs.contains(lastAction.id) { self.lastAction = nil }
        refreshPendingCount()
        status = pendingCount == 0 ? "已同步" : "还有 \(pendingCount) 条待同步"
    }

    private func refreshPendingCount() {
        pendingCount = FeedbackWatchStorage.pendingActions().count
    }
}

extension FeedbackWatchStore: WCSessionDelegate {
    nonisolated func session(
        _ session: WCSession,
        activationDidCompleteWith activationState: WCSessionActivationState,
        error: Error?
    ) {
        Task { @MainActor [weak self] in
            self?.status = activationState == .activated ? "已连接" : "等待 iPhone"
            self?.consume(session.receivedApplicationContext)
            self?.flush()
        }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        Task { @MainActor [weak self] in
            self?.status = session.isReachable ? "iPhone 在线" : "离线保存中"
            if session.isReachable { self?.flush() }
        }
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        Task { @MainActor [weak self] in self?.consume(applicationContext) }
    }

    nonisolated func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        Task { @MainActor [weak self] in self?.consume(userInfo) }
    }
}
