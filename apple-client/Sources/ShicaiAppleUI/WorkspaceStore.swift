import Foundation
import Combine
import CryptoKit
import ShicaiFeedbackWatchCore

@MainActor
public final class WorkspaceStore: ObservableObject {
    // 部署目标仍是 macOS 13 / iOS 16，不能上 @Observable。Slider/搜索的逐帧广播改由
    // IsolatedSlider / isolatedSearchable 在视图层挡住。
    @Published public var selectedSection: WorkspaceSection? = .generator
    @Published public internal(set) var snapshot = WorkspaceSnapshot(.emptyObject) {
        didSet {
            materialsFilterRevision += 1
            guard notifications == .system else { return }
            let current = snapshot
            let notificationKey = Self.memoryNotificationKey(current)
            guard notificationKey != memoryNotificationKey else { return }
            memoryNotificationKey = notificationKey
            memoryNotificationSyncTask?.cancel()
            memoryNotificationSyncTask = Task {
                guard !Task.isCancelled else { return }
                await MemoryNotificationScheduler.shared.synchronize(current)
            }
        }
    }
    @Published public internal(set) var generationValues: [String] = [] { didSet { formattedGenerationResultMemo = nil } }
    @Published public internal(set) var generationItems: [MaterialItem] = [] {
        didSet {
            generationPresentationMedia.invalidate()
            generationPresentationRevision &+= 1
        }
    }
    @Published public private(set) var generationPresentationRevision: UInt64 = 0
    @Published public internal(set) var importSessions: [ImportSession] = []
    @Published public private(set) var importDetail: ImportSession?
    @Published public internal(set) var backgrounds: [BackgroundAsset] = []
    @Published public private(set) var backgroundHasMore = false
    @Published public private(set) var isLoadingMoreBackgrounds = false
    @Published public private(set) var assetMediaRevision: UInt64 = 0
    @Published public internal(set) var backgroundImageData: [Int: Data] = [:]
    @Published public private(set) var backgroundSpotlight: BackgroundAsset?
    @Published public private(set) var openCapabilities: OpenCapabilitiesState?
    @Published public private(set) var issuedAPIToken: IssuedAPIToken?
    @Published public private(set) var openWebhookTestResult: OpenWebhookTestResult?
    @Published public private(set) var openCapabilitiesBaseURL = ""
    @Published public private(set) var databaseConnectionResult: DatabaseConnectionResult?
    @Published public private(set) var globalSearchGroups: [GlobalSearchGroup] = []
    @Published public private(set) var searchIndexOverview: SearchIndexOverview?
    @Published public private(set) var recycleEntries: [RecycleEntry] = []
    @Published public private(set) var diagnosticsReport = ""
    @Published public private(set) var diagnosticBundle: ExportedTextFile?
    @Published public private(set) var operationJournal: [OperationJournalEntry] = []
    @Published public private(set) var accessAudit: AccessAuditState?
    @Published public private(set) var mediaConsistency: MediaConsistencyReport?
    @Published public private(set) var tagEntries: [TagCenterEntry] = []
    @Published public private(set) var tagSuggestions: [TagCenterEntry] = []
    @Published public private(set) var tagTotal = 0
    @Published public private(set) var autoTagRules: [AutoTagRule] = []
    @Published public internal(set) var quoteSpotlight: QuoteItem?
    @Published public private(set) var quoteSpotlightCandidates: [QuoteItem] = []
    @Published public private(set) var quoteSpotlightCandidateHasMore = false
    @Published public private(set) var quoteAvailableTags: [String] = []
    @Published public private(set) var isLoadingQuotes = false
    @Published public private(set) var isLoadingMoreQuotes = false
    @Published public private(set) var isLoadingQuoteCandidates = false
    @Published public private(set) var isLoadingMoreQuoteCandidates = false
    @Published public private(set) var analyticsReport: AnalyticsReport?
    @Published public private(set) var randomStats: [RandomStatsRow] = []
    @Published public private(set) var configTemplates: [ConfigTemplate] = []
    @Published public private(set) var activeImportTemplate: ConfigTemplate?
    @Published public private(set) var materialDetail: MaterialDetail?
    @Published public private(set) var materialAssetData: [Int: Data] = [:]
    @Published public private(set) var materialAssetOriginalData: [Int: Data] = [:]
    @Published public private(set) var historyDetail: HistoryDetail?
    @Published public private(set) var historyAssetData: [Int: Data] = [:]
    @Published public private(set) var backupArchiveData: Data?
    @Published public private(set) var backupArchiveFile: TemporaryBackupArchive?
    @Published public private(set) var materialVersions: [MaterialVersion] = []
    @Published public private(set) var memoryTimeline: [MemoryReview] = []
    @Published public internal(set) var feedbackState = AppleFeedbackState.empty
    @Published public var selectedFeedbackLoopID: String?
    @Published public private(set) var isBusy = false
    @Published public private(set) var errorMessage = ""
    @Published public internal(set) var serviceDescription = "正在连接…"
    @Published public var selectedGroupID: Int?
    @Published public var generationCount = 1
    @Published public var allowRepeat = false
    @Published public var randomSeed = ""
    @Published public var generationOutputFormat = "lines" { didSet { formattedGenerationResultMemo = nil } }
    @Published public var generationOutputTemplate = "{序号}. {内容}" { didSet { formattedGenerationResultMemo = nil } }
    @Published public var generationIncludeIndex = false { didSet { formattedGenerationResultMemo = nil } }
    @Published public var generationSourceKind = "group"
    @Published public var selectedGenerationCategoryID: Int?
    @Published public var useMixedGroups = false
    @Published public var selectedMixedGroupIDs: Set<Int> = []
    @Published public var randomWeightMode = "item"
    @Published public var randomGroupRatios: [Int: Double] = [:]
    @Published public var randomTagFilter = ""
    @Published public var randomTypeFilter = ""
    @Published public var randomFairnessMode = "off"
    @Published public var randomCooldownRounds = 1
    @Published public var randomRecentPenalty = 0.5
    @Published public var randomPityAfterMisses = 8
    @Published public var randomLongMissedBoost = 0.2
    @Published public var randomMaxBoost = 3.0
    @Published public var excludePreviousResult = false
    @Published public var randomExcludeScope = "itemId"
    @Published public var recentHistoryExcludeCount = 0
    @Published public var materialSearch = ""
    @Published public var historySearch = ""
    @Published public var historyFavoriteOnly = false
    @Published public var historySortMode = "newest"
    @Published public var tagSearch = ""
    @Published public var tagSource = "all"
    @Published public var quoteSearch = ""
    @Published public var quoteStatusFilter = "all"
    @Published public var quoteTagFilter = ""
    @Published public var quoteSortMode = "updated_desc"
    @Published public var selectedQuoteGroupID: Int?

    public let client: BackendClient
    let generationPresentationMedia: GenerationPresentationMedia
    let assetMedia: GenerationPresentationMedia
    private let backgroundPageSize: Int
    private var backgroundPageRevision: UInt64 = 0
    private var backgroundPageCursor: String?
    private var backgroundPageOffset = 0
    private var backgroundSeenCursors: Set<String> = []
    private var backupArchiveRevision: UInt64 = 0
    private var backupArchiveTask: Task<TemporaryBackupArchive, Error>?
    private let notifications: WorkspaceNotificationPolicy
    private var issuedAPITokenRevision: UInt64 = 0
    private let desktopService: DesktopServiceController
    private var loadingMoreMaterials = false
    private var loadingMoreHistory = false
    private var materialPageGeneration = 0
    private var materialPageContext: MaterialPageContext?
    private var historyDetailRevision: UInt64 = 0
    private var historyPageGeneration = 0
    private var historyPageContext: HistoryPageContext?
    private var quotePageGeneration = 0
    private var quotePageContext: QuotePageContext?
    private var quotePageCursor: String?
    private var quotePageOffset = 0
    private var quotePageSeenCursors: Set<String> = []
    private var quoteSpotlightGeneration = 0
    private var quoteCandidateGeneration = 0
    private var quoteCandidateGroupID: Int?
    private var quoteCandidateSearch = ""
    private var quoteCandidateCursor: String?
    private var quoteCandidateOffset = 0
    private var quoteCandidateSeenCursors: Set<String> = []
    private var globalSearchRevision: UInt64 = 0
    private var connectionRevision: UInt64 = 0
    private var groupSelectionRevision = 0
    private var performCount = 0
    private var pendingDefaultGroupPersistence: DefaultGroupPersistenceRequest?
    private var defaultGroupPersistenceTask: Task<Void, Never>?
    private var lastGenerationItemIDs: [Int] = []
    private var lastGenerationUniqueKeys: [String] = []
    private var recentQuoteSpotlightIDs: [Int] = []
    private var didInitializeGenerationSource = false
    private let activeImportTemplateDefaultsKey = "apple.activeImportTemplateID"
    private var memoryNotificationSyncTask: Task<Void, Never>?
    private var memoryNotificationKey = ""
    private var formattedGenerationResultMemo: String?
    private var filteredMaterialsMemoQuery = ""
    private var filteredMaterialsMemoRevision = -1
    private var filteredMaterialsMemo: [MaterialItem] = []
    private var materialsFilterRevision = 0
    private var notificationObservers: Set<AnyCancellable> = []
    #if os(iOS)
    private let feedbackWatchBridge: FeedbackWatchBridge
    #endif

    private struct QuotePageContext: Equatable {
        let groupID: Int
        let searchTerm: String
        let statusFilter: String
        let tagFilter: String
        let sortMode: String
    }

    private struct MaterialPageContext: Equatable {
        let groupID: Int?
        let searchTerm: String
    }

    private struct HistoryPageContext: Equatable {
        let groupID: Int?
        let searchTerm: String
        let favoriteOnly: Bool
        let sortMode: String
    }

    private struct DefaultGroupPersistenceRequest {
        let groupID: Int?
        let selectionRevision: Int
    }

    public init(client: BackendClient = BackendClient(), desktopService: DesktopServiceController? = nil, backgroundPageSize: Int = 60, notifications: WorkspaceNotificationPolicy = .system) {
        self.client = client
        generationPresentationMedia = GenerationPresentationMedia(client: client)
        assetMedia = GenerationPresentationMedia(client: client)
        self.backgroundPageSize = min(240, max(1, backgroundPageSize))
        self.desktopService = desktopService ?? .shared
        self.notifications = notifications
        #if os(iOS)
        feedbackWatchBridge = FeedbackWatchBridge(client: client)
        #endif
        if notifications == .system { MemoryNotificationScheduler.shared.configure() }
        NotificationCenter.default.publisher(for: .shicaiOpenMemory)
            .receive(on: RunLoop.main)
            .sink { [weak self] _ in self?.selectedSection = .memory }
            .store(in: &notificationObservers)
        NotificationCenter.default.publisher(for: .shicaiOpenFeedback)
            .receive(on: RunLoop.main)
            .sink { [weak self] notification in
                self?.selectedFeedbackLoopID = notification.object as? String
                self?.selectedSection = .feedback
            }
            .store(in: &notificationObservers)
        NotificationCenter.default.publisher(for: .shicaiFeedbackDidChange)
            .receive(on: RunLoop.main)
            .sink { [weak self] _ in Task { await self?.loadFeedback() } }
            .store(in: &notificationObservers)
        NotificationCenter.default.publisher(for: .shicaiFeedbackVerificationAction)
            .receive(on: RunLoop.main)
            .compactMap { $0.object as? FeedbackNotificationVerificationAction }
            .sink { [weak self] action in
                Task { await self?.recordFeedbackVerification(action) }
            }
            .store(in: &notificationObservers)
        $materialSearch
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .removeDuplicates()
            .dropFirst()
            // 搜索框已防抖；异步切回主线程确保读取的是更新后的查询。
            .receive(on: RunLoop.main)
            .sink { [weak self] query in
                guard let self, self.materialSearch.trimmingCharacters(in: .whitespacesAndNewlines) == query else { return }
                Task { await self.reloadMaterialsForCurrentSearch() }
            }
            .store(in: &notificationObservers)
    }

    public var filteredMaterials: [MaterialItem] {
        materialsMatching(materialSearch)
    }

    public func materialsMatching(_ rawQuery: String) -> [MaterialItem] {
        let query = rawQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        if query == filteredMaterialsMemoQuery && materialsFilterRevision == filteredMaterialsMemoRevision {
            return filteredMaterialsMemo
        }
        let result = query.isEmpty
            ? snapshot.materials
            : snapshot.materials.filter {
                $0.title.localizedStandardContains(query)
                    || $0.value.localizedStandardContains(query)
                    || $0.tags.contains(where: { $0.localizedStandardContains(query) })
            }
        filteredMaterialsMemoQuery = query
        filteredMaterialsMemoRevision = materialsFilterRevision
        filteredMaterialsMemo = result
        return result
    }

    public var formattedGenerationResult: String {
        if let cached = formattedGenerationResultMemo { return cached }
        // 大结果供共享、复制和原文模式复用；输入变化时由属性观察器失效。
        let result = Self.formattedGenerationResult(
            values: generationValues,
            outputFormat: generationOutputFormat,
            includeIndex: generationIncludeIndex,
            outputTemplate: generationOutputTemplate
        )
        formattedGenerationResultMemo = result
        return result
    }

    private static func formattedGenerationResult(
        values: [String],
        outputFormat: String,
        includeIndex: Bool,
        outputTemplate: String
    ) -> String {
        if outputFormat == "table" {
            let rows = values.enumerated().map { "| \($0.offset + 1) | \($0.element.replacingOccurrences(of: "|", with: "\\|")) |" }
            return (["| 序号 | 内容 |", "| ---: | --- |"] + rows).joined(separator: "\n")
        }
        if outputFormat == "template" {
            return values.enumerated().map { index, value in
                outputTemplate
                    .replacingOccurrences(of: "{序号}", with: "\(index + 1)")
                    .replacingOccurrences(of: "{内容}", with: value)
            }.joined(separator: "\n")
        }
        let formatted = includeIndex
            ? values.enumerated().map { "\($0.offset + 1). \($0.element)" }
            : values
        let separator: String
        switch outputFormat {
        case "comma": separator = "，"
        case "space": separator = " "
        case "tab": separator = "\t"
        default: separator = "\n"
        }
        return formatted.joined(separator: separator)
    }

    public func categoryDescendantIDs(_ categoryID: Int) -> Set<Int> {
        var result: Set<Int> = []
        var pending = [categoryID]
        while let current = pending.popLast() {
            guard result.insert(current).inserted else { continue }
            pending.append(contentsOf: snapshot.categories.filter { $0.parentID == current }.map(\.id))
        }
        return result
    }

    public func categoryPath(_ categoryID: Int?) -> String {
        guard let categoryID else { return "未分类" }
        let byID = Dictionary(uniqueKeysWithValues: snapshot.categories.map { ($0.id, $0) })
        var names: [String] = []
        var current = byID[categoryID]
        var visited: Set<Int> = []
        while let category = current, visited.insert(category.id).inserted {
            names.insert(category.name, at: 0)
            current = category.parentID.flatMap { byID[$0] }
        }
        return names.isEmpty ? "未分类" : names.joined(separator: " › ")
    }

    public func groupIDs(in categoryID: Int?) -> Set<Int> {
        if let categoryID {
            let categoryIDs = categoryDescendantIDs(categoryID)
            return Set(snapshot.groups.filter { $0.categoryID.map(categoryIDs.contains) == true }.map(\.id))
        }
        return Set(snapshot.groups.filter { $0.categoryID == nil }.map(\.id))
    }

    public func selectCategoryGroups(_ categoryID: Int?, selected: Bool) {
        let ids = groupIDs(in: categoryID)
        if selected { selectedMixedGroupIDs.formUnion(ids) }
        else { selectedMixedGroupIDs.subtract(ids) }
    }

    public func start() async {
        guard !isBusy else { return }
        #if DEBUG
        if ProcessInfo.processInfo.environment["SHICAI_UI_TEST_FIXTURE"] == "1" {
            installNativeTestFixture()
            return
        }
        #endif
        // 两端都优先恢复用户选择的服务；Mac 未配置时仍使用原有本地数据。
        let savedURL = UserDefaults.standard.string(forKey: "apple.serviceURL") ?? ""
        if !savedURL.isEmpty {
            await connect(baseURL: savedURL, password: SecureCredentialStore.loadPassword(), remember: false)
            return
        }
        #if os(iOS)
        selectedSection = .settings
        serviceDescription = "请配置数据服务"
        return
        #else
        await perform {
            #if os(macOS)
            try await self.desktopService.start(client: self.client)
            #endif
            try await self.reload()
            try await self.refreshFeedback()
        }
        #endif
    }

    public func connect(baseURL: String, password: String, remember: Bool = true) async {
        connectionRevision &+= 1
        cancelBackupArchiveExport()
        clearIssuedAPIToken()
        reloadAssetImages()
        backgroundPageRevision &+= 1
        backgrounds = []
        backgroundImageData = [:]
        backgroundSpotlight = nil
        backgroundHasMore = false
        isLoadingMoreBackgrounds = false
        generationItems = []
        generationValues = []
        let revision = connectionRevision
        await perform(ifCurrent: { self.connectionRevision == revision }) {
            let url = try BackendEndpointPolicy.validatedURL(baseURL)
            self.desktopService.detach(client: self.client)
            await self.client.configure(BackendEndpoint(baseURL: url))
            try self.requireCurrentConnection(revision)
            if !password.isEmpty { try await self.client.authenticate(password: password) }
            try self.requireCurrentConnection(revision)
            self.didInitializeGenerationSource = false
            try await self.reload(connectionRevision: revision)
            try self.requireCurrentConnection(revision)
            try await self.refreshFeedback(connectionRevision: revision)
            try self.requireCurrentConnection(revision)
            if remember {
                UserDefaults.standard.set(url.absoluteString, forKey: "apple.serviceURL")
                try SecureCredentialStore.savePassword(password)
            }
        }
        #if os(iOS)
        if connectionRevision == revision {
            feedbackWatchBridge.activate()
            feedbackWatchBridge.refreshProjection()
        }
        #endif
    }

    public func reload(groupID: Int? = nil) async throws {
        try await reload(groupID: groupID, selectionRevision: groupSelectionRevision)
    }

    private func reload(
        groupID: Int? = nil,
        selectionRevision: Int? = nil,
        connectionRevision: UInt64? = nil
    ) async throws {
        let capturedSelectionRevision = selectionRevision ?? groupSelectionRevision
        let requestedGroupID = groupID ?? selectedGroupID
        var payload: [String: JSONValue] = [:]
        if let requestedGroupID { payload["groupId"] = .number(Double(requestedGroupID)) }
        let value = try await client.call(.load_app_data, payload: .object(payload))
        let snapshot = await parsedSnapshot(value)
        if let connectionRevision { try requireCurrentConnection(connectionRevision) }
        if capturedSelectionRevision != groupSelectionRevision { return }
        reloadAssetImages()
        self.snapshot = snapshot
        selectedGroupID = snapshot.activeGroupID
        if !didInitializeGenerationSource {
            applyGenerationSourceScope(snapshot.settings["generationSourceScope"])
            didInitializeGenerationSource = true
        }
        if selectedQuoteGroupID == nil || !snapshot.quoteGroups.contains(where: { $0.id == selectedQuoteGroupID }) {
            selectedQuoteGroupID = snapshot.quoteGroups.first?.id
        }
        serviceDescription = snapshot.statusMessage.isEmpty ? "已连接" : snapshot.statusMessage
        if selectedSection == .quotes { await loadQuotes(reset: true) }
    }

    public func selectGroup(_ id: Int?) async {
        if id == selectedGroupID { return }
        groupSelectionRevision += 1
        let selectionRevision = groupSelectionRevision
        selectedGroupID = id
        invalidateMaterialPage()
        invalidateHistoryPage()
        var preview = snapshot
        preview.activeGroupID = id
        if let id {
            preview.materials = preview.materials.filter { $0.groupID == id }
        } else {
            preview.materials = []
        }
        preview.materialTotal = 0
        preview.materialHasMore = false
        snapshot = preview
        enqueueDefaultGroupPersistence(groupID: id, selectionRevision: selectionRevision)
        do {
            try await reloadSelectedMaterialPage(groupID: id, selectionRevision: selectionRevision)
            guard selectionRevision == groupSelectionRevision else { return }
            errorMessage = ""
        } catch {
            if selectionRevision == groupSelectionRevision { errorMessage = error.localizedDescription }
        }
    }

    private func enqueueDefaultGroupPersistence(groupID: Int?, selectionRevision: Int) {
        // 中文注释：单一写队列串行提交并合并等待项，确保服务端最终落到最后一次选择。
        pendingDefaultGroupPersistence = DefaultGroupPersistenceRequest(
            groupID: groupID,
            selectionRevision: selectionRevision
        )
        guard defaultGroupPersistenceTask == nil else { return }
        defaultGroupPersistenceTask = Task { @MainActor [weak self] in
            await self?.drainDefaultGroupPersistence()
        }
    }

    private func drainDefaultGroupPersistence() async {
        while let request = pendingDefaultGroupPersistence {
            pendingDefaultGroupPersistence = nil
            await persistDefaultGroup(request)
        }
        defaultGroupPersistenceTask = nil
    }

    private func persistDefaultGroup(_ request: DefaultGroupPersistenceRequest) async {
        let defaultGroupID = request.groupID.map { JSONValue.number(Double($0)) } ?? .null
        do {
            _ = try await client.call(.save_app_settings, payload: .object([
                "settings": .object(["defaultGroupId": defaultGroupID]),
                "partial": .bool(true),
                "requestId": .string(UUID().uuidString.lowercased()),
            ]))
            if request.selectionRevision == groupSelectionRevision {
                snapshot.settings["defaultGroupId"] = defaultGroupID
            }
        } catch {
            if request.selectionRevision == groupSelectionRevision, errorMessage.isEmpty {
                errorMessage = error.localizedDescription
            }
        }
    }

    func waitForDefaultGroupPersistence() async {
        while let task = defaultGroupPersistenceTask { await task.value }
    }

    private func reloadSelectedMaterialPage(groupID: Int?, selectionRevision: Int) async throws {
        var payload: [String: JSONValue] = [
            "resources": .array([.string("materials")]),
            "groupId": groupID.map { .number(Double($0)) } ?? .null,
            "includeCatalog": .bool(false),
            "includeMaterialPage": .bool(true),
        ]
        let searchTerm = materialSearch.trimmingCharacters(in: .whitespacesAndNewlines)
        if !searchTerm.isEmpty {
            payload["materialQuery"] = .object(["searchTerm": .string(searchTerm)])
        }
        let value = try await client.call(.load_app_resources, payload: .object(payload))
        guard selectionRevision == groupSelectionRevision else { return }
        let materials = (value.objectValue ?? [:]).object("resources").object("materials")
        guard !materials.isEmpty else {
            try await reload(groupID: groupID, selectionRevision: selectionRevision)
            return
        }
        var next = snapshot
        if materials["categories"] != nil {
            next.categories = materials.array("categories").map(MaterialCategory.init)
        }
        if materials["groups"] != nil {
            next.groups = materials.array("groups").map(MaterialGroup.init)
        }
        next.activeGroupID = materials["activeGroupId"]?.intValue ?? groupID
        next.materials = materials.array("items").map(MaterialItem.init)
        let materialPage = materials.object("materialPage")
        next.materialTotal = materialPage.int("total", default: next.materials.count)
        next.materialHasMore = materialPage.bool("hasMore")
        snapshot = next
        selectedGroupID = next.activeGroupID
    }

    private func reloadGroupResources(groupID: Int?, extraResources: [String] = []) async throws {
        let capturedSelectionRevision = groupSelectionRevision
        var names = ["materials", "history", "settings", "memory"]
        for extra in extraResources where !names.contains(extra) {
            names.append(extra)
        }
        var payload: [String: JSONValue] = [
            "resources": .array(names.map { .string($0) }),
            "groupId": groupID.map { .number(Double($0)) } ?? .null,
        ]
        let searchTerm = materialSearch.trimmingCharacters(in: .whitespacesAndNewlines)
        if !searchTerm.isEmpty {
            payload["materialQuery"] = .object(["searchTerm": .string(searchTerm)])
        }
        let value = try await client.call(.load_app_resources, payload: .object(payload))
        let resources = (value.objectValue ?? [:]).object("resources")
        let materials = resources.object("materials")
        let history = resources.object("history")
        guard !materials.isEmpty, !history.isEmpty else {
            try await reload(groupID: groupID, selectionRevision: capturedSelectionRevision)
            return
        }
        var next = snapshot
        next.categories = materials.array("categories").map(MaterialCategory.init)
        next.groups = materials.array("groups").map(MaterialGroup.init)
        next.activeGroupID = materials["activeGroupId"]?.intValue
        next.materials = materials.array("items").map(MaterialItem.init)
        let materialPage = materials.object("materialPage")
        next.materialTotal = materialPage.int("total", default: next.materials.count)
        next.materialHasMore = materialPage.bool("hasMore")
        next.history = history.array("history").map(GenerationHistory.init)
        let historyPage = history.object("historyPage")
        next.historyTotal = historyPage.int("total", default: next.history.count)
        next.historyHasMore = historyPage.bool("hasMore")
        let settingsResource = resources.object("settings")
        if !settingsResource.isEmpty {
            next.settings = settingsResource.object("settings")
            next.presets = settingsResource.array("presets").map(GenerationPreset.init)
        }
        let memory = resources.object("memory").object("memory")
        if !memory.isEmpty {
            next.dueReviews = memory.array("dueReviews").map(MemoryReview.init)
            next.upcomingReviews = memory.array("upcomingReviews").map(MemoryReview.init)
            next.memoryDueCount = memory.object("summary").int("dueCount", default: next.dueReviews.count)
            next.memoryDayCounts = memory.array("dayCounts").map(MemoryReminderDay.init)
        }
        let quotes = resources.object("quotes")
        if !quotes.isEmpty {
            next.quoteGroups = quotes.array("quoteGroups").map(QuoteGroup.init)
        }
        if capturedSelectionRevision != groupSelectionRevision { return }
        reloadAssetImages()
        snapshot = next
        selectedGroupID = next.activeGroupID
    }

    private func quoteRefreshResources(for command: BackendCommand) -> [String] {
        switch command {
        case .create_quote_group, .delete_quote_group, .rename_quote_group,
             .add_quotes, .delete_quote, .update_quote:
            return ["quotes"]
        default:
            return []
        }
    }

    public func generate() async {
        guard !isBusy else { return }
        // 开始时冻结写入历史所需参数，避免等待期间界面改动污染本次记录。
        let generationSourceKind = self.generationSourceKind
        let selectedGenerationCategoryID = self.selectedGenerationCategoryID
        let selectedMixedGroupIDs = self.selectedMixedGroupIDs
        let selectedGroupID = self.selectedGroupID
        let generationCount = self.generationCount
        let allowRepeat = self.allowRepeat
        let randomSeed = self.randomSeed
        let randomWeightMode = self.randomWeightMode
        let randomTagFilter = self.randomTagFilter
        let randomTypeFilter = self.randomTypeFilter
        let excludePreviousResult = self.excludePreviousResult
        let recentHistoryExcludeCount = self.recentHistoryExcludeCount
        let randomExcludeScope = self.randomExcludeScope
        let randomFairnessMode = self.randomFairnessMode
        let randomCooldownRounds = self.randomCooldownRounds
        let randomRecentPenalty = self.randomRecentPenalty
        let randomPityAfterMisses = self.randomPityAfterMisses
        let randomLongMissedBoost = self.randomLongMissedBoost
        let randomMaxBoost = self.randomMaxBoost
        let randomGroupRatios = self.randomGroupRatios
        let lastGenerationItemIDs = self.lastGenerationItemIDs
        let lastGenerationUniqueKeys = self.lastGenerationUniqueKeys
        let generationOutputFormat = self.generationOutputFormat
        let generationIncludeIndex = self.generationIncludeIndex
        let generationOutputTemplate = self.generationOutputTemplate
        let frozenCategoryPath = categoryPath(selectedGenerationCategoryID)
        let frozenGroupName = snapshot.groups.first(where: { $0.id == selectedGroupID })?.name ?? "全部素材库"
        await perform {
            let activeGroupIDs: [Int]
            switch generationSourceKind {
            case "category": activeGroupIDs = self.groupIDs(in: selectedGenerationCategoryID).sorted()
            case "custom": activeGroupIDs = selectedMixedGroupIDs.sorted()
            default: activeGroupIDs = selectedGroupID.map { [$0] } ?? []
            }
            self.useMixedGroups = generationSourceKind == "custom"
            let tags = randomTagFilter.components(separatedBy: CharacterSet(charactersIn: ",，;； \n\t"))
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "#", with: "") }
                .filter { !$0.isEmpty }
            var rule: [String: JSONValue] = [
                    "count": .number(Double(generationCount)),
                    "allowRepeat": .bool(allowRepeat),
                    "seed": .string(randomSeed),
                    "weightMode": .string(randomWeightMode),
                    "filters": .object([
                        "tags": .array(tags.map { .string($0) }),
                        "itemTypes": randomTypeFilter.isEmpty ? .array([]) : .array([.string(randomTypeFilter)]),
                        "groupIds": .array(activeGroupIDs.map { .number(Double($0)) }),
                        "tagMatch": .string("all"),
                    ]),
                    // 服务端会把最近历史并入 previous；启用近期排除时必须同时开启排除开关。
                    "excludePrevious": .bool(excludePreviousResult || recentHistoryExcludeCount > 0),
                    "excludeScope": .string(randomExcludeScope),
                    "fairness": .object([
                        "enabled": .bool(randomFairnessMode != "off"),
                        "mode": .string(randomFairnessMode),
                        "cooldownRounds": .number(Double(randomCooldownRounds)),
                        "recentPenalty": .number(randomRecentPenalty),
                        "pityAfterMisses": .number(Double(randomPityAfterMisses)),
                        "longMissedBoost": .number(randomLongMissedBoost),
                        "maxBoost": .number(randomMaxBoost),
                    ]),
            ]
            if randomWeightMode == "groupRatio" {
                rule["groupRatios"] = .object(Dictionary(uniqueKeysWithValues: activeGroupIDs.map {
                    (String($0), .number(randomGroupRatios[$0] ?? 1))
                }))
            }
            var payload: [String: JSONValue] = [
                "rule": .object(rule),
                "previous": .object([
                    "selectedItemIds": excludePreviousResult ? .array(lastGenerationItemIDs.map { .number(Double($0)) }) : .array([]),
                    "selectedUniqueKeys": excludePreviousResult ? .array(lastGenerationUniqueKeys.map { .string($0) }) : .array([]),
                ]),
                "recentHistoryLimit": .number(Double(recentHistoryExcludeCount)),
            ]
            if generationSourceKind == "custom" {
                payload["source"] = .object([
                    "kind": .string("custom"), "groupIds": .array(activeGroupIDs.map { .number(Double($0)) }),
                ])
            } else if generationSourceKind == "category" {
                payload["source"] = .object([
                    "kind": .string("category"),
                    "categoryId": selectedGenerationCategoryID.map { .number(Double($0)) } ?? .null,
                ])
            } else if let groupID = selectedGroupID {
                payload["source"] = .object(["kind": .string("group"), "groupId": .number(Double(groupID))])
            }
            let result = try await self.client.call(.generate_random_selection, payload: .object(payload))
            self.generationValues = result["values"]?.arrayValue?.compactMap(\.stringValue) ?? []
            self.generationItems = (result["selections"]?.arrayValue ?? []).map { selection in
                MaterialItem(selection["item"] ?? .object([
                    "id": selection["id"] ?? .number(0),
                    "groupId": selection["groupId"] ?? .number(0),
                    "value": selection["value"] ?? .string(""),
                    "itemType": .string("text"),
                ]))
            }
            self.lastGenerationItemIDs = result["itemIds"]?.arrayValue?.compactMap(\.intValue) ?? []
            self.lastGenerationUniqueKeys = result["selections"]?.arrayValue?.compactMap { $0["uniqueKey"]?.stringValue } ?? []
            guard !self.generationValues.isEmpty else { return }
            let groupName: String
            switch generationSourceKind {
            case "category": groupName = "\(frozenCategoryPath) · 整个分类"
            case "custom": groupName = "自定义组合 · \(activeGroupIDs.count) 个素材库"
            default: groupName = frozenGroupName
            }
            let formattedResult = Self.formattedGenerationResult(
                values: self.generationValues,
                outputFormat: generationOutputFormat,
                includeIndex: generationIncludeIndex,
                outputTemplate: generationOutputTemplate
            )
            var historyPayload: [String: JSONValue] = [
                "sourceLabel": .string(groupName),
                "countRequested": .number(Double(generationCount)),
                "allowRepeat": .bool(allowRepeat),
                "outputFormat": .string(generationOutputFormat),
                "includeIndex": .bool(generationIncludeIndex),
                "result": .string(formattedResult),
                "resultItemIds": .array(result["itemIds"]?.arrayValue ?? []),
                "favorite": .bool(false),
                "resultMeta": result["meta"] ?? .object([:]),
                "ruleSnapshot": .object([
                    "countRequested": .number(Double(generationCount)),
                    "allowRepeat": .bool(allowRepeat),
                    "includeIndex": .bool(generationIncludeIndex),
                    "outputFormat": .string(generationOutputFormat),
                    "outputTemplate": .string(generationOutputTemplate),
                    "useMixedGroups": .bool(generationSourceKind == "custom"),
                    "activeMixedGroupIds": .array(activeGroupIDs.map { .number(Double($0)) }),
                    "groupRatios": rule["groupRatios"] ?? .object([:]),
                    "randomSeed": .string(randomSeed),
                    "randomWeightMode": .string(randomWeightMode),
                    "randomFairnessMode": .string(randomFairnessMode),
                    "randomFairnessConfig": rule["fairness"] ?? .object([:]),
                    "randomTagFilter": .string(randomTagFilter),
                    "randomTypeFilter": .string(randomTypeFilter),
                    "recentHistoryExcludeCount": .number(Double(recentHistoryExcludeCount)),
                    "excludePreviousResult": .bool(excludePreviousResult),
                    "randomExcludeScope": .string(randomExcludeScope),
                    "label": .string("Apple 原生生成"),
                    "summary": .string("\(generationCount) 项"),
                ]),
            ]
            if generationSourceKind == "group", let groupID = selectedGroupID { historyPayload["groupId"] = .number(Double(groupID)) }
            let saved = try await self.client.call(.save_generation_history, payload: .object(historyPayload))
            if let data = saved["data"] {
                self.reloadAssetImages()
                self.snapshot = await self.parsedSnapshot(data)
                self.selectedGroupID = self.snapshot.activeGroupID
            }
        }
    }

    public func applyPreset(_ preset: GenerationPreset) {
        generationCount = preset.countRequested
        allowRepeat = preset.allowRepeat
        generationOutputFormat = preset.outputFormat
        generationOutputTemplate = preset.outputTemplate
        generationIncludeIndex = preset.includeIndex
        applyGenerationSourceScope(preset.sourceScope)
    }

    public func savePreset(name: String) async {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        var payload: [String: JSONValue] = [
            "name": .string(trimmed),
            "countRequested": .number(Double(generationCount)),
            "allowRepeat": .bool(allowRepeat),
            "outputFormat": .string(generationOutputFormat),
            "outputTemplate": .string(generationOutputTemplate),
            "includeIndex": .bool(generationIncludeIndex),
            "sourceScope": generationSourceScopePayload(),
        ]
        if let groupID = selectedGroupID { payload["groupId"] = .number(Double(groupID)) }
        await mutate(.save_preset, payload: .object(payload))
    }

    public func deletePreset(_ preset: GenerationPreset) async {
        var payload: [String: JSONValue] = ["id": .number(Double(preset.id))]
        if let groupID = selectedGroupID { payload["groupId"] = .number(Double(groupID)) }
        await mutate(.delete_preset, payload: .object(payload))
    }

    public func createGroup(name: String, categoryID: Int? = nil) async {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        await mutate(.create_group, payload: .object([
            "name": .string(trimmed),
            "categoryId": categoryID.map { .number(Double($0)) } ?? .null,
        ]))
    }

    private func generationSourceScopePayload() -> JSONValue {
        switch generationSourceKind {
        case "category": return .object([
            "kind": .string("category"),
            "categoryId": selectedGenerationCategoryID.map { .number(Double($0)) } ?? .null,
        ])
        case "custom": return .object([
            "kind": .string("custom"),
            "groupIds": .array(selectedMixedGroupIDs.sorted().map { .number(Double($0)) }),
        ])
        default:
            guard let selectedGroupID else { return .null }
            let categoryID = snapshot.groups.first(where: { $0.id == selectedGroupID })?.categoryID
            return .object([
                "kind": .string("group"),
                "categoryId": categoryID.map { .number(Double($0)) } ?? .null,
                "groupId": .number(Double(selectedGroupID)),
            ])
        }
    }

    private func applyGenerationSourceScope(_ value: JSONValue?) {
        guard let source = value?.objectValue, let kind = source["kind"]?.stringValue else { return }
        switch kind {
        case "category":
            let categoryID = source["categoryId"]?.intValue
            guard categoryID == nil || snapshot.categories.contains(where: { $0.id == categoryID }) else { return }
            selectedGenerationCategoryID = categoryID
            generationSourceKind = "category"
        case "custom":
            let knownGroupIDs = Set(snapshot.groups.map(\.id))
            selectedMixedGroupIDs = Set(source["groupIds"]?.arrayValue?.compactMap(\.intValue).filter(knownGroupIDs.contains) ?? [])
            generationSourceKind = "custom"
        case "group":
            guard let groupID = source["groupId"]?.intValue,
                  snapshot.groups.contains(where: { $0.id == groupID }) else { return }
            selectedGroupID = groupID
            generationSourceKind = "group"
        default: return
        }
    }

    @discardableResult
    public func createMaterialCategory(name: String, parentID: Int? = nil) async -> Bool {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return false }
        await mutatePreservingSelectedGroup(.create_material_category, payload: .object([
            "name": .string(trimmed),
            "parentId": parentID.map { .number(Double($0)) } ?? .null,
        ]))
        return errorMessage.isEmpty
    }

    public func renameMaterialCategory(_ category: MaterialCategory, name: String) async {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        await mutatePreservingSelectedGroup(.rename_material_category, payload: .object([
            "id": .number(Double(category.id)), "name": .string(trimmed),
        ]))
    }

    public func deleteMaterialCategory(_ category: MaterialCategory) async {
        await mutatePreservingSelectedGroup(.delete_material_category, payload: .object([
            "id": .number(Double(category.id)), "strategy": .string("promote"),
        ]))
    }

    public func moveMaterialCategory(_ category: MaterialCategory, parentID: Int?, beforeCategoryID: Int? = nil) async {
        await mutatePreservingSelectedGroup(.move_material_category, payload: .object([
            "id": .number(Double(category.id)),
            "parentId": parentID.map { .number(Double($0)) } ?? .null,
            "beforeCategoryId": beforeCategoryID.map { .number(Double($0)) } ?? .null,
        ]))
    }

    public func moveMaterialCategory(_ category: MaterialCategory, direction: Int) async {
        let siblings = snapshot.categories
            .filter { $0.parentID == category.parentID }
            .sorted { ($0.sortOrder, $0.id) < ($1.sortOrder, $1.id) }
        guard let index = siblings.firstIndex(of: category) else { return }
        let target = index + direction
        guard siblings.indices.contains(target) else { return }
        let beforeID = direction < 0 ? siblings[target].id : (siblings.indices.contains(index + 2) ? siblings[index + 2].id : nil)
        await moveMaterialCategory(category, parentID: category.parentID, beforeCategoryID: beforeID)
    }

    public func assignGroup(_ group: MaterialGroup, to categoryID: Int?) async {
        await mutatePreservingSelectedGroup(.assign_groups_to_category, payload: .object([
            "groupIds": .array([.number(Double(group.id))]),
            "categoryId": categoryID.map { .number(Double($0)) } ?? .null,
        ]))
    }

    public func renameGroup(_ group: MaterialGroup, name: String) async {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        await mutate(.rename_group, payload: .object([
            "id": .number(Double(group.id)),
            "name": .string(trimmed),
        ]))
    }

    public func copyGroup(_ group: MaterialGroup) async {
        await mutate(.copy_group, payload: .object(["id": .number(Double(group.id))]))
    }

    public func archiveGroup(_ group: MaterialGroup) async {
        await mutate(.archive_group, payload: .object([
            "id": .number(Double(group.id)),
            "archived": .bool(true),
        ]))
    }

    public func deleteGroup(_ group: MaterialGroup) async {
        await mutate(.delete_group, payload: .object(["id": .number(Double(group.id))]))
    }

    public func clearGroupItems(_ group: MaterialGroup) async {
        await mutate(.clear_group_items, payload: .object(["groupId": .number(Double(group.id))]))
    }

    public func mergeGroups(into target: MaterialGroup, sourceIDs: Set<Int>, archiveSources: Bool) async {
        let ids = sourceIDs.filter { $0 != target.id }
        guard !ids.isEmpty else { return }
        await mutate(.merge_groups, payload: .object([
            "sourceGroupIds": .array(ids.sorted().map { .number(Double($0)) }),
            "targetGroupId": .number(Double(target.id)),
            "archiveSources": .bool(archiveSources),
        ]))
    }

    public func saveGroupDisplayConfig(_ group: MaterialGroup, config: [String: JSONValue]) async {
        await mutate(.save_group_display_config, payload: .object([
            "id": .number(Double(group.id)), "displayConfig": .object(config),
        ]))
    }

    public func addMaterials(_ text: String) async {
        guard let groupID = selectedGroupID else { return }
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        await mutate(.add_items, payload: .object([
            "groupId": .number(Double(groupID)),
            "rawText": .string(trimmed),
            "autoDeduplicate": .bool(true),
            "requestId": .string(UUID().uuidString.lowercased()),
        ]))
    }

    public func addComplexMaterial(
        title: String,
        text: String,
        tags: [String],
        images: [MaterialImageUpload],
        autoDeduplicate: Bool
    ) async {
        guard let groupID = selectedGroupID else { return }
        let trimmedText = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedText.isEmpty || !images.isEmpty else { return }
        await mutate(.add_complex_items, payload: .object([
            "groupId": .number(Double(groupID)),
            "entries": .array([.object([
                "title": .string(title.trimmingCharacters(in: .whitespacesAndNewlines)),
                "text": .string(trimmedText),
                "tags": .array(tags.map { .string($0) }),
                "images": .array(images.map(imageUploadPayload)),
                "sourceMeta": .object(["source": .string("apple-native")]),
            ])]),
            "autoDeduplicate": .bool(autoDeduplicate),
            "requestId": .string(UUID().uuidString.lowercased()),
        ]))
    }

    public func loadMaterialDetail(_ item: MaterialItem) async {
        reloadAssetImages()
        materialDetail = nil
        materialAssetData = [:]
        materialAssetOriginalData = [:]
        await perform {
            let result = try await self.client.call(.get_material_detail, payload: .object([
                "id": .number(Double(item.id)),
            ]))
            self.materialDetail = MaterialDetail(result)
        }
    }

    public func reloadAssetImages() {
        assetMedia.invalidate()
        assetMediaRevision &+= 1
    }

    public func loadMaterialAsset(_ asset: MaterialAsset, original: Bool = false) async {
        if original, materialAssetOriginalData[asset.id] != nil { return }
        if !original, materialAssetData[asset.id] != nil { return }
        let path = original || asset.thumbnailPath.isEmpty ? asset.imagePath : asset.thumbnailPath
        guard !path.isEmpty, let data = try? await client.resourceData(path: path) else { return }
        if original { materialAssetOriginalData[asset.id] = data }
        else { materialAssetData[asset.id] = data }
    }

    public func updateComplexMaterial(
        _ item: MaterialItem,
        title: String,
        text: String,
        enabled: Bool,
        weight: Double,
        keepAssetIDs: [Int],
        newImages: [MaterialImageUpload],
        autoDeduplicate: Bool,
        note: String,
        favorite: Bool,
        pinned: Bool
    ) async {
        let trimmedText = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedText.isEmpty || !keepAssetIDs.isEmpty || !newImages.isEmpty else { return }
        await perform {
            _ = try await self.client.call(.update_complex_item, payload: .object([
                "id": .number(Double(item.id)),
                "title": .string(title.trimmingCharacters(in: .whitespacesAndNewlines)),
                "text": .string(trimmedText), "enabled": .bool(enabled), "weight": .number(weight),
                "keepAssetIds": .array(keepAssetIDs.map { .number(Double($0)) }),
                "newImages": .array(newImages.map(self.imageUploadPayload)),
                "autoDeduplicate": .bool(autoDeduplicate),
            ]))
            let result = try await self.client.call(.update_item_meta, payload: .object([
                "id": .number(Double(item.id)), "note": .string(note),
                "favorite": .bool(favorite), "pinned": .bool(pinned),
            ]))
            if let data = result["data"] {
                self.reloadAssetImages()
                self.snapshot = await self.parsedSnapshot(data)
                self.selectedGroupID = self.snapshot.activeGroupID
            } else {
                try await self.reload(groupID: item.groupID)
            }
            self.materialDetail = nil
            self.materialAssetData = [:]
            self.materialAssetOriginalData = [:]
        }
    }

    public func updateMaterial(_ item: MaterialItem, value: String, enabled: Bool, weight: Double, note: String, favorite: Bool, pinned: Bool) async {
        await mutate(.update_item, payload: .object([
            "id": .number(Double(item.id)),
            "value": .string(value),
            "enabled": .bool(enabled),
            "weight": .number(weight),
        ]))
        await mutate(.update_item_meta, payload: .object([
            "id": .number(Double(item.id)),
            "note": .string(note),
            "favorite": .bool(favorite),
            "pinned": .bool(pinned),
        ]))
    }

    public func deleteMaterial(_ item: MaterialItem) async {
        var payload: [String: JSONValue] = ["id": .number(Double(item.id))]
        if let groupID = selectedGroupID { payload["groupId"] = .number(Double(groupID)) }
        await mutate(.delete_item, payload: .object(payload))
    }

    public func batchSetMaterials(_ ids: Set<Int>, enabled: Bool) async {
        await batchMutation(.batch_update_items, ids: ids, extra: ["enabled": .bool(enabled)])
    }

    public func batchReplaceMaterials(_ ids: Set<Int>, find: String, replacement: String) async {
        let trimmed = find.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        await batchMutation(.batch_replace_items, ids: ids, extra: [
            "findText": .string(trimmed),
            "replaceText": .string(replacement),
        ])
    }

    public func batchSetMaterialWeight(_ ids: Set<Int>, weight: Double) async {
        await batchMutation(.batch_update_item_weights, ids: ids, extra: ["weight": .number(weight)])
    }

    public func batchDeleteMaterials(_ ids: Set<Int>) async {
        await batchMutation(.batch_delete_items, ids: ids)
    }

    public func moveMaterials(_ ids: Set<Int>, to groupID: Int) async {
        await batchMutation(.move_items, ids: ids, extra: ["targetGroupId": .number(Double(groupID))])
    }

    public func moveMaterialsToNewGroup(_ ids: Set<Int>, name: String) async {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        await batchMutation(.move_items_to_new_group, ids: ids, extra: ["name": .string(trimmed)])
    }

    public func loadMaterialVersions(_ item: MaterialItem) async {
        materialVersions = []
        await perform {
            let result = try await self.client.call(.load_material_versions, payload: .object([
                "targetType": .string("material_item"),
                "targetId": .number(Double(item.id)),
                "limit": .number(30),
            ]))
            self.materialVersions = (result.arrayValue ?? []).map(MaterialVersion.init)
        }
    }

    public func restoreMaterialVersion(_ version: MaterialVersion, item: MaterialItem) async {
        var payload: [String: JSONValue] = [
            "versionId": .number(Double(version.id)),
            "targetId": .number(Double(item.id)),
        ]
        if let selectedGroupID { payload["groupId"] = .number(Double(selectedGroupID)) }
        await mutate(.restore_material_version, payload: .object(payload))
        await loadMaterialVersions(item)
    }

    public func reloadMaterialsForCurrentSearch() async {
        let context = currentMaterialPageContext
        materialPageGeneration += 1
        let generation = materialPageGeneration
        materialPageContext = context
        loadingMoreMaterials = false
        await perform(ifCurrent: {
            self.materialPageGeneration == generation && self.materialPageContext == context
        }) {
            try await self.reloadMaterialPage(reset: true, generation: generation, context: context)
        }
    }

    public func loadMoreMaterialsIfNeeded(after item: MaterialItem) async {
        guard snapshot.materialHasMore, snapshot.materials.last?.id == item.id, !loadingMoreMaterials else { return }
        let context = currentMaterialPageContext
        if materialPageContext == nil {
            materialPageGeneration += 1
            materialPageContext = context
        }
        guard materialPageContext == context else { return }
        let generation = materialPageGeneration
        loadingMoreMaterials = true
        defer { loadingMoreMaterials = false }
        await perform(ifCurrent: {
            self.materialPageGeneration == generation && self.materialPageContext == context
        }) {
            try await self.reloadMaterialPage(reset: false, generation: generation, context: context)
        }
    }

    private var currentMaterialPageContext: MaterialPageContext {
        MaterialPageContext(
            groupID: selectedGroupID,
            searchTerm: materialSearch.trimmingCharacters(in: .whitespacesAndNewlines)
        )
    }

    private func materialPagePayload(context: MaterialPageContext, offset: Int) -> [String: JSONValue] {
        var payload: [String: JSONValue] = [
            "searchTerm": .string(context.searchTerm),
            "statusFilter": .string("all"),
            "typeFilter": .string("all"),
            "weightFilter": .string("all"),
            "tagFilter": .string(""),
            "sourceFilter": .string(""),
            "sortMode": .string("updated_desc"),
            "limit": .number(200),
            "offset": .number(Double(offset)),
        ]
        if let groupID = context.groupID { payload["groupId"] = .number(Double(groupID)) }
        return payload
    }

    private func reloadMaterialPage(
        reset: Bool,
        generation: Int,
        context: MaterialPageContext
    ) async throws {
        let offset = reset ? 0 : snapshot.materials.count
        let page = try await client.call(.load_material_page, payload: .object(
            materialPagePayload(context: context, offset: offset)
        ))
        guard materialPageGeneration == generation, materialPageContext == context,
              currentMaterialPageContext == context, !Task.isCancelled else { return }
        let items = await mappedValues(page["items"], { MaterialItem($0) })
        guard materialPageGeneration == generation, materialPageContext == context,
              currentMaterialPageContext == context, !Task.isCancelled else { return }
        if reset {
            snapshot.materials = items
        } else {
            let known = Set(snapshot.materials.map(\.id))
            snapshot.materials.append(contentsOf: items.filter { !known.contains($0.id) })
        }
        snapshot.materialTotal = page["total"]?.intValue ?? snapshot.materialTotal
        snapshot.materialHasMore = page["hasMore"]?.boolValue ?? false
    }

    public func toggleFavorite(_ history: GenerationHistory) async {
        var payload: [String: JSONValue] = [
            "id": .number(Double(history.id)),
            "favorite": .bool(!history.favorite),
        ]
        if let groupID = selectedGroupID { payload["groupId"] = .number(Double(groupID)) }
        await mutate(.toggle_history_favorite, payload: .object(payload))
        await loadHistory()
    }

    public func deleteHistory(_ history: GenerationHistory) async {
        var payload: [String: JSONValue] = ["id": .number(Double(history.id))]
        if let groupID = selectedGroupID { payload["groupId"] = .number(Double(groupID)) }
        await mutate(.delete_history, payload: .object(payload))
        await loadHistory()
    }

    public func loadHistory(reset: Bool = true) async {
        let context = currentHistoryPageContext
        let generation: Int
        if reset {
            historyPageGeneration += 1
            generation = historyPageGeneration
            historyPageContext = context
            loadingMoreHistory = false
        } else {
            if historyPageContext == nil {
                historyPageGeneration += 1
                historyPageContext = context
            }
            guard historyPageContext == context else { return }
            generation = historyPageGeneration
        }
        await perform(ifCurrent: {
            self.historyPageGeneration == generation && self.historyPageContext == context
        }) {
            let offset = reset ? 0 : self.snapshot.history.count
            let page = try await self.client.call(
                .load_history_page,
                payload: self.historyQuery(context: context, offset: offset)
            )
            guard self.historyPageGeneration == generation, self.historyPageContext == context,
                  self.currentHistoryPageContext == context, !Task.isCancelled else { return }
            let items = await self.mappedValues(page["items"], { GenerationHistory($0) })
            guard self.historyPageGeneration == generation, self.historyPageContext == context,
                  self.currentHistoryPageContext == context, !Task.isCancelled else { return }
            if reset {
                self.snapshot.history = items
            } else {
                let known = Set(self.snapshot.history.map(\.id))
                self.snapshot.history.append(contentsOf: items.filter { !known.contains($0.id) })
            }
            self.snapshot.historyTotal = page["total"]?.intValue ?? items.count
            self.snapshot.historyHasMore = page["hasMore"]?.boolValue ?? false
        }
    }

    public func clearHistory() async {
        await perform {
            var payload = self.historyQuery(offset: 0).objectValue ?? [:]
            payload.removeValue(forKey: "limit")
            payload.removeValue(forKey: "offset")
            let result = try await self.client.call(.clear_history, payload: .object(payload))
            if let data = result["data"], data["settings"] != nil || data["groups"] != nil {
                self.reloadAssetImages()
                self.snapshot = await self.parsedSnapshot(data)
                self.selectedGroupID = self.snapshot.activeGroupID
            } else {
                try await self.reloadGroupResources(groupID: self.selectedGroupID)
            }
            let page = try await self.client.call(.load_history_page, payload: self.historyQuery(offset: 0))
            self.snapshot.history = await self.mappedValues(page["items"], { GenerationHistory($0) })
            self.snapshot.historyTotal = page["total"]?.intValue ?? self.snapshot.history.count
            self.snapshot.historyHasMore = page["hasMore"]?.boolValue ?? false
        }
    }

    public func loadHistoryDetail(_ history: GenerationHistory) async {
        historyDetailRevision &+= 1
        let revision = historyDetailRevision
        let connection = connectionRevision
        historyDetail = nil
        historyAssetData = [:]
        reloadAssetImages()
        await perform(ifCurrent: { self.historyDetailRevision == revision && self.connectionRevision == connection }) {
            let result = try await self.client.call(.load_history_detail, payload: .object([
                "id": .number(Double(history.id)),
            ]))
            try self.requireCurrentConnection(connection)
            guard self.historyDetailRevision == revision else { throw CancellationError() }
            // 中文注释：附件缩略图由 Lazy 卡片按需取图，不将整份历史图片驻留 Store。
            self.historyDetail = HistoryDetail(result)
        }
    }

    public func loadMoreHistoryIfNeeded(after history: GenerationHistory) async {
        guard snapshot.historyHasMore, snapshot.history.last?.id == history.id, !loadingMoreHistory else { return }
        loadingMoreHistory = true
        defer { loadingMoreHistory = false }
        await loadHistory(reset: false)
    }

    public func historyResult(_ history: GenerationHistory) async throws -> String {
        let result = try await client.call(.load_history_result, payload: .object(["id": .number(Double(history.id))]))
        return result["text"]?.stringValue ?? result.stringValue ?? history.preview
    }

    public var filteredQuotes: [QuoteItem] {
        // 搜索由服务端覆盖完整语录库；此处只做组隔离，不能再用本地页二次过滤。
        snapshot.quoteItems.filter { selectedQuoteGroupID == nil || $0.groupID == selectedQuoteGroupID }
    }

    @discardableResult
    public func createQuoteGroup(name: String) async -> Bool {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return false }
        let previousIDs = Set(snapshot.quoteGroups.map(\.id))
        var payload: [String: JSONValue] = ["name": .string(trimmed)]
        if let groupID = selectedGroupID { payload["materialGroupId"] = .number(Double(groupID)) }
        let succeeded = await mutate(.create_quote_group, payload: .object(payload))
        guard succeeded else { return false }
        let createdGroupID = snapshot.quoteGroups.first { !previousIDs.contains($0.id) }?.id
        await refreshQuotePageAfterMutation(preferredGroupID: createdGroupID)
        return true
    }

    public func selectQuoteGroup(_ id: Int?) {
        guard selectedQuoteGroupID != id else { return }
        selectedQuoteGroupID = id
        invalidateQuotePage()
    }

    public func loadQuoteSpotlight() async {
        quoteSpotlightGeneration += 1
        let generation = quoteSpotlightGeneration
        guard snapshot.settings.string("quoteSpotlightVisibility", default: "auto") != "hidden" else {
            quoteSpotlight = nil
            return
        }
        let configuredGroupID = snapshot.settings["quoteSpotlightGroupId"]?.intValue
        let groupID = [configuredGroupID, selectedQuoteGroupID, snapshot.quoteGroups.first?.id]
            .compactMap { $0 }
            .first { id in snapshot.quoteGroups.contains(where: { $0.id == id }) }
        guard let groupID else {
            quoteSpotlight = nil
            return
        }
        let mode = snapshot.settings.string("quoteSpotlightMode", default: "daily")
        let recentIDs = recentQuoteSpotlightIDs
        let fixedQuoteID = snapshot.settings["quoteSpotlightFixedQuoteId"] ?? .null
        await perform(ifCurrent: { self.quoteSpotlightGeneration == generation }) {
            let result = try await self.client.call(.pick_quote_spotlight, payload: .object([
                "groupId": .number(Double(groupID)), "mode": .string(mode),
                "dayKey": .string(Self.currentDayKey),
                "recentIds": .array(recentIDs.map { .number(Double($0)) }),
                "fixedQuoteId": fixedQuoteID,
            ]))
            guard self.quoteSpotlightGeneration == generation, !Task.isCancelled else { return }
            guard result.objectValue != nil, result["id"]?.intValue != nil else {
                self.quoteSpotlight = nil
                return
            }
            let quote = QuoteItem(result)
            self.quoteSpotlight = quote
            if mode == "random" {
                self.recentQuoteSpotlightIDs.removeAll { $0 == quote.id }
                self.recentQuoteSpotlightIDs.append(quote.id)
                self.recentQuoteSpotlightIDs = Array(self.recentQuoteSpotlightIDs.suffix(20))
            }
        }
    }

    public func loadQuoteSpotlightCandidates(groupID: Int?, searchTerm: String = "") async {
        await loadQuoteSpotlightCandidatePage(groupID: groupID, searchTerm: searchTerm, reset: true)
    }

    public func loadMoreQuoteSpotlightCandidates() async {
        guard quoteSpotlightCandidateHasMore else { return }
        await loadQuoteSpotlightCandidatePage(groupID: quoteCandidateGroupID, searchTerm: quoteCandidateSearch, reset: false)
    }

    public func loadMoreQuoteSpotlightCandidatesIfNeeded(after quote: QuoteItem) async {
        guard quoteSpotlightCandidates.last?.id == quote.id else { return }
        await loadMoreQuoteSpotlightCandidates()
    }

    private func loadQuoteSpotlightCandidatePage(groupID: Int?, searchTerm: String, reset: Bool) async {
        let trimmedSearch = searchTerm.trimmingCharacters(in: .whitespacesAndNewlines)
        if reset {
            quoteCandidateGeneration += 1
            quoteSpotlightCandidates = []
            quoteSpotlightCandidateHasMore = false
            quoteCandidateCursor = nil
            quoteCandidateOffset = 0
            quoteCandidateSeenCursors = []
            quoteCandidateGroupID = groupID
            quoteCandidateSearch = trimmedSearch
        }
        let generation = quoteCandidateGeneration
        guard let groupID else {
            isLoadingQuoteCandidates = false
            isLoadingMoreQuoteCandidates = false
            return
        }
        if reset { isLoadingQuoteCandidates = true } else { isLoadingMoreQuoteCandidates = true }
        defer {
            if quoteCandidateGeneration == generation {
                if reset { isLoadingQuoteCandidates = false } else { isLoadingMoreQuoteCandidates = false }
            }
        }
        let offset = quoteCandidateOffset
        let cursor = quoteCandidateCursor
        await perform(ifCurrent: { self.quoteCandidateGeneration == generation }) {
            var payload: [String: JSONValue] = [
                "groupId": .number(Double(groupID)),
                "searchTerm": .string(trimmedSearch),
                "statusFilter": .string("enabled"),
                "tagFilter": .string(""),
                "sortMode": .string("pinned_first"),
                "limit": .number(40),
                "offset": .number(Double(offset)),
            ]
            if let cursor { payload["cursor"] = .string(cursor) }
            let page = try await self.client.call(.load_quote_page, payload: .object(payload))
            guard self.quoteCandidateGeneration == generation, !Task.isCancelled else { return }
            let pageValues = page["items"]?.arrayValue ?? []
            var pageIDs: Set<Int> = []
            for value in pageValues {
                guard let id = value["id"]?.intValue, id > 0 else {
                    throw WorkspaceOperationError("语录分页响应缺少有效 ID")
                }
                guard value["groupId"]?.intValue == groupID else {
                    throw WorkspaceOperationError("语录分页响应包含其他语录库的数据")
                }
                guard pageIDs.insert(id).inserted else {
                    throw WorkspaceOperationError("语录分页响应包含重复记录，已停止加载")
                }
            }
            let hasMore = page["hasMore"]?.boolValue ?? false
            let nextCursor = page["nextCursor"]?.stringValue
            let responseOffset = page["offset"]?.intValue ?? offset
            let nextOffset = responseOffset + pageValues.count
            if hasMore {
                guard !pageValues.isEmpty else {
                    throw WorkspaceOperationError("语录分页没有返回下一页数据，已停止加载")
                }
                if let nextCursor, !nextCursor.isEmpty {
                    guard nextCursor != cursor, self.quoteCandidateSeenCursors.insert(nextCursor).inserted else {
                        self.quoteSpotlightCandidateHasMore = false
                        throw WorkspaceOperationError("语录分页游标重复，已停止加载")
                    }
                } else if nextOffset <= offset {
                    throw WorkspaceOperationError("语录分页没有继续前进，已停止加载")
                }
            }
            let candidates = await self.mappedValues(.array(pageValues), { QuoteItem($0) })
            guard self.quoteCandidateGeneration == generation, !Task.isCancelled else { return }
            if reset {
                self.quoteSpotlightCandidates = candidates
            } else {
                let known = Set(self.quoteSpotlightCandidates.map(\.id))
                self.quoteSpotlightCandidates.append(contentsOf: candidates.filter { !known.contains($0.id) })
            }
            self.quoteSpotlightCandidateHasMore = hasMore
            self.quoteCandidateCursor = nextCursor
            self.quoteCandidateOffset = nextOffset
        }
    }

    @discardableResult
    public func saveQuoteSpotlightPreference(
        mode: String,
        visibility: String,
        groupID: Int?,
        fixedQuoteID: Int?
    ) async -> Bool {
        let succeeded = await perform {
            let result = try await self.client.call(.save_quote_spotlight_preference, payload: .object([
                "preference": .object([
                    "mode": .string(mode), "visibility": .string(visibility),
                    "selectedGroupId": groupID.map { .number(Double($0)) } ?? .null,
                    "fixedQuoteId": fixedQuoteID.map { .number(Double($0)) } ?? .null,
                    "updatedAt": .string(ISO8601DateFormatter().string(from: Date())),
                ]),
            ]))
            let preference = result["preference"] ?? result
            self.snapshot.settings["quoteSpotlightMode"] = preference["mode"] ?? .string(mode)
            self.snapshot.settings["quoteSpotlightVisibility"] = preference["visibility"] ?? .string(visibility)
            self.snapshot.settings["quoteSpotlightGroupId"] = preference["selectedGroupId"] ?? .null
            self.snapshot.settings["quoteSpotlightFixedQuoteId"] = preference["fixedQuoteId"] ?? .null
            self.snapshot.settings["quoteSpotlightUpdatedAt"] = preference["updatedAt"] ?? .null
        }
        guard succeeded else { return false }
        recentQuoteSpotlightIDs = []
        await loadQuoteSpotlight()
        return true
    }

    public func recordQuoteClick(_ quote: QuoteItem) async {
        await perform {
            let result = try await self.client.call(.record_quote_click, payload: .object([
                "id": .number(Double(quote.id)),
            ]))
            let count = result["clickCount"]?.intValue ?? quote.clickCount + 1
            let timestamp = result["lastClickedAt"]?.stringValue ?? quote.lastClickedAt
            self.snapshot.quoteItems = self.snapshot.quoteItems.map {
                $0.id == quote.id ? $0.recordingClick(count: count, at: timestamp) : $0
            }
            if self.quoteSpotlight?.id == quote.id {
                self.quoteSpotlight = self.quoteSpotlight?.recordingClick(count: count, at: timestamp)
            }
        }
    }

    @discardableResult
    public func renameQuoteGroup(_ group: QuoteGroup, name: String) async -> Bool {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return false }
        var payload: [String: JSONValue] = [
            "id": .number(Double(group.id)),
            "name": .string(trimmed),
        ]
        if let selectedGroupID { payload["materialGroupId"] = .number(Double(selectedGroupID)) }
        let succeeded = await mutate(.rename_quote_group, payload: .object(payload))
        if succeeded { await refreshQuotePageAfterMutation() }
        return succeeded
    }

    @discardableResult
    public func deleteQuoteGroup(_ group: QuoteGroup) async -> Bool {
        var payload: [String: JSONValue] = ["id": .number(Double(group.id))]
        if let selectedGroupID { payload["materialGroupId"] = .number(Double(selectedGroupID)) }
        let succeeded = await mutate(.delete_quote_group, payload: .object(payload))
        if succeeded { await refreshQuotePageAfterMutation() }
        return succeeded
    }

    public func exportQuoteGroup(_ group: QuoteGroup) async -> String? {
        var content: String?
        await perform {
            let result = try await self.client.call(.export_quote_group, payload: .object(["groupId": .number(Double(group.id))]))
            content = result["content"]?.stringValue ?? ""
        }
        return content
    }

    public func exportQuoteGroupArchive(_ group: QuoteGroup) async -> Data? {
        var archiveData: Data?
        await perform {
            let items = try await self.loadAllQuotePageValues(
                groupID: group.id,
                statusFilter: "all",
                sortMode: "created_desc"
            )
            let archive = JSONValue.object([
                "format": .string("shicai.quote-library"),
                "version": .number(1),
                "exportedAt": .string(ISO8601DateFormatter().string(from: Date())),
                "group": .object([
                    "id": .number(Double(group.id)),
                    "name": .string(group.name),
                    "itemCount": .number(Double(items.count)),
                ]),
                "items": .array(items),
            ])
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
            archiveData = try encoder.encode(archive)
        }
        return archiveData
    }

    private func loadAllQuotePageValues(
        groupID: Int,
        statusFilter: String,
        sortMode: String,
        ifCurrent: @escaping @MainActor () -> Bool = { true }
    ) async throws -> [JSONValue] {
        var values: [JSONValue] = []
        var knownIDs: Set<Int> = []
        var cursor: String?
        var seenCursors: Set<String> = []
        var offset = 0
        while true {
            try Task.checkCancellation()
            guard ifCurrent() else { throw CancellationError() }
            var payload: [String: JSONValue] = [
                "groupId": .number(Double(groupID)), "searchTerm": .string(""),
                "statusFilter": .string(statusFilter), "tagFilter": .string(""),
                "sortMode": .string(sortMode), "limit": .number(2_000),
                "offset": .number(Double(offset)),
            ]
            if let cursor { payload["cursor"] = .string(cursor) }
            let page = try await client.call(.load_quote_page, payload: .object(payload))
            let pageValues = page["items"]?.arrayValue ?? []
            guard ifCurrent(), !Task.isCancelled else { throw CancellationError() }
            for value in pageValues {
                guard let id = value["id"]?.intValue, id > 0 else {
                    throw WorkspaceOperationError("语录分页响应缺少有效 ID")
                }
                guard value["groupId"]?.intValue == groupID else {
                    throw WorkspaceOperationError("语录分页响应包含其他语录库的数据")
                }
                guard knownIDs.insert(id).inserted else {
                    throw WorkspaceOperationError("语录分页响应包含重复记录，已停止加载")
                }
                values.append(value)
            }
            guard page["hasMore"]?.boolValue == true else { break }
            guard !pageValues.isEmpty else {
                throw WorkspaceOperationError("语录分页没有返回下一页数据，已停止加载")
            }
            let responseOffset = page["offset"]?.intValue ?? offset
            let nextOffset = responseOffset + pageValues.count
            if let nextCursor = page["nextCursor"]?.stringValue, !nextCursor.isEmpty {
                guard seenCursors.insert(nextCursor).inserted else {
                    throw WorkspaceOperationError("语录分页游标重复，已停止加载")
                }
                cursor = nextCursor
                offset = nextOffset
            } else {
                guard nextOffset > offset else {
                    throw WorkspaceOperationError("语录分页没有继续前进，已停止加载")
                }
                cursor = nil
                offset = nextOffset
            }
        }
        return values
    }

    public func loadQuotes(reset: Bool) async {
        #if DEBUG
        // 只读截图数据不能被分页重置清空，实际服务的读写路径仍由单元测试覆盖。
        if ProcessInfo.processInfo.environment["SHICAI_UI_TEST_FIXTURE"] == "1" { return }
        #endif
        let searchTerm = quoteSearch.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let groupID = selectedQuoteGroupID else {
            if reset { invalidateQuotePage() }
            return
        }
        let context = QuotePageContext(
            groupID: groupID,
            searchTerm: searchTerm,
            statusFilter: quoteStatusFilter,
            tagFilter: quoteTagFilter,
            sortMode: quoteSortMode
        )
        let generation: Int
        let offset: Int
        let cursor: String?
        if reset {
            quotePageGeneration += 1
            generation = quotePageGeneration
            quotePageContext = context
            quotePageCursor = nil
            quotePageOffset = 0
            quotePageSeenCursors = []
            isLoadingQuotes = true
            isLoadingMoreQuotes = false
            snapshot.quoteItems = []
            snapshot.quoteTotal = searchTerm.isEmpty
                ? snapshot.quoteGroups.first(where: { $0.id == groupID })?.itemCount ?? 0
                : 0
            snapshot.quoteHasMore = false
            offset = 0
            cursor = nil
        } else {
            guard quotePageContext == context, snapshot.quoteHasMore,
                  !isLoadingQuotes, !isLoadingMoreQuotes else { return }
            generation = quotePageGeneration
            offset = quotePageOffset
            cursor = quotePageCursor
            isLoadingMoreQuotes = true
        }
        defer {
            if quotePageGeneration == generation {
                if reset { isLoadingQuotes = false }
                else { isLoadingMoreQuotes = false }
            }
        }
        var payload: [String: JSONValue] = [
                "groupId": .number(Double(groupID)),
                "searchTerm": .string(searchTerm),
                "statusFilter": .string(context.statusFilter),
                "tagFilter": .string(context.tagFilter),
                "sortMode": .string(context.sortMode),
                "limit": .number(200),
                "offset": .number(Double(offset)),
        ]
        if let cursor { payload["cursor"] = .string(cursor) }
        await perform(ifCurrent: {
            self.quotePageGeneration == generation && self.quotePageContext == context
        }) {
            let page = try await self.client.call(.load_quote_page, payload: .object(payload))
            guard self.quotePageGeneration == generation, self.quotePageContext == context,
                  self.selectedQuoteGroupID == groupID, !Task.isCancelled else { return }
            let pageValues = page["items"]?.arrayValue ?? []
            var pageIDs: Set<Int> = []
            for value in pageValues {
                guard let id = value["id"]?.intValue, id > 0 else {
                    throw self.stopQuotePagination("语录分页响应缺少有效 ID")
                }
                guard value["groupId"]?.intValue == groupID else {
                    throw self.stopQuotePagination("语录分页响应包含其他语录库的数据")
                }
                guard pageIDs.insert(id).inserted else {
                    throw self.stopQuotePagination("语录分页响应包含重复记录，已停止加载")
                }
            }
            let responseOffset = page["offset"]?.intValue ?? offset
            let nextOffset = responseOffset + pageValues.count
            let hasMore = page["hasMore"]?.boolValue ?? false
            let nextCursor = page["nextCursor"]?.stringValue
            if hasMore {
                guard !pageValues.isEmpty else {
                    throw self.stopQuotePagination("语录分页没有返回下一页数据，已停止加载")
                }
                if let nextCursor, !nextCursor.isEmpty {
                    guard nextCursor != cursor, self.quotePageSeenCursors.insert(nextCursor).inserted else {
                        throw self.stopQuotePagination("语录分页游标重复，已停止加载")
                    }
                } else if nextOffset <= offset {
                    throw self.stopQuotePagination("语录分页没有继续前进，已停止加载")
                }
            }
            let items = await self.mappedValues(.array(pageValues), { QuoteItem($0) })
            guard self.quotePageGeneration == generation, self.quotePageContext == context,
                  self.selectedQuoteGroupID == groupID, !Task.isCancelled else { return }
            if reset {
                self.snapshot.quoteItems = items
                self.quoteAvailableTags = page["tags"]?.arrayValue?.compactMap(\.stringValue) ?? []
            } else {
                let known = Set(self.snapshot.quoteItems.map(\.id))
                self.snapshot.quoteItems.append(contentsOf: items.filter { !known.contains($0.id) })
            }
            self.snapshot.quoteTotal = page["total"]?.intValue ?? self.snapshot.quoteItems.count
            self.snapshot.quoteHasMore = hasMore
            self.quotePageCursor = nextCursor
            self.quotePageOffset = nextOffset
        }
    }

    public func loadMoreQuotesIfNeeded(after quote: QuoteItem) async {
        guard filteredQuotes.last?.id == quote.id else { return }
        await loadQuotes(reset: false)
    }

    @discardableResult
    public func addQuotes(_ text: String) async -> Bool {
        guard let quoteGroupID = selectedQuoteGroupID,
              !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
        var payload: [String: JSONValue] = [
            "groupId": .number(Double(quoteGroupID)),
            "rawText": .string(text),
            "autoDeduplicate": .bool(true),
            "requestId": .string(UUID().uuidString.lowercased()),
        ]
        if let groupID = selectedGroupID { payload["materialGroupId"] = .number(Double(groupID)) }
        let succeeded = await mutate(.add_quotes, payload: .object(payload))
        if succeeded { await refreshQuotePageAfterMutation(preferredGroupID: quoteGroupID) }
        return succeeded
    }

    @discardableResult
    public func updateQuote(_ quote: QuoteItem, value: String, enabled: Bool, pinned: Bool, weight: Double) async -> Bool {
        guard !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
        var payload: [String: JSONValue] = [
            "id": .number(Double(quote.id)),
            "value": .string(value),
            "enabled": .bool(enabled),
            "pinned": .bool(pinned),
            "weight": .number(weight),
            "expectedRevision": .number(Double(quote.revision)),
            "requestId": .string(UUID().uuidString.lowercased()),
        ]
        if let groupID = selectedGroupID { payload["materialGroupId"] = .number(Double(groupID)) }
        let succeeded = await mutate(.update_quote, payload: .object(payload))
        if succeeded { await refreshQuotePageAfterMutation() }
        return succeeded
    }

    @discardableResult
    public func deleteQuote(_ quote: QuoteItem) async -> Bool {
        var payload: [String: JSONValue] = [
            "id": .number(Double(quote.id)),
            "expectedRevision": .number(Double(quote.revision)),
            "requestId": .string(UUID().uuidString.lowercased()),
        ]
        if let groupID = selectedGroupID { payload["materialGroupId"] = .number(Double(groupID)) }
        let succeeded = await mutate(.delete_quote, payload: .object(payload))
        if succeeded { await refreshQuotePageAfterMutation() }
        return succeeded
    }

    private func stopQuotePagination(_ message: String) -> WorkspaceOperationError {
        snapshot.quoteHasMore = false
        quotePageCursor = nil
        return WorkspaceOperationError(message)
    }

    private func invalidateQuotePage() {
        quotePageGeneration += 1
        quotePageContext = nil
        quotePageCursor = nil
        quotePageOffset = 0
        quotePageSeenCursors = []
        quoteAvailableTags = []
        isLoadingQuotes = false
        isLoadingMoreQuotes = false
        snapshot.quoteItems = []
        snapshot.quoteTotal = 0
        snapshot.quoteHasMore = false
    }

    private func refreshQuotePageAfterMutation(preferredGroupID: Int? = nil) async {
        let availableIDs = Set(snapshot.quoteGroups.map(\.id))
        let nextGroupID: Int?
        if let preferredGroupID, availableIDs.contains(preferredGroupID) {
            nextGroupID = preferredGroupID
        } else if let selectedQuoteGroupID, availableIDs.contains(selectedQuoteGroupID) {
            nextGroupID = selectedQuoteGroupID
        } else {
            nextGroupID = snapshot.quoteGroups.first?.id
        }
        if selectedQuoteGroupID != nextGroupID { selectQuoteGroup(nextGroupID) }
        async let page: Void = loadQuotes(reset: true)
        async let spotlight: Void = loadQuoteSpotlight()
        _ = await (page, spotlight)
    }

    public func undoLastOperation() async {
        await perform {
            let journal = try await self.client.call(.load_operation_journal, payload: .object(["limit": .number(20)]))
            let entries = journal.arrayValue ?? journal["items"]?.arrayValue ?? []
            guard let operationID = entries.first(where: {
                let source = $0.objectValue ?? [:]
                return source.bool("reversible") && source.string("status", default: "active") == "active"
            })?["id"]?.intValue else { return }
            var payload: [String: JSONValue] = ["operationId": .number(Double(operationID))]
            if let groupID = self.selectedGroupID { payload["groupId"] = .number(Double(groupID)) }
            let result = try await self.client.call(.undo_operation, payload: .object(payload))
            if let data = result["data"] {
                self.reloadAssetImages()
                self.snapshot = await self.parsedSnapshot(data)
                self.selectedGroupID = self.snapshot.activeGroupID
                if self.selectedQuoteGroupID == nil || !self.snapshot.quoteGroups.contains(where: { $0.id == self.selectedQuoteGroupID }) {
                    self.selectedQuoteGroupID = self.snapshot.quoteGroups.first?.id
                }
            } else {
                try await self.reload()
            }
        }
    }

    public func rate(_ review: MemoryReview, rating: String) async {
        var payload: [String: JSONValue] = [
            "id": .number(Double(review.id)),
            "rating": .string(rating),
            "requestId": .string(UUID().uuidString.lowercased()),
        ]
        if let groupID = review.groupID { payload["groupId"] = .number(Double(groupID)) }
        await mutate(.rate_memory_review, payload: .object(payload))
    }

    public func updateMemoryStatus(_ review: MemoryReview, status: String) async {
        var payload: [String: JSONValue] = [
            "id": .number(Double(review.id)),
            "status": .string(status),
            "postponedUntil": .null,
        ]
        if let selectedGroupID { payload["groupId"] = .number(Double(selectedGroupID)) }
        await mutate(.update_memory_review_status, payload: .object(payload))
    }

    public func undoLastMemoryReview() async {
        var payload: [String: JSONValue] = [:]
        if let selectedGroupID { payload["groupId"] = .number(Double(selectedGroupID)) }
        await mutate(.undo_last_memory_review, payload: .object(payload))
    }

    public func saveMemoryNote(_ review: MemoryReview, note: String) async {
        var payload: [String: JSONValue] = [
            "planId": .number(Double(review.planID)),
            "note": .string(note),
        ]
        if let selectedGroupID { payload["groupId"] = .number(Double(selectedGroupID)) }
        await mutate(.update_memory_plan_note, payload: .object(payload))
    }

    public func loadMemoryTimeline(_ review: MemoryReview) async {
        memoryTimeline = []
        await perform {
            let result = try await self.client.call(.load_memory_timeline, payload: .object([
                "historyId": .number(Double(review.historyID)),
            ]))
            self.memoryTimeline = await self.mappedValues(result, { MemoryReview($0) })
        }
    }

    public func exportMemoryReviews() async -> ExportedTextFile? {
        var exported: ExportedTextFile?
        await perform {
            let result = try await self.client.call(.export_memory_reviews)
            exported = ExportedTextFile(result, defaultFileName: "memory-reviews.csv")
        }
        return exported
    }

    public func loadFeedback() async {
        await perform { try await self.refreshFeedback() }
    }

    public func recordFeedbackPrediction(
        for record: AppleFeedbackRecord? = nil,
        context: FeedbackWatchContext,
        title: String,
        prediction: String,
        confidence: Int,
        successCriterion: String? = nil,
        experimentID: String? = nil,
        experimentCondition: String? = nil,
        experimentRandomized: Bool = false,
        experimentTargetPerCondition: Int = 3,
        metricDirection: String = "lower",
        metricName: String? = nil,
        washoutHours: Int = 0,
        minimumMeaningfulDifference: Double = 1,
        expectedStandardDeviation: Double = 1,
        desiredPower: Double = 0.8,
        autocorrelation: Double = 0,
        expectedMissingRate: Double = 0.1,
        observationWindowHours: Int = 24,
        stopCondition: String? = nil
    ) async {
        let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanPrediction = prediction.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanCriterion = successCriterion?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !cleanTitle.isEmpty, !cleanPrediction.isEmpty, !cleanCriterion.isEmpty else {
            errorMessage = "请填写训练主题、成功标准和行动前预测"
            return
        }
        let loopID = record?.id ?? "apple-loop-\(UUID().uuidString.lowercased())"
        let randomized = experimentID?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
            && experimentRandomized && feedbackState.settings.researchModeEnabled
        let existingConditions = feedbackState.records.filter { $0.experimentID == experimentID }
        let baselineCount = existingConditions.filter { $0.experimentCondition == "baseline" }.count
        let interventionCount = existingConditions.count - baselineCount
        let baselineProbability = baselineCount == interventionCount ? 0.5 : baselineCount < interventionCount ? 2.0 / 3.0 : 1.0 / 3.0
        let assignedCondition = randomized ? (Double.random(in: 0..<1) < baselineProbability ? "baseline" : "intervention") : experimentCondition
        let assignmentProbability = assignedCondition == "baseline" ? baselineProbability : 1 - baselineProbability
        let event = AppleFeedbackEventFactory.prediction(
            loopID: loopID,
            context: record?.context ?? context,
            title: cleanTitle,
            prediction: cleanPrediction,
            confidence: confidence,
            successCriterion: cleanCriterion,
            experimentID: experimentID?.trimmingCharacters(in: .whitespacesAndNewlines),
            experimentCondition: assignedCondition,
            experimentRandomized: randomized,
            experimentTargetPerCondition: experimentTargetPerCondition,
            metricDirection: metricDirection,
            metricName: metricName?.trimmingCharacters(in: .whitespacesAndNewlines),
            washoutHours: washoutHours,
            minimumMeaningfulDifference: minimumMeaningfulDifference,
            expectedStandardDeviation: expectedStandardDeviation,
            desiredPower: desiredPower,
            autocorrelation: autocorrelation,
            expectedMissingRate: expectedMissingRate,
            observationWindowHours: observationWindowHours,
            stopCondition: stopCondition?.trimmingCharacters(in: .whitespacesAndNewlines),
            experimentAssignmentProbability: randomized ? assignmentProbability : nil,
            sensitiveMode: feedbackState.settings.sensitiveMode
        )
        await appendFeedbackEvent(event)
    }

    public func recordFeedbackOutcome(
        _ record: AppleFeedbackRecord,
        value: String,
        note: String,
        criterionResult: String = "unresolved",
        completionDegree: Int = 50,
        evidenceSource: String = "observation",
        metricValue: Double? = nil,
        experimentAdhered: Bool? = nil,
        experimentConfounders: String? = nil,
        experimentMissingReason: String? = nil,
        experimentViewedEarly: Bool = false,
        experimentStoppedReason: String? = nil
    ) async {
        guard ["achieved", "missed", "partial"].contains(value) else { return }
        guard feedbackState.settings.sensitiveMode || !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            errorMessage = "请补充一句可观察的真实结果；手表标记不能代替证据"
            return
        }
        await appendFeedbackEvent(AppleFeedbackEventFactory.outcome(
            record,
            value: value,
            note: note,
            criterionResult: criterionResult,
            completionDegree: completionDegree,
            evidenceSource: evidenceSource,
            metricValue: metricValue,
            experimentAdhered: experimentAdhered,
            experimentConfounders: experimentConfounders,
            experimentMissingReason: experimentMissingReason,
            experimentViewedEarly: experimentViewedEarly,
            experimentStoppedReason: experimentStoppedReason,
            sensitiveMode: feedbackState.settings.sensitiveMode
        ))
    }

    public func recordFeedbackCalibration(_ record: AppleFeedbackRecord, note: String) async {
        guard !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            errorMessage = "请写下预测与结果之间最重要的偏差"
            return
        }
        await appendFeedbackEvent(AppleFeedbackEventFactory.calibration(
            record,
            note: note,
            sensitiveMode: feedbackState.settings.sensitiveMode
        ))
    }

    public func recordFeedbackAdjustment(_ record: AppleFeedbackRecord, note: String, delayDays: Int) async {
        guard !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            errorMessage = "请写下一次只改变的一件事"
            return
        }
        await appendFeedbackEvent(AppleFeedbackEventFactory.adjustment(
            record,
            note: note,
            delayDays: delayDays,
            sensitiveMode: feedbackState.settings.sensitiveMode
        ))
    }

    public func recordFeedbackVerification(_ record: AppleFeedbackRecord, value: String, note: String?) async {
        guard ["effective", "ineffective", "partial"].contains(value) else { return }
        await syncFeedbackAction(FeedbackWatchAction(
            kind: .verification,
            loopID: record.id,
            context: record.context,
            value: value,
            note: feedbackState.settings.sensitiveMode ? nil : note
        ))
    }

    public func openFeedback(loopID: String?) {
        selectedFeedbackLoopID = loopID?.trimmingCharacters(in: .whitespacesAndNewlines)
        selectedSection = .feedback
    }

    private func recordFeedbackVerification(_ action: FeedbackNotificationVerificationAction) async {
        guard ["effective", "ineffective", "partial"].contains(action.value) else { return }
        FeedbackNotificationScheduler.persistPendingVerification(action)
        let record = feedbackState.records.first(where: { $0.id == action.loopID })
        let context = record?.context ?? .work
        await syncFeedbackAction(FeedbackWatchAction(
            id: action.actionID,
            kind: .verification,
            loopID: action.loopID,
            context: context,
            value: action.value
        ))
        if errorMessage.isEmpty {
            FeedbackNotificationScheduler.acknowledgePendingVerification(actionID: action.actionID)
        }
    }

    private func replayPendingNotificationVerifications() async {
        for action in FeedbackNotificationScheduler.pendingVerificationActions() {
            await recordFeedbackVerification(action)
        }
    }

    private func syncFeedbackAction(_ action: FeedbackWatchAction) async {
        var actionPayload: [String: JSONValue] = [
            "context": .string(action.context.rawValue),
            "id": .string(action.id),
            "kind": .string(action.kind.rawValue),
            "loopId": .string(action.loopID),
            "occurredAt": .string(action.occurredAt),
            "value": .string(action.value),
        ]
        if let note = action.note { actionPayload["note"] = .string(note) }
        await perform {
            let result = try await self.client.call(.sync_feedback_watch_actions, payload: .object([
                "actions": .array([.object(actionPayload)]),
            ]))
            await self.applyFeedbackState(AppleFeedbackState(result["state"] ?? .emptyObject))
        }
    }

    public func saveFeedbackPreferences(trainingReminders: Bool, sensitiveMode: Bool, adaptiveInterventions: Bool, fadeOut: Bool, researchMode: Bool, researchDesign: String, allowExperimentalInterventions: Bool) async {
        if notifications == .system, trainingReminders, !feedbackState.settings.trainingReminders {
            guard await FeedbackNotificationScheduler.shared.requestAuthorization() else {
                errorMessage = "请在系统设置中允许蓍蔡发送通知"
                return
            }
        }
        await perform {
            var settings = self.feedbackState.settings
            settings.trainingReminders = trainingReminders
            settings.sensitiveMode = sensitiveMode
            settings.adaptiveInterventionsEnabled = adaptiveInterventions
            settings.fadeOutEnabled = fadeOut
            settings.researchModeEnabled = researchMode
            settings.researchDesign = ["aa", "micro-randomized", "off", "shadow"].contains(researchDesign) ? researchDesign : "off"
            settings.allowExperimentalInterventions = allowExperimentalInterventions
            _ = try await self.client.call(.save_feedback_settings, payload: .object(["settings": settings.payload]))
            try await self.refreshFeedback()
        }
    }

    public func rateFeedbackExperience(target: String, value: String, reason: String?) async {
        guard ["coach", "reminder"].contains(target),
              ["helpful", "partial", "unhelpful"].contains(value) else { return }
        await appendFeedbackEvent(AppleFeedbackEventFactory.experience(
            target: target,
            value: value,
            reason: reason
        ))
    }

    public func exportFeedbackArchive(password: String? = nil) async -> Data? {
        guard !isBusy else { return nil }
        performCount += 1
        isBusy = true
        defer {
            performCount -= 1
            if performCount == 0 { isBusy = false }
        }
        do {
            var cursor = 0
            var events: [JSONValue] = []
            var exportedAt = ISO8601DateFormatter().string(from: Date())
            var settings: JSONValue?
            var hasMore = false
            var snapshotMaxId: Int?
            var snapshotTotalEventCount: Int?
            repeat {
                let previousCursor = cursor
                var payload: [String: JSONValue] = [
                    "afterId": .number(Double(cursor)),
                    "limit": .number(2_000),
                ]
                if let snapshotMaxId { payload["snapshotMaxId"] = .number(Double(snapshotMaxId)) }
                if let snapshotTotalEventCount {
                    payload["snapshotTotalEventCount"] = .number(Double(snapshotTotalEventCount))
                }
                let result = try await client.call(.export_feedback_archive, payload: .object(payload))
                guard let archive = result["archive"]?.objectValue else { throw BackendClientError.invalidResponse }
                events.append(contentsOf: archive["events"]?.arrayValue ?? [])
                if snapshotMaxId == nil {
                    settings = archive["settings"] ?? settings
                    exportedAt = archive["exportedAt"]?.stringValue ?? exportedAt
                }
                guard let nextSnapshotMaxId = result["snapshotMaxId"]?.intValue,
                      let nextTotalEventCount = result["totalEventCount"]?.intValue,
                      let nextCursor = result["cursor"]?.intValue,
                      nextSnapshotMaxId >= 0, nextTotalEventCount >= 0, nextCursor >= 0 else {
                    throw BackendClientError.invalidResponse
                }
                snapshotMaxId = nextSnapshotMaxId
                snapshotTotalEventCount = nextTotalEventCount
                cursor = nextCursor
                hasMore = result["hasMore"]?.boolValue ?? false
                if hasMore, cursor <= previousCursor { throw BackendClientError.invalidResponse }
            } while hasMore
            var archive: [String: JSONValue] = [
                "events": .array(events),
                "exportedAt": .string(exportedAt),
                "version": .number(2),
            ]
            if let settings { archive["settings"] = settings }
            let value = JSONValue.object(archive)
            return try await Task.detached(priority: .userInitiated) {
                try FeedbackArchiveProtection.encode(value, password: password)
            }.value
        } catch {
            errorMessage = error.localizedDescription
            return nil
        }
    }

    public func importFeedbackArchive(_ data: Data, replace: Bool, password: String? = nil) async {
        guard !isBusy else { return }
        performCount += 1
        isBusy = true
        defer {
            performCount -= 1
            if performCount == 0 { isBusy = false }
        }
        do {
            let decoded = try await Task.detached(priority: .userInitiated) {
                try FeedbackArchiveProtection.decode(data, password: password)
            }.value
            guard let source = decoded.objectValue,
                  let events = source["events"]?.arrayValue else { throw BackendClientError.invalidResponse }
            var latestState: JSONValue?
            let chunkStarts = events.isEmpty ? [0] : Array(stride(from: 0, to: events.count, by: 5_000))
            let transferId = chunkStarts.count > 1 ? "archive-import:\(UUID().uuidString)" : nil
            for (chunkIndex, start) in chunkStarts.enumerated() {
                var chunk: [String: JSONValue] = [
                    "events": .array(Array(events.dropFirst(start).prefix(5_000))),
                    "version": source["version"] ?? .number(1),
                ]
                if start == 0, let settings = source["settings"] { chunk["settings"] = settings }
                var payload: [String: JSONValue] = [
                    "archive": .object(chunk),
                    "mode": .string(replace ? "replace" : "merge"),
                ]
                if let transferId {
                    payload["chunkIndex"] = .number(Double(chunkIndex))
                    payload["finalChunk"] = .bool(chunkIndex == chunkStarts.count - 1)
                    payload["transferId"] = .string(transferId)
                }
                let result = try await client.call(.import_feedback_archive, payload: .object(payload))
                latestState = result["state"]
            }
            guard let latestState else { throw BackendClientError.invalidResponse }
            await applyFeedbackState(AppleFeedbackState(latestState))
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func appendFeedbackEvent(_ event: JSONValue) async {
        await perform {
            _ = try await self.client.call(.append_feedback_events, payload: .object(["events": .array([event])]))
            try await self.refreshFeedback()
        }
    }

    private func refreshFeedback(connectionRevision: UInt64? = nil) async throws {
        let payload = try await client.call(.load_feedback_state)
        if let connectionRevision { try requireCurrentConnection(connectionRevision) }
        let state = await Task.detached(priority: .userInitiated) {
            AppleFeedbackState(payload)
        }.value
        if let connectionRevision { try requireCurrentConnection(connectionRevision) }
        await applyFeedbackState(state, connectionRevision: connectionRevision)
        await replayPendingNotificationVerifications()
    }

    private func applyFeedbackState(_ state: AppleFeedbackState, connectionRevision: UInt64? = nil) async {
        if let connectionRevision, connectionRevision != self.connectionRevision { return }
        feedbackState = state
        #if canImport(CoreSpotlight)
        FeedbackSpotlightIndexer.synchronize(state)
        #endif
        let reminderLease = notifications == .system ? await FeedbackNotificationScheduler.shared.synchronize(state) : nil
        if let connectionRevision, connectionRevision != self.connectionRevision { return }
        #if os(iOS)
        feedbackWatchBridge.publish(state, phoneReminderLeaseUntil: reminderLease)
        #endif
    }

    public func backfillMemoryPlans() async {
        var payload: [String: JSONValue] = [:]
        if let selectedGroupID { payload["groupId"] = .number(Double(selectedGroupID)) }
        await mutate(.backfill_memory_plans, payload: .object(payload))
    }

    public func adjustMemoryWeights() async {
        var payload: [String: JSONValue] = [:]
        if let selectedGroupID { payload["groupId"] = .number(Double(selectedGroupID)) }
        await mutate(.adjust_memory_weights, payload: .object(payload))
    }

    public func handleMemoryLeeches(action: String) async {
        var payload: [String: JSONValue] = [
            "action": .string(action),
            "postponedUntil": .null,
        ]
        if let selectedGroupID { payload["groupId"] = .number(Double(selectedGroupID)) }
        await mutate(.batch_handle_memory_leeches, payload: .object(payload))
    }

    public func loadImports() async {
        await perform {
            self.importSessions = try await self.fetchImports()
            if let result = try? await self.client.call(.load_config_templates) {
                self.installConfigTemplates(result)
            }
        }
    }

    public func loadBackgrounds() async {
        await perform {
            try await self.refreshBackgrounds()
        }
    }

    public func recordDisplayObservation(eventType: String, preferredMode: String) async {
        let firstItem = generationItems.first
        let kind = Set(generationItems.map(\.type)).count > 1 ? "mixed" : (firstItem?.type ?? "text")
        let itemKey = firstItem.map { "material:\($0.id)" } ?? "apple-result:\(generationValues.count)"
        let qualityScore = generationValues.allSatisfy { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } ? 100 : 80
        do {
            _ = try await client.call(.record_display_observation, payload: .object([
                "eventType": .string(eventType), "itemKey": .string(itemKey), "kind": .string(kind),
                "preferredMode": .string(preferredMode), "layoutHint": .string("apple-native-presentation"),
                "qualityScore": .number(Double(qualityScore)), "riskFlags": .array([]),
                "rules": .array([.object([
                    "id": .string("apple-native-layout"), "impact": .string("mode"),
                    "reason": .string("根据结果数量、文本长度和媒体类型选择原生展示布局"),
                ])]),
                "diagnostics": .object([
                    "client": .string("apple-native"), "itemCount": .number(Double(generationValues.count)),
                    "mediaItemCount": .number(Double(generationItems.filter { $0.type != "text" }.count)),
                ]),
                "createdAt": .string(ISO8601DateFormatter().string(from: Date())),
            ]))
        } catch {
            // 展示反馈不应阻断用户的展示或共享操作。
        }
    }

    public func importDocument(text: String, sourceData: Data, fileName: String, sourceType: String) async {
        guard let groupID = selectedGroupID else { return }
        let lines = preparedImportSegments(text)
        guard !lines.isEmpty else {
            errorMessage = "文件中没有可导入的文本"
            return
        }
        await perform {
            let capacity = try await self.client.call(.check_import_capacity, payload: .object([
                "estimatedBytes": .number(Double(max(sourceData.count, text.utf8.count))),
            ]))
            if capacity["ok"]?.boolValue == false {
                throw WorkspaceOperationError(capacity["warning"]?.stringValue ?? "服务端可用空间不足，无法开始导入")
            }
            let sessionKey = "apple-\(UUID().uuidString.lowercased())"
            let digest = SHA256.hash(data: sourceData).map { String(format: "%02x", $0) }.joined()
            var importConfig = self.activeImportTemplate?.config ?? [:]
            importConfig["source"] = .string("apple-native")
            importConfig["templateId"] = self.activeImportTemplate.map { .number(Double($0.id)) } ?? .null
            let session = try await self.client.call(.create_import_session, payload: .object([
                "sessionKey": .string(sessionKey),
                "targetGroupId": .number(Double(groupID)),
                "status": .string("preparing"),
                "sourceType": .string(sourceType),
                "sourceFileName": .string(fileName),
                "sourceFileSize": .number(Double(sourceData.count)),
                "sourceFileHash": .string(digest),
                "totalCount": .number(Double(lines.count)),
                "estimatedBytes": .number(Double(text.utf8.count)),
                "config": .object(importConfig),
                "targetPolicy": .object(["defaultGroupId": .number(Double(groupID))]),
                "checkpoint": .object([:]),
            ]))
            guard let sessionID = session["id"]?.intValue else { throw BackendClientError.invalidResponse }
            let items: [JSONValue] = lines.enumerated().map { index, line in
                .object([
                    "clientItemId": .string("line-\(index + 1)"),
                    "targetGroupId": .number(Double(groupID)),
                    "status": .string("draft"),
                    "itemType": .string("text"),
                    "title": .string(String(line.prefix(80))),
                    "textPreview": .string(String(line.prefix(500))),
                    "text": .string(line),
                    "tags": .array([]),
                    "sourceMeta": .object([
                        "source": .string("apple-native"),
                        "sourceFileName": .string(fileName),
                        "lineNumber": .number(Double(index + 1)),
                        "templateName": self.activeImportTemplate.map { .string($0.name) } ?? .null,
                    ]),
                    "originalSize": .number(Double(line.utf8.count)),
                    "compressedSize": .number(Double(line.utf8.count)),
                    "sortOrder": .number(Double(index)),
                ])
            }
            for start in stride(from: 0, to: items.count, by: 40) {
                let end = min(items.count, start + 40)
                _ = try await self.client.call(.upsert_import_items, payload: .object([
                    "sessionId": .number(Double(sessionID)),
                    "items": .array(Array(items[start..<end])),
                ]))
            }
            _ = try await self.client.call(.update_import_session, payload: .object([
                "sessionId": .number(Double(sessionID)),
                "status": .string("pending"),
                "preparedCount": .number(Double(lines.count)),
                "checkpoint": .object(["preparedCount": .number(Double(lines.count))]),
            ]))
            _ = try await self.client.call(.enqueue_import_session, payload: .object([
                "sessionId": .number(Double(sessionID)),
                "priority": .number(0),
            ]))
            self.importSessions = try await self.fetchImports()
        }
    }

    public func importImages(
        _ images: [MaterialImageUpload],
        title: String,
        tags: [String],
        combinesAsGallery: Bool
    ) async {
        guard let groupID = selectedGroupID, !images.isEmpty else { return }
        await perform {
            let totalBytes = images.reduce(0) { $0 + $1.data.count }
            let capacity = try await self.client.call(.check_import_capacity, payload: .object([
                "estimatedBytes": .number(Double(totalBytes)),
            ]))
            if capacity["ok"]?.boolValue == false {
                throw WorkspaceOperationError(capacity["warning"]?.stringValue ?? "服务端可用空间不足，无法开始导入")
            }
            let sessionKey = "apple-images-\(UUID().uuidString.lowercased())"
            let digest = await Task.detached(priority: .utility) {
                var hasher = SHA256()
                for image in images { hasher.update(data: image.data) }
                return hasher.finalize().map { String(format: "%02x", $0) }.joined()
            }.value
            let itemCount = combinesAsGallery ? 1 : images.count
            let displayTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
            let sourceFileName = combinesAsGallery
                ? (displayTitle.isEmpty ? "\(images.count) 张图片" : displayTitle)
                : "\(images.count) 张图片"
            let session = try await self.client.call(.create_import_session, payload: .object([
                "sessionKey": .string(sessionKey), "targetGroupId": .number(Double(groupID)),
                "status": .string("preparing"), "sourceType": .string("image-batch"),
                "sourceFileName": .string(sourceFileName), "sourceFileSize": .number(Double(totalBytes)),
                "sourceFileHash": .string(digest), "totalCount": .number(Double(itemCount)),
                "estimatedBytes": .number(Double(totalBytes)),
                "config": .object(["version": .number(1), "source": .string("apple-native-images")]),
                "targetPolicy": .object(["mode": .string("single"), "fallbackGroupId": .number(Double(groupID))]),
                "checkpoint": .object(["stagedCount": .number(0)]),
            ]))
            guard let sessionID = session["id"]?.intValue else { throw BackendClientError.invalidResponse }
            let items: [JSONValue]
            if combinesAsGallery {
                items = [.object([
                    "clientItemId": .string("gallery-1"), "targetGroupId": .number(Double(groupID)),
                    "status": .string("compressed"), "itemType": .string(images.count == 1 ? "image" : "gallery"),
                    "title": .string(displayTitle.isEmpty ? URL(fileURLWithPath: images[0].fileName).deletingPathExtension().lastPathComponent : displayTitle),
                    "textPreview": .string(""), "text": .string(""), "tags": .array(tags.map(JSONValue.string)),
                    "sourceMeta": .object(["source": .string("apple-native-images"), "imageCount": .number(Double(images.count))]),
                    "originalSize": .number(Double(totalBytes)), "compressedSize": .number(Double(totalBytes)), "sortOrder": .number(0),
                ])]
            } else {
                items = images.enumerated().map { index, image in
                    let fileTitle = URL(fileURLWithPath: image.fileName).deletingPathExtension().lastPathComponent
                    return .object([
                        "clientItemId": .string("image-\(index + 1)"), "targetGroupId": .number(Double(groupID)),
                        "status": .string("compressed"), "itemType": .string("image"),
                        "title": .string(displayTitle.isEmpty ? fileTitle : "\(displayTitle) \(index + 1)"),
                        "textPreview": .string(""), "text": .string(""), "tags": .array(tags.map(JSONValue.string)),
                        "sourceMeta": .object([
                            "source": .string("apple-native-images"), "sourceFileName": .string(image.fileName),
                            "imageCount": .number(1),
                        ]),
                        "originalSize": .number(Double(image.data.count)), "compressedSize": .number(Double(image.data.count)),
                        "sortOrder": .number(Double(index)),
                    ])
                }
            }
            do {
                for start in stride(from: 0, to: items.count, by: 40) {
                    let end = min(items.count, start + 40)
                    _ = try await self.client.call(.upsert_import_items, payload: .object([
                        "sessionId": .number(Double(sessionID)), "items": .array(Array(items[start..<end])),
                    ]))
                }
                for (index, image) in images.enumerated() {
                    let clientItemID = combinesAsGallery ? "gallery-1" : "image-\(index + 1)"
                    // 二进制专用端点避免在 MainActor 生成一份更大的 Base64 + JSON 副本。
                    _ = try await self.client.stageImportAsset(
                        sessionID: sessionID,
                        clientItemID: clientItemID,
                        assetIndex: combinesAsGallery ? index : 0,
                        fileName: image.fileName,
                        mimeType: image.mimeType,
                        data: image.data
                    )
                }
                _ = try await self.client.call(.update_import_session, payload: .object([
                    "sessionId": .number(Double(sessionID)), "status": .string("preparing"),
                    "preparedCount": .number(Double(itemCount)), "uploadedCount": .number(Double(itemCount)),
                    "checkpoint": .object(["stagedCount": .number(Double(itemCount)), "uploadedImages": .number(Double(images.count))]),
                ]))
                _ = try await self.client.call(.enqueue_import_session, payload: .object([
                    "sessionId": .number(Double(sessionID)), "priority": .number(0),
                ]))
            } catch {
                _ = try? await self.client.call(.update_import_session, payload: .object([
                    "sessionId": .number(Double(sessionID)), "status": .string("failed"),
                    "errorMessage": .string(error.localizedDescription),
                ]))
                throw error
            }
            self.importSessions = try await self.fetchImports()
        }
    }

    public func loadImportItemAssets(_ item: ImportItem, session: ImportSession) async -> [ImportStagedAsset] {
        var assets: [ImportStagedAsset] = []
        await perform {
            let result = try await self.client.call(.get_import_item_asset, payload: .object([
                "sessionId": .number(Double(session.id)), "clientItemId": .string(item.clientItemID),
            ]))
            assets = (result["assets"]?.arrayValue ?? []).map(ImportStagedAsset.init).filter { !$0.data.isEmpty }
        }
        return assets
    }

    public func pauseImport(_ session: ImportSession) async {
        await runImportAction(.pause_import_session, session: session)
    }

    public func cancelImport(_ session: ImportSession) async {
        await runImportAction(.cancel_import_session, session: session)
    }

    public func retryImport(_ session: ImportSession) async {
        await runImportAction(.retry_failed_import_items, session: session)
    }

    public func rollbackImport(_ session: ImportSession) async {
        await runImportAction(.rollback_import_session, session: session)
    }

    public func loadImportDetail(_ session: ImportSession) async {
        importDetail = nil
        await refreshImportDetail(sessionID: session.id)
    }

    public func updateImportPriority(_ session: ImportSession, priority: Int) async {
        await perform {
            _ = try await self.client.call(.update_import_session_priority, payload: .object([
                "sessionId": .number(Double(session.id)),
                "priority": .number(Double(priority)),
            ]))
            try await self.refreshImportState(sessionID: session.id)
        }
    }

    public func retryImportItem(_ item: ImportItem, session: ImportSession) async {
        await perform {
            _ = try await self.client.call(.retry_import_item, payload: .object([
                "sessionId": .number(Double(session.id)),
                "itemId": .number(Double(item.id)),
            ]))
            try await self.refreshImportState(sessionID: session.id)
            try await self.reload()
        }
    }

    public func cleanupImportStaging(_ session: ImportSession) async {
        await perform {
            _ = try await self.client.call(.cleanup_import_session_staging, payload: .object([
                "sessionId": .number(Double(session.id)),
            ]))
            try await self.refreshImportState(sessionID: session.id)
        }
    }

    public func cleanupFinishedImports() async {
        await perform {
            _ = try await self.client.call(.cleanup_import_sessions, payload: .object([
                "statuses": .array([.string("completed"), .string("rolled_back")]),
                "includeStaging": .bool(true),
            ]))
            self.importDetail = nil
            self.importSessions = try await self.fetchImports()
        }
    }

    public func uploadBackground(
        data: Data,
        fileName: String,
        mimeType: String,
        title: String,
        weight: Double,
        motionPreset: String,
        tags: [String]
    ) async {
        await perform {
            _ = try await self.client.call(.upload_background_asset, payload: .object([
                "image": .object([
                    "fileName": .string(fileName),
                    "mimeType": .string(mimeType),
                    "dataBase64": .string(data.base64EncodedString()),
                ]),
                "title": .string(title.trimmingCharacters(in: .whitespacesAndNewlines)),
                "enabled": .bool(true),
                "weight": .number(weight),
                "motionPreset": .string(motionPreset),
                "tags": .array(tags.map(JSONValue.string)),
            ]))
            try await self.refreshBackgrounds()
        }
    }

    public func updateBackground(
        _ asset: BackgroundAsset,
        title: String,
        enabled: Bool,
        weight: Double,
        motionPreset: String,
        tags: [String]
    ) async {
        await perform {
            _ = try await self.client.call(.update_background_asset, payload: .object([
                "id": .number(Double(asset.id)),
                "title": .string(title.trimmingCharacters(in: .whitespacesAndNewlines)),
                "enabled": .bool(enabled),
                "weight": .number(weight),
                "motionPreset": .string(motionPreset),
                "tags": .array(tags.map(JSONValue.string)),
            ]))
            try await self.refreshBackgrounds()
        }
    }

    public func pickBackground(previousID: Int?) async {
        await perform {
            let result = try await self.client.call(.pick_background_asset, payload: .object([
                "previousId": previousID.map { .number(Double($0)) } ?? .null,
            ]))
            self.backgroundSpotlight = result.objectValue == nil ? nil : BackgroundAsset(result)
        }
    }

    public func toggleBackground(_ asset: BackgroundAsset) async {
        await perform {
            _ = try await self.client.call(.update_background_asset, payload: .object([
                "id": .number(Double(asset.id)), "enabled": .bool(!asset.enabled),
            ]))
            try await self.refreshBackgrounds()
        }
    }

    public func deleteBackground(_ asset: BackgroundAsset) async {
        await perform {
            _ = try await self.client.call(.delete_background_asset, payload: .object(["id": .number(Double(asset.id))]))
            try await self.refreshBackgrounds()
        }
    }

    public func loadOpenCapabilities() async {
        openCapabilities = nil
        openWebhookTestResult = nil
        await perform {
            let result = try await self.client.call(.load_open_capabilities)
            let baseURL = await self.client.configuredBaseURL()
            self.openCapabilities = OpenCapabilitiesState(result)
            self.openCapabilitiesBaseURL = baseURL?.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/")) ?? ""
        }
    }

    public func saveOpenCapabilities(
        enabled: Bool,
        url: String,
        secret: String,
        secretConfigured: Bool,
        events: [String]
    ) async {
        await perform {
            let result = try await self.client.call(.save_open_capabilities, payload: .object([
                "settings": self.openCapabilitiesPayload(
                    enabled: enabled,
                    url: url,
                    secret: secret,
                    secretConfigured: secretConfigured,
                    events: events
                ),
            ]))
            self.openCapabilities = OpenCapabilitiesState(result)
            self.openWebhookTestResult = nil
        }
    }

    public func issueAPIToken() async {
        clearIssuedAPIToken()
        let revision = issuedAPITokenRevision
        let connection = connectionRevision
        await perform(ifCurrent: { self.issuedAPITokenRevision == revision && self.connectionRevision == connection }) {
            let result = try await self.client.call(.issue_api_token)
            try self.requireCurrentConnection(connection)
            guard self.issuedAPITokenRevision == revision else { throw CancellationError() }
            let token = IssuedAPIToken(result)
            guard !token.token.isEmpty else { throw BackendClientError.invalidResponse }
            self.issuedAPIToken = token
        }
    }

    public func testOpenWebhook(
        enabled: Bool,
        url: String,
        secret: String,
        secretConfigured: Bool,
        events: [String]
    ) async {
        openWebhookTestResult = nil
        await perform {
            let result = try await self.client.call(.test_open_webhook, payload: .object([
                "settings": self.openCapabilitiesPayload(
                    enabled: enabled,
                    url: url,
                    secret: secret,
                    secretConfigured: secretConfigured,
                    events: events
                ),
            ]))
            self.openWebhookTestResult = OpenWebhookTestResult(result)
        }
    }

    public func clearIssuedAPIToken() {
        // 中文注释：关页时同步失效代际，即使网络未及时响应取消也不能重新写入秘密。
        issuedAPITokenRevision &+= 1
        issuedAPIToken = nil
    }

    public func testDatabaseConnection(
        driver: String,
        path: String,
        host: String,
        port: Int,
        user: String,
        password: String,
        database: String
    ) async {
        databaseConnectionResult = nil
        await perform {
            let result = try await self.client.call(.test_connection, payload: .object([
                "config": self.databasePayload(
                    driver: driver, path: path, host: host, port: port,
                    user: user, password: password, database: database
                ),
            ]))
            self.databaseConnectionResult = DatabaseConnectionResult(result)
        }
    }

    public func initializeDatabase(
        driver: String,
        path: String,
        host: String,
        port: Int,
        user: String,
        password: String,
        database: String
    ) async {
        databaseConnectionResult = nil
        await perform {
            let result = try await self.client.call(.initialize_database, payload: .object([
                "config": self.databasePayload(
                    driver: driver, path: path, host: host, port: port,
                    user: user, password: password, database: database
                ),
            ]))
            self.snapshot = await self.parsedSnapshot(result)
            self.selectedGroupID = self.snapshot.activeGroupID
            self.selectedQuoteGroupID = self.snapshot.quoteGroups.first?.id
            self.serviceDescription = self.snapshot.statusMessage.isEmpty ? "已连接" : self.snapshot.statusMessage
            self.databaseConnectionResult = DatabaseConnectionResult(.object([
                "ok": .bool(true), "message": .string("数据库已保存并初始化"),
            ]))
        }
    }

    public func saveSetting(key: String, value: JSONValue) async {
        await perform {
            let result = try await self.client.call(.save_app_settings, payload: .object([
                "settings": .object([key: value]),
                "partial": .bool(true),
                "requestId": .string(UUID().uuidString.lowercased()),
            ]))
            await self.applySettingsSaveResponse(result, changedSettings: [key: value])
        }
    }

    public func setAppleMemoryNotificationsEnabled(_ enabled: Bool) async {
        if !enabled {
            await saveSetting(key: "memoryAppleNotificationsEnabled", value: .bool(false))
            return
        }
        await perform {
            if self.notifications == .system {
                guard await MemoryNotificationScheduler.shared.requestAuthorization() else {
                    throw WorkspaceOperationError("系统通知未授权，请在系统设置中允许蓍蔡发送通知")
                }
            }
            let result = try await self.client.call(
                .save_app_settings,
                payload: .object([
                    "settings": .object(["memoryAppleNotificationsEnabled": .bool(true)]),
                    "partial": .bool(true),
                    "requestId": .string(UUID().uuidString.lowercased()),
                ])
            )
            await self.applySettingsSaveResponse(result, changedSettings: ["memoryAppleNotificationsEnabled": .bool(true)])
        }
    }

    public func snoozeMemoryReminder() async {
        guard notifications == .system else { return }
        let minutes = snapshot.settings.int("memorySnoozeMinutes", default: 120)
        await MemoryNotificationScheduler.shared.snooze(minutes: minutes, settings: snapshot.settings)
    }

    public func dismissError() { errorMessage = "" }

    public func cancelBackupArchiveExport() {
        backupArchiveRevision &+= 1
        backupArchiveTask?.cancel()
        backupArchiveTask = nil
        backupArchiveFile?.remove()
        backupArchiveFile = nil
        backupArchiveData = nil
    }

    @discardableResult
    public func prepareBackupArchiveFile() async -> TemporaryBackupArchive? {
        cancelBackupArchiveExport()
        let revision = backupArchiveRevision
        let connection = connectionRevision
        let task = Task {
            let capabilities = try? await client.call(.load_library_file_capabilities)
            try Task.checkCancellation()
            return try await client.backupArchiveFile(maximumBytes: capabilities?["maxZipRestoreBytes"]?.intValue)
        }
        backupArchiveTask = task
        var archive: TemporaryBackupArchive?
        let succeeded = await perform(ifCurrent: { self.backupArchiveRevision == revision && self.connectionRevision == connection }) {
            let file = try await withTaskCancellationHandler {
                try await task.value
            } onCancel: {
                task.cancel()
            }
            do {
                try self.requireCurrentConnection(connection)
                guard self.backupArchiveRevision == revision else { throw CancellationError() }
            } catch {
                file.remove()
                throw error
            }
            self.backupArchiveFile = file
            archive = file
        }
        if backupArchiveRevision == revision { backupArchiveTask = nil }
        guard succeeded, backupArchiveRevision == revision, connectionRevision == connection else { return nil }
        return archive
    }

    /// 兼容旧调用方；界面导出使用文件接口，不再在 Store 中长期持有完整 ZIP。
    @discardableResult
    public func prepareBackupArchive() async -> Data? {
        guard let archive = await prepareBackupArchiveFile() else { return nil }
        defer { archive.remove() }
        let data = try? Data(contentsOf: archive.url, options: .mappedIfSafe)
        backupArchiveFile = nil
        backupArchiveData = data
        return data
    }

    public func restoreBackupArchive(_ data: Data) async {
        await perform {
            let result = try await self.client.restoreBackupArchive(data)
            guard let restored = result["data"] else { throw BackendClientError.invalidResponse }
            self.snapshot = await self.parsedSnapshot(restored)
            self.selectedGroupID = self.snapshot.activeGroupID
            self.selectedQuoteGroupID = self.snapshot.quoteGroups.first?.id
            self.importSessions = try await self.fetchImports()
            try await self.refreshBackgrounds()
        }
    }

    public func restoreBackupArchiveFile(_ url: URL, maximumBytes: Int) async {
        let access = url.startAccessingSecurityScopedResource()
        defer { if access { url.stopAccessingSecurityScopedResource() } }
        await perform {
            let result = try await self.client.restoreBackupArchiveFile(url, maximumBytes: maximumBytes)
            guard let restored = result["data"] else { throw BackendClientError.invalidResponse }
            self.snapshot = await self.parsedSnapshot(restored)
            self.selectedGroupID = self.snapshot.activeGroupID
            self.selectedQuoteGroupID = self.snapshot.quoteGroups.first?.id
            self.importSessions = try await self.fetchImports()
            try await self.refreshBackgrounds()
        }
    }

    public func prepareDiagnosticBundle() async {
        await perform {
            let result = try await self.client.call(.export_diagnostic_bundle)
            self.diagnosticBundle = ExportedTextFile(result, defaultFileName: "random-token-diagnostic.json")
        }
    }

    public func loadGovernance() async {
        await perform {
            let diagnostics = try await self.client.call(.load_data_diagnostics, payload: .object(["duplicateLimit": .number(40)]))
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
            self.diagnosticsReport = String(data: try encoder.encode(diagnostics), encoding: .utf8) ?? ""
            if let media = diagnostics["media"], media.objectValue != nil {
                self.mediaConsistency = MediaConsistencyReport(media)
            }
            let recycle = try await self.client.call(.load_recycle_bin, payload: .object(["limit": .number(160)]))
            self.recycleEntries = (recycle.arrayValue ?? recycle["items"]?.arrayValue ?? []).map(RecycleEntry.init)
            let journal = try await self.client.call(.load_operation_journal, payload: .object(["limit": .number(80)]))
            self.operationJournal = (journal.arrayValue ?? journal["items"]?.arrayValue ?? []).map(OperationJournalEntry.init)
            self.accessAudit = AccessAuditState(try await self.client.call(.load_access_audit, payload: .object([
                "sessionLimit": .number(80), "failureLimit": .number(80), "lockedLimit": .number(80),
            ])))
        }
    }

    public func undoOperation(_ entry: OperationJournalEntry) async {
        await perform {
            var payload: [String: JSONValue] = ["operationId": .number(Double(entry.id))]
            if let selectedGroupID = self.selectedGroupID { payload["groupId"] = .number(Double(selectedGroupID)) }
            let result = try await self.client.call(.undo_operation, payload: .object(payload))
            if let data = result["data"] {
                self.reloadAssetImages()
                self.snapshot = await self.parsedSnapshot(data)
                self.selectedGroupID = self.snapshot.activeGroupID
            }
            try await self.refreshGovernanceCollections()
        }
    }

    public func setReadOnlyAccess(_ readOnly: Bool) async {
        await perform {
            _ = try await self.client.call(.save_access_mode, payload: .object(["readOnly": .bool(readOnly)]))
            self.accessAudit = AccessAuditState(try await self.client.call(.load_access_audit))
        }
    }

    public func revokeAccessSession(_ session: AccessSession) async {
        guard !session.current else { return }
        await perform {
            _ = try await self.client.call(.revoke_access_sessions, payload: .object([
                "mode": .string("session"), "sessionId": .string(session.id),
            ]))
            self.accessAudit = AccessAuditState(try await self.client.call(.load_access_audit))
        }
    }

    public func revokeOtherAccessSessions() async {
        await perform {
            _ = try await self.client.call(.revoke_access_sessions, payload: .object(["mode": .string("others")]))
            self.accessAudit = AccessAuditState(try await self.client.call(.load_access_audit))
        }
    }

    public func runMediaConsistencyCheck() async {
        await perform {
            self.mediaConsistency = MediaConsistencyReport(try await self.client.call(.run_media_consistency_check))
            try await self.refreshGovernanceCollections()
        }
    }

    public func loadTagCenter() async {
        await perform {
            try await self.refreshTagCenter()
            let rules = try await self.client.call(.list_auto_tag_rules)
            self.autoTagRules = (rules.arrayValue ?? []).map(AutoTagRule.init)
        }
    }

    public func loadTagSuggestions(_ searchTerm: String) async {
        do {
            let result = try await self.client.call(.load_tag_suggestions, payload: .object([
                "searchTerm": .string(searchTerm.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "#", with: "")),
                "limit": .number(40),
            ]))
            guard !Task.isCancelled else { return }
            self.tagSuggestions = (result.arrayValue ?? []).map(TagCenterEntry.init)
        } catch is CancellationError {
            return
        } catch {
            tagSuggestions = []
        }
    }

    public func saveTag(_ tag: TagCenterEntry, name: String, color: String, groupName: String) async {
        let nextName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !nextName.isEmpty else { return }
        await perform {
            var currentName = tag.name
            if nextName != tag.name {
                _ = try await self.client.call(.rename_tag, payload: .object([
                    "name": .string(tag.name), "newName": .string(nextName),
                    "groupId": self.selectedGroupID.map { .number(Double($0)) } ?? .null,
                ]))
                currentName = nextName
            }
            let latest = try await self.client.call(.update_tag_meta, payload: .object([
                "name": .string(currentName), "color": color.isEmpty ? .null : .string(color),
                "groupName": groupName.isEmpty ? .null : .string(groupName),
                "groupId": self.selectedGroupID.map { .number(Double($0)) } ?? .null,
            ]))
            await self.applyMutationSnapshot(latest)
            try await self.refreshTagCenter()
        }
    }

    public func mergeTag(_ tag: TagCenterEntry, into targetName: String) async {
        let target = targetName.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "#", with: "")
        guard !target.isEmpty else { return }
        await performTagMutation(.merge_tags, payload: .object([
            "sourceName": .string(tag.name), "targetName": .string(target),
            "groupId": selectedGroupID.map { .number(Double($0)) } ?? .null,
        ]))
    }

    public func deleteTag(_ tag: TagCenterEntry) async {
        await performTagMutation(.delete_tag, payload: .object([
            "name": .string(tag.name),
            "groupId": selectedGroupID.map { .number(Double($0)) } ?? .null,
        ]))
    }

    public func cleanupUnusedTags() async {
        await performTagMutation(.cleanup_unused_tags, payload: .object([
            "groupId": selectedGroupID.map { .number(Double($0)) } ?? .null,
        ]))
    }

    public func saveAutoTagRule(id: Int?, name: String, sourceType: String, matchMode: String, pattern: String, targetTags: [String], enabled: Bool, priority: Int) async {
        let payload: [String: JSONValue] = [
            "id": id.map { .number(Double($0)) } ?? .null,
            "name": .string(name), "sourceType": .string(sourceType), "matchMode": .string(matchMode),
            "pattern": .string(pattern), "targetTags": .array(targetTags.map { .string($0) }),
            "enabled": .bool(enabled), "priority": .number(Double(priority)),
            "groupId": selectedGroupID.map { .number(Double($0)) } ?? .null,
        ]
        await performTagMutation(.save_auto_tag_rule, payload: .object(payload))
    }

    public func deleteAutoTagRule(_ rule: AutoTagRule) async {
        await performTagMutation(.delete_auto_tag_rule, payload: .object([
            "id": .number(Double(rule.id)),
            "groupId": selectedGroupID.map { .number(Double($0)) } ?? .null,
        ]))
    }

    public func applyAutoTagRules() async {
        await performTagMutation(.apply_auto_tag_rules, payload: .object([
            "groupId": selectedGroupID.map { .number(Double($0)) } ?? .null,
        ]))
    }

    public func loadAnalytics(days: Int) async {
        analyticsReport = nil
        await perform {
            let result = try await self.client.call(.load_analytics_report, payload: .object([
                "days": .number(Double(days)),
            ]))
            self.analyticsReport = AnalyticsReport(result)
        }
    }

    public func loadRandomStats(currentGroupOnly: Bool) async {
        await perform {
            var payload: [String: JSONValue] = [:]
            if currentGroupOnly, let selectedGroupID = self.selectedGroupID {
                payload["groupId"] = .number(Double(selectedGroupID))
            }
            let result = try await self.client.call(.load_random_stats, payload: .object(payload))
            self.randomStats = (result.arrayValue ?? []).map(RandomStatsRow.init)
        }
    }

    public func clearRandomStats(currentGroupOnly: Bool) async {
        await perform {
            var payload: [String: JSONValue] = [:]
            if currentGroupOnly, let selectedGroupID = self.selectedGroupID {
                payload["groupId"] = .number(Double(selectedGroupID))
            }
            _ = try await self.client.call(.clear_random_stats, payload: .object(payload))
            let result = try await self.client.call(.load_random_stats, payload: .object(payload))
            self.randomStats = (result.arrayValue ?? []).map(RandomStatsRow.init)
        }
    }

    public func loadConfigTemplates() async {
        await perform {
            let result = try await self.client.call(.load_config_templates)
            self.installConfigTemplates(result)
        }
    }

    public func saveCurrentConfigTemplate(
        type: String,
        name: String,
        description: String,
        configuration: [String: JSONValue]? = nil
    ) async {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        await perform {
            let config: JSONValue
            let sourceGroupID: JSONValue
            switch type {
            case "display":
                guard let group = self.snapshot.groups.first(where: { $0.id == self.selectedGroupID }) else {
                    throw WorkspaceOperationError("请先选择要保存展示配置的素材库")
                }
                config = .object(group.displayConfig)
                sourceGroupID = .number(Double(group.id))
            case "import":
                config = .object(configuration ?? [
                    "splitOptions": .object([
                        "mode": .string("auto"), "separator": .string("---"), "minChars": .number(0),
                        "maxChars": .number(2_000), "smartMode": .string("balanced"), "sourceType": .string("text"),
                    ]),
                    "renderScale": .number(1.55), "imageOutputFormat": .string("image/webp"),
                    "imageQuality": .number(0.9), "autoSliceHeight": .number(720),
                    "skipBlankSlices": .bool(true), "trimBlankMargins": .bool(true),
                    "titleTemplate": .string("{文件名}-第{页码}页-{类型}{序号}"), "version": .number(1),
                    "selectedTargetGroupId": self.selectedGroupID.map { .number(Double($0)) } ?? .null,
                ])
                sourceGroupID = self.selectedGroupID.map { .number(Double($0)) } ?? .null
            default:
                config = .object(self.currentRandomTemplateConfig())
                sourceGroupID = self.selectedGroupID.map { .number(Double($0)) } ?? .null
            }
            let result = try await self.client.call(.save_config_template, payload: .object([
                "templateType": .string(type), "name": .string(trimmed),
                "description": description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? .null : .string(description),
                "config": config, "sourceGroupId": sourceGroupID,
            ]))
            self.configTemplates = (result["templates"]?.arrayValue ?? []).map(ConfigTemplate.init)
        }
    }

    public func clearActiveImportTemplate() {
        activeImportTemplate = nil
        UserDefaults.standard.removeObject(forKey: activeImportTemplateDefaultsKey)
    }

    public func copyConfigTemplate(_ template: ConfigTemplate) async {
        await perform {
            let result = try await self.client.call(.copy_config_template, payload: .object(["id": .number(Double(template.id))]))
            self.configTemplates = (result["templates"]?.arrayValue ?? []).map(ConfigTemplate.init)
        }
    }

    public func deleteConfigTemplate(_ template: ConfigTemplate) async {
        await perform {
            let result = try await self.client.call(.delete_config_template, payload: .object(["id": .number(Double(template.id))]))
            self.configTemplates = (result["templates"]?.arrayValue ?? []).map(ConfigTemplate.init)
            if self.activeImportTemplate?.id == template.id { self.clearActiveImportTemplate() }
        }
    }

    public func applyConfigTemplate(_ template: ConfigTemplate, targetGroupID: Int?) async {
        await perform {
            let result = try await self.client.call(.apply_config_template, payload: .object([
                "id": .number(Double(template.id)),
                "targetGroupId": targetGroupID.map { .number(Double($0)) } ?? .null,
                "groupId": self.selectedGroupID.map { .number(Double($0)) } ?? .null,
            ]))
            if let data = result["data"] {
                self.reloadAssetImages()
                self.snapshot = await self.parsedSnapshot(data)
                self.selectedGroupID = self.snapshot.activeGroupID
            }
            switch template.templateType {
            case "random":
                self.applyRandomTemplateConfig(template.config)
                if !self.useMixedGroups,
                   let configuredID = template.config["groupId"]?.intValue,
                   self.snapshot.groups.contains(where: { $0.id == configuredID }) {
                    try await self.reload(groupID: configuredID)
                }
                self.selectedSection = .generator
            case "import":
                self.activeImportTemplate = template
                UserDefaults.standard.set(template.id, forKey: self.activeImportTemplateDefaultsKey)
                if let configuredID = template.config["selectedTargetGroupId"]?.intValue,
                   self.snapshot.groups.contains(where: { $0.id == configuredID }) {
                    try await self.reload(groupID: configuredID)
                }
                self.selectedSection = .imports
            default:
                if let targetGroupID { try await self.reload(groupID: targetGroupID) }
            }
        }
    }

    public func restoreRecycleEntry(_ entry: RecycleEntry) async {
        await perform {
            var payload: [String: JSONValue] = [
                "targetType": .string(entry.targetType), "targetId": .number(Double(entry.targetID)),
            ]
            if let groupID = self.selectedGroupID { payload["groupId"] = .number(Double(groupID)) }
            let result = try await self.client.call(.restore_recycle_entry, payload: .object(payload))
            if let data = result["data"] {
                self.reloadAssetImages()
                self.snapshot = await self.parsedSnapshot(data)
                self.selectedGroupID = self.snapshot.activeGroupID
            }
            try await self.refreshGovernanceCollections()
        }
    }

    public func globalSearch(_ query: String) async {
        // 清除或新查询都使在途旧结果失效，避免迟到响应覆盖当前搜索状态。
        globalSearchRevision &+= 1
        let revision = globalSearchRevision
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            globalSearchGroups = []
            return
        }
        await perform(ifCurrent: { self.globalSearchRevision == revision }) {
            let result = try await self.client.call(.global_search, payload: .object([
                "query": .string(trimmed), "limit": .number(12),
            ]))
            guard self.globalSearchRevision == revision else { return }
            self.globalSearchGroups = (result["groups"]?.arrayValue ?? []).map(GlobalSearchGroup.init)
        }
    }

    // 中文注释：原生全局搜索直接管理同一服务端索引，状态与重建能力不再依赖 Web 端入口。
    public func loadSearchIndexStatus() async {
        await perform {
            self.searchIndexOverview = SearchIndexOverview(try await self.client.call(.load_search_index_status))
        }
    }

    public func rebuildSearchIndex() async {
        await perform {
            let result = try await self.client.call(.rebuild_search_index)
            guard let index = result["index"] else { throw WorkspaceOperationError("搜索索引状态无效") }
            self.searchIndexOverview = SearchIndexOverview(index)
        }
    }

    public func openSearchResult(_ result: GlobalSearchItem) async {
        switch result.kind {
        case "material":
            selectedSection = .materials
            materialSearch = result.title
            await selectGroup(result.groupID)
        case "quote":
            selectedSection = .quotes
            selectedQuoteGroupID = result.groupID
            quoteSearch = result.title
        case "history":
            selectedSection = .history
            if let groupID = result.groupID { await selectGroup(groupID) }
        case "import":
            selectedSection = .imports
            await loadImports()
        case "tag":
            selectedSection = .materials
            materialSearch = result.title.replacingOccurrences(of: "#", with: "")
        default:
            break
        }
    }

    private func applySettingsSaveResponse(_ result: JSONValue, changedSettings: [String: JSONValue]) async {
        // 只合并本次写入的 key，不用请求前的完整字典回填，避免并发保存互相覆盖。
        let serverSettings = result["data"]?["settings"]?.objectValue ?? result["settings"]?.objectValue
        for (key, value) in changedSettings {
            snapshot.settings[key] = serverSettings?[key] ?? value
        }
    }

    @discardableResult
    private func mutate(_ command: BackendCommand, payload: JSONValue) async -> Bool {
        await perform {
            let result = try await self.client.call(command, payload: payload)
            if !self.quoteRefreshResources(for: command).isEmpty {
                try await self.applyQuoteMutationResponse(result)
                return
            }
            if let data = result["data"], data["settings"] != nil || data["groups"] != nil {
                self.reloadAssetImages()
                self.snapshot = await self.parsedSnapshot(data)
                self.selectedGroupID = self.snapshot.activeGroupID
            } else {
                try await self.reloadGroupResources(
                    groupID: self.selectedGroupID,
                    extraResources: self.quoteRefreshResources(for: command)
                )
            }
        }
    }

    private func applyQuoteMutationResponse(_ result: JSONValue) async throws {
        let quoteGroups: [QuoteGroup]
        if let data = result["data"], data["quoteGroups"] != nil {
            quoteGroups = (data["quoteGroups"]?.arrayValue ?? []).map(QuoteGroup.init)
        } else {
            var payload: [String: JSONValue] = ["resources": .array([.string("quotes")])]
            payload["groupId"] = selectedGroupID.map { .number(Double($0)) } ?? .null
            let value = try await client.call(.load_app_resources, payload: .object(payload))
            let quotes = (value.objectValue ?? [:]).object("resources").object("quotes")
            guard !quotes.isEmpty else { throw WorkspaceOperationError("语录资源响应无效") }
            quoteGroups = quotes.array("quoteGroups").map(QuoteGroup.init)
        }
        snapshot.quoteGroups = quoteGroups
    }

    private func mutatePreservingSelectedGroup(_ command: BackendCommand, payload: JSONValue) async {
        let previousGroupID = selectedGroupID
        await perform {
            let result = try await self.client.call(command, payload: payload)
            if let data = result["data"], data["settings"] != nil || data["groups"] != nil {
                self.snapshot = await self.parsedSnapshot(data)
                if let previousGroupID, self.snapshot.groups.contains(where: { $0.id == previousGroupID }) {
                    try await self.reloadGroupResources(
                        groupID: previousGroupID,
                        extraResources: self.quoteRefreshResources(for: command)
                    )
                } else {
                    self.selectedGroupID = self.snapshot.activeGroupID
                }
                return
            }
            try await self.reloadGroupResources(
                groupID: previousGroupID,
                extraResources: self.quoteRefreshResources(for: command)
            )
        }
    }

    private func batchMutation(_ command: BackendCommand, ids: Set<Int>, extra: [String: JSONValue] = [:]) async {
        guard !ids.isEmpty else { return }
        var payload = extra
        payload["ids"] = .array(ids.sorted().map { .number(Double($0)) })
        if let selectedGroupID { payload["groupId"] = .number(Double(selectedGroupID)) }
        await mutate(command, payload: .object(payload))
    }

    private func fetchImports() async throws -> [ImportSession] {
        let result = try await client.call(.list_import_sessions, payload: .object(["limit": .number(80), "searchTerm": .string("")]))
        return (result.arrayValue ?? result["items"]?.arrayValue ?? []).map(ImportSession.init)
    }

    private var currentHistoryPageContext: HistoryPageContext {
        HistoryPageContext(
            groupID: selectedGroupID,
            searchTerm: historySearch.trimmingCharacters(in: .whitespacesAndNewlines),
            favoriteOnly: historyFavoriteOnly,
            sortMode: historySortMode
        )
    }

    private func historyQuery(offset: Int) -> JSONValue {
        historyQuery(context: currentHistoryPageContext, offset: offset)
    }

    private func historyQuery(context: HistoryPageContext, offset: Int) -> JSONValue {
        var payload: [String: JSONValue] = [
            "groupFilter": .string(context.groupID == nil ? "all" : "current"),
            "searchTerm": .string(context.searchTerm),
            "date": .string(""), "favoriteOnly": .bool(context.favoriteOnly),
            "sortMode": .string(context.sortMode), "limit": .number(200), "offset": .number(Double(offset)),
        ]
        if let groupID = context.groupID { payload["selectedGroupId"] = .number(Double(groupID)) }
        return .object(payload)
    }

    private func invalidateMaterialPage() {
        materialPageGeneration += 1
        materialPageContext = nil
        loadingMoreMaterials = false
    }

    private func invalidateHistoryPage() {
        historyPageGeneration += 1
        historyPageContext = nil
        loadingMoreHistory = false
    }

    private func currentRandomTemplateConfig() -> [String: JSONValue] {
        let ratios = Dictionary(uniqueKeysWithValues: randomGroupRatios.map { (String($0.key), JSONValue.number($0.value)) })
        return [
            "version": .number(1), "countRequested": .number(Double(generationCount)),
            "allowRepeat": .bool(allowRepeat), "includeIndex": .bool(generationIncludeIndex),
            "outputFormat": .string(generationOutputFormat), "outputTemplate": .string(generationOutputTemplate),
            "useMixedGroups": .bool(useMixedGroups), "groupRatios": .object(ratios),
            "randomSeed": .string(randomSeed), "randomWeightMode": .string(randomWeightMode),
            "randomFairnessMode": .string(randomFairnessMode),
            "randomFairnessConfig": .object([
                "mode": .string(randomFairnessMode), "cooldownRounds": .number(Double(randomCooldownRounds)),
                "recentPenalty": .number(randomRecentPenalty), "pityAfterMisses": .number(Double(randomPityAfterMisses)),
                "longMissedBoost": .number(randomLongMissedBoost), "maxBoost": .number(randomMaxBoost),
            ]),
            "randomTagFilter": .string(randomTagFilter), "randomTypeFilter": .string(randomTypeFilter),
            "recentHistoryExcludeCount": .number(Double(recentHistoryExcludeCount)),
            "excludePreviousResult": .bool(excludePreviousResult), "randomExcludeScope": .string(randomExcludeScope),
            "activeMixedGroupIds": .array(selectedMixedGroupIDs.sorted().map { .number(Double($0)) }),
            "groupId": selectedGroupID.map { .number(Double($0)) } ?? .null,
        ]
    }

    private func openCapabilitiesPayload(
        enabled: Bool,
        url: String,
        secret: String,
        secretConfigured: Bool,
        events: [String]
    ) -> JSONValue {
        var seen: Set<String> = []
        let normalizedEvents = events.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty && seen.insert($0).inserted }
        return .object([
            "webhook": .object([
                "enabled": .bool(enabled),
                "url": .string(url.trimmingCharacters(in: .whitespacesAndNewlines)),
                "secret": .string(secret.trimmingCharacters(in: .whitespacesAndNewlines)),
                "secretConfigured": .bool(secretConfigured),
                "events": .array((normalizedEvents.isEmpty ? ["*"] : normalizedEvents).map(JSONValue.string)),
            ]),
        ])
    }

    private func databasePayload(
        driver: String,
        path: String,
        host: String,
        port: Int,
        user: String,
        password: String,
        database: String
    ) -> JSONValue {
        .object([
            "driver": .string(driver == "mysql" ? "mysql" : "sqlite"),
            "path": .string(path.trimmingCharacters(in: .whitespacesAndNewlines)),
            "host": .string(host.trimmingCharacters(in: .whitespacesAndNewlines)),
            "port": .number(Double(driver == "mysql" ? port : 0)),
            "user": .string(user.trimmingCharacters(in: .whitespacesAndNewlines)),
            "password": .string(password),
            "database": .string(database.trimmingCharacters(in: .whitespacesAndNewlines)),
        ])
    }

    private func imageUploadPayload(_ image: MaterialImageUpload) -> JSONValue {
        .object([
            "fileName": .string(image.fileName), "mimeType": .string(image.mimeType),
            "dataBase64": .string(image.data.base64EncodedString()),
        ])
    }

    private func preparedImportSegments(_ text: String) -> [String] {
        let normalized = text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        let split = activeImportTemplate?.config.object("splitOptions") ?? [:]
        let mode = split.string("mode", default: "auto")
        let raw: [String]
        switch mode {
        case "blank":
            raw = normalized.components(separatedBy: "\n\n")
        case "separator":
            let separator = split.string("separator", default: "---")
            raw = separator.isEmpty ? normalized.components(separatedBy: .newlines) : normalized.components(separatedBy: separator)
        case "page":
            raw = normalized.components(separatedBy: "\u{000C}")
        case "heading":
            var sections: [String] = []
            var current: [String] = []
            for line in normalized.components(separatedBy: .newlines) {
                if line.trimmingCharacters(in: .whitespaces).hasPrefix("#"), !current.isEmpty {
                    sections.append(current.joined(separator: "\n"))
                    current = []
                }
                current.append(line)
            }
            if !current.isEmpty { sections.append(current.joined(separator: "\n")) }
            raw = sections
        case "fixed":
            let maximum = max(1, split.int("maxChars", default: 2_000))
            var chunks: [String] = []
            var start = normalized.startIndex
            while start < normalized.endIndex {
                let end = normalized.index(start, offsetBy: maximum, limitedBy: normalized.endIndex) ?? normalized.endIndex
                chunks.append(String(normalized[start..<end]))
                start = end
            }
            raw = chunks
        default:
            raw = normalized.components(separatedBy: .newlines)
        }
        let minimum = max(0, split.int("minChars"))
        return raw.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty && $0.count >= minimum }
    }

    private func applyRandomTemplateConfig(_ config: [String: JSONValue]) {
        generationCount = min(10_000, max(1, config.int("countRequested", default: generationCount)))
        allowRepeat = config.bool("allowRepeat", default: allowRepeat)
        generationIncludeIndex = config.bool("includeIndex", default: generationIncludeIndex)
        let outputFormat = config.string("outputFormat", default: generationOutputFormat)
        if ["lines", "comma", "space", "tab", "table", "template"].contains(outputFormat) { generationOutputFormat = outputFormat }
        generationOutputTemplate = config.string("outputTemplate", default: generationOutputTemplate)
        useMixedGroups = config.bool("useMixedGroups", default: useMixedGroups)
        randomSeed = config.string("randomSeed")
        let weightMode = config.string("randomWeightMode", default: randomWeightMode)
        if ["item", "equal", "groupRatio"].contains(weightMode) { randomWeightMode = weightMode }
        let fairness = config.object("randomFairnessConfig")
        let fairnessMode = config.string("randomFairnessMode", default: fairness.string("mode", default: randomFairnessMode))
        if ["off", "cooldown", "decay", "pity", "balanced"].contains(fairnessMode) { randomFairnessMode = fairnessMode }
        randomCooldownRounds = min(200, max(0, fairness.int("cooldownRounds", default: randomCooldownRounds)))
        randomRecentPenalty = min(0.95, max(0, fairness.double("recentPenalty", default: randomRecentPenalty)))
        randomPityAfterMisses = min(10_000, max(1, fairness.int("pityAfterMisses", default: randomPityAfterMisses)))
        randomLongMissedBoost = min(10, max(0, fairness.double("longMissedBoost", default: randomLongMissedBoost)))
        randomMaxBoost = min(100, max(1, fairness.double("maxBoost", default: randomMaxBoost)))
        randomTagFilter = config.string("randomTagFilter")
        let typeFilter = config.string("randomTypeFilter")
        randomTypeFilter = ["text", "image", "gallery", "mixed"].contains(typeFilter) ? typeFilter : ""
        recentHistoryExcludeCount = min(50, max(0, config.int("recentHistoryExcludeCount")))
        excludePreviousResult = config.bool("excludePreviousResult")
        let excludeScope = config.string("randomExcludeScope", default: randomExcludeScope)
        if ["itemId", "uniqueKey", "both"].contains(excludeScope) { randomExcludeScope = excludeScope }
        let knownIDs = Set(snapshot.groups.map(\.id))
        let configuredGroupIDs = config.array("activeMixedGroupIds").compactMap(\.intValue).filter(knownIDs.contains)
        let ratioGroupIDs = config.object("groupRatios").keys.compactMap(Int.init).filter(knownIDs.contains)
        selectedMixedGroupIDs = Set(configuredGroupIDs.isEmpty ? ratioGroupIDs : configuredGroupIDs)
        randomGroupRatios = Dictionary(uniqueKeysWithValues: config.object("groupRatios").compactMap { key, value in
            guard let id = Int(key), knownIDs.contains(id), let ratio = value.doubleValue, ratio > 0 else { return nil }
            return (id, ratio)
        })
    }

    private func installConfigTemplates(_ value: JSONValue) {
        configTemplates = (value.arrayValue ?? value["templates"]?.arrayValue ?? []).map(ConfigTemplate.init)
        let activeID = UserDefaults.standard.integer(forKey: activeImportTemplateDefaultsKey)
        activeImportTemplate = configTemplates.first { $0.id == activeID && $0.templateType == "import" }
        if activeID != 0, activeImportTemplate == nil {
            UserDefaults.standard.removeObject(forKey: activeImportTemplateDefaultsKey)
        }
    }

    private func refreshTagCenter() async throws {
        let result = try await client.call(.load_tag_center, payload: .object([
            "limit": .number(500), "searchTerm": .string(tagSearch), "source": .string(tagSource),
        ]))
        tagEntries = (result["tags"]?.arrayValue ?? []).map(TagCenterEntry.init)
        tagTotal = result["total"]?.intValue ?? tagEntries.count
    }

    private func performTagMutation(_ command: BackendCommand, payload: JSONValue) async {
        await perform {
            let result = try await self.client.call(command, payload: payload)
            await self.applyMutationSnapshot(result)
            try await self.refreshTagCenter()
            let rules = try await self.client.call(.list_auto_tag_rules)
            self.autoTagRules = (rules.arrayValue ?? []).map(AutoTagRule.init)
        }
    }

    private func applyMutationSnapshot(_ result: JSONValue?) async {
        guard let data = result?["data"] else { return }
        snapshot = await parsedSnapshot(data)
        selectedGroupID = snapshot.activeGroupID
        if selectedQuoteGroupID == nil || !snapshot.quoteGroups.contains(where: { $0.id == selectedQuoteGroupID }) {
            selectedQuoteGroupID = snapshot.quoteGroups.first?.id
        }
    }

    private func refreshGovernanceCollections() async throws {
        let recycle = try await client.call(.load_recycle_bin, payload: .object(["limit": .number(160)]))
        recycleEntries = (recycle.arrayValue ?? recycle["items"]?.arrayValue ?? []).map(RecycleEntry.init)
        let journal = try await client.call(.load_operation_journal, payload: .object(["limit": .number(80)]))
        operationJournal = (journal.arrayValue ?? journal["items"]?.arrayValue ?? []).map(OperationJournalEntry.init)
    }

    private func runImportAction(_ command: BackendCommand, session: ImportSession) async {
        await perform {
            _ = try await self.client.call(command, payload: .object(["sessionId": .number(Double(session.id))]))
            try await self.refreshImportState(sessionID: session.id)
            try await self.reload()
        }
    }

    private func refreshImportDetail(sessionID: Int) async {
        await perform {
            let result = try await self.client.call(.load_import_session_detail, payload: .object([
                "id": .number(Double(sessionID)),
            ]))
            self.importDetail = ImportSession(result)
        }
    }

    private func refreshImportState(sessionID: Int) async throws {
        importSessions = try await fetchImports()
        let result = try await client.call(.load_import_session_detail, payload: .object([
            "id": .number(Double(sessionID)),
        ]))
        importDetail = ImportSession(result)
    }

    private func refreshBackgrounds() async throws {
        backgroundPageRevision &+= 1
        let revision = backgroundPageRevision
        let connection = connectionRevision
        backgroundPageCursor = nil
        backgroundPageOffset = 0
        backgroundSeenCursors = []
        backgroundHasMore = false
        isLoadingMoreBackgrounds = false
        let result = try await fetchBackgroundPage(offset: 0, cursor: nil)
        try requireCurrentConnection(connection)
        guard backgroundPageRevision == revision else { throw CancellationError() }
        try installBackgroundPage(result, appending: false)
        reloadAssetImages()
        // 中文注释：不预下载固定前缀；Lazy 卡片和编辑/预览视图各自加载可见图片。
        backgroundImageData = [:]
    }

    public func loadMoreBackgrounds() async {
        guard backgroundHasMore, !isLoadingMoreBackgrounds else { return }
        let revision = backgroundPageRevision
        let connection = connectionRevision
        isLoadingMoreBackgrounds = true
        defer { if backgroundPageRevision == revision { isLoadingMoreBackgrounds = false } }
        await perform(ifCurrent: { self.backgroundPageRevision == revision && self.connectionRevision == connection }) {
            let result = try await self.fetchBackgroundPage(offset: self.backgroundPageOffset, cursor: self.backgroundPageCursor)
            try self.requireCurrentConnection(connection)
            guard self.backgroundPageRevision == revision else { throw CancellationError() }
            try self.installBackgroundPage(result, appending: true)
        }
    }

    private func fetchBackgroundPage(offset: Int, cursor: String?) async throws -> JSONValue {
        var payload: [String: JSONValue] = [
            "searchTerm": .string(""), "statusFilter": .string("all"),
            "motionFilter": .string("all"), "sortMode": .string("updated_desc"),
            "limit": .number(Double(backgroundPageSize)), "offset": .number(Double(offset)),
        ]
        if let cursor, !cursor.isEmpty { payload["cursor"] = .string(cursor) }
        return try await client.call(.list_background_assets, payload: .object(payload))
    }

    private func installBackgroundPage(_ result: JSONValue, appending: Bool) throws {
        let assets = (result["items"]?.arrayValue ?? []).map(BackgroundAsset.init)
        let hasMore = result["hasMore"]?.boolValue ?? false
        let cursor = result["nextCursor"]?.stringValue
        if hasMore {
            guard !assets.isEmpty else { throw BackendClientError.invalidResponse }
            if let cursor, !cursor.isEmpty {
                guard !backgroundSeenCursors.contains(cursor) else { throw BackendClientError.invalidResponse }
            }
        }
        let existing = appending ? Set(backgrounds.map(\.id)) : []
        let added = assets.filter { !existing.contains($0.id) }
        if appending, hasMore, added.isEmpty { throw BackendClientError.invalidResponse }
        // 中文注释：全部验证通过后才消费游标，失败后的重试仍使用原分页状态。
        if hasMore, let cursor, !cursor.isEmpty { backgroundSeenCursors.insert(cursor) }
        backgrounds = appending ? backgrounds + added : assets
        backgroundPageOffset += assets.count
        backgroundPageCursor = cursor
        backgroundHasMore = hasMore
    }

    private static var currentDayKey: String {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: Date())
    }

    private static func memoryNotificationKey(_ snapshot: WorkspaceSnapshot) -> String {
        var hasher = Hasher()
        hasher.combine(snapshot.settings.bool("memoryEnabled", default: true))
        hasher.combine(snapshot.settings.bool("memoryAppleNotificationsEnabled"))
        hasher.combine(snapshot.settings.bool("memoryQuietHoursEnabled"))
        hasher.combine(snapshot.settings.string("memoryQuietStart", default: "22:00"))
        hasher.combine(snapshot.settings.string("memoryQuietEnd", default: "08:00"))
        hasher.combine(snapshot.settings.int("memorySnoozeMinutes", default: 120))
        hasher.combine(snapshot.memoryDueCount)
        for review in snapshot.dueReviews + snapshot.upcomingReviews {
            hasher.combine(review.id)
            hasher.combine(review.status)
            hasher.combine(review.effectiveDueAt)
        }
        for day in snapshot.memoryDayCounts {
            hasher.combine(day.date)
            hasher.combine(day.count)
        }
        return String(hasher.finalize())
    }

    private func parsedSnapshot(_ value: JSONValue) async -> WorkspaceSnapshot {
        await Task.detached(priority: .userInitiated) {
            WorkspaceSnapshot(value)
        }.value
    }

    private func mappedValues<T: Sendable>(
        _ value: JSONValue?,
        _ transform: @Sendable @escaping (JSONValue) -> T
    ) async -> [T] {
        let items = value?.arrayValue ?? []
        guard !items.isEmpty else { return [] }
        return await Task.detached(priority: .userInitiated) {
            items.map(transform)
        }.value
    }

    private func requireCurrentConnection(_ revision: UInt64) throws {
        guard connectionRevision == revision, !Task.isCancelled else { throw CancellationError() }
    }

    @discardableResult
    private func perform(
        ifCurrent: @escaping @MainActor () -> Bool = { true },
        _ operation: @escaping @MainActor () async throws -> Void
    ) async -> Bool {
        #if DEBUG
        // 像素验收使用已安装的只读数据；页面 task 不应再请求未配置的真实服务或弹出网络错误。
        if ProcessInfo.processInfo.environment["SHICAI_UI_TEST_FIXTURE"] == "1" { return false }
        #endif
        performCount += 1
        isBusy = true
        defer {
            performCount -= 1
            if performCount == 0 { isBusy = false }
        }
        do {
            try await operation()
            guard ifCurrent() else { return false }
            errorMessage = ""
            return true
        } catch {
            let cancelled = Task.isCancelled
                || error is CancellationError
                || (error as? URLError)?.code == .cancelled
            guard !cancelled, ifCurrent() else { return false }
            errorMessage = error.localizedDescription
            if serviceDescription == "正在连接…" { serviceDescription = "连接失败" }
            return false
        }
    }
}

private struct WorkspaceOperationError: LocalizedError {
    let message: String

    init(_ message: String) { self.message = message }

    var errorDescription: String? { message }
}
