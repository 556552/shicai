import Foundation

public extension Notification.Name {
    static let shicaiFeedbackWatchOpenRequested = Notification.Name("shicai.feedback-watch-open-requested")
    static let shicaiFeedbackWatchSyncRequested = Notification.Name("shicai.feedback-watch-sync-requested")
}

public enum FeedbackWatchContext: String, CaseIterable, Codable, Sendable {
    case learning
    case life
    case work

    public var label: String {
        switch self {
        case .learning: return String(localized: "学习")
        case .life: return String(localized: "生活")
        case .work: return String(localized: "工作")
        }
    }
}

public enum FeedbackWatchSignalType: String, CaseIterable, Codable, Sendable {
    case blocked
    case deviation
    case externalFeedback = "external-feedback"
    case opportunity
    case surprise
    case uncertain

    public var label: String {
        switch self {
        case .blocked: return String(localized: "卡住了")
        case .deviation: return String(localized: "出现偏差")
        case .externalFeedback: return String(localized: "外部反馈")
        case .opportunity: return String(localized: "发现机会")
        case .surprise: return String(localized: "意外结果")
        case .uncertain: return String(localized: "不确定")
        }
    }

    public var systemImage: String {
        switch self {
        case .blocked: return "pause.circle"
        case .deviation: return "arrow.triangle.branch"
        case .externalFeedback: return "person.2.wave.2"
        case .opportunity: return "lightbulb"
        case .surprise: return "sparkles"
        case .uncertain: return "questionmark.circle"
        }
    }
}

public enum FeedbackWatchActionKind: String, Codable, Sendable {
    case outcome
    case signal
    case verification
}

public struct FeedbackWatchAction: Codable, Hashable, Identifiable, Sendable {
    public let id: String
    public let kind: FeedbackWatchActionKind
    public let loopID: String
    public let context: FeedbackWatchContext
    public let value: String
    public let note: String?
    public let occurredAt: String

    public init(
        id: String = UUID().uuidString.lowercased(),
        kind: FeedbackWatchActionKind,
        loopID: String,
        context: FeedbackWatchContext,
        value: String,
        note: String? = nil,
        occurredAt: Date = Date()
    ) {
        self.id = id
        self.kind = kind
        self.loopID = loopID
        self.context = context
        self.value = value
        let normalizedNote = note?.trimmingCharacters(in: .whitespacesAndNewlines)
        self.note = normalizedNote?.isEmpty == false ? String(normalizedNote!.prefix(500)) : nil
        self.occurredAt = Self.dateFormatter.string(from: occurredAt)
    }

    public static func signal(
        _ signal: FeedbackWatchSignalType,
        context: FeedbackWatchContext,
        note: String? = nil,
        occurredAt: Date = Date()
    ) -> Self {
        let id = UUID().uuidString.lowercased()
        return Self(
            id: "watch-signal-\(id)",
            kind: .signal,
            loopID: "watch-loop-\(id)",
            context: context,
            value: signal.rawValue,
            note: note,
            occurredAt: occurredAt
        )
    }

    public var dictionary: [String: Any] {
        var value: [String: Any] = [
            "id": id,
            "kind": kind.rawValue,
            "loopId": loopID,
            "context": context.rawValue,
            "value": self.value,
            "occurredAt": occurredAt,
        ]
        if let note { value["note"] = note }
        return value
    }

    public init?(dictionary: [String: Any]) {
        guard let id = dictionary["id"] as? String,
              !id.isEmpty,
              let rawKind = dictionary["kind"] as? String,
              let kind = FeedbackWatchActionKind(rawValue: rawKind),
              let loopID = dictionary["loopId"] as? String,
              !loopID.isEmpty,
              let rawContext = dictionary["context"] as? String,
              let context = FeedbackWatchContext(rawValue: rawContext),
              let value = dictionary["value"] as? String,
              let occurredAt = dictionary["occurredAt"] as? String,
              Self.dateFormatter.date(from: occurredAt) != nil else { return nil }
        self.id = String(id.prefix(120))
        self.kind = kind
        self.loopID = String(loopID.prefix(120))
        self.context = context
        self.value = String(value.prefix(120))
        self.note = (dictionary["note"] as? String).map { String($0.prefix(500)) }
        self.occurredAt = occurredAt
    }

    private static let dateFormatter: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()
}

public enum FeedbackWatchPromptKind: String, Codable, Sendable {
    case outcome
    case verification
}

public struct FeedbackWatchPrompt: Codable, Hashable, Identifiable, Sendable {
    public let id: String
    public let kind: FeedbackWatchPromptKind
    public let context: FeedbackWatchContext
    public let title: String
    public let detail: String
    public let dueAt: String?

    public init(
        id: String,
        kind: FeedbackWatchPromptKind,
        context: FeedbackWatchContext,
        title: String,
        detail: String,
        dueAt: String? = nil
    ) {
        self.id = id
        self.kind = kind
        self.context = context
        self.title = String(title.prefix(80))
        self.detail = String(detail.prefix(180))
        self.dueAt = dueAt
    }
}

public struct FeedbackWatchProjection: Codable, Equatable, Sendable {
    public let prompts: [FeedbackWatchPrompt]
    public let dueCount: Int
    public let pendingCount: Int
    public let phoneReminderLeaseUntil: String?
    public let quietHoursEnd: Int
    public let quietHoursStart: Int
    public let reminderPrompt: FeedbackWatchPrompt?
    public let sensitiveMode: Bool
    public let upcomingCount: Int
    public let updatedAt: String

    public init(
        prompts: [FeedbackWatchPrompt] = [],
        dueCount: Int = 0,
        pendingCount: Int = 0,
        phoneReminderLeaseUntil: Date? = nil,
        quietHoursEnd: Int = 8,
        quietHoursStart: Int = 22,
        reminderPrompt: FeedbackWatchPrompt? = nil,
        sensitiveMode: Bool = false,
        upcomingCount: Int = 0,
        updatedAt: Date = Date()
    ) {
        self.prompts = Array(prompts.prefix(6))
        self.dueCount = max(0, dueCount)
        self.pendingCount = max(0, pendingCount)
        self.phoneReminderLeaseUntil = phoneReminderLeaseUntil.map { ISO8601DateFormatter().string(from: $0) }
        self.quietHoursEnd = min(23, max(0, quietHoursEnd))
        self.quietHoursStart = min(23, max(0, quietHoursStart))
        self.reminderPrompt = reminderPrompt
        self.sensitiveMode = sensitiveMode
        self.upcomingCount = max(0, upcomingCount)
        self.updatedAt = ISO8601DateFormatter().string(from: updatedAt)
    }

    public var primaryPrompt: FeedbackWatchPrompt? {
        prompts.first(where: { $0.kind == .verification }) ?? prompts.first
    }

    private enum CodingKeys: String, CodingKey {
        case dueCount, pendingCount, phoneReminderLeaseUntil, prompts, quietHoursEnd, quietHoursStart, reminderPrompt, sensitiveMode, upcomingCount, updatedAt
    }

    public init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        prompts = Array(try values.decodeIfPresent([FeedbackWatchPrompt].self, forKey: .prompts)?.prefix(6) ?? [])
        pendingCount = max(0, try values.decodeIfPresent(Int.self, forKey: .pendingCount) ?? 0)
        phoneReminderLeaseUntil = try values.decodeIfPresent(String.self, forKey: .phoneReminderLeaseUntil)
        dueCount = max(0, try values.decodeIfPresent(Int.self, forKey: .dueCount) ?? pendingCount)
        quietHoursEnd = min(23, max(0, try values.decodeIfPresent(Int.self, forKey: .quietHoursEnd) ?? 8))
        quietHoursStart = min(23, max(0, try values.decodeIfPresent(Int.self, forKey: .quietHoursStart) ?? 22))
        reminderPrompt = try values.decodeIfPresent(FeedbackWatchPrompt.self, forKey: .reminderPrompt)
        sensitiveMode = try values.decodeIfPresent(Bool.self, forKey: .sensitiveMode) ?? false
        upcomingCount = max(0, try values.decodeIfPresent(Int.self, forKey: .upcomingCount) ?? 0)
        updatedAt = try values.decodeIfPresent(String.self, forKey: .updatedAt) ?? ISO8601DateFormatter().string(from: Date())
    }
}

public enum FeedbackWatchSyncPhase: String, Codable, Sendable {
    case savedOnWatch
    case sendingToPhone
    case waitingForServer
    case synced

    public var label: String {
        switch self {
        case .savedOnWatch: return String(localized: "已保存在手表")
        case .sendingToPhone: return String(localized: "正在发送到 iPhone")
        case .waitingForServer: return String(localized: "等待服务器确认")
        case .synced: return String(localized: "已同步")
        }
    }
}

public struct FeedbackWatchRemoteConfiguration: Codable, Equatable, Sendable {
    public let baseURL: String
    public let expiresAt: String
    public let token: String

    public init(baseURL: String, token: String, expiresAt: String) {
        self.baseURL = String(baseURL.prefix(2_000))
        self.token = String(token.prefix(500))
        self.expiresAt = String(expiresAt.prefix(40))
    }

    public var isUsable: Bool {
        guard let url = URL(string: baseURL), url.scheme?.lowercased() == "https" else { return false }
        return isUnexpired
    }

    public var isUnexpired: Bool {
        guard !token.isEmpty,
              let expiry = Self.dateFormatterWithFractionalSeconds.date(from: expiresAt)
                ?? Self.dateFormatter.date(from: expiresAt) else { return false }
        return expiry.timeIntervalSinceNow > 60
    }

    private static let dateFormatter = ISO8601DateFormatter()
    private static let dateFormatterWithFractionalSeconds: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()
}

public enum FeedbackWatchDeviceIdentity {
    private static let key = "feedback.watch.device-identity.v1"

    /// Shared by the paired apps so one physical Watch connection keeps a stable, revocable server identity.
    public static func currentID(defaults: UserDefaults = FeedbackWatchStorage.sharedDefaults) -> String {
        if let value = defaults.string(forKey: key), !value.isEmpty { return value }
        let value = "watch-\(UUID().uuidString.lowercased())"
        defaults.set(value, forKey: key)
        return value
    }
}

public enum FeedbackWatchHandoff {
    public static let activityType = "com.lishihe.random-token-studio.feedback-training"
    public static let loopIDKey = "feedbackLoopId"
}

public enum FeedbackWatchMessage {
    public static let action = "feedback-action"
    public static let actionBatch = "feedback-action-batch"
    public static let acknowledgement = "feedback-acknowledgement"
    public static let openFeedback = "feedback-open-on-phone"
    public static let projection = "feedback-projection"
    public static let remoteConfiguration = "feedback-remote-configuration"
    public static let typeKey = "type"
    public static let actionKey = "action"
    public static let actionsKey = "actions"
    public static let actionIDsKey = "actionIds"
    public static let terminalActionIDsKey = "terminalActionIds"
    public static let terminalMessageKey = "terminalMessage"
    public static let loopIDKey = "loopId"
    public static let projectionKey = "projection"
    public static let remoteConfigurationKey = "remoteConfiguration"
}
