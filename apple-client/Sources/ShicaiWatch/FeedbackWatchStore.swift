import Foundation
import ShicaiFeedbackWatchCore
import WatchConnectivity
import WidgetKit
import WatchKit

@MainActor
final class FeedbackWatchStore: NSObject, ObservableObject {
    @Published private(set) var diagnostics = FeedbackWatchOutboxDiagnostics.empty
    @Published private(set) var projection = FeedbackWatchProjection()
    @Published private(set) var pendingCount = 0
    @Published private(set) var lastAction: FeedbackWatchAction?
    @Published private(set) var status = "正在连接 iPhone…"
    @Published private(set) var syncPhase: FeedbackWatchSyncPhase = .savedOnWatch
    @Published private(set) var selectedPromptID: String?
    @Published var context: FeedbackWatchContext {
        didSet { FeedbackWatchStorage.saveCurrentContext(context) }
    }

    private let remoteClient = FeedbackWatchRemoteClient()
    private let session: WCSession?
    private var currentHandoffActivity: NSUserActivity?
    private var flushTask: Task<Void, Never>?
    private var notificationObserver: NSObjectProtocol?
    private var openObserver: NSObjectProtocol?
    private var retryTask: Task<Void, Never>?
    private var undoTask: Task<Void, Never>?
    private var actionTask: Task<Void, Never>?
    private var pendingOperationCount = 0
    private var flushRequested = false
    private let storage = FeedbackWatchStorageWorker.shared
    private var storageRevision: UInt64 = 0

    // 保持点击、撤销和重试的提交顺序；确认提示只发生在可靠落盘之后。
    private func enqueueOperation(_ operation: @escaping @MainActor () async -> Void) {
        let previous = actionTask
        pendingOperationCount += 1
        actionTask = Task {
            await previous?.value
            await operation()
            pendingOperationCount -= 1
            resumeRequestedFlush()
        }
    }

    override init() {
        context = FeedbackWatchStorage.currentContext()
        session = WCSession.isSupported() ? .default : nil
        super.init()
        notificationObserver = NotificationCenter.default.addObserver(
            forName: .shicaiFeedbackWatchSyncRequested,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor in
                await self?.refreshPendingCount()
                self?.flush()
            }
        }
        openObserver = NotificationCenter.default.addObserver(
            forName: .shicaiFeedbackWatchOpenRequested,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            Task { @MainActor in self?.focusPrompt(loopID: notification.object as? String) }
        }
    }

    deinit {
        if let notificationObserver { NotificationCenter.default.removeObserver(notificationObserver) }
        if let openObserver { NotificationCenter.default.removeObserver(openObserver) }
        retryTask?.cancel()
    }

    var primaryPrompt: FeedbackWatchPrompt? {
        selectedPromptID.flatMap { id in projection.prompts.first(where: { $0.id == id }) }
            ?? projection.primaryPrompt
    }

    func activate() async {
        await refreshPendingCount()
        synchronizeLocalReminder()
        guard let session else {
            status = "此设备不支持 iPhone 回退同步"
            flush()
            return
        }
        session.delegate = self
        session.activate()
        flush()
    }

    func retryNow() {
        enqueueOperation {
            await self.storage.perform { FeedbackWatchStorage.resetTransferCooldowns() }
            self.retryTask?.cancel()
            self.retryTask = nil
            await self.refreshPendingCount()
            self.status = "正在重试"
            self.flush()
        }
    }

    func clearDirectConnection() {
        FeedbackWatchRemoteCredentialStore.clear()
        status = "已撤销手表本地连接凭据"
    }

    func focusPrompt(loopID: String?) {
        selectedPromptID = loopID
    }

    func capture(_ signal: FeedbackWatchSignalType) {
        let action = FeedbackWatchAction.signal(signal, context: context)
        enqueueOperation { await self.submit(action) }
    }

    func answer(_ prompt: FeedbackWatchPrompt, value: String) {
        let action = FeedbackWatchAction(
            id: "watch-answer-\(UUID().uuidString.lowercased())",
            kind: prompt.kind == .verification ? .verification : .outcome,
            loopID: prompt.id,
            context: prompt.context,
            value: value
        )
        enqueueOperation { await self.submit(action) }
    }

    func undoLastAction() {
        enqueueOperation { await self.performUndo() }
    }

    private func performUndo() async {
        guard let lastAction else { return }
        undoTask?.cancel()
        await storage.perform { FeedbackWatchStorage.remove([lastAction.id]) }
        self.lastAction = nil
        await refreshPendingCount()
        syncPhase = pendingCount == 0 ? .synced : .savedOnWatch
        status = "已撤销"
        WKInterfaceDevice.current().play(.directionDown)
    }

    func continueOnIPhone(_ prompt: FeedbackWatchPrompt) {
        let activity = NSUserActivity(activityType: FeedbackWatchHandoff.activityType)
        activity.title = "继续反馈训练"
        activity.userInfo = [FeedbackWatchHandoff.loopIDKey: prompt.id]
        activity.isEligibleForHandoff = true
        activity.becomeCurrent()
        currentHandoffActivity?.invalidate()
        currentHandoffActivity = activity
        status = "已准备在 iPhone 继续"
        if let session, session.isReachable {
            session.sendMessage([
                FeedbackWatchMessage.typeKey: FeedbackWatchMessage.openFeedback,
                FeedbackWatchMessage.loopIDKey: prompt.id,
            ], replyHandler: nil, errorHandler: nil)
        }
    }

    private func submit(_ action: FeedbackWatchAction) async {
        switch await storage.perform({ FeedbackWatchStorage.tryEnqueue(action) }) {
        case .accepted, .duplicate:
            undoTask?.cancel()
            lastAction = action
            await refreshPendingCount()
            syncPhase = .savedOnWatch
            status = syncPhase.label
            WKInterfaceDevice.current().play(.success)
        case .full(let limit):
            status = "已有 \(limit) 条未同步，请先连接网络"
            WKInterfaceDevice.current().play(.failure)
            return
        case .storageUnavailable:
            status = "保存失败，请释放手表空间后重试"
            WKInterfaceDevice.current().play(.failure)
            return
        }
        undoTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 5_000_000_000)
            guard !Task.isCancelled else { return }
            self?.lastAction = nil
            self?.flush()
        }
    }

    private func flush() {
        guard pendingOperationCount == 0, lastAction == nil, flushTask == nil else {
            flushRequested = true
            return
        }
        flushRequested = false
        flushTask = Task { [weak self] in
            await self?.performFlush()
            self?.flushTask = nil
            self?.resumeRequestedFlush()
        }
    }

    private func resumeRequestedFlush() {
        if flushRequested, pendingOperationCount == 0, lastAction == nil, flushTask == nil { flush() }
    }

    private func performFlush() async {
        let actions = await storage.perform { FeedbackWatchStorage.actionsReadyForTransfer() }
        // 读取期间可能收到新点击或撤销；撤销窗口结束后再标记/发送这一批。
        guard pendingOperationCount == 0, lastAction == nil else { flushRequested = true; return }
        guard !actions.isEmpty else {
            await refreshPendingCount()
            if pendingCount == 0 {
                syncPhase = .synced
                status = syncPhase.label
            } else if let readyAt = await storage.perform({ FeedbackWatchStorage.nextTransferEligibleAt() }) {
                // 全部仍在冷却时继续调度，不要结束前台链。
                scheduleRetry(at: readyAt)
            }
            return
        }

        await storage.perform { FeedbackWatchStorage.markTransferAttempts(actions.map(\.id)) }
        if let configuration = FeedbackWatchRemoteCredentialStore.load(), configuration.isUsable {
            syncPhase = .waitingForServer
            status = "正在通过网络同步"
            do {
                await consume(try await remoteClient.sync(actions, configuration: configuration))
                return
            } catch let error as FeedbackWatchRemoteError {
                if case .rejected(let code, _) = error, code == 401 || code == 403 {
                    FeedbackWatchRemoteCredentialStore.clear()
                }
                status = "独立连接暂不可用，改由 iPhone 同步"
            } catch {
                status = "网络暂不可用，改由 iPhone 同步"
            }
        }

        guard let session, session.activationState == .activated else {
            syncPhase = .savedOnWatch
            status = "已离线保存"
            scheduleRetry(at: await storage.perform { FeedbackWatchStorage.nextTransferEligibleAt() })
            return
        }
        let message: [String: Any] = [
            FeedbackWatchMessage.typeKey: FeedbackWatchMessage.actionBatch,
            FeedbackWatchMessage.actionsKey: actions.map(\.dictionary),
        ]
        syncPhase = .sendingToPhone
        status = syncPhase.label
        if session.isReachable, let reply = await send(message, through: session) {
            await consume(reply)
            return
        }
        session.transferUserInfo(message)
        syncPhase = .waitingForServer
        status = "iPhone 收到后将自动同步"
        scheduleRetry(at: await storage.perform { FeedbackWatchStorage.nextTransferEligibleAt() })
    }

    private func send(_ message: [String: Any], through session: WCSession) async -> [String: Any]? {
        await withCheckedContinuation { continuation in
            session.sendMessage(message) { reply in
                continuation.resume(returning: reply)
            } errorHandler: { _ in
                continuation.resume(returning: nil)
            }
        }
    }

    private func consume(_ result: FeedbackWatchSyncResult) async {
        if let projection = result.projection { await save(projection) }
        await finishSync(
            acknowledgedActionIDs: result.acknowledgedActionIDs,
            terminalActionIDs: result.terminalActionIDs,
            terminalMessage: result.terminalMessage
        )
    }

    private func consume(_ message: [String: Any]) async {
        if let data = message[FeedbackWatchMessage.remoteConfigurationKey] as? Data,
           let configuration = try? JSONDecoder().decode(FeedbackWatchRemoteConfiguration.self, from: data) {
            _ = FeedbackWatchRemoteCredentialStore.save(configuration)
        }
        if let data = message[FeedbackWatchMessage.projectionKey] as? Data,
           let projection = try? JSONDecoder().decode(FeedbackWatchProjection.self, from: data) {
            await save(projection)
        }
        if message[FeedbackWatchMessage.typeKey] as? String == "feedback-error" {
            syncPhase = .savedOnWatch
            status = message["message"] as? String ?? "同步失败，稍后重试"
            scheduleRetry(at: await storage.perform { FeedbackWatchStorage.nextTransferEligibleAt() })
            return
        }
        guard message[FeedbackWatchMessage.typeKey] as? String == FeedbackWatchMessage.acknowledgement else { return }
        await finishSync(
            acknowledgedActionIDs: message[FeedbackWatchMessage.actionIDsKey] as? [String] ?? [],
            terminalActionIDs: message[FeedbackWatchMessage.terminalActionIDsKey] as? [String] ?? [],
            terminalMessage: message[FeedbackWatchMessage.terminalMessageKey] as? String
        )
    }

    private func save(_ projection: FeedbackWatchProjection) async {
        await storage.perform { FeedbackWatchStorage.saveProjection(projection) }
        await refreshPendingCount()
        WidgetCenter.shared.reloadAllTimelines()
        synchronizeLocalReminder()
    }

    private func finishSync(
        acknowledgedActionIDs: [String],
        terminalActionIDs: [String],
        terminalMessage: String?
    ) async {
        let completed = Set(acknowledgedActionIDs + terminalActionIDs)
        await storage.perform {
            FeedbackWatchStorage.remove(completed)
            if !completed.isEmpty { FeedbackWatchStorage.markSyncCompleted() }
        }
        if let lastAction, completed.contains(lastAction.id) { self.lastAction = nil }
        await refreshPendingCount()
        if let terminalMessage {
            status = terminalMessage
            WKInterfaceDevice.current().play(.notification)
        } else {
            status = pendingCount == 0 ? "已安全同步" : "还有 \(pendingCount) 条等待同步"
        }
        syncPhase = pendingCount == 0 ? .synced : .savedOnWatch
        if pendingCount > 0 { scheduleRetry(at: await storage.perform { FeedbackWatchStorage.nextTransferEligibleAt() }) }
    }

    private func refreshPendingCount() async {
        let snapshot = await storage.snapshot()
        guard snapshot.revision >= storageRevision else { return }
        storageRevision = snapshot.revision
        diagnostics = snapshot.diagnostics
        pendingCount = snapshot.diagnostics.pendingCount
        projection = snapshot.projection
    }

    private func scheduleRetry(at date: Date? = nil) {
        guard pendingCount > 0, retryTask == nil else { return }
        let target = date ?? Date().addingTimeInterval(30)
        let delay = max(1, target.timeIntervalSinceNow)
        WKExtension.shared().scheduleBackgroundRefresh(
            withPreferredDate: max(target, Date().addingTimeInterval(1)),
            userInfo: nil,
            scheduledCompletion: { error in
                FeedbackWatchStorage.recordBackgroundScheduleResult(error: error)
            }
        )
        retryTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
            guard !Task.isCancelled else { return }
            self?.retryTask = nil
            self?.flush()
        }
    }

    private func synchronizeLocalReminder() {
        let projection = projection
        let phoneReachable = session?.isReachable == true
        Task {
            await FeedbackWatchLocalReminderScheduler.shared.synchronize(
                projection,
                phoneReachable: phoneReachable
            )
        }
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
            await self?.consume(session.receivedApplicationContext)
            self?.synchronizeLocalReminder()
            self?.flush()
        }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        Task { @MainActor [weak self] in
            self?.status = session.isReachable
                ? String(localized: "iPhone 在线")
                : String(localized: "离线保存中")
            self?.synchronizeLocalReminder()
            self?.flush()
        }
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        Task { @MainActor [weak self] in await self?.consume(applicationContext) }
    }

    nonisolated func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        Task { @MainActor [weak self] in await self?.consume(userInfo) }
    }
}
