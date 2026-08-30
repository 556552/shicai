import Foundation
import UserNotifications

extension Notification.Name {
    static let shicaiOpenMemory = Notification.Name("shicai.open-memory")
}

protocol NotificationSchedulingCenter: Sendable {
    func authorizationStatus() async -> UNAuthorizationStatus
    func requestAuthorization(options: UNAuthorizationOptions) async throws -> Bool
    func removePendingNotificationRequests(withIdentifiers identifiers: [String]) async
    func add(_ request: UNNotificationRequest) async throws
}

final class SystemNotificationSchedulingCenter: NotificationSchedulingCenter, @unchecked Sendable {
    private let center: UNUserNotificationCenter

    init(_ center: UNUserNotificationCenter) {
        self.center = center
    }

    func authorizationStatus() async -> UNAuthorizationStatus {
        await center.notificationSettings().authorizationStatus
    }

    func requestAuthorization(options: UNAuthorizationOptions) async throws -> Bool {
        try await center.requestAuthorization(options: options)
    }

    func removePendingNotificationRequests(withIdentifiers identifiers: [String]) async {
        center.removePendingNotificationRequests(withIdentifiers: identifiers)
    }

    func add(_ request: UNNotificationRequest) async throws {
        try await center.add(request)
    }
}

func notificationAuthorizationAllowsScheduling(_ status: UNAuthorizationStatus) -> Bool {
    switch status {
    case .authorized, .provisional:
        return true
    #if os(iOS)
    case .ephemeral:
        return true
    #endif
    default:
        return false
    }
}

/// Serializes notification mutations while allowing a newly queued operation to invalidate one suspended in an await.
actor NotificationSynchronizationCoordinator {
    private var generation: UInt64 = 0
    private var isLocked = false
    private var pending: (generation: UInt64, continuation: CheckedContinuation<UInt64?, Never>)?

    func acquire() async -> UInt64? {
        generation &+= 1
        let acquiredGeneration = generation
        if !isLocked {
            isLocked = true
            return acquiredGeneration
        }
        return await withCheckedContinuation { continuation in
            // 只保留最新操作；被覆盖的等待者尚未持锁，可以直接结束而不进入副作用区。
            pending?.continuation.resume(returning: nil)
            pending = (acquiredGeneration, continuation)
        }
    }

    func isCurrent(_ candidate: UInt64) -> Bool {
        candidate == generation
    }

    func currentGeneration() -> UInt64 {
        generation
    }

    func release() {
        guard let next = pending else {
            isLocked = false
            return
        }
        pending = nil
        next.continuation.resume(returning: next.generation)
    }
}

/// Persists the next review reminder with the operating system so it can fire after the app exits.
public final class MemoryNotificationScheduler: NSObject, UNUserNotificationCenterDelegate, @unchecked Sendable {
    public static let shared = MemoryNotificationScheduler()

    private let center: any NotificationSchedulingCenter
    private let systemCenter: UNUserNotificationCenter?
    private let defaults: UserDefaults
    private let synchronization: NotificationSynchronizationCoordinator
    private let reminderIdentifier = "shicai.memory-reminder"
    private let snoozeIdentifier = "shicai.memory-reminder-snooze"
    private let categoryIdentifier = "shicai.memory-review-actions"
    private let scheduledKeyDefaultsKey = "apple.memoryNotificationScheduledKey"
    private let localSnoozeDefaultsKey = "apple.memoryNotificationLocalSnoozedUntil"

    private override init() {
        let systemCenter = UNUserNotificationCenter.current()
        center = SystemNotificationSchedulingCenter(systemCenter)
        self.systemCenter = systemCenter
        defaults = .standard
        synchronization = NotificationSynchronizationCoordinator()
        super.init()
    }

    init(
        center: any NotificationSchedulingCenter,
        defaults: UserDefaults,
        synchronization: NotificationSynchronizationCoordinator = NotificationSynchronizationCoordinator()
    ) {
        self.center = center
        systemCenter = nil
        self.defaults = defaults
        self.synchronization = synchronization
        super.init()
    }

    public func configure() {
        guard let systemCenter else { return }
        systemCenter.delegate = self
        systemCenter.setNotificationCategories([
            memoryNotificationCategory,
            FeedbackNotificationScheduler.notificationCategory,
        ])
    }

    public func requestAuthorization() async -> Bool {
        do {
            return try await center.requestAuthorization(options: [.alert, .badge, .sound])
        } catch {
            return false
        }
    }

    public func synchronize(_ snapshot: WorkspaceSnapshot, now: Date = Date()) async {
        guard let generation = await synchronization.acquire() else { return }
        await synchronize(snapshot, now: now, generation: generation)
        await synchronization.release()
    }

    private func synchronize(_ snapshot: WorkspaceSnapshot, now: Date, generation: UInt64) async {
        guard await isCurrent(generation) else { return }
        guard snapshot.settings.bool("memoryEnabled", default: true),
              snapshot.settings.bool("memoryAppleNotificationsEnabled") else {
            await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
            defaults.removeObject(forKey: scheduledKeyDefaultsKey)
            return
        }
        let authorization = await center.authorizationStatus()
        guard await isCurrent(generation) else { return }
        guard notificationAuthorizationAllowsScheduling(authorization) else {
            await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
            defaults.removeObject(forKey: scheduledKeyDefaultsKey)
            return
        }
        guard await isCurrent(generation) else { return }
        let localSnooze = localSnoozedUntil()
        if localSnooze.map({ $0 > now && snapshot.memoryDueCount > 0 }) != true {
            guard await isCurrent(generation) else { return }
            defaults.removeObject(forKey: localSnoozeDefaultsKey)
        }
        guard let plan = nextPlan(snapshot, now: now, localSnooze: localSnooze) else {
            await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
            defaults.removeObject(forKey: scheduledKeyDefaultsKey)
            return
        }
        let previousKey = defaults.string(forKey: scheduledKeyDefaultsKey)
        if previousKey == plan.key, plan.date <= now.addingTimeInterval(5) {
            return
        }
        let content = notificationContent(
            count: plan.count,
            snoozeMinutes: snapshot.settings.int("memorySnoozeMinutes", default: 120),
            quietStart: snapshot.settings.string("memoryQuietStart", default: "22:00"),
            quietEnd: snapshot.settings.string("memoryQuietEnd", default: "08:00"),
            quietEnabled: snapshot.settings.bool("memoryQuietHoursEnabled")
        )
        let request = UNNotificationRequest(
            identifier: reminderIdentifier,
            content: content,
            trigger: UNTimeIntervalNotificationTrigger(
                timeInterval: max(1, plan.date.timeIntervalSince(now)),
                repeats: false
            )
        )
        do {
            guard await isCurrent(generation) else { return }
            await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
            defaults.removeObject(forKey: scheduledKeyDefaultsKey)
            guard await isCurrent(generation) else { return }
            try await center.add(request)
            guard await isCurrent(generation) else {
                await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
                return
            }
            defaults.set(plan.key, forKey: scheduledKeyDefaultsKey)
        } catch {
            // 系统拒绝登记时保留应用功能，下一次数据同步会再次尝试。
        }
    }

    public func snooze(minutes: Int, settings: [String: JSONValue], now: Date = Date()) async {
        guard let generation = await synchronization.acquire() else { return }
        await snooze(minutes: minutes, settings: settings, now: now, generation: generation)
        await synchronization.release()
    }

    private func snooze(minutes: Int, settings: [String: JSONValue], now: Date, generation: UInt64) async {
        guard await isCurrent(generation) else { return }
        let safeMinutes = min(1_440, max(5, minutes))
        let quietEnabled = settings.bool("memoryQuietHoursEnabled")
        let quietStart = settings.string("memoryQuietStart", default: "22:00")
        let quietEnd = settings.string("memoryQuietEnd", default: "08:00")
        let date = quietAdjustedDate(
            now.addingTimeInterval(TimeInterval(safeMinutes * 60)),
            enabled: quietEnabled,
            start: quietStart,
            end: quietEnd
        )
        let content = notificationContent(
            count: 0,
            snoozeMinutes: safeMinutes,
            quietStart: quietStart,
            quietEnd: quietEnd,
            quietEnabled: quietEnabled
        )
        content.body = "稍后提醒时间已到，可以继续今天的复习"
        do {
            guard await isCurrent(generation) else { return }
            await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
            defaults.removeObject(forKey: scheduledKeyDefaultsKey)
            defaults.removeObject(forKey: localSnoozeDefaultsKey)
            guard await isCurrent(generation) else { return }
            try await center.add(UNNotificationRequest(
                identifier: snoozeIdentifier,
                content: content,
                trigger: UNTimeIntervalNotificationTrigger(
                    timeInterval: max(1, date.timeIntervalSince(now)),
                    repeats: false
                )
            ))
            guard await isCurrent(generation) else {
                await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
                return
            }
            defaults.set(date.timeIntervalSince1970, forKey: localSnoozeDefaultsKey)
            defaults.set("local-snooze:\(date.timeIntervalSince1970)", forKey: scheduledKeyDefaultsKey)
        } catch {
            if await isCurrent(generation) {
                defaults.set(date.timeIntervalSince1970, forKey: localSnoozeDefaultsKey)
            }
            // 稍后提醒失败不影响用户继续在应用内复习。
        }
    }

    public func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .sound])
    }

    public func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        if response.notification.request.content.categoryIdentifier == FeedbackNotificationScheduler.categoryIdentifier {
            FeedbackNotificationScheduler.shared.handle(response, completionHandler: completionHandler)
            return
        }
        if response.actionIdentifier == "snooze-memory" {
            let userInfo = response.notification.request.content.userInfo
            let minutes = userInfo["snoozeMinutes"] as? Int ?? 120
            let settings: [String: JSONValue] = [
                "memoryQuietHoursEnabled": .bool(userInfo["quietEnabled"] as? Bool ?? false),
                "memoryQuietStart": .string(userInfo["quietStart"] as? String ?? "22:00"),
                "memoryQuietEnd": .string(userInfo["quietEnd"] as? String ?? "08:00"),
            ]
            Task {
                await snooze(minutes: minutes, settings: settings)
                completionHandler()
            }
            return
        }
        if response.actionIdentifier == "open-memory"
            || response.actionIdentifier == UNNotificationDefaultActionIdentifier {
            NotificationCenter.default.post(name: .shicaiOpenMemory, object: nil)
        }
        completionHandler()
    }

    private var memoryNotificationCategory: UNNotificationCategory {
        UNNotificationCategory(
            identifier: categoryIdentifier,
            actions: [
                UNNotificationAction(identifier: "open-memory", title: "开始复习", options: [.foreground]),
                UNNotificationAction(identifier: "snooze-memory", title: "稍后提醒", options: []),
            ],
            intentIdentifiers: [],
            options: []
        )
    }

    private func nextPlan(
        _ snapshot: WorkspaceSnapshot,
        now: Date,
        localSnooze: Date?
    ) -> (date: Date, count: Int, key: String)? {
        let settings = snapshot.settings
        let quietEnabled = settings.bool("memoryQuietHoursEnabled")
        let quietStart = settings.string("memoryQuietStart", default: "22:00")
        let quietEnd = settings.string("memoryQuietEnd", default: "08:00")
        if let localSnooze, localSnooze > now, snapshot.memoryDueCount > 0 {
            return (localSnooze, snapshot.memoryDueCount, "local-snooze:\(localSnooze.timeIntervalSince1970)")
        }
        if let snoozedUntil = isoDate(settings.string("memoryReminderSnoozedUntil")),
           snoozedUntil > now, snapshot.memoryDueCount > 0 {
            let date = quietAdjustedDate(snoozedUntil, enabled: quietEnabled, start: quietStart, end: quietEnd)
            return (date, snapshot.memoryDueCount, "snooze:\(snoozedUntil.timeIntervalSince1970)")
        }
        let notifyTime = settings.string("memoryNotifyTime", default: "19:00")
        for day in snapshot.memoryDayCounts.sorted(by: { $0.date < $1.date }) where day.count > 0 {
            guard let candidate = localDate(day.date, time: notifyTime) else { continue }
            let adjusted = quietAdjustedDate(candidate, enabled: quietEnabled, start: quietStart, end: quietEnd)
            if adjusted > now {
                return (adjusted, day.count, "daily:\(day.date)")
            }
            if day.date == localDayKey(now), snapshot.memoryDueCount > 0 {
                let immediate = quietAdjustedDate(now.addingTimeInterval(1), enabled: quietEnabled, start: quietStart, end: quietEnd)
                return (immediate, snapshot.memoryDueCount, "daily:\(day.date)")
            }
        }
        guard snapshot.memoryDueCount > 0 else { return nil }
        let immediate = quietAdjustedDate(now.addingTimeInterval(1), enabled: quietEnabled, start: quietStart, end: quietEnd)
        return (immediate, snapshot.memoryDueCount, "daily:\(localDayKey(now))")
    }

    private func notificationContent(
        count: Int,
        snoozeMinutes: Int,
        quietStart: String,
        quietEnd: String,
        quietEnabled: Bool
    ) -> UNMutableNotificationContent {
        let content = UNMutableNotificationContent()
        content.title = "蓍蔡复习提醒"
        content.body = count > 0 ? "有 \(count) 条复习到期" : "今天的复习可以继续了"
        content.sound = .default
        content.categoryIdentifier = categoryIdentifier
        content.threadIdentifier = "memory-review"
        content.userInfo = [
            "kind": "memory-reminder",
            "snoozeMinutes": min(1_440, max(5, snoozeMinutes)),
            "quietEnabled": quietEnabled,
            "quietStart": quietStart,
            "quietEnd": quietEnd,
        ]
        return content
    }

    private func localSnoozedUntil() -> Date? {
        let value = defaults.double(forKey: localSnoozeDefaultsKey)
        return value > 0 ? Date(timeIntervalSince1970: value) : nil
    }

    private func isCurrent(_ generation: UInt64) async -> Bool {
        guard !Task.isCancelled else { return false }
        return await synchronization.isCurrent(generation)
    }

    private func quietAdjustedDate(
        _ date: Date,
        enabled: Bool,
        start: String,
        end: String
    ) -> Date {
        guard enabled,
              let startMinutes = clockMinutes(start),
              let endMinutes = clockMinutes(end),
              startMinutes != endMinutes else { return date }
        let calendar = Calendar.current
        let currentMinutes = calendar.component(.hour, from: date) * 60 + calendar.component(.minute, from: date)
        let quiet = startMinutes < endMinutes
            ? currentMinutes >= startMinutes && currentMinutes < endMinutes
            : currentMinutes >= startMinutes || currentMinutes < endMinutes
        guard quiet else { return date }
        var components = calendar.dateComponents([.year, .month, .day], from: date)
        if startMinutes > endMinutes, currentMinutes >= startMinutes,
           let tomorrow = calendar.date(byAdding: .day, value: 1, to: date) {
            components = calendar.dateComponents([.year, .month, .day], from: tomorrow)
        }
        components.hour = endMinutes / 60
        components.minute = endMinutes % 60
        components.second = 0
        return calendar.date(from: components) ?? date
    }

    private func localDate(_ day: String, time: String) -> Date? {
        let dayParts = day.split(separator: "-").compactMap { Int($0) }
        guard dayParts.count == 3, let minutes = clockMinutes(time) else { return nil }
        return Calendar.current.date(from: DateComponents(
            year: dayParts[0],
            month: dayParts[1],
            day: dayParts[2],
            hour: minutes / 60,
            minute: minutes % 60
        ))
    }

    private func localDayKey(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.calendar = .current
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }

    private func clockMinutes(_ value: String) -> Int? {
        let parts = value.split(separator: ":").compactMap { Int($0) }
        guard parts.count == 2, (0..<24).contains(parts[0]), (0..<60).contains(parts[1]) else { return nil }
        return parts[0] * 60 + parts[1]
    }

    private func isoDate(_ value: String) -> Date? {
        guard !value.isEmpty else { return nil }
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return fractional.date(from: value) ?? ISO8601DateFormatter().date(from: value)
    }
}
