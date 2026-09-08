import Foundation
import ShicaiFeedbackWatchCore
import UserNotifications

extension Notification.Name {
    static let shicaiOpenFeedback = Notification.Name("shicai.open-feedback")
    static let shicaiFeedbackDidChange = Notification.Name("shicai.feedback-did-change")
    static let shicaiFeedbackVerificationAction = Notification.Name("shicai.feedback-verification-action")
}

struct FeedbackNotificationVerificationAction: Codable, Sendable {
    let actionID: String
    let loopID: String
    let value: String
}

/// Schedules one truthful verification prompt; Apple Watch receives the same actionable category through iPhone forwarding.
public final class FeedbackNotificationScheduler: @unchecked Sendable {
    public static let shared = FeedbackNotificationScheduler()
    static let categoryIdentifier = "shicai.feedback-verification-actions"

    private let center: any NotificationSchedulingCenter
    private let synchronization: NotificationSynchronizationCoordinator
    private let reminderIdentifier = "shicai.feedback-verification"
    private let snoozeIdentifier = "shicai.feedback-verification-snooze"
    private static let pendingActionsKey = "feedback.notification.pending-actions.v1"

    private init() {
        center = SystemNotificationSchedulingCenter(UNUserNotificationCenter.current())
        synchronization = NotificationSynchronizationCoordinator()
    }

    init(
        center: any NotificationSchedulingCenter,
        synchronization: NotificationSynchronizationCoordinator = NotificationSynchronizationCoordinator()
    ) {
        self.center = center
        self.synchronization = synchronization
    }

    static var notificationCategory: UNNotificationCategory {
        UNNotificationCategory(
            identifier: categoryIdentifier,
            actions: [
                UNNotificationAction(identifier: "verify-feedback-effective", title: "有效", options: []),
                UNNotificationAction(identifier: "verify-feedback-partial", title: "部分有效", options: []),
                UNNotificationAction(identifier: "verify-feedback-ineffective", title: "无效", options: []),
                UNNotificationAction(identifier: "open-feedback", title: "打开验证", options: [.foreground]),
                UNNotificationAction(identifier: "snooze-feedback", title: "今晚再问", options: []),
            ],
            intentIdentifiers: [],
            options: []
        )
    }

    public func requestAuthorization() async -> Bool {
        do {
            return try await center.requestAuthorization(options: [.alert, .badge, .sound])
        } catch {
            return false
        }
    }

    public func synchronize(_ state: AppleFeedbackState, now: Date = Date()) async -> Date? {
        guard let generation = await synchronization.acquire() else { return nil }
        let lease = await synchronize(state, now: now, generation: generation)
        await synchronization.release()
        return lease
    }

    private func synchronize(_ state: AppleFeedbackState, now: Date, generation: UInt64) async -> Date? {
        guard await isCurrent(generation) else { return nil }
        guard state.settings.enabled, state.settings.adaptiveInterventionsEnabled, state.settings.trainingReminders else {
            await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
            return nil
        }
        let authorization = await center.authorizationStatus()
        guard await isCurrent(generation) else { return nil }
        guard notificationAuthorizationAllowsScheduling(authorization) else {
            await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
            return nil
        }
        let candidates = state.records.compactMap { record -> (AppleFeedbackRecord, Date)? in
            guard record.adjustmentEvent != nil, !record.hasCompletedFollowUp,
                  let followUpAt = record.followUpAt, let date = feedbackDate(followUpAt) else { return nil }
            return (record, date)
        }.sorted { $0.1 < $1.1 }
        guard let (record, dueAt) = candidates.first else {
            guard await isCurrent(generation) else { return nil }
            await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
            return nil
        }
        guard Self.adaptiveReminderAllowed(state, record: record, decisionDate: max(dueAt, now)) else {
            guard await isCurrent(generation) else { return nil }
            await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
            return nil
        }
        let scheduled = quietAdjustedDate(
            max(dueAt, now.addingTimeInterval(1)),
            startHour: state.settings.quietHoursStart,
            endHour: state.settings.quietHoursEnd
        )
        let content = notificationContent(
            record: record,
            sensitiveMode: state.settings.sensitiveMode,
            quietHoursStart: state.settings.quietHoursStart,
            quietHoursEnd: state.settings.quietHoursEnd
        )
        do {
            guard await isCurrent(generation) else { return nil }
            await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
            guard await isCurrent(generation) else { return nil }
            try await center.add(UNNotificationRequest(
                identifier: reminderIdentifier,
                content: content,
                trigger: UNTimeIntervalNotificationTrigger(timeInterval: max(1, scheduled.timeIntervalSince(now)), repeats: false)
            ))
            guard await isCurrent(generation) else {
                await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
                return nil
            }
            // The paired Watch delays its independent fallback while this phone-owned reminder lease is active.
            return scheduled.addingTimeInterval(6 * 60 * 60)
        } catch {
            // 系统拒绝登记时不阻断训练，下一次状态刷新会再次同步。
            return nil
        }
    }

    /// 中文注释：原生端与 Web 共享“摩擦停止、熟练淡出、可复现留出”的最小干预原则。
    private static func adaptiveReminderAllowed(
        _ state: AppleFeedbackState,
        record: AppleFeedbackRecord,
        decisionDate: Date
    ) -> Bool {
        let reminderRatings = state.experiences
            .filter { $0.meta.string("experienceTarget") == "reminder" }
            .sorted { (feedbackDate($0.createdAt) ?? .distantPast) < (feedbackDate($1.createdAt) ?? .distantPast) }
            .suffix(6)
        if reminderRatings.filter({ $0.value != "helpful" }).count >= 2 { return false }

        let recentVerifications = state.records
            .compactMap(\.activeVerificationEvent)
            .sorted { (feedbackDate($0.createdAt) ?? .distantPast) < (feedbackDate($1.createdAt) ?? .distantPast) }
            .suffix(6)
        if state.settings.fadeOutEnabled, recentVerifications.count >= 6,
           Double(recentVerifications.filter({ $0.value == "effective" }).count) / Double(recentVerifications.count) >= 0.75 {
            return false
        }
        let requestedDesign = state.settings.researchDesign
        if requestedDesign == "shadow" { return false }
        if requestedDesign == "off" { return true }
        guard state.settings.allowExperimentalInterventions else { return true }
        if requestedDesign == "aa" { return true }
        let components = Calendar.current.dateComponents([.year, .month, .day], from: decisionDate)
        let dateKey = String(format: "%04d-%02d-%02d", components.year ?? 0, components.month ?? 0, components.day ?? 0)
        var hash: UInt32 = 2_166_136_261
        for byte in "training:\(record.id):verification:\(dateKey)".utf8 {
            hash ^= UInt32(byte)
            hash = hash &* 16_777_619
        }
        return Double(hash) / 4_294_967_296 < 0.5
    }

    func handle(_ response: UNNotificationResponse, completionHandler: @escaping () -> Void) {
        guard response.notification.request.content.categoryIdentifier == Self.categoryIdentifier else {
            completionHandler()
            return
        }
        let loopID = response.notification.request.content.userInfo["loopId"] as? String
        let verificationValues = [
            "verify-feedback-effective": "effective",
            "verify-feedback-partial": "partial",
            "verify-feedback-ineffective": "ineffective",
        ]
        if let loopID, let value = verificationValues[response.actionIdentifier] {
            let action = FeedbackNotificationVerificationAction(
                actionID: "iphone-notification-\(response.notification.request.identifier)-\(loopID)-\(value)",
                loopID: loopID,
                value: value
            )
            // 先落入持久 outbox（actionID 幂等）再网络；失败可重放。
            // 真机待办：冷启动与后台唤醒时，系统通知回调需确认仍先落 outbox 再回放。
            Self.persistPendingVerification(action)
            NotificationCenter.default.post(name: .shicaiFeedbackVerificationAction, object: action)
            completionHandler()
            return
        }
        if response.actionIdentifier == "snooze-feedback" {
            let content = response.notification.request.content.mutableCopy() as? UNMutableNotificationContent
                ?? UNMutableNotificationContent()
            content.categoryIdentifier = Self.categoryIdentifier
            content.threadIdentifier = "feedback-verification"
            let target = quietAdjustedDate(
                nextEvening(),
                startHour: response.notification.request.content.userInfo["quietHoursStart"] as? Int ?? 22,
                endHour: response.notification.request.content.userInfo["quietHoursEnd"] as? Int ?? 8
            )
            Task {
                await scheduleSnooze(content: content, target: target)
                completionHandler()
            }
            return
        }
        if response.actionIdentifier == "open-feedback"
            || response.actionIdentifier == UNNotificationDefaultActionIdentifier {
            NotificationCenter.default.post(name: .shicaiOpenFeedback, object: loopID)
        }
        completionHandler()
    }

    private func scheduleSnooze(content: UNMutableNotificationContent, target: Date) async {
        guard let generation = await synchronization.acquire() else { return }
        await scheduleSnooze(content: content, target: target, generation: generation)
        await synchronization.release()
    }

    private func scheduleSnooze(
        content: UNMutableNotificationContent,
        target: Date,
        generation: UInt64
    ) async {
        guard await isCurrent(generation) else { return }
        await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
        guard await isCurrent(generation) else { return }
        do {
            try await center.add(UNNotificationRequest(
                identifier: snoozeIdentifier,
                content: content,
                trigger: UNTimeIntervalNotificationTrigger(timeInterval: max(60, target.timeIntervalSinceNow), repeats: false)
            ))
            guard await isCurrent(generation) else {
                await center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
                return
            }
        } catch {
            // 稍后提醒失败时仍需完成系统通知回调，后续状态同步会再次尝试。
        }
    }

    private func isCurrent(_ generation: UInt64) async -> Bool {
        guard !Task.isCancelled else { return false }
        return await synchronization.isCurrent(generation)
    }

    private func notificationContent(
        record: AppleFeedbackRecord,
        sensitiveMode: Bool,
        quietHoursStart: Int,
        quietHoursEnd: Int
    ) -> UNMutableNotificationContent {
        let content = UNMutableNotificationContent()
        content.title = "蓍蔡反馈训练"
        content.body = sensitiveMode
            ? "一个调整已经可以验证"
            : "“\(record.adjustment)”产生了什么变化？"
        content.sound = .default
        content.categoryIdentifier = Self.categoryIdentifier
        content.threadIdentifier = "feedback-verification"
        content.userInfo = [
            "kind": "feedback-verification",
            "context": record.context.rawValue,
            "loopId": record.id,
            "quietHoursEnd": quietHoursEnd,
            "quietHoursStart": quietHoursStart,
        ]
        return content
    }

    private func quietAdjustedDate(_ date: Date, startHour: Int, endHour: Int) -> Date {
        let start = min(23, max(0, startHour))
        let end = min(23, max(0, endHour))
        guard start != end else { return date }
        let hour = Calendar.current.component(.hour, from: date)
        let insideQuiet = start > end ? hour >= start || hour < end : hour >= start && hour < end
        guard insideQuiet else { return date }
        var components = Calendar.current.dateComponents([.year, .month, .day], from: date)
        components.hour = end
        components.minute = 0
        components.second = 0
        var adjusted = Calendar.current.date(from: components) ?? date
        if start > end && hour >= start { adjusted = Calendar.current.date(byAdding: .day, value: 1, to: adjusted) ?? adjusted }
        return adjusted
    }

    static func persistPendingVerification(
        _ action: FeedbackNotificationVerificationAction,
        defaults: UserDefaults = UserDefaults(suiteName: FeedbackWatchStorage.suiteName) ?? .standard
    ) {
        var pending = pendingVerificationActions(defaults: defaults)
        pending.removeAll { $0.actionID == action.actionID }
        pending.append(action)
        savePendingVerifications(pending, defaults: defaults)
    }

    static func acknowledgePendingVerification(
        actionID: String,
        defaults: UserDefaults = UserDefaults(suiteName: FeedbackWatchStorage.suiteName) ?? .standard
    ) {
        savePendingVerifications(
            pendingVerificationActions(defaults: defaults).filter { $0.actionID != actionID },
            defaults: defaults
        )
    }

    static func pendingVerificationActions(
        defaults: UserDefaults = UserDefaults(suiteName: FeedbackWatchStorage.suiteName) ?? .standard
    ) -> [FeedbackNotificationVerificationAction] {
        guard let data = defaults.data(forKey: pendingActionsKey),
              let actions = try? JSONDecoder().decode([FeedbackNotificationVerificationAction].self, from: data) else {
            return []
        }
        return actions
    }

    private static func savePendingVerifications(_ actions: [FeedbackNotificationVerificationAction], defaults: UserDefaults) {
        if actions.isEmpty {
            defaults.removeObject(forKey: pendingActionsKey)
            return
        }
        defaults.set(try? JSONEncoder().encode(actions), forKey: pendingActionsKey)
    }

    private func nextEvening(from now: Date = Date()) -> Date {
        var components = Calendar.current.dateComponents([.year, .month, .day], from: now)
        components.hour = 20
        components.minute = 0
        components.second = 0
        let today = Calendar.current.date(from: components) ?? now.addingTimeInterval(4 * 60 * 60)
        if today > now.addingTimeInterval(60) { return today }
        return Calendar.current.date(byAdding: .day, value: 1, to: today) ?? now.addingTimeInterval(4 * 60 * 60)
    }
}
