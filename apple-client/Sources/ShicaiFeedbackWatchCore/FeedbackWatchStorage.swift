import Foundation

public enum FeedbackWatchStorage {
    public static let suiteName = "group.com.lishihe.random-token-studio.mobile.watch"
    private static let actionsKey = "feedback.watch.pending-actions.v1"
    private static let attemptsKey = "feedback.watch.transfer-attempts.v1"
    private static let contextKey = "feedback.watch.context.v1"
    private static let maximumPendingActionsKey = "feedback.watch.maximum-pending-actions.v1"
    private static let projectionKey = "feedback.watch.projection.v1"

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

    public static var sharedDefaults: UserDefaults {
        UserDefaults(suiteName: suiteName) ?? .standard
    }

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
        var actions = pendingActions(defaults: defaults)
        if actions.contains(where: { $0.id == action.id }) { return .duplicate }
        let configuredLimit = defaults.integer(forKey: maximumPendingActionsKey)
        let limit = configuredLimit > 0 ? min(5_000, configuredLimit) : 500
        guard actions.count < limit else { return .full(limit: limit) }
        actions.append(action)
        return save(actions, defaults: defaults) ? .accepted : .storageUnavailable
    }

    public static func pendingActions(defaults: UserDefaults = sharedDefaults) -> [FeedbackWatchAction] {
        guard let data = defaults.data(forKey: actionsKey),
              let actions = try? JSONDecoder().decode([FeedbackWatchAction].self, from: data) else { return [] }
        return actions
    }

    public static func actionsReadyForTransfer(
        now: Date = Date(),
        minimumCooldown: TimeInterval = 15,
        maximumCooldown: TimeInterval = 15 * 60,
        defaults: UserDefaults = sharedDefaults
    ) -> [FeedbackWatchAction] {
        let attempts = transferAttempts(defaults: defaults)
        return pendingActions(defaults: defaults).filter { action in
            guard let previous = attempts[action.id] else { return true }
            let exponent = min(6, max(0, previous.count - 1))
            let cooldown = min(maximumCooldown, minimumCooldown * pow(2, Double(exponent)))
            return now.timeIntervalSince1970 - previous.lastAttemptAt >= cooldown
        }
    }

    public static func markTransferAttempt(
        _ actionID: String,
        at date: Date = Date(),
        defaults: UserDefaults = sharedDefaults
    ) {
        var attempts = transferAttempts(defaults: defaults)
        attempts[actionID] = TransferAttempt(
            count: min(100, (attempts[actionID]?.count ?? 0) + 1),
            lastAttemptAt: date.timeIntervalSince1970
        )
        saveTransferAttempts(attempts, defaults: defaults)
    }

    public static func remove(_ actionIDs: some Sequence<String>, defaults: UserDefaults = sharedDefaults) {
        let ids = Set(actionIDs)
        guard !ids.isEmpty else { return }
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
        defaults.removeObject(forKey: actionsKey)
        defaults.removeObject(forKey: attemptsKey)
        defaults.removeObject(forKey: projectionKey)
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
}
