import Foundation

public enum WorkspaceSection: String, CaseIterable, Identifiable, Sendable {
    case generator
    case materials
    case quotes
    case history
    case memory
    case feedback
    case imports
    case backgrounds
    case bazi
    case settings

    public var id: Self { self }

    public var title: String {
        switch self {
        case .generator: return "生成"
        case .materials: return "素材"
        case .quotes: return "语录"
        case .history: return "历史"
        case .memory: return "记忆"
        case .feedback: return "反馈"
        case .imports: return "导入"
        case .backgrounds: return "背景"
        case .bazi: return "八字"
        case .settings: return "设置"
        }
    }

    public var systemImage: String {
        switch self {
        case .generator: return "wand.and.stars"
        case .materials: return "square.stack.3d.up"
        case .quotes: return "quote.bubble"
        case .history: return "clock.arrow.circlepath"
        case .memory: return "brain.head.profile"
        case .feedback: return "scope"
        case .imports: return "square.and.arrow.down"
        case .backgrounds: return "photo.on.rectangle.angled"
        case .bazi: return "calendar"
        case .settings: return "gearshape"
        }
    }
}

public struct MaterialGroup: Identifiable, Hashable, Sendable {
    public let id: Int
    public let name: String
    public let categoryID: Int?
    public let displayConfig: [String: JSONValue]
    public let itemCount: Int
    public let enabledCount: Int

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        name = source.string("name", default: "未命名素材库")
        categoryID = source["categoryId"]?.intValue
        displayConfig = source.object("displayConfig")
        itemCount = source.int("itemCount")
        enabledCount = source.int("enabledCount", default: itemCount)
    }
}

public struct MaterialCategory: Identifiable, Hashable, Sendable {
    public let id: Int
    public let name: String
    public let parentID: Int?
    public let sortOrder: Int
    public let directGroupCount: Int
    public let directItemCount: Int
    public let groupCount: Int
    public let itemCount: Int
    public let childCount: Int
    public let depth: Int

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        name = source.string("name", default: "未命名分类")
        parentID = source["parentId"]?.intValue
        sortOrder = source.int("sortOrder")
        directGroupCount = source.int("directGroupCount", default: source.int("groupCount"))
        directItemCount = source.int("directItemCount", default: source.int("itemCount"))
        groupCount = source.int("groupCount")
        itemCount = source.int("itemCount")
        childCount = source.int("childCount")
        depth = source.int("depth")
    }
}

public struct MaterialItem: Identifiable, Hashable, Sendable {
    public let id: Int
    public let groupID: Int
    public let title: String
    public let value: String
    public let type: String
    public let tags: [String]
    public let enabled: Bool
    public let favorite: Bool
    public let pinned: Bool
    public let note: String
    public let weight: Double
    public let assetCount: Int
    public let updatedAt: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        groupID = source.int("groupId")
        title = source.string("title")
        self.value = source.string("value")
        type = source.string("itemType", default: "text")
        tags = source.array("tags").compactMap(\.stringValue)
        enabled = source.bool("enabled", default: true)
        favorite = source.bool("favorite")
        pinned = source.bool("pinned")
        note = source.string("note")
        weight = source.double("weight", default: 1)
        assetCount = source.int("assetCount")
        updatedAt = source.string("updatedAt")
    }
}

public struct MaterialAsset: Identifiable, Hashable, Sendable {
    public let id: Int
    public let itemID: Int
    public let fileName: String
    public let mimeType: String
    public let fileSize: Int
    public let sortOrder: Int
    public let imagePath: String
    public let thumbnailPath: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        itemID = source.int("itemId")
        fileName = source.string("fileName", default: "素材图片")
        mimeType = source.string("mimeType")
        fileSize = source.int("fileSize")
        sortOrder = source.int("sortOrder")
        imagePath = source.string("url")
        thumbnailPath = source.string("thumbnailUrl")
    }
}

public struct MaterialDetail: Sendable {
    public let item: MaterialItem
    public let assets: [MaterialAsset]

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        item = MaterialItem(source["item"] ?? .emptyObject)
        assets = source.array("assets").map(MaterialAsset.init)
    }
}

public struct MaterialImageUpload: Identifiable, Hashable, Sendable {
    public let id: UUID
    public let fileName: String
    public let mimeType: String
    public let data: Data

    public init(id: UUID = UUID(), fileName: String, mimeType: String, data: Data) {
        self.id = id
        self.fileName = fileName
        self.mimeType = mimeType
        self.data = data
    }
}

public struct MaterialVersion: Identifiable, Hashable, Sendable {
    public let id: Int
    public let action: String
    public let actorLabel: String
    public let createdAt: String
    public let preview: String
    public let canRestore: Bool

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        let before = source.object("before")
        let after = source.object("after")
        id = source.int("id")
        action = source.string("action", default: "update")
        actorLabel = source.string("actorLabel", default: "本机用户")
        createdAt = source.string("createdAt")
        preview = before.string("value", default: after.string("value", default: "无文本快照"))
        canRestore = source["before"]?.objectValue != nil && before.string("deletedAt").isEmpty
    }
}

public struct GenerationHistory: Identifiable, Hashable, Sendable {
    public let id: Int
    public let groupName: String
    public let sourceLabel: String
    public let resultName: String
    public let preview: String
    public let count: Int
    public let allowRepeat: Bool
    public let outputFormat: String
    public let includeIndex: Bool
    public let favorite: Bool
    public let hasMedia: Bool
    public let resultLength: Int
    public let createdAt: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        groupName = source.string("groupName")
        sourceLabel = source.string("sourceLabel")
        resultName = source.string("resultName")
        preview = source.string("resultPreview")
        count = source.int("countRequested")
        allowRepeat = source.bool("allowRepeat")
        outputFormat = source.string("outputFormat", default: "lines")
        includeIndex = source.bool("includeIndex")
        favorite = source.bool("favorite")
        hasMedia = source.bool("hasMedia")
        resultLength = source.int("resultLength", default: preview.count)
        createdAt = source.string("createdAt")
    }
}

public struct HistoryDetail: Sendable {
    public let text: String
    public let assets: [HistoryAsset]

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        text = source.string("text")
        assets = source.array("assets").map(HistoryAsset.init)
    }
}

public struct HistoryAsset: Identifiable, Hashable, Sendable {
    public let id: Int
    public let itemID: Int
    public let fileName: String
    public let mimeType: String
    public let fileSize: Int
    public let imagePath: String
    public let thumbnailPath: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        itemID = source.int("itemId")
        fileName = source.string("fileName", default: "历史图片")
        mimeType = source.string("mimeType")
        fileSize = source.int("fileSize")
        imagePath = source.string("url")
        thumbnailPath = source.string("thumbnailUrl")
    }
}

public struct GenerationPreset: Identifiable, Hashable, Sendable {
    public let id: Int
    public let name: String
    public let countRequested: Int
    public let allowRepeat: Bool
    public let outputFormat: String
    public let outputTemplate: String
    public let includeIndex: Bool
    public let sourceScope: JSONValue?

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        name = source.string("name", default: "未命名预设")
        countRequested = source.int("countRequested", default: 1)
        allowRepeat = source.bool("allowRepeat", default: true)
        outputFormat = source.string("outputFormat", default: "lines")
        outputTemplate = source.string("outputTemplate", default: "{序号}. {内容}")
        includeIndex = source.bool("includeIndex")
        sourceScope = source["sourceScope"]
    }
}

public struct ConfigTemplate: Identifiable, Hashable, Sendable {
    public let id: Int
    public let templateType: String
    public let name: String
    public let description: String
    public let config: [String: JSONValue]
    public let sourceGroupID: Int?
    public let updatedAt: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        templateType = source.string("templateType", default: "random")
        name = source.string("name", default: "未命名模板")
        description = source.string("description")
        config = source.object("config")
        sourceGroupID = source["sourceGroupId"]?.intValue
        updatedAt = source.string("updatedAt")
    }
}

public struct QuoteGroup: Identifiable, Hashable, Sendable {
    public let id: Int
    public let name: String
    public let itemCount: Int

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        name = source.string("name", default: "未命名语录库")
        itemCount = source.int("itemCount")
    }
}

public struct QuoteItem: Identifiable, Hashable, Sendable {
    public let id: Int
    public let revision: Int
    public let groupID: Int
    public let value: String
    public let tags: [String]
    public let enabled: Bool
    public let pinned: Bool
    public let weight: Double
    public let clickCount: Int
    public let lastClickedAt: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        revision = max(1, source.int("revision", default: 1))
        groupID = source.int("groupId")
        self.value = source.string("value")
        tags = source.array("tags").compactMap(\.stringValue)
        enabled = source.bool("enabled", default: true)
        pinned = source.bool("pinned")
        weight = source.double("weight", default: 1)
        clickCount = source.int("clickCount")
        lastClickedAt = source.string("lastClickedAt")
    }

    func recordingClick(count: Int, at timestamp: String) -> QuoteItem {
        let acceptedTimestamp = count >= clickCount ? timestamp : lastClickedAt
        return QuoteItem(.object([
            "id": .number(Double(id)), "revision": .number(Double(revision)),
            "groupId": .number(Double(groupID)), "value": .string(value),
            "tags": .array(tags.map(JSONValue.string)), "enabled": .bool(enabled),
            "pinned": .bool(pinned), "weight": .number(weight),
            "clickCount": .number(Double(max(clickCount, count))), "lastClickedAt": .string(acceptedTimestamp),
        ]))
    }
}

public struct MemoryReview: Identifiable, Hashable, Sendable {
    public let id: Int
    public let planID: Int
    public let historyID: Int
    public let groupID: Int?
    public let groupName: String
    public let preview: String
    public let intervalLabel: String
    public let state: String
    public let status: String
    public let effectiveDueAt: String
    public let note: String
    public let rating: String
    public let reviewCount: Int
    public let lapseCount: Int
    public let retrievability: Double

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        planID = source.int("planId")
        historyID = source.int("historyId")
        groupID = source["groupId"]?.intValue
        groupName = source.string("groupName", default: "全部素材库")
        preview = source.string("resultPreview")
        intervalLabel = source.string("intervalLabel")
        state = source.string("memoryState", default: "learning")
        status = source.string("status", default: "pending")
        effectiveDueAt = source.string("effectiveDueAt")
        note = source.string("note")
        rating = source.string("rating")
        reviewCount = source.int("reviewCount")
        lapseCount = source.int("lapseCount")
        retrievability = source.double("retrievability")
    }
}

public struct MemoryReminderDay: Hashable, Sendable {
    public let date: String
    public let count: Int

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        date = source.string("date")
        count = source.int("count")
    }
}

public struct ExportedTextFile: Sendable {
    public let fileName: String
    public let content: String

    init(_ value: JSONValue, defaultFileName: String) {
        let source = value.objectValue ?? [:]
        fileName = source.string("fileName", default: defaultFileName)
        content = source.string("content")
    }
}

public struct ImportSession: Identifiable, Hashable, Sendable {
    public let id: Int
    public let fileName: String
    public let targetGroupName: String
    public let status: String
    public let sourceType: String
    public let sourceFileSize: Int
    public let priority: Int
    public let retryCount: Int
    public let totalCount: Int
    public let preparedCount: Int
    public let uploadedCount: Int
    public let savedCount: Int
    public let skippedCount: Int
    public let failedCount: Int
    public let errorMessage: String
    public let createdAt: String
    public let updatedAt: String
    public let items: [ImportItem]

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        fileName = source.string("sourceFileName", default: "未命名文件")
        targetGroupName = source.string("targetGroupName")
        status = source.string("status")
        sourceType = source.string("sourceType", default: "document")
        sourceFileSize = source.int("sourceFileSize")
        priority = source.int("priority")
        retryCount = source.int("retryCount")
        totalCount = source.int("totalCount")
        preparedCount = source.int("preparedCount")
        uploadedCount = source.int("uploadedCount")
        savedCount = source.int("savedCount")
        skippedCount = source.int("skippedCount")
        failedCount = source.int("failedCount")
        errorMessage = source.string("errorMessage")
        createdAt = source.string("createdAt")
        updatedAt = source.string("updatedAt")
        items = source.array("items").map(ImportItem.init)
    }
}

public struct ImportItem: Identifiable, Hashable, Sendable {
    public let id: Int
    public let sessionID: Int
    public let clientItemID: String
    public let status: String
    public let itemType: String
    public let title: String
    public let textPreview: String
    public let materialItemID: Int?
    public let errorMessage: String
    public let retryCount: Int
    public let updatedAt: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        sessionID = source.int("sessionId")
        clientItemID = source.string("clientItemId")
        status = source.string("status")
        itemType = source.string("itemType", default: "text")
        title = source.string("title")
        textPreview = source.string("textPreview")
        materialItemID = source["materialItemId"]?.intValue
        errorMessage = source.string("errorMessage")
        retryCount = source.int("retryCount")
        updatedAt = source.string("updatedAt")
    }
}

public struct ImportStagedAsset: Identifiable, Hashable, Sendable {
    public let id: String
    public let fileName: String
    public let mimeType: String
    public let fileSize: Int
    public let assetIndex: Int
    public let variant: String
    public let data: Data

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        fileName = source.string("fileName", default: "导入图片")
        mimeType = source.string("mimeType")
        fileSize = source.int("fileSize")
        assetIndex = source.int("assetIndex")
        variant = source.string("variant", default: "original")
        let encoded = source.string("dataUrl").split(separator: ",", maxSplits: 1).last.map(String.init) ?? ""
        data = Data(base64Encoded: encoded) ?? Data()
        id = "\(assetIndex):\(fileName)"
    }
}

public struct BackgroundAsset: Identifiable, Hashable, Sendable {
    public let id: Int
    public let title: String
    public let fileName: String
    public let mimeType: String
    public let fileSize: Int
    public let thumbnailPath: String
    public let imagePath: String
    public let enabled: Bool
    public let weight: Double
    public let motionPreset: String
    public let tags: [String]
    public let palette: [String: JSONValue]
    public let updatedAt: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        title = source.string("title", default: source.string("fileName", default: "未命名背景"))
        fileName = source.string("fileName")
        mimeType = source.string("mimeType")
        fileSize = source.int("fileSize")
        thumbnailPath = source.string("thumbnailUrl")
        imagePath = source.string("url")
        enabled = source.bool("enabled", default: true)
        weight = source.double("weight", default: 1)
        motionPreset = source.string("motionPreset", default: "soft")
        tags = source.array("tags").compactMap(\.stringValue)
        palette = source.object("palette")
        updatedAt = source.string("updatedAt")
    }
}

public struct OpenWebhookSettings: Hashable, Sendable {
    public let enabled: Bool
    public let url: String
    public let secret: String
    public let secretConfigured: Bool
    public let events: [String]

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        enabled = source.bool("enabled")
        url = source.string("url")
        secret = source.string("secret")
        secretConfigured = source.bool("secretConfigured")
        let configuredEvents = source.array("events").compactMap(\.stringValue)
        events = configuredEvents.isEmpty ? ["*"] : configuredEvents
    }
}

public struct OpenCapabilitiesState: Hashable, Sendable {
    public let webhook: OpenWebhookSettings

    init(_ value: JSONValue) {
        let source = value["settings"] ?? value
        webhook = OpenWebhookSettings(source["webhook"] ?? .emptyObject)
    }
}

public struct IssuedAPIToken: Hashable, Sendable {
    public let token: String
    public let bookmarkToken: String
    public let headerName: String
    public let expiresAt: String
    public let deviceName: String
    public let lastTransport: String
    public let pendingCount: Int
    public let retryCount: Int
    public let syncCount: Int
    public let bookmarkExpiresAt: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        token = source.string("token")
        bookmarkToken = source.string("bookmarkToken")
        headerName = source.string("headerName", default: "x-access-token")
        expiresAt = source.string("expiresAt")
        deviceName = source.string("deviceName", default: "Apple Watch")
        lastTransport = source.string("lastTransport")
        pendingCount = source.int("pendingCount")
        retryCount = source.int("retryCount")
        syncCount = source.int("syncCount")
        bookmarkExpiresAt = source.string("bookmarkExpiresAt")
    }
}

public struct OpenWebhookTestResult: Hashable, Sendable {
    public let ok: Bool
    public let status: Int?
    public let message: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        ok = source.bool("ok")
        status = source["status"]?.intValue
        message = source.string("message", default: ok ? "Webhook 回调已发送" : "Webhook 测试失败")
    }
}

public struct DatabaseConfiguration: Hashable, Sendable {
    public let driver: String
    public let path: String
    public let host: String
    public let port: Int
    public let user: String
    public let database: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        driver = source.string("driver", default: "sqlite")
        path = source.string("path", default: "server-data/random-token-studio.sqlite3")
        host = source.string("host")
        port = source.int("port", default: driver == "mysql" ? 3306 : 0)
        user = source.string("user")
        database = source.string("database", default: "random_token_studio")
    }
}

public struct DatabaseConnectionResult: Hashable, Sendable {
    public let ok: Bool
    public let message: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        ok = source.bool("ok")
        message = source.string("message", default: ok ? "连接正常" : "连接失败")
    }
}

public struct GlobalSearchItem: Identifiable, Hashable, Sendable {
    public let id: String
    public let kind: String
    public let title: String
    public let subtitle: String
    public let snippet: String
    public let targetID: Int
    public let groupID: Int?

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.string("id", default: UUID().uuidString)
        kind = source.string("kind")
        title = source.string("title")
        subtitle = source.string("subtitle")
        snippet = source.string("snippet")
        targetID = source.int("targetId")
        groupID = source["groupId"]?.intValue
    }
}

public struct GlobalSearchGroup: Identifiable, Hashable, Sendable {
    public let kind: String
    public let label: String
    public let items: [GlobalSearchItem]
    public var id: String { kind }

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        kind = source.string("kind")
        label = source.string("label")
        items = source.array("items").map(GlobalSearchItem.init)
    }
}

public struct SearchIndexOverview: Hashable, Sendable {
    public let enabled: Bool
    public let status: String
    public let pendingCount: Int
    public let documentCount: Int
    public let embeddingCount: Int
    public let lastError: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        let counts = source["counts"]?.objectValue ?? [:]
        enabled = source.bool("enabled")
        status = source.string("status", default: "idle")
        pendingCount = source.int("pendingCount")
        documentCount = counts.int("documents")
        embeddingCount = counts.int("embeddings")
        lastError = source.string("lastError")
    }
}

public struct RecycleEntry: Identifiable, Hashable, Sendable {
    public let targetType: String
    public let targetID: Int
    public let label: String
    public let summary: String
    public let deletedAt: String
    public var id: String { "\(targetType):\(targetID)" }

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        targetType = source.string("targetType")
        targetID = source.int("targetId")
        label = source.string("label", default: "已删除项目")
        summary = source.string("summary")
        deletedAt = source.string("deletedAt")
    }
}

public struct OperationJournalEntry: Identifiable, Hashable, Sendable {
    public let id: Int
    public let action: String
    public let targetType: String
    public let actorLabel: String
    public let reversible: Bool
    public let status: String
    public let summary: String
    public let createdAt: String
    public let undoneAt: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        action = source.string("action")
        targetType = source.string("targetType")
        actorLabel = source.string("actorLabel", default: "未知操作方")
        reversible = source.bool("reversible")
        status = source.string("status")
        summary = source.string("summary", default: action)
        createdAt = source.string("createdAt")
        undoneAt = source.string("undoneAt")
    }
}

public struct AccessAuditState: Sendable {
    public let required: Bool
    public let readOnly: Bool
    public let writable: Bool
    public let source: String
    public let generatedAt: String
    public let sessions: [AccessSession]
    public let failures: [AccessFailure]
    public let lockedSourceCount: Int

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        let access = source.object("access")
        required = access.bool("required")
        readOnly = access.bool("readOnly")
        writable = access.bool("writable", default: true)
        self.source = access.string("source")
        generatedAt = source.string("generatedAt")
        sessions = source.array("sessions").map(AccessSession.init)
        failures = source.array("failures").map(AccessFailure.init)
        lockedSourceCount = source.array("lockedSources").count
    }
}

public struct AccessSession: Identifiable, Hashable, Sendable {
    public let id: String
    public let current: Bool
    public let writable: Bool
    public let ip: String
    public let userAgent: String
    public let scope: String
    public let deviceName: String
    public let lastTransport: String
    public let pendingCount: Int
    public let retryCount: Int
    public let syncCount: Int
    public let lastSeenAt: String
    public let expiresAt: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.string("id")
        current = source.bool("current")
        writable = source.bool("writable", default: true)
        ip = source.string("lastIp", default: source.string("ip"))
        userAgent = source.string("lastUserAgent", default: source.string("userAgent"))
        scope = source.string("scope", default: "session")
        deviceName = source.string("deviceName", default: "Apple Watch")
        lastTransport = source.string("lastTransport")
        pendingCount = source.int("pendingCount")
        retryCount = source.int("retryCount")
        syncCount = source.int("syncCount")
        lastSeenAt = source.string("lastSeenAt")
        expiresAt = source.string("expiresAt")
    }
}

public struct AccessFailure: Identifiable, Hashable, Sendable {
    public let id: String
    public let ip: String
    public let reason: String
    public let count: Int
    public let locked: Bool
    public let createdAt: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.string("id", default: "\(source.string("ip")):\(source.string("createdAt"))")
        ip = source.string("ip")
        reason = source.string("reason")
        count = source.int("count")
        locked = source.bool("locked")
        createdAt = source.string("createdAt")
    }
}

public struct MediaConsistencyReport: Sendable {
    public let status: String
    public let referencedFileCount: Int
    public let checkedFileCount: Int
    public let missingCount: Int
    public let orphanCount: Int
    public let sizeMismatchCount: Int
    public let hashMismatchCount: Int
    public let checkedAt: String

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        status = source.string("status")
        referencedFileCount = source.int("referencedFileCount")
        checkedFileCount = source.int("checkedFileCount")
        missingCount = source.int("missingCount")
        orphanCount = source.int("orphanCount")
        sizeMismatchCount = source.int("sizeMismatchCount")
        hashMismatchCount = source.int("hashMismatchCount")
        checkedAt = source.string("checkedAt")
    }
}

public struct TagCenterEntry: Identifiable, Hashable, Sendable {
    public let id: Int
    public let name: String
    public let color: String
    public let groupName: String
    public let materialCount: Int
    public let quoteCount: Int
    public let materialGroupCount: Int
    public let quoteGroupCount: Int
    public let totalCount: Int

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        name = source.string("name")
        color = source.string("color")
        groupName = source.string("groupName")
        materialCount = source.int("materialCount")
        quoteCount = source.int("quoteCount")
        materialGroupCount = source.int("materialGroupCount")
        quoteGroupCount = source.int("quoteGroupCount")
        totalCount = source.int("totalCount", default: materialCount + quoteCount)
    }
}

public struct AutoTagRule: Identifiable, Hashable, Sendable {
    public let id: Int
    public let name: String
    public let sourceType: String
    public let matchMode: String
    public let pattern: String
    public let targetTags: [String]
    public let enabled: Bool
    public let priority: Int

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        id = source.int("id")
        name = source.string("name", default: "未命名规则")
        sourceType = source.string("sourceType", default: "all")
        matchMode = source.string("matchMode", default: "contains")
        pattern = source.string("pattern")
        targetTags = source.array("targetTags").compactMap(\.stringValue)
        enabled = source.bool("enabled", default: true)
        priority = source.int("priority", default: 100)
    }
}

public struct AnalyticsReport: Sendable {
    public let generatedAt: String
    public let rangeDays: Int
    public let materialGrowth: [AnalyticsDailyGrowth]
    public let importSummary: AnalyticsImportSummary
    public let randomHits: [AnalyticsRandomHit]
    public let tagUsage: [AnalyticsTagUsage]
    public let memoryTrend: [AnalyticsMemoryTrend]
    public let memoryOverall: AnalyticsMemoryTrend
    public let quoteClicks: [AnalyticsQuoteClick]
    public let historyTrend: [AnalyticsHistoryTrend]
    public let libraryPerformance: [AnalyticsLibraryPerformance]

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        generatedAt = source.string("generatedAt")
        rangeDays = source.int("rangeDays", default: 90)
        materialGrowth = source.array("materialGrowth").map(AnalyticsDailyGrowth.init)
        let imports = source.object("importSuccess")
        importSummary = AnalyticsImportSummary(imports["totals"] ?? .emptyObject)
        let memory = source.object("memoryAccuracy")
        memoryTrend = memory.array("trend").map(AnalyticsMemoryTrend.init)
        memoryOverall = AnalyticsMemoryTrend(memory["overall"] ?? .emptyObject)
        randomHits = source.array("randomHits").map(AnalyticsRandomHit.init)
        tagUsage = source.array("tagUsage").map(AnalyticsTagUsage.init)
        quoteClicks = source.array("quoteClicks").map(AnalyticsQuoteClick.init)
        historyTrend = source.object("historyFrequency").array("trend").map(AnalyticsHistoryTrend.init)
        libraryPerformance = source.array("libraryPerformance").map(AnalyticsLibraryPerformance.init)
    }
}

public struct AnalyticsDailyGrowth: Identifiable, Hashable, Sendable {
    public let date: String
    public let count: Int
    public let total: Int
    public var id: String { date }

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        date = source.string("date")
        count = source.int("count")
        total = source.int("total")
    }
}

public struct AnalyticsImportSummary: Sendable {
    public let sessions: Int
    public let savedCount: Int
    public let skippedCount: Int
    public let failedCount: Int
    public let successRate: Double

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        sessions = source.int("sessions")
        savedCount = source.int("savedCount")
        skippedCount = source.int("skippedCount")
        failedCount = source.int("failedCount")
        successRate = source.double("successRate") / 100
    }
}

public struct AnalyticsRandomHit: Identifiable, Hashable, Sendable {
    public let itemID: Int
    public let groupName: String
    public let title: String
    public let valuePreview: String
    public let hitCount: Int
    public let missRounds: Int
    public var id: Int { itemID }

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        itemID = source.int("itemId")
        groupName = source.string("groupName")
        title = source.string("title")
        valuePreview = source.string("valuePreview")
        hitCount = source.int("hitCount")
        missRounds = source.int("missRounds")
    }
}

public struct AnalyticsTagUsage: Identifiable, Hashable, Sendable {
    public let name: String
    public let materialCount: Int
    public let quoteCount: Int
    public let totalCount: Int
    public var id: String { name }

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        name = source.string("name")
        materialCount = source.int("materialCount")
        quoteCount = source.int("quoteCount")
        totalCount = source.int("totalCount", default: materialCount + quoteCount)
    }
}

public struct AnalyticsMemoryTrend: Identifiable, Hashable, Sendable {
    public let date: String
    public let total: Int
    public let correct: Int
    public let again: Int
    public let accuracy: Double
    public var id: String { date.isEmpty ? "overall" : date }

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        date = source.string("date")
        total = source.int("total")
        correct = source.int("correct")
        again = source.int("again")
        accuracy = source.double("accuracy") / 100
    }
}

public struct AnalyticsQuoteClick: Identifiable, Hashable, Sendable {
    public let quoteID: Int
    public let groupName: String
    public let valuePreview: String
    public let clickCount: Int
    public var id: Int { quoteID }

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        quoteID = source.int("quoteId")
        groupName = source.string("groupName")
        valuePreview = source.string("valuePreview")
        clickCount = source.int("clickCount")
    }
}

public struct AnalyticsHistoryTrend: Identifiable, Hashable, Sendable {
    public let date: String
    public let count: Int
    public let totalRequested: Int
    public var id: String { date }

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        date = source.string("date")
        count = source.int("count")
        totalRequested = source.int("totalRequested")
    }
}

public struct AnalyticsLibraryPerformance: Identifiable, Hashable, Sendable {
    public let groupID: Int
    public let name: String
    public let itemCount: Int
    public let enabledCount: Int
    public let mediaCount: Int
    public let averageTextLength: Double
    public let performanceScore: Double
    public var id: Int { groupID }

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        groupID = source.int("groupId")
        name = source.string("name")
        itemCount = source.int("itemCount")
        enabledCount = source.int("enabledCount")
        mediaCount = source.int("mediaCount")
        averageTextLength = source.double("avgTextLength")
        performanceScore = source.double("performanceScore")
    }
}

public struct RandomStatsRow: Identifiable, Hashable, Sendable {
    public let itemID: Int
    public let groupID: Int
    public let title: String
    public let value: String
    public let enabled: Bool
    public let weight: Double
    public let hitCount: Int
    public let missRounds: Int
    public let lastHitAt: String
    public var id: Int { itemID }

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        itemID = source.int("itemId")
        groupID = source.int("groupId")
        title = source.string("title")
        self.value = source.string("value")
        enabled = source.bool("enabled", default: true)
        weight = source.double("weight", default: 1)
        hitCount = source.int("hitCount")
        missRounds = source.int("missRounds")
        lastHitAt = source.string("lastHitAt")
    }
}

public struct WorkspaceSnapshot: Sendable {
    public var statusMessage = ""
    public var database = DatabaseConfiguration(.emptyObject)
    public var settings: [String: JSONValue] = [:]
    public var categories: [MaterialCategory] = []
    public var groups: [MaterialGroup] = []
    public var activeGroupID: Int?
    public var materials: [MaterialItem] = []
    public var materialTotal = 0
    public var materialHasMore = false
    public var history: [GenerationHistory] = []
    public var historyTotal = 0
    public var historyHasMore = false
    public var presets: [GenerationPreset] = []
    public var quoteGroups: [QuoteGroup] = []
    public var quoteItems: [QuoteItem] = []
    public var quoteTotal = 0
    public var quoteHasMore = false
    public var dueReviews: [MemoryReview] = []
    public var upcomingReviews: [MemoryReview] = []
    public var memoryDueCount = 0
    public var memoryDayCounts: [MemoryReminderDay] = []

    init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        statusMessage = source.object("status").string("message")
        database = DatabaseConfiguration(source["dbConfig"] ?? .emptyObject)
        settings = source.object("settings")
        categories = source.array("categories").map(MaterialCategory.init)
        groups = source.array("groups").map(MaterialGroup.init)
        activeGroupID = source["activeGroupId"]?.intValue
        materials = source.array("items").map(MaterialItem.init)
        let materialPage = source.object("materialPage")
        materialTotal = materialPage.int("total", default: materials.count)
        materialHasMore = materialPage.bool("hasMore")
        history = source.array("history").map(GenerationHistory.init)
        let historyPage = source.object("historyPage")
        historyTotal = historyPage.int("total", default: history.count)
        historyHasMore = historyPage.bool("hasMore")
        presets = source.array("presets").map(GenerationPreset.init)
        quoteGroups = source.array("quoteGroups").map(QuoteGroup.init)
        quoteItems = source.array("quoteItems").map(QuoteItem.init)
        let quotePage = source.object("quotePage")
        quoteTotal = quotePage.int("total", default: quoteItems.count)
        quoteHasMore = quotePage.bool("hasMore")
        let memory = source.object("memory")
        dueReviews = memory.array("dueReviews").map(MemoryReview.init)
        upcomingReviews = memory.array("upcomingReviews").map(MemoryReview.init)
        memoryDueCount = memory.object("summary").int("dueCount", default: dueReviews.count)
        memoryDayCounts = memory.array("dayCounts").map(MemoryReminderDay.init)
    }
}


public struct ImportStagedAssetPage: Sendable {
    public let assets: [ImportStagedAsset]
    public let nextOffset: Int?

    init(_ value: JSONValue) {
        assets = (value["assets"]?.arrayValue ?? []).map(ImportStagedAsset.init).filter { !$0.data.isEmpty }
        nextOffset = value["nextOffset"]?.intValue
    }
}
