import CryptoKit
import Foundation

public struct FeedbackWatchOutboxDiagnostics: Equatable, Sendable {
    public let backgroundScheduleFailureCount: Int
    public let lastAttemptAt: String?
    public let lastSuccessfulSyncAt: String?
    public let oldestPendingAt: String?
    public let pendingCount: Int
    public let recoveryCount: Int
    public let retryCount: Int
}

public enum FeedbackWatchStorage {
    public static let suiteName = "group.com.lishihe.random-token-studio.mobile.watch"
    public static let maximumTransferBatchSize = 200
    private static let actionsKey = "feedback.watch.pending-actions.v1"
    private static let attemptsKey = "feedback.watch.transfer-attempts.v1"
    private static let contextKey = "feedback.watch.context.v1"
    private static let lastSuccessfulSyncKey = "feedback.watch.last-successful-sync.v1"
    private static let maximumPendingActionsKey = "feedback.watch.maximum-pending-actions.v1"
    private static let outboxFileName = "feedback-watch-outbox-v2.json"
    private static let outboxBackupFileName = "feedback-watch-outbox-v2.backup.json"
    private static let recoveryCountKey = "feedback.watch.outbox-recovery-count.v1"
    private static let backgroundScheduleFailureCountKey = "feedback.watch.background-schedule-failures.v1"
    private static let projectionKey = "feedback.watch.projection.v1"
    private static let processLock = NSLock()

    public enum EnqueueResult: Equatable, Sendable {
        case accepted
        case duplicate
        case full(limit: Int)
        case storageUnavailable
    }

    private struct TransferAttempt: Codable {
        let count: Int
        let lastAttemptAt: TimeInterval
    }

    private struct OutboxState: Codable {
        var actions: [FeedbackWatchAction]
        var attempts: [String: TransferAttempt]
    }

    private struct OutboxEnvelope: Codable {
        let checksum: String
        let state: OutboxState
        let version: Int
    }

    public static let sharedDefaults = UserDefaults(suiteName: suiteName) ?? .standard

    public static func currentContext(defaults: UserDefaults = sharedDefaults) -> FeedbackWatchContext {
        FeedbackWatchContext(rawValue: defaults.string(forKey: contextKey) ?? "") ?? .work
    }

    public static func saveCurrentContext(
        _ context: FeedbackWatchContext,
        defaults: UserDefaults = sharedDefaults
    ) {
        defaults.set(context.rawValue, forKey: contextKey)
    }

    @discardableResult
    public static func enqueue(_ action: FeedbackWatchAction, defaults: UserDefaults = sharedDefaults) -> [FeedbackWatchAction] {
        _ = tryEnqueue(action, defaults: defaults)
        return pendingActions(defaults: defaults)
    }

    @discardableResult
    public static func tryEnqueue(
        _ action: FeedbackWatchAction,
        defaults: UserDefaults = sharedDefaults
    ) -> EnqueueResult {
        if defaults === sharedDefaults {
            return updateSharedOutbox { state in
                if state.actions.contains(where: { $0.id == action.id }) { return .duplicate }
                let configuredLimit = defaults.integer(forKey: maximumPendingActionsKey)
                let limit = configuredLimit > 0 ? min(5_000, configuredLimit) : 500
                guard state.actions.count < limit else { return .full(limit: limit) }
                state.actions.append(action)
                return .accepted
            } ?? .storageUnavailable
        }
        var actions = pendingActions(defaults: defaults)
        if actions.contains(where: { $0.id == action.id }) { return .duplicate }
        let configuredLimit = defaults.integer(forKey: maximumPendingActionsKey)
        let limit = configuredLimit > 0 ? min(5_000, configuredLimit) : 500
        guard actions.count < limit else { return .full(limit: limit) }
        actions.append(action)
        return save(actions, defaults: defaults) ? .accepted : .storageUnavailable
    }

    public static func pendingActions(defaults: UserDefaults = sharedDefaults) -> [FeedbackWatchAction] {
        if defaults === sharedDefaults, let state = readSharedOutbox() { return state.actions }
        guard let data = defaults.data(forKey: actionsKey),
              let actions = try? JSONDecoder().decode([FeedbackWatchAction].self, from: data) else { return [] }
        return actions
    }

    public static func actionsReadyForTransfer(
        now: Date = Date(),
        minimumCooldown: TimeInterval = 15,
        maximumCooldown: TimeInterval = 15 * 60,
        maximumCount: Int = maximumTransferBatchSize,
        defaults: UserDefaults = sharedDefaults
    ) -> [FeedbackWatchAction] {
        let state = defaults === sharedDefaults ? readSharedOutbox() : nil
        let attempts = state?.attempts ?? transferAttempts(defaults: defaults)
        let actions = state?.actions ?? pendingActions(defaults: defaults)
        let ready = actions.filter { action in
            guard let previous = attempts[action.id] else { return true }
            let exponent = min(6, max(0, previous.count - 1))
            let cooldown = min(maximumCooldown, minimumCooldown * pow(2, Double(exponent)))
            return now.timeIntervalSince1970 - previous.lastAttemptAt >= cooldown
        }
        return Array(ready.prefix(min(maximumTransferBatchSize, max(1, maximumCount))))
    }

    public static func markTransferAttempt(
        _ actionID: String,
        at date: Date = Date(),
        defaults: UserDefaults = sharedDefaults
    ) {
        markTransferAttempts([actionID], at: date, defaults: defaults)
    }

    public static func markTransferAttempts(
        _ actionIDs: some Sequence<String>,
        at date: Date = Date(),
        defaults: UserDefaults = sharedDefaults
    ) {
        let ids = Set(actionIDs)
        guard !ids.isEmpty else { return }
        if defaults === sharedDefaults {
            _ = updateSharedOutbox { state in
                for actionID in ids {
                    state.attempts[actionID] = TransferAttempt(
                        count: min(100, (state.attempts[actionID]?.count ?? 0) + 1),
                        lastAttemptAt: date.timeIntervalSince1970
                    )
                }
            }
            return
        }
        var attempts = transferAttempts(defaults: defaults)
        for actionID in ids {
            attempts[actionID] = TransferAttempt(
                count: min(100, (attempts[actionID]?.count ?? 0) + 1),
                lastAttemptAt: date.timeIntervalSince1970
            )
        }
        saveTransferAttempts(attempts, defaults: defaults)
    }

    public static func remove(_ actionIDs: some Sequence<String>, defaults: UserDefaults = sharedDefaults) {
        let ids = Set(actionIDs)
        guard !ids.isEmpty else { return }
        if defaults === sharedDefaults {
            _ = updateSharedOutbox { state in
                state.actions.removeAll { ids.contains($0.id) }
                ids.forEach { state.attempts.removeValue(forKey: $0) }
            }
            return
        }
        _ = save(pendingActions(defaults: defaults).filter { !ids.contains($0.id) }, defaults: defaults)
        var attempts = transferAttempts(defaults: defaults)
        ids.forEach { attempts.removeValue(forKey: $0) }
        saveTransferAttempts(attempts, defaults: defaults)
    }

    public static func saveProjection(_ projection: FeedbackWatchProjection, defaults: UserDefaults = sharedDefaults) {
        guard let data = try? JSONEncoder().encode(projection) else { return }
        defaults.set(data, forKey: projectionKey)
    }

    public static func projection(defaults: UserDefaults = sharedDefaults) -> FeedbackWatchProjection {
        guard let data = defaults.data(forKey: projectionKey),
              let projection = try? JSONDecoder().decode(FeedbackWatchProjection.self, from: data) else {
            return FeedbackWatchProjection()
        }
        return projection
    }

    public static func reset(defaults: UserDefaults = sharedDefaults) {
        if defaults === sharedDefaults { _ = updateSharedOutbox { $0 = OutboxState(actions: [], attempts: [:]) } }
        defaults.removeObject(forKey: actionsKey)
        defaults.removeObject(forKey: attemptsKey)
        defaults.removeObject(forKey: lastSuccessfulSyncKey)
        defaults.removeObject(forKey: projectionKey)
    }

    public static func markSyncCompleted(at date: Date = Date(), defaults: UserDefaults = sharedDefaults) {
        defaults.set(date.timeIntervalSince1970, forKey: lastSuccessfulSyncKey)
    }

    public static func resetTransferCooldowns(defaults: UserDefaults = sharedDefaults) {
        if defaults === sharedDefaults {
            _ = updateSharedOutbox { $0.attempts.removeAll() }
        } else {
            defaults.removeObject(forKey: attemptsKey)
        }
    }

    public static func recordBackgroundScheduleResult(
        error: Error?,
        defaults: UserDefaults = sharedDefaults
    ) {
        guard error != nil else { return }
        defaults.set(
            min(1_000_000, defaults.integer(forKey: backgroundScheduleFailureCountKey) + 1),
            forKey: backgroundScheduleFailureCountKey
        )
    }

    public static func diagnostics(defaults: UserDefaults = sharedDefaults) -> FeedbackWatchOutboxDiagnostics {
        let state = defaults === sharedDefaults ? readSharedOutbox() : nil
        let actions = state?.actions ?? pendingActions(defaults: defaults)
        let attempts = state?.attempts ?? transferAttempts(defaults: defaults)
        let iso = ISO8601DateFormatter()
        let lastAttempt = attempts.values.map(\.lastAttemptAt).max().map { iso.string(from: Date(timeIntervalSince1970: $0)) }
        let lastSuccess = defaults.double(forKey: lastSuccessfulSyncKey)
        return FeedbackWatchOutboxDiagnostics(
            backgroundScheduleFailureCount: defaults.integer(forKey: backgroundScheduleFailureCountKey),
            lastAttemptAt: lastAttempt,
            lastSuccessfulSyncAt: lastSuccess > 0 ? iso.string(from: Date(timeIntervalSince1970: lastSuccess)) : nil,
            oldestPendingAt: actions.min(by: { $0.occurredAt < $1.occurredAt })?.occurredAt,
            pendingCount: actions.count,
            recoveryCount: defaults.integer(forKey: recoveryCountKey),
            retryCount: attempts.values.reduce(0) { $0 + $1.count }
        )
    }

    @discardableResult
    private static func save(_ actions: [FeedbackWatchAction], defaults: UserDefaults) -> Bool {
        guard let data = try? JSONEncoder().encode(actions) else { return false }
        defaults.set(data, forKey: actionsKey)
        return defaults.data(forKey: actionsKey) == data
    }

    private static func transferAttempts(defaults: UserDefaults) -> [String: TransferAttempt] {
        if let data = defaults.data(forKey: attemptsKey),
           let attempts = try? JSONDecoder().decode([String: TransferAttempt].self, from: data) {
            return attempts
        }
        // 兼容首个 Watch 版本保存的单一时间戳格式。
        return (defaults.dictionary(forKey: attemptsKey) as? [String: TimeInterval] ?? [:]).mapValues {
            TransferAttempt(count: 1, lastAttemptAt: $0)
        }
    }

    private static func saveTransferAttempts(_ attempts: [String: TransferAttempt], defaults: UserDefaults) {
        guard let data = try? JSONEncoder().encode(attempts) else { return }
        defaults.set(data, forKey: attemptsKey)
    }

    /// App Group 文件配合 NSFileCoordinator，使 Watch App、组件和 App Intent 的读改写成为一个原子操作。
    private static var sharedOutboxURL: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: suiteName)?
            .appendingPathComponent(outboxFileName, isDirectory: false)
    }

    private static var sharedOutboxBackupURL: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: suiteName)?
            .appendingPathComponent(outboxBackupFileName, isDirectory: false)
    }

    private static func legacyOutbox() -> OutboxState {
        let actions = sharedDefaults.data(forKey: actionsKey)
            .flatMap { try? JSONDecoder().decode([FeedbackWatchAction].self, from: $0) } ?? []
        return OutboxState(actions: actions, attempts: transferAttempts(defaults: sharedDefaults))
    }

    private static func checksum(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    private static func encodedEnvelope(_ state: OutboxState) -> Data? {
        guard let stateData = try? JSONEncoder().encode(state) else { return nil }
        return try? JSONEncoder().encode(OutboxEnvelope(
            checksum: checksum(stateData),
            state: state,
            version: 1
        ))
    }

    private static func decodedState(at url: URL) -> OutboxState? {
        guard let data = try? Data(contentsOf: url) else { return nil }
        if let envelope = try? JSONDecoder().decode(OutboxEnvelope.self, from: data),
           envelope.version == 1,
           let stateData = try? JSONEncoder().encode(envelope.state),
           checksum(stateData) == envelope.checksum {
            return envelope.state
        }
        // Compatibility with the first atomic-file release.
        return try? JSONDecoder().decode(OutboxState.self, from: data)
    }

    private static func decodeOutbox(at url: URL) -> OutboxState {
        if let state = decodedState(at: url) { return state }
        if let backupURL = sharedOutboxBackupURL,
           let recovered = decodedState(at: backupURL) {
            sharedDefaults.set(sharedDefaults.integer(forKey: recoveryCountKey) + 1, forKey: recoveryCountKey)
            return recovered
        }
        return legacyOutbox()
    }

    private static func readSharedOutbox() -> OutboxState? {
        guard let url = sharedOutboxURL else { return nil }
        processLock.lock()
        defer { processLock.unlock() }
        var state: OutboxState?
        var error: NSError?
        NSFileCoordinator().coordinate(readingItemAt: url.deletingLastPathComponent(), options: [], error: &error) { directory in
            state = decodeOutbox(at: directory.appendingPathComponent(outboxFileName, isDirectory: false))
        }
        return error == nil ? state : nil
    }

    private static func updateSharedOutbox<Result>(
        _ update: (inout OutboxState) -> Result
    ) -> Result? {
        guard let url = sharedOutboxURL else { return nil }
        processLock.lock()
        defer { processLock.unlock() }
        var result: Result?
        var writeSucceeded = false
        var error: NSError?
        NSFileCoordinator().coordinate(writingItemAt: url.deletingLastPathComponent(), options: .forMerging, error: &error) { directory in
            let coordinatedURL = directory.appendingPathComponent(outboxFileName, isDirectory: false)
            let previousState = decodeOutbox(at: coordinatedURL)
            let previousData = encodedEnvelope(previousState)
            var state = previousState
            result = update(&state)
            guard let data = encodedEnvelope(state) else { return }
            do {
                try FileManager.default.createDirectory(
                    at: coordinatedURL.deletingLastPathComponent(),
                    withIntermediateDirectories: true
                )
                if let backupURL = sharedOutboxBackupURL, let previousData {
                    // Preserve the last committed primary state; a crash before primary replacement must not win with newer backup data.
                    try previousData.write(to: backupURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                }
                try data.write(to: coordinatedURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                sharedDefaults.removeObject(forKey: actionsKey)
                sharedDefaults.removeObject(forKey: attemptsKey)
                writeSucceeded = true
            } catch {
                writeSucceeded = false
            }
        }
        return error == nil && writeSucceeded ? result : nil
    }
}
