#if canImport(CoreSpotlight)
import CoreSpotlight
import UniformTypeIdentifiers

struct FeedbackSearchProjection: Equatable, Sendable {
    let id: String
    let title: String
    let status: String
    let context: String

    static func records(_ state: AppleFeedbackState, maximumCount: Int = 500) -> [String: Self] {
        Dictionary(uniqueKeysWithValues: state.records.prefix(max(0, maximumCount)).map { record in
            (record.id, Self(id: record.id, title: state.settings.sensitiveMode ? "反馈训练" : record.title,
                             status: record.status, context: record.context.label))
        })
    }
}

enum FeedbackSpotlightIndexer {
    static let domain = "com.lishihe.random-token-studio.feedback-training"
    private static let worker = FeedbackSpotlightWorker()

    static func synchronize(_ state: AppleFeedbackState) {
        let projection = FeedbackSearchProjection.records(state)
        Task { await worker.synchronize(projection) }
    }
}

/// 首次清理进程启动前的索引；之后只删除消失的 ID、更新变更字段，串行完成以免旧任务覆盖新隐私设置。
actor FeedbackSpotlightWorker {
    typealias Write = @Sendable ([String], [FeedbackSearchProjection], Bool) async throws -> Void
    private let write: Write
    private var indexed: [String: FeedbackSearchProjection] = [:]
    private var desired: [String: FeedbackSearchProjection] = [:]
    private var initialized = false
    private var running = false

    init(write: @escaping Write = FeedbackSpotlightWorker.writeSystemIndex) { self.write = write }

    func synchronize(_ projection: [String: FeedbackSearchProjection]) async {
        desired = projection
        guard !running else { return }
        running = true
        defer { running = false }
        while !initialized || desired != indexed {
            let target = desired
            let removed = indexed.keys.filter { target[$0] == nil }
            let changed = target.values.filter { !initialized || indexed[$0.id] != $0 }
            do { try await write(removed, changed, !initialized) }
            catch { return } // 保留成功快照，下一次刷新重试失败的差量。
            indexed = target
            initialized = true
        }
    }

    private static func writeSystemIndex(_ removed: [String], _ changed: [FeedbackSearchProjection], _ reset: Bool) async throws {
        let index = CSSearchableIndex.default()
        if reset {
            try await index.deleteSearchableItems(withDomainIdentifiers: [FeedbackSpotlightIndexer.domain])
        } else if !removed.isEmpty {
            try await index.deleteSearchableItems(withIdentifiers: removed.map { "feedback:\($0)" })
        }
        guard !changed.isEmpty else { return }
        let items = changed.map { record -> CSSearchableItem in
            let attributes = CSSearchableItemAttributeSet(contentType: .item)
            attributes.title = record.title
            attributes.contentDescription = record.status
            attributes.keywords = [record.context, record.status, "反馈训练"]
            attributes.relatedUniqueIdentifier = record.id
            attributes.contentURL = URL(string: "shicai://feedback?loopId=\(record.id.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? record.id)")
            return CSSearchableItem(uniqueIdentifier: "feedback:\(record.id)", domainIdentifier: FeedbackSpotlightIndexer.domain, attributeSet: attributes)
        }
        try await index.indexSearchableItems(items)
    }
}
#endif
