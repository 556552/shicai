import Foundation
import ShicaiFeedbackWatchCore
import UserNotifications

/// Keeps one Watch-native reminder so due feedback still arrives while the paired iPhone is unavailable.
actor FeedbackWatchLocalReminderScheduler {
    static let shared = FeedbackWatchLocalReminderScheduler()
    private let center = UNUserNotificationCenter.current()
    private let identifier = "shicai.feedback-watch-local-verification"

    func synchronize(_ projection: FeedbackWatchProjection, phoneReachable: Bool, now: Date = Date()) async {
        guard !phoneReachable,
              let prompt = projection.reminderPrompt,
              let dueAt = prompt.dueAt.flatMap(Self.date) else {
            center.removePendingNotificationRequests(withIdentifiers: [identifier])
            return
        }
        var status = await center.notificationSettings().authorizationStatus
        if status == .notDetermined {
            _ = try? await center.requestAuthorization(options: [.alert, .sound])
            status = await center.notificationSettings().authorizationStatus
        }
        guard [.authorized, .provisional, .ephemeral].contains(status) else { return }
        let phoneLease = projection.phoneReminderLeaseUntil.flatMap(Self.date)
        let fallbackDate = phoneLease.map { max(dueAt, $0) } ?? dueAt
        let target = quietAdjustedDate(
            max(fallbackDate, now.addingTimeInterval(1)),
            startHour: projection.quietHoursStart,
            endHour: projection.quietHoursEnd
        )
        let content = UNMutableNotificationContent()
        content.title = "蓍蔡反馈训练"
        content.body = projection.sensitiveMode ? "一个调整已经可以验证" : "“\(prompt.title)”产生了什么变化？"
        content.sound = .default
        content.categoryIdentifier = "shicai.feedback-verification-actions"
        content.threadIdentifier = "feedback-verification"
        content.userInfo = [
            "context": prompt.context.rawValue,
            "loopId": prompt.id,
            "quietHoursEnd": projection.quietHoursEnd,
            "quietHoursStart": projection.quietHoursStart,
        ]
        center.removePendingNotificationRequests(withIdentifiers: [identifier])
        try? await center.add(UNNotificationRequest(
            identifier: identifier,
            content: content,
            trigger: UNTimeIntervalNotificationTrigger(
                timeInterval: max(1, target.timeIntervalSince(now)),
                repeats: false
            )
        ))
    }

    private static func date(_ value: String) -> Date? {
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return fractional.date(from: value) ?? ISO8601DateFormatter().date(from: value)
    }

    private func quietAdjustedDate(_ date: Date, startHour: Int, endHour: Int) -> Date {
        guard startHour != endHour else { return date }
        let hour = Calendar.current.component(.hour, from: date)
        let insideQuiet = startHour > endHour
            ? hour >= startHour || hour < endHour
            : hour >= startHour && hour < endHour
        guard insideQuiet else { return date }
        var components = Calendar.current.dateComponents([.year, .month, .day], from: date)
        components.hour = endHour
        components.minute = 0
        components.second = 0
        var adjusted = Calendar.current.date(from: components) ?? date
        if startHour > endHour && hour >= startHour {
            adjusted = Calendar.current.date(byAdding: .day, value: 1, to: adjusted) ?? adjusted
        }
        return adjusted
    }
}
