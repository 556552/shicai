import Foundation
import ShicaiFeedbackWatchCore
import UserNotifications

/// 复用 iPhone 的 NotificationSynchronizationCoordinator：await 后 isCurrent 才落提醒。
/// 真机待办：手表独立提醒在 iPhone 不可达、勿扰与后台刷新下的实际投递仍需真机确认。
actor FeedbackWatchLocalReminderScheduler {
    static let shared = FeedbackWatchLocalReminderScheduler()
    private let center = UNUserNotificationCenter.current()
    private let identifier = "shicai.feedback-watch-local-verification"
    private let synchronization = NotificationSynchronizationCoordinator()

    func synchronize(_ projection: FeedbackWatchProjection, phoneReachable: Bool, now: Date = Date()) async {
        guard let generation = await synchronization.acquire() else { return }
        await synchronize(projection, phoneReachable: phoneReachable, now: now, generation: generation)
        await synchronization.release()
    }

    private func synchronize(
        _ projection: FeedbackWatchProjection,
        phoneReachable: Bool,
        now: Date,
        generation: UInt64
    ) async {
        guard await isCurrent(generation) else { return }
        guard !phoneReachable,
              let prompt = projection.reminderPrompt,
              let dueAt = prompt.dueAt.flatMap(Self.date) else {
            guard await isCurrent(generation) else { return }
            center.removePendingNotificationRequests(withIdentifiers: [identifier])
            return
        }
        var status = await center.notificationSettings().authorizationStatus
        guard await isCurrent(generation) else { return }
        if status == .notDetermined {
            _ = try? await center.requestAuthorization(options: [.alert, .sound])
            guard await isCurrent(generation) else { return }
            status = await center.notificationSettings().authorizationStatus
        }
        guard await isCurrent(generation) else { return }
        // App Clip 的临时授权不适用于 watchOS，保留正式与静默通知授权。
        guard [.authorized, .provisional].contains(status) else { return }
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
        guard await isCurrent(generation) else { return }
        center.removePendingNotificationRequests(withIdentifiers: [identifier])
        guard await isCurrent(generation) else { return }
        do {
            try await center.add(UNNotificationRequest(
                identifier: identifier,
                content: content,
                trigger: UNTimeIntervalNotificationTrigger(
                    timeInterval: max(1, target.timeIntervalSince(now)),
                    repeats: false
                )
            ))
            guard await isCurrent(generation) else {
                center.removePendingNotificationRequests(withIdentifiers: [identifier])
                return
            }
        } catch {
            // 系统拒绝登记时不阻断训练，下一次投影刷新会再次同步。
        }
    }

    private func isCurrent(_ generation: UInt64) async -> Bool {
        guard !Task.isCancelled else { return false }
        return await synchronization.isCurrent(generation)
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