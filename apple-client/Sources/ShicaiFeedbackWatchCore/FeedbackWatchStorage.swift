import CryptoKit
import Foundation

public struct FeedbackWatchOutboxDiagnostics: Equatable, Sendable {
    public static let empty = FeedbackWatchOutboxDiagnostics(backgroundScheduleFailureCount: 0, decodeFailureCount: 0,
        lastAttemptAt: nil, lastSuccessfulSyncAt: nil, oldestPendingAt: nil, pendingCount: 0, recoveryCount: 0, retryCount: 0)

    public let backgroundScheduleFailureCount: Int
    public let decodeFailureCount: Int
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
    public static let decodeFailureCountKey = "feedback.watch.outbox-decode-failures.v1"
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

    /// v2：checksum 只对写入时的 statePayload 字节计算，读时不再二次 encode。
    private struct OutboxEnvelope: Codable {
        let checksum: String
        let statePayload: Data
        let version: Int
    }

    /// v1 旧信封把 state 嵌在 JSON 里；校验失败仍可接受可读的 state。
    private struct LegacyOutboxEnvelope: Codable {
        let checksum: String
        let payload: Data?
        let state: OutboxState
        let version: Int
    }

    private enum OutboxLoadResult {
        case decoded(OutboxState)
        case unreadable
    }

    public static let sharedDefaults = UserDefaults(suiteName: suiteName) ?? .standard
    /// 测试可指向临时目录；生产保持 App Group。
    public static var outboxDirectoryOverride: URL?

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
        if defaults === sharedDefaults {
            switch readSharedOutbox() {
            case .decoded(let state): return state.actions
            case .unreadable: return []
            case .none: break
            }
        }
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
        let snapshot = transferSnapshot(defaults: defaults)
        let ready = snapshot.actions.filter { action in
            isTransferEligible(action, attempts: snapshot.attempts, now: now, minimumCooldown: minimumCooldown, maximumCooldown: maximumCooldown)
        }
        return Array(ready.prefix(min(maximumTransferBatchSize, max(1, maximumCount))))
    }

    /// 最早一条仍在冷却中的动作可再次发送的时刻；已有可发送项时返回 now。
    public static func nextTransferReadyDate(
        now: Date = Date(),
        minimumCooldown: TimeInterval = 15,
        maximumCooldown: TimeInterval = 15 * 60,
        defaults: UserDefaults = sharedDefaults
    ) -> Date? {
        nextTransferEligibleAt(now: now, minimumCooldown: minimumCooldown, maximumCooldown: maximumCooldown, defaults: defaults)
    }

    public static func nextTransferEligibleAt(
        now: Date = Date(),
        minimumCooldown: TimeInterval = 15,
        maximumCooldown: TimeInterval = 15 * 60,
        defaults: UserDefaults = sharedDefaults
    ) -> Date? {
        let snapshot = transferSnapshot(defaults: defaults)
        guard !snapshot.actions.isEmpty else { return nil }
        if snapshot.actions.contains(where: {
            isTransferEligible($0, attempts: snapshot.attempts, now: now, minimumCooldown: minimumCooldown, maximumCooldown: maximumCooldown)
        }) {
            return now
        }
        let timestamps = snapshot.actions.compactMap { action -> TimeInterval? in
            guard let previous = snapshot.attempts[action.id] else { return now.timeIntervalSince1970 }
            return previous.lastAttemptAt + transferCooldown(
                attemptCount: previous.count,
                minimumCooldown: minimumCooldown,
                maximumCooldown: maximumCooldown
            )
        }
        guard let earliest = timestamps.min() else { return now }
        return Date(timeIntervalSince1970: earliest)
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
        let snapshot = transferSnapshot(defaults: defaults)
        let iso = ISO8601DateFormatter()
        let lastAttempt = snapshot.attempts.values.map(\.lastAttemptAt).max().map { iso.string(from: Date(timeIntervalSince1970: $0)) }
        let lastSuccess = defaults.double(forKey: lastSuccessfulSyncKey)
        return FeedbackWatchOutboxDiagnostics(
            backgroundScheduleFailureCount: defaults.integer(forKey: backgroundScheduleFailureCountKey),
            decodeFailureCount: defaults.integer(forKey: decodeFailureCountKey),
            lastAttemptAt: lastAttempt,
            lastSuccessfulSyncAt: lastSuccess > 0 ? iso.string(from: Date(timeIntervalSince1970: lastSuccess)) : nil,
            oldestPendingAt: snapshot.actions.min(by: { $0.occurredAt < $1.occurredAt })?.occurredAt,
            pendingCount: snapshot.actions.count,
            recoveryCount: defaults.integer(forKey: recoveryCountKey),
            retryCount: snapshot.attempts.values.reduce(0) { $0 + $1.count }
        )
    }

    /// 可测的信封往返：对同一份 payload 字节做 checksum，不触及真实 App Group。
    public static func encodeOutboxEnvelopeForTesting(_ actions: [FeedbackWatchAction]) throws -> Data {
        let state = OutboxState(actions: actions, attempts: [:])
        guard let data = encodedEnvelope(state) else {
            throw NSError(domain: "FeedbackWatchStorage", code: 1, userInfo: [NSLocalizedDescriptionKey: "无法编码离线队列信封"])
        }
        return data
    }

    public static func decodeOutboxEnvelopeForTesting(_ data: Data) -> [FeedbackWatchAction]? {
        decodedState(from: data)?.state.actions
    }

    /// 双文件都无法解码时返回 nil，并增加显式错误计数；不会当成空队列。
    public static func resolveOutboxSourcesForTesting(
        primary: Data?,
        backup: Data?,
        defaults: UserDefaults
    ) -> [FeedbackWatchAction]? {
        switch resolveOutbox(primary: primary, backup: backup, defaults: defaults) {
        case .decoded(let state):
            return state.actions
        case .unreadable:
            return nil
        }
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

    private static func transferSnapshot(defaults: UserDefaults) -> OutboxState {
        if defaults === sharedDefaults {
            if case .decoded(let state) = readSharedOutbox() { return state }
            return OutboxState(actions: [], attempts: [:])
        }
        return OutboxState(actions: pendingActions(defaults: defaults), attempts: transferAttempts(defaults: defaults))
    }

    private static func transferCooldown(
        attemptCount: Int,
        minimumCooldown: TimeInterval,
        maximumCooldown: TimeInterval
    ) -> TimeInterval {
        let exponent = min(6, max(0, attemptCount - 1))
        return min(maximumCooldown, minimumCooldown * pow(2, Double(exponent)))
    }

    private static func isTransferEligible(
        _ action: FeedbackWatchAction,
        attempts: [String: TransferAttempt],
        now: Date,
        minimumCooldown: TimeInterval,
        maximumCooldown: TimeInterval
    ) -> Bool {
        guard let previous = attempts[action.id] else { return true }
        return now.timeIntervalSince1970 - previous.lastAttemptAt
            >= transferCooldown(attemptCount: previous.count, minimumCooldown: minimumCooldown, maximumCooldown: maximumCooldown)
    }

    /// App Group 文件配合 NSFileCoordinator，使 Watch App、组件和 App Intent 的读改写成为一个原子操作。
    private static var sharedOutboxDirectory: URL? {
        if let outboxDirectoryOverride { return outboxDirectoryOverride }
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: suiteName)
    }

    private static var sharedOutboxURL: URL? {
        sharedOutboxDirectory?.appendingPathComponent(outboxFileName, isDirectory: false)
    }

    private static var sharedOutboxBackupURL: URL? {
        sharedOutboxDirectory?.appendingPathComponent(outboxBackupFileName, isDirectory: false)
    }

    private static func legacyOutbox() -> OutboxState? {
        let actions = sharedDefaults.data(forKey: actionsKey)
            .flatMap { try? JSONDecoder().decode([FeedbackWatchAction].self, from: $0) } ?? []
        let attempts = transferAttempts(defaults: sharedDefaults)
        if actions.isEmpty && attempts.isEmpty { return nil }
        return OutboxState(actions: actions, attempts: attempts)
    }

    private static func checksum(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    private static func encodedEnvelope(_ state: OutboxState) -> Data? {
        guard let statePayload = try? JSONEncoder().encode(state) else { return nil }
        return try? JSONEncoder().encode(OutboxEnvelope(
            checksum: checksum(statePayload),
            statePayload: statePayload,
            version: 2
        ))
    }

    private static func decodedState(from data: Data) -> (state: OutboxState, needsRewrite: Bool)? {
        if let envelope = try? JSONDecoder().decode(OutboxEnvelope.self, from: data), envelope.version >= 2 {
            guard checksum(envelope.statePayload) == envelope.checksum,
                  let state = try? JSONDecoder().decode(OutboxState.self, from: envelope.statePayload) else {
                return nil
            }
            return (state, false)
        }
        if let envelope = try? JSONDecoder().decode(LegacyOutboxEnvelope.self, from: data) {
            if let payload = envelope.payload, checksum(payload) == envelope.checksum,
               let state = try? JSONDecoder().decode(OutboxState.self, from: payload) {
                return (state, true)
            }
            // v1 校验失败仍接受可读的 state，读成功后按 v2 回写。
            return (envelope.state, true)
        }
        if let state = try? JSONDecoder().decode(OutboxState.self, from: data) {
            return (state, true)
        }
        return nil
    }

    private static func decodedState(at url: URL) -> (state: OutboxState, needsRewrite: Bool)? {
        guard let data = try? Data(contentsOf: url) else { return nil }
        return decodedState(from: data)
    }

    private static func fileExists(_ url: URL?) -> Bool {
        guard let url else { return false }
        return FileManager.default.fileExists(atPath: url.path)
    }

    private static func resolveOutbox(primary: Data?, backup: Data?, defaults: UserDefaults) -> OutboxLoadResult {
        if let primary, let decoded = decodedState(from: primary) {
            return .decoded(decoded.state)
        }
        if let backup, let recovered = decodedState(from: backup) {
            defaults.set(defaults.integer(forKey: recoveryCountKey) + 1, forKey: recoveryCountKey)
            return .decoded(recovered.state)
        }
        if primary != nil || backup != nil {
            defaults.set(min(1_000_000, defaults.integer(forKey: decodeFailureCountKey) + 1), forKey: decodeFailureCountKey)
            return .unreadable
        }
        return .decoded(OutboxState(actions: [], attempts: [:]))
    }

    private static func decodeOutbox(at url: URL) -> OutboxLoadResult {
        let primaryData = try? Data(contentsOf: url)
        let backupData = sharedOutboxBackupURL.flatMap { try? Data(contentsOf: $0) }
        let primaryPresent = fileExists(url) || primaryData != nil
        let backupPresent = fileExists(sharedOutboxBackupURL) || backupData != nil
        if let primaryData, let decoded = decodedState(from: primaryData) {
            if decoded.needsRewrite, let rewritten = encodedEnvelope(decoded.state) {
                try? rewritten.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            }
            return .decoded(decoded.state)
        }
        if let backupData, let recovered = decodedState(from: backupData) {
            sharedDefaults.set(sharedDefaults.integer(forKey: recoveryCountKey) + 1, forKey: recoveryCountKey)
            if let rewritten = encodedEnvelope(recovered.state) {
                try? rewritten.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            }
            return .decoded(recovered.state)
        }
        if primaryPresent || backupPresent {
            sharedDefaults.set(min(1_000_000, sharedDefaults.integer(forKey: decodeFailureCountKey) + 1), forKey: decodeFailureCountKey)
            return .unreadable
        }
        if let migrated = legacyOutbox() { return .decoded(migrated) }
        return .decoded(OutboxState(actions: [], attempts: [:]))
    }

    private static func readSharedOutbox() -> OutboxLoadResult? {
        guard let url = sharedOutboxURL else { return nil }
        processLock.lock()
        defer { processLock.unlock() }
        var result: OutboxLoadResult?
        var error: NSError?
        NSFileCoordinator().coordinate(readingItemAt: url.deletingLastPathComponent(), options: [], error: &error) { directory in
            result = decodeOutbox(at: directory.appendingPathComponent(outboxFileName, isDirectory: false))
        }
        return error == nil ? result : nil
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
            switch decodeOutbox(at: coordinatedURL) {
            case .unreadable:
                // 双文件都读不出时保留原文件，禁止用空队列覆盖未读出的动作。
                return
            case .decoded(let previousState):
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
        }
        return error == nil && writeSucceeded ? result : nil
    }
}