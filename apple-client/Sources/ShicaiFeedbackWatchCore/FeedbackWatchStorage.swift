import Foundation

public enum FeedbackWatchStorage {
    public static let suiteName = "group.com.lishihe.random-token-studio.mobile.watch"
    private static let actionsKey = "feedback.watch.pending-actions.v1"
    private static let attemptsKey = "feedback.watch.transfer-attempts.v1"
    private static let projectionKey = "feedback.watch.projection.v1"

    public static var sharedDefaults: UserDefaults {
        UserDefaults(suiteName: suiteName) ?? .standard
    }

    @discardableResult
    public static func enqueue(_ action: FeedbackWatchAction, defaults: UserDefaults = sharedDefaults) -> [FeedbackWatchAction] {
        var actions = pendingActions(defaults: defaults)
        if !actions.contains(where: { $0.id == action.id }) { actions.append(action) }
        actions = Array(actions.suffix(50))
        save(actions, defaults: defaults)
        return actions
    }

    public static func pendingActions(defaults: UserDefaults = sharedDefaults) -> [FeedbackWatchAction] {
        guard let data = defaults.data(forKey: actionsKey),
              let actions = try? JSONDecoder().decode([FeedbackWatchAction].self, from: data) else { return [] }
        return actions
    }

    public static func actionsReadyForTransfer(
        now: Date = Date(),
        cooldown: TimeInterval = 15 * 60,
        defaults: UserDefaults = sharedDefaults
    ) -> [FeedbackWatchAction] {
        let attempts = transferAttempts(defaults: defaults)
        return pendingActions(defaults: defaults).filter { action in
            guard let previous = attempts[action.id] else { return true }
            return now.timeIntervalSince1970 - previous >= cooldown
        }
    }

    public static func markTransferAttempt(
        _ actionID: String,
        at date: Date = Date(),
        defaults: UserDefaults = sharedDefaults
    ) {
        var attempts = transferAttempts(defaults: defaults)
        attempts[actionID] = date.timeIntervalSince1970
        defaults.set(attempts, forKey: attemptsKey)
    }

    public static func remove(_ actionIDs: some Sequence<String>, defaults: UserDefaults = sharedDefaults) {
        let ids = Set(actionIDs)
        guard !ids.isEmpty else { return }
        save(pendingActions(defaults: defaults).filter { !ids.contains($0.id) }, defaults: defaults)
        var attempts = transferAttempts(defaults: defaults)
        ids.forEach { attempts.removeValue(forKey: $0) }
        defaults.set(attempts, forKey: attemptsKey)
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

    private static func save(_ actions: [FeedbackWatchAction], defaults: UserDefaults) {
        guard let data = try? JSONEncoder().encode(actions) else { return }
        defaults.set(data, forKey: actionsKey)
    }

    private static func transferAttempts(defaults: UserDefaults) -> [String: TimeInterval] {
        defaults.dictionary(forKey: attemptsKey) as? [String: TimeInterval] ?? [:]
    }
}
