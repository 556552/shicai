import Foundation

struct FeedbackArchiveBudget: Sendable {
    let maximumBytes: Int
    let maximumEvents: Int
    static let standard = Self(maximumBytes: 64 * 1_024 * 1_024, maximumEvents: 100_000)

    func check(bytes: Int, events: Int) throws {
        guard bytes <= max(1, maximumBytes), events <= max(1, maximumEvents) else {
            throw ArchiveProtectionError.budgetExceeded(maximumBytes: maximumBytes, maximumEvents: maximumEvents)
        }
    }
}

/// 分页下载仍有明确的总量上限；页编码计费与最终归档加密都在后台执行器完成。
actor FeedbackArchiveBuffer {
    private let budget: FeedbackArchiveBudget
    private var events: [JSONValue] = []
    private var accountedBytes = 0

    init(budget: FeedbackArchiveBudget) { self.budget = budget }

    func append(_ archive: JSONValue) throws {
        let page = archive["events"]?.arrayValue ?? []
        try budget.check(bytes: accountedBytes, events: events.count + page.count)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        // 连同每页头部计费，保守高估最终 JSON，超限前不把本页追加到累计数组。
        let bytes = try encoder.encode(archive).count
        try budget.check(bytes: accountedBytes + bytes, events: events.count + page.count)
        accountedBytes += bytes
        events.append(contentsOf: page)
    }

    func encode(exportedAt: String, settings: JSONValue?, password: String?) throws -> Data {
        var archive: [String: JSONValue] = ["events": .array(events), "exportedAt": .string(exportedAt), "version": .number(2)]
        if let settings { archive["settings"] = settings }
        return try FeedbackArchiveProtection.encode(.object(archive), password: password, budget: budget)
    }
}