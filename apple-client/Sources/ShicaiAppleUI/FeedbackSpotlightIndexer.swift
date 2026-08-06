#if canImport(CoreSpotlight)
import CoreSpotlight
import UniformTypeIdentifiers

enum FeedbackSpotlightIndexer {
    private static let domain = "com.lishihe.random-token-studio.feedback-training"

    static func synchronize(_ state: AppleFeedbackState) {
        let items = state.records.prefix(500).map { record -> CSSearchableItem in
            let attributes = CSSearchableItemAttributeSet(contentType: .item)
            attributes.title = state.settings.sensitiveMode ? "反馈训练" : record.title
            attributes.contentDescription = record.status
            attributes.keywords = [record.context.label, record.status, "反馈训练"]
            attributes.relatedUniqueIdentifier = record.id
            attributes.contentURL = URL(string: "shicai://feedback?loopId=\(record.id.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? record.id)")
            return CSSearchableItem(
                uniqueIdentifier: "feedback:\(record.id)",
                domainIdentifier: domain,
                attributeSet: attributes
            )
        }
        let index = CSSearchableIndex.default()
        index.deleteSearchableItems(withDomainIdentifiers: [domain]) { _ in
            guard !items.isEmpty else { return }
            index.indexSearchableItems(items)
        }
    }
}
#endif
