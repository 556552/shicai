import Foundation
import UserNotifications

extension Notification.Name {
    static let shicaiOpenFeedback = Notification.Name("shicai.open-feedback")
    static let shicaiFeedbackDidChange = Notification.Name("shicai.feedback-did-change")
    static let shicaiFeedbackVerificationAction = Notification.Name("shicai.feedback-verification-action")
}

struct FeedbackNotificationVerificationAction: Sendable {
    let actionID: String
    let loopID: String
    let value: String
}

/// Schedules one truthful verification prompt; Apple Watch receives the same actionable category through iPhone forwarding.
public final class FeedbackNotificationScheduler: @unchecked Sendable {
    public static let shared = FeedbackNotificationScheduler()
    static let categoryIdentifier = "shicai.feedback-verification-actions"

    private let center = UNUserNotificationCenter.current()
    private let reminderIdentifier = "shicai.feedback-verification"
    private let snoozeIdentifier = "shicai.feedback-verification-snooze"

    private init() {}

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
        guard state.settings.enabled, state.settings.trainingReminders else {
            center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
            return nil
        }
        let authorization = await center.notificationSettings().authorizationStatus
        guard [.authorized, .provisional, .ephemeral].contains(authorization) else {
            center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier])
            return nil
        }
        let candidates = state.records.compactMap { record -> (AppleFeedbackRecord, Date)? in
            guard record.adjustmentEvent != nil, record.verificationEvent == nil,
                  let followUpAt = record.followUpAt, let date = feedbackDate(followUpAt) else { return nil }
            return (record, date)
        }.sorted { $0.1 < $1.1 }
        guard let (record, dueAt) = candidates.first else {
            center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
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
            center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier])
            try await center.add(UNNotificationRequest(
                identifier: reminderIdentifier,
                content: content,
                trigger: UNTimeIntervalNotificationTrigger(timeInterval: max(1, scheduled.timeIntervalSince(now)), repeats: false)
            ))
            // The paired Watch delays its independent fallback while this phone-owned reminder lease is active.
            return scheduled.addingTimeInterval(6 * 60 * 60)
        } catch {
            // 系统拒绝登记时不阻断训练，下一次状态刷新会再次同步。
            return nil
        }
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
            NotificationCenter.default.post(
                name: .shicaiFeedbackVerificationAction,
                object: FeedbackNotificationVerificationAction(
                    actionID: "iphone-notification-\(response.notification.request.identifier)-\(loopID)-\(value)",
                    loopID: loopID,
                    value: value
                )
            )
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
            center.removePendingNotificationRequests(withIdentifiers: [reminderIdentifier, snoozeIdentifier])
            center.add(UNNotificationRequest(
                identifier: snoozeIdentifier,
                content: content,
                trigger: UNTimeIntervalNotificationTrigger(timeInterval: max(60, target.timeIntervalSinceNow), repeats: false)
            )) { _ in completionHandler() }
            return
        }
        if response.actionIdentifier == "open-feedback"
            || response.actionIdentifier == UNNotificationDefaultActionIdentifier {
            NotificationCenter.default.post(name: .shicaiOpenFeedback, object: loopID)
        }
        completionHandler()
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
