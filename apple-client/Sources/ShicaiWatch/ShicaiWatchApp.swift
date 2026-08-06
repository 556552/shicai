import ShicaiFeedbackWatchCore
import SwiftUI
import UserNotifications
import WidgetKit

@main
struct ShicaiWatchApp: App {
    @StateObject private var store = FeedbackWatchStore()

    init() {
        WatchFeedbackNotificationDelegate.shared.configure()
    }

    var body: some Scene {
        WindowGroup {
            WatchHomeView()
                .environmentObject(store)
                .task { store.activate() }
        }
    }
}

private final class WatchFeedbackNotificationDelegate: NSObject, UNUserNotificationCenterDelegate {
    static let shared = WatchFeedbackNotificationDelegate()
    private let center = UNUserNotificationCenter.current()

    func configure() {
        let category = UNNotificationCategory(
            identifier: "shicai.feedback-verification-actions",
            actions: [
                UNNotificationAction(identifier: "verify-feedback-effective", title: "有效"),
                UNNotificationAction(identifier: "verify-feedback-partial", title: "部分有效"),
                UNNotificationAction(identifier: "verify-feedback-ineffective", title: "无效"),
                UNNotificationAction(identifier: "open-feedback", title: "打开验证", options: [.foreground]),
                UNNotificationAction(identifier: "snooze-feedback", title: "稍后提醒"),
            ],
            intentIdentifiers: []
        )
        center.delegate = self
        center.setNotificationCategories([category])
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .sound])
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let values = [
            "verify-feedback-effective": "effective",
            "verify-feedback-partial": "partial",
            "verify-feedback-ineffective": "ineffective",
        ]
        if let value = values[response.actionIdentifier],
           let loopID = response.notification.request.content.userInfo["loopId"] as? String {
            let context = FeedbackWatchContext(
                rawValue: response.notification.request.content.userInfo["context"] as? String ?? ""
            ) ?? .work
            let action = FeedbackWatchAction(
                id: "watch-notification-\(loopID)-\(value)",
                kind: .verification,
                loopID: loopID,
                context: context,
                value: value
            )
            _ = FeedbackWatchStorage.tryEnqueue(action)
            WidgetCenter.shared.reloadAllTimelines()
            NotificationCenter.default.post(name: .shicaiWatchFeedbackActionQueued, object: nil)
            completionHandler()
            return
        }
        guard response.actionIdentifier == "snooze-feedback" else {
            completionHandler()
            return
        }
        let content = response.notification.request.content.mutableCopy() as? UNMutableNotificationContent
            ?? UNMutableNotificationContent()
        let target = quietAdjustedDate(
            nextEvening(),
            startHour: content.userInfo["quietHoursStart"] as? Int ?? 22,
            endHour: content.userInfo["quietHoursEnd"] as? Int ?? 8
        )
        center.add(UNNotificationRequest(
            identifier: "shicai.feedback-watch-snooze",
            content: content,
            trigger: UNTimeIntervalNotificationTrigger(timeInterval: max(60, target.timeIntervalSinceNow), repeats: false)
        )) { _ in completionHandler() }
    }

    private func nextEvening(from now: Date = Date()) -> Date {
        var components = Calendar.current.dateComponents([.year, .month, .day], from: now)
        components.hour = 20
        let today = Calendar.current.date(from: components) ?? now.addingTimeInterval(4 * 60 * 60)
        return today > now.addingTimeInterval(60)
            ? today
            : Calendar.current.date(byAdding: .day, value: 1, to: today) ?? now.addingTimeInterval(4 * 60 * 60)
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
        var adjusted = Calendar.current.date(from: components) ?? date
        if start > end && hour >= start { adjusted = Calendar.current.date(byAdding: .day, value: 1, to: adjusted) ?? adjusted }
        return adjusted
    }
}
