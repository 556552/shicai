import Foundation

/// 游标窗口与服务端一致；墓碑、清空标记和保留期同时应用于旧事件，避免增量同步复活已删除正文。
struct FeedbackStateAccumulator: Sendable {
    private(set) var cursor = 0
    private var events: [AppleFeedbackEvent] = []
    private var settings = AppleFeedbackSettings(nil)
    private var state = AppleFeedbackState.empty
    private let maximumEvents: Int

    init(maximumEvents: Int = 20_000) { self.maximumEvents = max(1, maximumEvents) }

    mutating func apply(_ payload: JSONValue, requestedCursor: Int, now: Date = Date()) -> AppleFeedbackState {
        let nextSettings = AppleFeedbackSettings(payload["settings"])
        let incoming = (payload["events"]?.arrayValue ?? []).compactMap(AppleFeedbackEvent.init)
        var merged = requestedCursor == 0 || payload["reset"]?.boolValue == true ? [] : events
        let incomingIDs = Set(incoming.map(\.id))
        merged.removeAll { incomingIDs.contains($0.id) }
        merged.append(contentsOf: incoming)
        let deleted = Set(merged.filter { $0.meta.bool("deleted") || $0.value == "training-deleted" }.compactMap(\.loopID))
        let clearedAt = payload["clearedAt"]?.stringValue.flatMap(feedbackDate)?.timeIntervalSince1970 ?? -.infinity
        let retentionCutoff = nextSettings.retentionDays > 0
            ? now.timeIntervalSince1970 - Double(nextSettings.retentionDays) * 86_400 : -.infinity
        merged.removeAll { event in
            event.createdAtTimestamp <= max(clearedAt, retentionCutoff)
                || (event.loopID.map { deleted.contains($0) } == true && !event.meta.bool("deleted") && event.value != "training-deleted")
        }
        merged = Array(merged.suffix(maximumEvents))
        cursor = max(0, payload["cursor"]?.intValue ?? 0)
        if merged != events || nextSettings != settings {
            events = merged
            settings = nextSettings
            state = AppleFeedbackState(events: events, settings: settings)
        }
        return state
    }
}

/// 串行处理增量页，通知与写入后的刷新不会相互覆盖；任务链也让后一次写入能读取到新游标。
actor FeedbackStateLoader {
    private var accumulator = FeedbackStateAccumulator()
    private var revision: UInt64 = 0
    private var pending: Task<AppleFeedbackState, Error>?
    private var pendingID = UUID()

    func reset() {
        revision &+= 1
        pending?.cancel()
        pending = nil
        accumulator = FeedbackStateAccumulator()
    }

    func replace(_ payload: JSONValue) -> AppleFeedbackState {
        reset()
        return accumulator.apply(payload, requestedCursor: 0)
    }

    func load(client: BackendClient) async throws -> AppleFeedbackState {
        let previous = pending
        let revision = revision
        let id = UUID()
        let task = Task {
            _ = await previous?.result
            try Task.checkCancellation()
            guard self.revision == revision else { throw CancellationError() }
            var state = AppleFeedbackState.empty
            var hasMore = false
            repeat {
                let cursor = self.accumulator.cursor
                let payload = try await client.call(.load_feedback_state, payload: .object(["afterId": .number(Double(cursor))]))
                try Task.checkCancellation()
                guard self.revision == revision else { throw CancellationError() }
                hasMore = payload["hasMore"]?.boolValue ?? false
                if hasMore, (payload["cursor"]?.intValue ?? 0) <= cursor { throw BackendClientError.invalidResponse }
                state = self.accumulator.apply(payload, requestedCursor: cursor)
            } while hasMore
            return state
        }
        pending = task
        pendingID = id
        defer { if pendingID == id { pending = nil } }
        return try await withTaskCancellationHandler { try await task.value } onCancel: { task.cancel() }
    }
}