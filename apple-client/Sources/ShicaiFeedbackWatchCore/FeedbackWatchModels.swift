import Foundation

public enum FeedbackWatchContext: String, CaseIterable, Codable, Sendable {
    case learning
    case life
    case work

    public var label: String {
        switch self {
        case .learning: return "学习"
        case .life: return "生活"
        case .work: return "工作"
        }
    }
}

public enum FeedbackWatchSignalType: String, CaseIterable, Codable, Sendable {
    case blocked
    case deviation
    case opportunity
    case surprise

    public var label: String {
        switch self {
        case .blocked: return "卡住了"
        case .deviation: return "出现偏差"
        case .opportunity: return "发现机会"
        case .surprise: return "意外结果"
        }
    }

    public var systemImage: String {
        switch self {
        case .blocked: return "pause.circle"
        case .deviation: return "arrow.triangle.branch"
        case .opportunity: return "lightbulb"
        case .surprise: return "sparkles"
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
    public let pendingCount: Int
    public let sensitiveMode: Bool
    public let updatedAt: String

    public init(
        prompts: [FeedbackWatchPrompt] = [],
        pendingCount: Int = 0,
        sensitiveMode: Bool = false,
        updatedAt: Date = Date()
    ) {
        self.prompts = Array(prompts.prefix(6))
        self.pendingCount = max(0, pendingCount)
        self.sensitiveMode = sensitiveMode
        self.updatedAt = ISO8601DateFormatter().string(from: updatedAt)
    }

    public var primaryPrompt: FeedbackWatchPrompt? {
        prompts.first(where: { $0.kind == .verification }) ?? prompts.first
    }
}

public enum FeedbackWatchMessage {
    public static let action = "feedback-action"
    public static let acknowledgement = "feedback-acknowledgement"
    public static let projection = "feedback-projection"
    public static let typeKey = "type"
    public static let actionKey = "action"
    public static let actionIDsKey = "actionIds"
    public static let projectionKey = "projection"
}
