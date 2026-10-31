import SwiftUI
import UniformTypeIdentifiers
#if os(macOS)
import AppKit
#elseif os(iOS)
import UIKit
#endif
#if canImport(PDFKit)
import PDFKit
#endif

public struct AppleWorkspaceView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @SceneStorage("shicai.workspace.section") private var restoredSection = WorkspaceSection.generator.rawValue
    @State private var showingGlobalSearch = false

    public init() {}

    private var preferredColorScheme: ColorScheme? {
        switch store.snapshot.settings.string("theme", default: "system") {
        case "light": return .light
        case "dark": return .dark
        default: return nil
        }
    }

    public var body: some View {
        NavigationSplitView {
            List(WorkspaceSection.allCases, selection: $store.selectedSection) { section in
                sidebarLabel(section)
                    .tag(section)
                    .accessibilityIdentifier("workspace.section.\(section.rawValue)")
            }
            // 原生选择与操作继续由 List 管理，选中内容面在标签内统一绘制。
            #if os(iOS)
            .tint(AppleSemanticColor.actionFill)
            #endif
            .navigationTitle("蓍蔡")
            #if os(macOS)
            .navigationSplitViewColumnWidth(min: 190, ideal: 220, max: 280)
            #endif
        } detail: {
            NavigationStack {
                sectionView
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("workspace.screen.\(store.selectedSection?.rawValue ?? WorkspaceSection.generator.rawValue)")
                    .navigationTitle(store.selectedSection?.title ?? "蓍蔡")
                    .toolbar { workspaceToolbar }
            }
        }
        .task { await store.start() }
        .onAppear {
            #if DEBUG
            guard ProcessInfo.processInfo.environment["SHICAI_UI_TEST_FIXTURE"] != "1" else { return }
            #endif
            if let section = WorkspaceSection(rawValue: restoredSection) { store.selectedSection = section }
        }
        .onChange(of: store.selectedSection) { section in
            if let section { restoredSection = section.rawValue }
            Task {
                if section == .imports { await store.loadImports() }
                if section == .backgrounds { await store.loadBackgrounds() }
                if section == .feedback { await store.loadFeedback() }
            }
        }
        .alert("操作未完成", isPresented: Binding(
            get: { !store.errorMessage.isEmpty },
            set: { if !$0 { store.dismissError() } }
        )) {
            Button("好", role: .cancel) { store.dismissError() }
        } message: {
            Text(store.errorMessage)
        }
        .sheet(isPresented: $showingGlobalSearch) { GlobalSearchView() }
        .tint(AppleSemanticColor.actionText)
        .toggleStyle(AppleToggleStyle())
        .labeledContentStyle(AppleLabeledContentStyle())
        .preferredColorScheme(preferredColorScheme)
        .accessibilityIdentifier("workspace.root")
        .modifier(NativeTestAccessibilityEnvironment())
    }

    @ViewBuilder
    private func sidebarLabel(_ section: WorkspaceSection) -> some View {
        #if os(iOS)
        // 自然测量标题只覆盖真实字形区域；List 保留原生选择、导航和辅助功能状态。
        let selected = store.selectedSection == section
        Label {
            AppleReadableText(verbatim: section.title, color: selected ? .white : .primary)
        } icon: {
            Image(systemName: section.systemImage)
                .foregroundStyle(selected ? .white : AppleSemanticColor.actionText)
        }
        // 原生侧栏失焦时选中面可能变灰，文字与实心面必须使用同一个选择状态。
        .padding(.horizontal, 16).padding(.vertical, 10)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .background(selected ? AppleSemanticColor.actionFill : .clear, in: RoundedRectangle(cornerRadius: 10))
        .contentShape(Rectangle())
        .listRowInsets(EdgeInsets())
        .listRowBackground(Color.clear)
        #else
        Label(section.title, systemImage: section.systemImage)
        #endif
    }

    @ViewBuilder
    private var sectionView: some View {
        switch store.selectedSection ?? .generator {
        case .generator: GeneratorView()
        case .materials: MaterialsView()
        case .quotes: QuotesView()
        case .history: HistoryView()
        case .memory: MemoryView()
        case .feedback: FeedbackAppleView()
        case .imports: ImportsView()
        case .backgrounds: BackgroundsView()
        case .bazi: BaziView()
        case .settings: SettingsView()
        }
    }

    @ToolbarContentBuilder
    private var workspaceToolbar: some ToolbarContent {
        ToolbarItem(placement: .principal) {
            Picker("素材库", selection: Binding(
                get: { store.selectedGroupID },
                set: { value in Task { await store.selectGroup(value) } }
            )) {
                Text("全部素材库").tag(nil as Int?)
                ForEach(store.snapshot.groups) { group in
                    Text(group.name).tag(Optional(group.id))
                }
            }
            .pickerStyle(.menu)
            .frame(maxWidth: 240)
        }
        ToolbarItemGroup(placement: .primaryAction) {
            if store.isBusy { ProgressView().controlSize(.small) }
            Button {
                showingGlobalSearch = true
            } label: {
                Label("全局搜索", systemImage: "magnifyingglass")
            }
            .keyboardShortcut("k", modifiers: .command)
            .help("全局搜索（⌘K）")
            Button {
                Task { try? await store.reload() }
            } label: {
                Label("刷新", systemImage: "arrow.clockwise")
            }
            .help("刷新当前工作区")
        }
    }
}

public struct AppleSettingsSceneView: View {
    @EnvironmentObject private var store: WorkspaceStore

    public init() {}

    private var preferredColorScheme: ColorScheme? {
        switch store.snapshot.settings.string("theme", default: "system") {
        case "light": return .light
        case "dark": return .dark
        default: return nil
        }
    }

    public var body: some View {
        NavigationStack {
            SettingsView()
                .navigationTitle("设置")
        }
        .tint(AppleSemanticColor.actionText)
        .toggleStyle(AppleToggleStyle())
        .labeledContentStyle(AppleLabeledContentStyle())
        .preferredColorScheme(preferredColorScheme)
        .modifier(NativeTestAccessibilityEnvironment())
        .task { await store.start() }
    }
}

private struct GlobalSearchView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    private func indexStatusLabel(_ index: SearchIndexOverview) -> String {
        if !index.enabled { return "模型检索已关闭" }
        if index.status == "ready" { return "索引就绪" }
        if index.status == "indexing" { return "正在索引" }
        if index.status == "degraded" { return "索引降级" }
        if index.status == "error" { return "索引异常" }
        return "索引待命"
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                if let index = store.searchIndexOverview {
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(indexStatusLabel(index)).font(.subheadline).fontWeight(.semibold)
                            Text(index.pendingCount > 0 ? "\(index.pendingCount) 个分块待处理" : "\(index.documentCount) 篇文档 · \(index.embeddingCount) 个模型向量")
                                .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                            if !index.lastError.isEmpty { Text(index.lastError).font(.caption).foregroundStyle(AppleSemanticColor.danger).accessibleLineLimit(2) }
                        }
                        Spacer()
                        Button {
                            Task {
                                if index.status == "indexing" { await store.loadSearchIndexStatus() }
                                else { await store.rebuildSearchIndex() }
                            }
                        } label: {
                            Label(index.status == "indexing" ? "刷新状态" : "重建索引", systemImage: "arrow.clockwise")
                        }
                        .disabled(store.isBusy || !index.enabled)
                    }
                    .padding(.horizontal).padding(.vertical, 10)
                    Divider()
                }
                Group {
                    if query.isEmpty || store.globalSearchGroups.flatMap(\.items).isEmpty {
                        EmptyState(title: query.isEmpty ? "搜索整个工作区" : "没有匹配结果", systemImage: "magnifyingglass", detail: "支持素材、语录、历史、导入任务和标签。")
                    } else {
                        List {
                            ForEach(store.globalSearchGroups.filter { !$0.items.isEmpty }) { group in
                                Section(group.label) {
                                    ForEach(group.items) { result in
                                        Button {
                                            Task { await store.openSearchResult(result); dismiss() }
                                        } label: {
                                            VStack(alignment: .leading, spacing: 4) {
                                                Text(result.title).font(.headline)
                                                if !result.subtitle.isEmpty { Text(result.subtitle).font(.caption).foregroundStyle(AppleSemanticColor.secondaryText) }
                                                if !result.snippet.isEmpty { Text(result.snippet).accessibleLineLimit(2).foregroundStyle(AppleSemanticColor.secondaryText) }
                                            }.contentShape(Rectangle())
                                        }.buttonStyle(.plain)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .appleSearchable(text: $query, placement: .toolbar, prompt: "搜索内容或输入筛选语法")
            .onSubmit(of: [.text, .search]) { Task { await store.globalSearch(query) } }
            .onChange(of: query) { value in
                store.cancelGlobalSearch(clearResults: value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .navigationTitle("全局搜索")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } } }
        }
        .task { await store.loadSearchIndexStatus() }
        .onDisappear { store.cancelGlobalSearch() }
        #if os(macOS)
        .frame(minWidth: 620, minHeight: 520)
        #endif
    }
}

private struct GeneratorView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @State private var showingSavePreset = false
    @State private var showingPresentation = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                GroupBox("生成规则") {
                    AppleInlineForm {
                        Stepper("数量：\(store.generationCount)", value: $store.generationCount, in: 1...10_000)
                        Toggle("允许重复", isOn: $store.allowRepeat)
                        AppleInlinePicker("输出格式", selection: $store.generationOutputFormat) {
                            Text("逐行").tag("lines")
                            Text("逗号").tag("comma")
                            Text("空格").tag("space")
                            Text("制表符").tag("tab")
                            Text("Markdown 表格").tag("table")
                            Text("自定义模板").tag("template")
                        }
                        if store.generationOutputFormat == "template" {
                            IsolatedTextField(title: "输出模板", text: $store.generationOutputTemplate)
                            Text("可使用 {序号} 和 {内容}").font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                        }
                        if !["table", "template"].contains(store.generationOutputFormat) {
                            Toggle("包含序号", isOn: $store.generationIncludeIndex)
                        }
                        IsolatedTextField(title: "随机种子（可选）", text: $store.randomSeed)
                        DisclosureGroup("来源、筛选与公平性") {
                            AppleInlinePicker("生成来源", selection: $store.generationSourceKind) {
                                Text("当前素材库").tag("group")
                                Text("整个分类（含全部子分类）").tag("category")
                                Text("自定义任意素材库").tag("custom")
                            }
                            if store.generationSourceKind == "category" {
                                AppleInlinePicker("选择分类", selection: $store.selectedGenerationCategoryID) {
                                    Text("未分类").tag(nil as Int?)
                                    ForEach(store.snapshot.categories) { category in
                                        Text(store.categoryPath(category.id)).tag(Optional(category.id))
                                    }
                                }
                            }
                            if store.generationSourceKind == "custom" {
                                ForEach(store.snapshot.categories) { category in
                                    let categoryGroupIDs = store.groupIDs(in: category.id)
                                    let directGroupIDs = Set(store.snapshot.groups.filter { $0.categoryID == category.id }.map(\.id))
                                    DisclosureGroup("\(store.categoryPath(category.id)) · \(categoryGroupIDs.count) 个") {
                                        HStack {
                                            Button("全选此分类") { store.selectCategoryGroups(category.id, selected: true) }
                                            Button("清除此分类") { store.selectCategoryGroups(category.id, selected: false) }
                                        }
                                        ForEach(store.snapshot.groups.filter { directGroupIDs.contains($0.id) }) { group in
                                            Toggle(group.name, isOn: Binding(
                                                get: { store.selectedMixedGroupIDs.contains(group.id) },
                                                set: { selected in
                                                    if selected { store.selectedMixedGroupIDs.insert(group.id) }
                                                    else { store.selectedMixedGroupIDs.remove(group.id) }
                                                }
                                            ))
                                        }
                                    }
                                }
                                let unclassifiedGroupIDs = store.groupIDs(in: nil)
                                if !unclassifiedGroupIDs.isEmpty {
                                    DisclosureGroup("未分类 · \(unclassifiedGroupIDs.count) 个") {
                                        HStack {
                                            Button("全选") { store.selectCategoryGroups(nil, selected: true) }
                                            Button("清除") { store.selectCategoryGroups(nil, selected: false) }
                                        }
                                        ForEach(store.snapshot.groups.filter { unclassifiedGroupIDs.contains($0.id) }) { group in
                                            Toggle(group.name, isOn: Binding(
                                                get: { store.selectedMixedGroupIDs.contains(group.id) },
                                                set: { selected in
                                                    if selected { store.selectedMixedGroupIDs.insert(group.id) }
                                                    else { store.selectedMixedGroupIDs.remove(group.id) }
                                                }
                                            ))
                                        }
                                    }
                                }
                            }
                            AppleInlinePicker("权重方式", selection: $store.randomWeightMode) {
                                Text("按素材权重").tag("item")
                                Text("等概率").tag("equal")
                                Text("按素材库比例").tag("groupRatio")
                            }
                            if store.randomWeightMode == "groupRatio", store.generationSourceKind == "custom" {
                                ForEach(store.snapshot.groups.filter { store.selectedMixedGroupIDs.contains($0.id) }) { group in
                                    LabeledContent("\(group.name) 比例") {
                                        Text((store.randomGroupRatios[group.id] ?? 1).formatted(.number.precision(.fractionLength(1))))
                                        IsolatedSlider(value: Binding(
                                            get: { store.randomGroupRatios[group.id] ?? 1 },
                                            set: { store.randomGroupRatios[group.id] = $0 }
                                        ), range: 0.1...100, step: 0.1).frame(maxWidth: 220)
                                    }
                                }
                            }
                            IsolatedTextField(title: "标签筛选（逗号分隔）", text: $store.randomTagFilter)
                            AppleInlinePicker("素材类型", selection: $store.randomTypeFilter) {
                                Text("全部类型").tag("")
                                Text("文本").tag("text")
                                Text("图片").tag("image")
                                Text("图集").tag("gallery")
                                Text("混合").tag("mixed")
                            }
                            AppleInlinePicker("公平策略", selection: $store.randomFairnessMode) {
                                Text("纯随机").tag("off")
                                Text("冷却").tag("cooldown")
                                Text("近期降权").tag("decay")
                                Text("长期保底").tag("pity")
                                Text("均衡").tag("balanced")
                            }
                            if store.randomFairnessMode != "off" {
                                Stepper("冷却轮次：\(store.randomCooldownRounds)", value: $store.randomCooldownRounds, in: 0...200)
                                LabeledContent("近期惩罚") {
                                    Text(store.randomRecentPenalty, format: .percent.precision(.fractionLength(0)))
                                    IsolatedSlider(value: $store.randomRecentPenalty, range: 0...0.95, step: 0.05).frame(maxWidth: 220)
                                }
                                Stepper("保底轮次：\(store.randomPityAfterMisses)", value: $store.randomPityAfterMisses, in: 1...10_000)
                                LabeledContent("久未命中加成") {
                                    Text(store.randomLongMissedBoost.formatted(.number.precision(.fractionLength(1))))
                                    IsolatedSlider(value: $store.randomLongMissedBoost, range: 0...10, step: 0.1).frame(maxWidth: 220)
                                }
                                LabeledContent("最大加成") {
                                    Text(store.randomMaxBoost.formatted(.number.precision(.fractionLength(1))))
                                    IsolatedSlider(value: $store.randomMaxBoost, range: 1...100, step: 0.5).frame(maxWidth: 220)
                                }
                            }
                            Toggle("排除上次结果", isOn: $store.excludePreviousResult)
                            if store.excludePreviousResult {
                                AppleInlinePicker("排除依据", selection: $store.randomExcludeScope) {
                                    Text("按素材").tag("itemId")
                                    Text("按内容").tag("uniqueKey")
                                    Text("素材或内容").tag("both")
                                }
                            }
                            Stepper("排除最近历史：\(store.recentHistoryExcludeCount) 轮", value: $store.recentHistoryExcludeCount, in: 0...50)
                        }
                        AppleAdaptiveRow {
                            Button("生成", systemImage: "wand.and.stars") {
                                Task { await store.generate() }
                            }
                            .buttonStyle(ApplePrimaryButtonStyle())
                            .keyboardShortcut(.return, modifiers: .command)
                            .disabled(store.isBusy || store.snapshot.groups.isEmpty || (store.generationSourceKind == "custom" && store.selectedMixedGroupIDs.isEmpty) || (store.generationSourceKind == "category" && store.groupIDs(in: store.selectedGenerationCategoryID).isEmpty))
                            Menu("预设", systemImage: "slider.horizontal.3") {
                                ForEach(store.snapshot.presets) { preset in
                                    Button(preset.name) { store.applyPreset(preset) }
                                    Button("删除 \(preset.name)", systemImage: "trash", role: .destructive) { Task { await store.deletePreset(preset) } }
                                }
                                if !store.snapshot.presets.isEmpty { Divider() }
                                Button("保存当前规则…", systemImage: "plus") { showingSavePreset = true }
                            }
                        }
                    }
                }

                GroupBox("结果") {
                    if store.generationValues.isEmpty {
                        EmptyState(title: "尚未生成", systemImage: "sparkles", detail: "选择素材库并设置数量，然后开始生成。")
                    } else {
                        LazyVStack(alignment: .leading, spacing: 0) {
                            ForEach(store.generationValues.indices, id: \.self) { index in
                                let item = IndexedText(index: index, value: store.generationValues[index])
                                HStack(alignment: .firstTextBaseline, spacing: 12) {
                                    Text("\(item.index + 1)").foregroundStyle(AppleSemanticColor.secondaryText).monospacedDigit()
                                    Text(item.value).textSelection(.enabled)
                                    Spacer(minLength: 0)
                                }
                                .padding(.vertical, 8)
                                if item.index < store.generationValues.count - 1 { Divider() }
                            }
                        }
                        .padding(.horizontal, 4)
                        Divider()
                        HStack {
                            Button("展示", systemImage: "rectangle.inset.filled.and.person.filled") {
                                showingPresentation = true
                            }
                            .keyboardShortcut("p", modifiers: [.command, .shift])
                            Spacer()
                            ShareLink(item: store.formattedGenerationResult) { Label("共享", systemImage: "square.and.arrow.up") }
                        }.padding(.top, 8)
                    }
                }
            }
            .padding()
            .frame(maxWidth: 900, alignment: .topLeading)
        }
        .sheet(isPresented: $showingSavePreset) { SavePresetSheet() }
        .platformFullScreenCover(isPresented: $showingPresentation) { ResultPresentationView() }
        .onChange(of: store.generationSourceKind) { kind in
            if kind == "custom", store.selectedMixedGroupIDs.isEmpty, let selectedGroupID = store.selectedGroupID {
                store.selectedMixedGroupIDs.insert(selectedGroupID)
            }
        }
    }
}

private struct SavePresetSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""

    var body: some View {
        NavigationStack {
            Form { TextField("预设名称", text: $name) }
                .formStyle(.grouped).navigationTitle("保存生成预设")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("保存") { Task { await store.savePreset(name: name); dismiss() } }
                            .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
        }.platformSheetFrame(minWidth: 380, minHeight: 180)
    }
}

private struct MaterialsView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @State private var editorItem: MaterialItem?
    @State private var showingAddItems = false
    @State private var showingLibraryFiles = false
    @State private var showingAddGroup = false
    @State private var managedGroup: MaterialGroup?
    @State private var selectedItemIDs: Set<Int> = []
    @State private var isSelecting = false
    @State private var showingBatchMove = false
    @State private var showingBatchNewGroup = false
    @State private var showingBatchWeight = false
    @State private var showingBatchReplace = false
    @State private var confirmingBatchDelete = false
    @State private var showingLibraryOrganizer = false
    @State private var showingTagCenter = false
    @State private var materialSearchDraft = ""

    private var selectedGroup: MaterialGroup? {
        store.snapshot.groups.first { $0.id == store.selectedGroupID }
    }

    private var visibleMaterials: [MaterialItem] {
        store.materialsMatching(materialSearchDraft)
    }

    var body: some View {
        Group {
            if visibleMaterials.isEmpty {
                EmptyState(title: "没有素材", systemImage: "square.stack.3d.up", detail: "添加文本素材或切换到其他素材库。")
            } else {
                List(visibleMaterials) { item in
                    Button {
                        if isSelecting {
                            if selectedItemIDs.contains(item.id) { selectedItemIDs.remove(item.id) }
                            else { selectedItemIDs.insert(item.id) }
                        } else {
                            editorItem = item
                        }
                    } label: {
                        HStack(spacing: 12) {
                            if isSelecting {
                                Image(systemName: selectedItemIDs.contains(item.id) ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(selectedItemIDs.contains(item.id) ? AppleSemanticColor.actionText : Color.secondary)
                                    .accessibilityHidden(true)
                            }
                            VStack(alignment: .leading, spacing: 5) {
                            HStack {
                                if item.pinned { Image(systemName: "pin.fill").foregroundStyle(AppleSemanticColor.warning) }
                                if item.favorite { Image(systemName: "star.fill").foregroundStyle(AppleSemanticColor.warning) }
                                Text(item.title.isEmpty ? item.value : item.title).accessibleLineLimit(2)
                                Spacer()
                                Text(item.type).foregroundStyle(AppleSemanticColor.secondaryText).font(.caption)
                            }
                            if !item.title.isEmpty { Text(item.value).foregroundStyle(AppleSemanticColor.secondaryText).accessibleLineLimit(2) }
                            if !item.tags.isEmpty {
                                Text(item.tags.map { "#\($0)" }.joined(separator: "  "))
                                    .font(.caption)
                                    .foregroundStyle(AppleSemanticColor.secondaryText)
                            }
                            }
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(isSelecting ? "选择 \(item.title.isEmpty ? item.value : item.title)" : (item.title.isEmpty ? item.value : item.title))
                    .accessibilityValue(isSelecting && selectedItemIDs.contains(item.id) ? "已选择" : "")
                    .contextMenu {
                        if !isSelecting {
                            Button("编辑", systemImage: "pencil") { editorItem = item }
                            Button("移到回收站", systemImage: "trash", role: .destructive) {
                                Task { await store.deleteMaterial(item) }
                            }
                        }
                    }
                    .task { await store.loadMoreMaterialsIfNeeded(after: item) }
                }
            }
        }
        .isolatedSearchable(text: $materialSearchDraft, prompt: "搜索素材", onDebounced: { query in
            store.materialSearch = query
        })
        .onAppear { materialSearchDraft = store.materialSearch }
        .onDisappear { store.cancelMaterialSearch() }
        .onChange(of: store.materialSearch) { query in
            if query != materialSearchDraft { materialSearchDraft = query }
        }
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                if isSelecting {
                    Button("完成") { isSelecting = false; selectedItemIDs.removeAll() }
                    Menu("批量操作", systemImage: "checklist") {
                        Button("启用", systemImage: "checkmark.circle") { Task { await store.batchSetMaterials(selectedItemIDs, enabled: true) } }
                        Button("停用", systemImage: "pause.circle") { Task { await store.batchSetMaterials(selectedItemIDs, enabled: false) } }
                        Button("设置权重…", systemImage: "dial.medium") { showingBatchWeight = true }
                        Button("查找并替换…", systemImage: "text.magnifyingglass") { showingBatchReplace = true }
                        Divider()
                        Button("移动到素材库…", systemImage: "folder") { showingBatchMove = true }
                        Button("移动到新素材库…", systemImage: "folder.badge.plus") { showingBatchNewGroup = true }
                        Divider()
                        Button("移到回收站", systemImage: "trash", role: .destructive) { confirmingBatchDelete = true }
                    }.disabled(selectedItemIDs.isEmpty)
                } else {
                    Menu("素材库与选择", systemImage: "ellipsis.circle") {
                        Button("选择素材", systemImage: "checkmark.circle") { isSelecting = true }
                            .disabled(visibleMaterials.isEmpty)
                        Divider()
                        Button("新建素材库", systemImage: "folder.badge.plus") { showingAddGroup = true }
                        Button("管理当前素材库", systemImage: "folder") { managedGroup = selectedGroup }
                            .disabled(selectedGroup == nil)
                        Button("素材库分类", systemImage: "folder.badge.gearshape") { showingLibraryOrganizer = true }
                        Button("标签与自动规则", systemImage: "tag") { showingTagCenter = true }
                    }
                    Button("文件保存", systemImage: "folder") { showingLibraryFiles = true }
                        .disabled(store.selectedGroupID == nil)
                    Button("添加素材", systemImage: "plus") { showingAddItems = true }
                        .disabled(store.selectedGroupID == nil)
                }
            }
        }
        .sheet(item: $editorItem) { item in MaterialEditor(item: item) }
        .sheet(isPresented: $showingAddItems) { AddMaterialsSheet() }
        .sheet(isPresented: $showingLibraryFiles) {
            if let groupID = store.selectedGroupID { LibraryFilesSheet(groupID: groupID) }
        }
        .sheet(isPresented: $showingAddGroup) { AddGroupSheet() }
        .sheet(item: $managedGroup) { group in GroupManagementSheet(group: group) }
        .sheet(isPresented: $showingBatchMove) { BatchMoveSheet(ids: selectedItemIDs) }
        .sheet(isPresented: $showingBatchNewGroup) { BatchNewGroupSheet(ids: selectedItemIDs) }
        .sheet(isPresented: $showingBatchWeight) { BatchWeightSheet(ids: selectedItemIDs) }
        .sheet(isPresented: $showingBatchReplace) { BatchReplaceSheet(ids: selectedItemIDs) }
        .sheet(isPresented: $showingLibraryOrganizer) { LibraryOrganizerSheet() }
        .sheet(isPresented: $showingTagCenter) { TagCenterSheet() }
        .confirmationDialog("将 \(selectedItemIDs.count) 条素材移到回收站？", isPresented: $confirmingBatchDelete, titleVisibility: .visible) {
            Button("移到回收站", role: .destructive) { Task { await store.batchDeleteMaterials(selectedItemIDs); selectedItemIDs.removeAll() } }
            Button("取消", role: .cancel) {}
        }
        .onChange(of: store.snapshot.materials.map(\.id)) { availableIDs in
            selectedItemIDs.formIntersection(availableIDs)
        }
    }
}

private struct MaterialEditor: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let item: MaterialItem
    @State private var title: String
    @State private var value: String
    @State private var enabled: Bool
    @State private var weight: Double
    @State private var note: String
    @State private var favorite: Bool
    @State private var pinned: Bool
    @State private var autoDeduplicate = true
    @State private var keepAssetIDs: [Int] = []
    @State private var newImages: [MaterialImageUpload] = []
    @State private var showingImageImporter = false
    @State private var selectedAsset: MaterialAsset?
    @State private var imageImportError = ""
    @State private var initializedAssets = false
    @State private var showingVersions = false

    init(item: MaterialItem) {
        self.item = item
        _title = State(initialValue: item.title)
        _value = State(initialValue: ["image", "gallery"].contains(item.type) ? "" : item.value)
        _enabled = State(initialValue: item.enabled)
        _weight = State(initialValue: item.weight)
        _note = State(initialValue: item.note)
        _favorite = State(initialValue: item.favorite)
        _pinned = State(initialValue: item.pinned)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("内容") {
                    TextField("标题（可选）", text: $title)
                    // 编辑器单独命名，辅助功能聚焦时不依赖前一行分组标题。
                    TextEditor(text: $value).frame(minHeight: 150).accessibilityLabel("素材内容")
                }
                Section("图片") {
                    if store.materialDetail?.item.id != item.id {
                        ProgressView("正在读取素材详情…")
                    } else {
                        ForEach(existingAssets.filter { keepAssetIDs.contains($0.id) }) { asset in
                            HStack(spacing: 12) {
                                MaterialAssetThumbnail(asset: asset)
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(asset.fileName).accessibleLineLimit(1)
                                    Text(ByteCountFormatter.string(fromByteCount: Int64(asset.fileSize), countStyle: .file))
                                        .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                                }
                                Spacer()
                                Button("预览", systemImage: "eye") { selectedAsset = asset }.labelStyle(.iconOnly)
                                Button("移除", systemImage: "xmark.circle.fill", role: .destructive) {
                                    keepAssetIDs.removeAll { $0 == asset.id }
                                }.labelStyle(.iconOnly)
                            }
                        }
                        ForEach(newImages) { image in
                            HStack(spacing: 12) {
                                MaterialUploadThumbnail(image: image)
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(image.fileName).accessibleLineLimit(1)
                                    Text(ByteCountFormatter.string(fromByteCount: Int64(image.data.count), countStyle: .file))
                                        .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                                }
                                Spacer()
                                Button("移除", systemImage: "xmark.circle.fill", role: .destructive) {
                                    newImages.removeAll { $0.id == image.id }
                                }.labelStyle(.iconOnly)
                            }
                        }
                        HStack {
                            Button("添加图片", systemImage: "photo.badge.plus") { showingImageImporter = true }
                            if keepAssetIDs.count < existingAssets.count {
                                Button("撤销移除") { keepAssetIDs = existingAssets.map(\.id) }
                            }
                        }
                    }
                }
                Section("状态") {
                    Toggle("启用", isOn: $enabled)
                    Toggle("收藏", isOn: $favorite)
                    Toggle("置顶", isOn: $pinned)
                    HStack { Text("权重"); Slider(value: $weight, in: 0...100).accessibilityLabel("素材权重").accessibilityValue(weight.formatted(.number.precision(.fractionLength(1)))); Text(weight.formatted(.number.precision(.fractionLength(1)))).monospacedDigit() }
                    Toggle("防止与当前素材库重复", isOn: $autoDeduplicate)
                }
                Section("备注") { TextEditor(text: $note).frame(minHeight: 80).accessibilityLabel("素材备注") }
            }
            .formStyle(.grouped)
            .navigationTitle("编辑素材")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .primaryAction) { Button("版本", systemImage: "clock.arrow.circlepath") { showingVersions = true } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") {
                        Task {
                            await store.updateComplexMaterial(
                                item, title: title, text: value, enabled: enabled, weight: weight,
                                keepAssetIDs: keepAssetIDs, newImages: newImages, autoDeduplicate: autoDeduplicate,
                                note: note, favorite: favorite, pinned: pinned
                            )
                            if store.errorMessage.isEmpty { dismiss() }
                        }
                    }
                    .disabled(
                        store.materialDetail?.item.id != item.id
                            || (value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && keepAssetIDs.isEmpty && newImages.isEmpty)
                    )
                }
            }
        }
        .platformSheetFrame(minWidth: 440, minHeight: 360)
        .task { await store.loadMaterialDetail(item) }
        .onChange(of: store.materialDetail?.assets.map(\.id)) { ids in
            guard !initializedAssets, let ids else { return }
            keepAssetIDs = ids
            initializedAssets = true
        }
        .sheet(isPresented: $showingVersions) { MaterialVersionsSheet(item: item) }
        .sheet(item: $selectedAsset) { asset in MaterialAssetPreview(asset: asset) }
        .fileImporter(isPresented: $showingImageImporter, allowedContentTypes: [.image], allowsMultipleSelection: true) { result in
            Task {
                guard case .success(let urls) = result else { return }
                let imported = await readMaterialImages(urls)
                let capacity = max(0, min(120 - newImages.count, 2_000 - keepAssetIDs.count - newImages.count))
                newImages.append(contentsOf: imported.images.prefix(capacity))
                imageImportError = materialImageCapacityMessage(imported, accepted: capacity)
            }
        }
        .alert("部分图片未加入", isPresented: Binding(
            get: { !imageImportError.isEmpty }, set: { if !$0 { imageImportError = "" } }
        )) { Button("好", role: .cancel) { imageImportError = "" } } message: { Text(imageImportError) }
    }

    private var existingAssets: [MaterialAsset] {
        guard store.materialDetail?.item.id == item.id else { return [] }
        return store.materialDetail?.assets ?? []
    }
}

private struct AddMaterialsSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var mode = "batch"
    @State private var title = ""
    @State private var text = ""
    @State private var tags = ""
    @State private var images: [MaterialImageUpload] = []
    @State private var autoDeduplicate = true
    @State private var showingImageImporter = false
    @State private var imageImportError = ""

    var body: some View {
        NavigationStack {
            Form {
                Picker("添加方式", selection: $mode) {
                    Text("批量文本").tag("batch")
                    Text("图文素材").tag("complex")
                }.pickerStyle(.segmented)
                if mode == "batch" {
                    Section("每行保存为一条素材") { TextEditor(text: $text).frame(minHeight: 220).accessibilityLabel("待添加素材，每行一条") }
                } else {
                    Section("内容") {
                        TextField("标题（可选）", text: $title)
                        TextEditor(text: $text).frame(minHeight: 130).accessibilityLabel("图文素材内容")
                        TextField("标签（逗号分隔）", text: $tags)
                    }
                    Section("图片") {
                        ForEach(images) { image in
                            HStack(spacing: 12) {
                                MaterialUploadThumbnail(image: image)
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(image.fileName).accessibleLineLimit(1)
                                    Text(ByteCountFormatter.string(fromByteCount: Int64(image.data.count), countStyle: .file))
                                        .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                                }
                                Spacer()
                                Button("移除", systemImage: "xmark.circle.fill", role: .destructive) {
                                    images.removeAll { $0.id == image.id }
                                }.labelStyle(.iconOnly)
                            }
                        }
                        Button("选择图片", systemImage: "photo.badge.plus") { showingImageImporter = true }
                            .disabled(images.count >= 120)
                    }
                    Section { Toggle("自动跳过重复内容", isOn: $autoDeduplicate) }
                }
            }
            .formStyle(.grouped)
            .navigationTitle("添加素材")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("添加") {
                        Task {
                            if mode == "batch" {
                                await store.addMaterials(text)
                            } else {
                                await store.addComplexMaterial(
                                    title: title, text: text, tags: materialTags(tags),
                                    images: images, autoDeduplicate: autoDeduplicate
                                )
                            }
                            if store.errorMessage.isEmpty { dismiss() }
                        }
                    }
                    .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && (mode == "batch" || images.isEmpty))
                }
            }
        }
        .platformSheetFrame(minWidth: 480, minHeight: 380)
        .fileImporter(isPresented: $showingImageImporter, allowedContentTypes: [.image], allowsMultipleSelection: true) { result in
            Task {
                guard case .success(let urls) = result else { return }
                let imported = await readMaterialImages(urls)
                let capacity = max(0, 120 - images.count)
                images.append(contentsOf: imported.images.prefix(capacity))
                imageImportError = materialImageCapacityMessage(imported, accepted: capacity)
            }
        }
        .alert("部分图片未加入", isPresented: Binding(
            get: { !imageImportError.isEmpty }, set: { if !$0 { imageImportError = "" } }
        )) { Button("好", role: .cancel) { imageImportError = "" } } message: { Text(imageImportError) }
    }
}

private struct MaterialAssetThumbnail: View {
    @EnvironmentObject private var store: WorkspaceStore
    let asset: MaterialAsset

    var body: some View {
        RemoteAssetImage(media: store.assetMedia, paths: [asset.thumbnailPath, asset.imagePath], revision: store.assetMediaRevision, contentMode: .fill, showsFailureMessage: false)
            .frame(width: 54, height: 54)
            .background(Color.secondary.opacity(0.08))
            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
    }
}

private struct MaterialUploadThumbnail: View {
    let image: MaterialImageUpload

    var body: some View {
        LocalImagePreview(data: image.data, sourceID: image.id.uuidString, maximumPixelSize: 192, contentMode: .fill)
        .frame(width: 54, height: 54)
        .background(Color.secondary.opacity(0.08))
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
    }
}

private struct MaterialAssetPreview: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let asset: MaterialAsset

    var body: some View {
        NavigationStack {
            RemoteAssetImage(media: store.assetMedia, paths: [asset.imagePath, asset.thumbnailPath], revision: store.assetMediaRevision)
                .padding()
            .navigationTitle(asset.fileName)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } } }
        }
        .platformSheetFrame(minWidth: 720, minHeight: 600)
    }
}

private struct MaterialImageImportResult: Sendable {
    let images: [MaterialImageUpload]
    let message: String
}

private let materialImageMaximumBytes = 10 * 1_024 * 1_024
private let materialImageMaximumTotalBytes = max(
    materialImageMaximumBytes,
    min(1_024 * 1_024 * 1_024, Int(ProcessInfo.processInfo.environment["SHICAI_IMAGE_IMPORT_MAX_TOTAL_BYTES"] ?? "") ?? 256 * 1_024 * 1_024)
)

private func readMaterialImages(_ urls: [URL]) async -> MaterialImageImportResult {
    await Task.detached(priority: .userInitiated) {
        var images: [MaterialImageUpload] = []
        var rejected: [String] = []
        var totalBytes = 0
        if urls.count > 120 { rejected.append("一次最多选择 120 张图片") }
        for url in urls.prefix(120) {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            guard let mimeType = materialImageMIME(url) else {
                rejected.append("\(url.lastPathComponent)：只支持 JPEG、PNG、WebP 和 GIF")
                continue
            }
            if let values = try? url.resourceValues(forKeys: [.fileSizeKey]),
               let fileSize = values.fileSize,
               fileSize > materialImageMaximumBytes {
                rejected.append("\(url.lastPathComponent)：超过 10 MB")
                continue
            }
            do {
                let data = try Data(contentsOf: url, options: .mappedIfSafe)
                guard !data.isEmpty else { rejected.append("\(url.lastPathComponent)：文件为空"); continue }
                guard data.count <= materialImageMaximumBytes else {
                    rejected.append("\(url.lastPathComponent)：超过 10 MB")
                    continue
                }
                guard totalBytes + data.count <= materialImageMaximumTotalBytes else {
                    rejected.append("\(url.lastPathComponent)：超过本次导入总容量上限")
                    continue
                }
                images.append(MaterialImageUpload(fileName: url.lastPathComponent, mimeType: mimeType, data: data))
                totalBytes += data.count
            } catch {
                rejected.append("\(url.lastPathComponent)：无法读取")
            }
        }
        let message = rejected.prefix(8).joined(separator: "\n") + (rejected.count > 8 ? "\n其他 \(rejected.count - 8) 个文件也未加入" : "")
        return MaterialImageImportResult(images: images, message: message)
    }.value
}

func readScopedFileData(_ url: URL, maximumBytes: Int) async -> Data? {
    await Task.detached(priority: .userInitiated) {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        if let values = try? url.resourceValues(forKeys: [.fileSizeKey]),
           let fileSize = values.fileSize,
           fileSize > maximumBytes {
            return nil
        }
        guard let data = try? Data(contentsOf: url, options: .mappedIfSafe), !data.isEmpty else { return nil }
        return data.count <= maximumBytes ? data : nil
    }.value
}

private struct MaterialDocumentImportResult: Sendable {
    let data: Data
    let message: String
    let sourceType: String
    let text: String
}

private func readMaterialDocument(_ url: URL) async -> MaterialDocumentImportResult {
    await Task.detached(priority: .userInitiated) {
        if let values = try? url.resourceValues(forKeys: [.fileSizeKey]),
           let fileSize = values.fileSize,
           fileSize > 64 * 1_024 * 1_024 {
            return MaterialDocumentImportResult(data: Data(), message: "\(url.lastPathComponent)：文件超过 64 MB", sourceType: "", text: "")
        }
        guard let data = try? Data(contentsOf: url, options: .mappedIfSafe), !data.isEmpty else {
            return MaterialDocumentImportResult(data: Data(), message: "\(url.lastPathComponent)：文件为空或无法读取", sourceType: "", text: "")
        }
        if url.pathExtension.lowercased() == "pdf" {
            #if canImport(PDFKit)
            guard let text = PDFDocument(data: data)?.string, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                return MaterialDocumentImportResult(data: Data(), message: "\(url.lastPathComponent)：没有可提取的文本", sourceType: "", text: "")
            }
            return MaterialDocumentImportResult(data: data, message: "", sourceType: "pdf", text: text)
            #else
            return MaterialDocumentImportResult(data: Data(), message: "当前系统不支持 PDF 文本提取", sourceType: "", text: "")
            #endif
        }
        guard let text = String(data: data, encoding: .utf8) else {
            return MaterialDocumentImportResult(data: Data(), message: "\(url.lastPathComponent)：文本编码不是 UTF-8", sourceType: "", text: "")
        }
        let sourceType = url.pathExtension.lowercased() == "md" ? "markdown" : "text"
        return MaterialDocumentImportResult(data: data, message: "", sourceType: sourceType, text: text)
    }.value
}

private func materialImageMIME(_ url: URL) -> String? {
    switch url.pathExtension.lowercased() {
    case "jpg", "jpeg": return "image/jpeg"
    case "png": return "image/png"
    case "webp": return "image/webp"
    case "gif": return "image/gif"
    default: return nil
    }
}

private func materialImageCapacityMessage(_ result: MaterialImageImportResult, accepted: Int) -> String {
    var messages = result.message.isEmpty ? [] : [result.message]
    if result.images.count > accepted {
        messages.append("另有 \(result.images.count - accepted) 张超过单次 120 张或单条素材 2,000 张的上限")
    }
    return messages.joined(separator: "\n")
}

func materialTags(_ value: String) -> [String] {
    Array(Set(value.components(separatedBy: CharacterSet(charactersIn: ",，、;； \n\t"))
        .map { $0.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "#", with: "") }
        .filter { !$0.isEmpty })).sorted()
}

private struct AddGroupSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var categoryID: Int?

    var body: some View {
        NavigationStack {
            Form {
                TextField("素材库名称", text: $name)
                Picker("分类", selection: $categoryID) {
                    Text("未分类").tag(nil as Int?)
                    ForEach(store.snapshot.categories) { category in
                        Text(store.categoryPath(category.id)).tag(Optional(category.id))
                    }
                }
            }
                .formStyle(.grouped)
                .navigationTitle("新建素材库")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("创建") { Task { await store.createGroup(name: name, categoryID: categoryID); dismiss() } }
                            .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
        }
        .platformSheetFrame(minWidth: 380, minHeight: 180)
    }
}

private struct HistoryView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @State private var detailHistory: GenerationHistory?
    @State private var confirmingClear = false

    var body: some View {
        Group {
            if store.snapshot.history.isEmpty {
                EmptyState(title: "没有生成历史", systemImage: "clock.arrow.circlepath", detail: "完成一次生成后，结果会显示在这里。")
            } else {
                List(store.snapshot.history) { history in
                    Button {
                        detailHistory = history
                    } label: {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text(history.resultName.isEmpty ? (history.groupName.isEmpty ? history.sourceLabel : history.groupName) : history.resultName)
                                    .font(.headline)
                                Spacer()
                                if history.hasMedia { Image(systemName: "photo.on.rectangle") }
                                if history.favorite { Image(systemName: "star.fill").foregroundStyle(AppleSemanticColor.warning) }
                            }
                            Text(history.preview).accessibleLineLimit(3)
                            AppleAdaptiveRow {
                                // 数量与格式属于同一组元数据，大字号时日期独占下一行。
                                Text("\(history.count) 项 · \(history.outputFormat)")
                                Text(history.createdAt)
                            }.font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                        }.contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .contextMenu {
                        Button("查看完整结果", systemImage: "info.circle") { detailHistory = history }
                        Button(history.favorite ? "取消收藏" : "收藏", systemImage: history.favorite ? "star.slash" : "star") {
                            Task { await store.toggleFavorite(history) }
                        }
                        Button("移到回收站", systemImage: "trash", role: .destructive) { Task { await store.deleteHistory(history) } }
                    }
                    .task { await store.loadMoreHistoryIfNeeded(after: history) }
                }
            }
        }
        .isolatedSearchable(text: $store.historySearch, prompt: "搜索结果、名称或格式", onSearch: {
            Task { await store.loadHistory() }
        })
        .onChange(of: store.historySearch) { query in
            if query.isEmpty { Task { await store.loadHistory() } }
        }
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                Menu("历史筛选", systemImage: "line.3.horizontal.decrease.circle") {
                    Toggle("只看收藏", isOn: $store.historyFavoriteOnly)
                    Picker("排序", selection: $store.historySortMode) {
                        Text("最新优先").tag("newest")
                        Text("最早优先").tag("oldest")
                        Text("数量最多").tag("count_desc")
                        Text("内容最长").tag("length_desc")
                    }
                    Divider()
                    Button("应用筛选") { Task { await store.loadHistory() } }
                }
                Button("清空当前结果", systemImage: "trash", role: .destructive) { confirmingClear = true }
                    .disabled(store.snapshot.historyTotal == 0)
            }
        }
        .sheet(item: $detailHistory) { history in
            HistoryDetailSheet(history: history)
        }
        .confirmationDialog("清空当前筛选范围内的历史？", isPresented: $confirmingClear, titleVisibility: .visible) {
            Button("移到回收站", role: .destructive) { Task { await store.clearHistory() } }
            Button("取消", role: .cancel) {}
        } message: {
            Text("将移动 \(store.snapshot.historyTotal) 条历史到回收站，并保留可撤销的操作记录。")
        }
        .task(id: "\(store.selectedGroupID ?? 0):\(store.historyFavoriteOnly):\(store.historySortMode)") { await store.loadHistory() }
    }
}

private struct HistoryDetailSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let history: GenerationHistory
    @State private var selectedAsset: HistoryAsset?

    var body: some View {
        NavigationStack {
            Group {
                if let detail = store.historyDetail {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 18) {
                            if !detail.assets.isEmpty {
                                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                                    ForEach(detail.assets) { asset in
                                        Button { selectedAsset = asset } label: {
                                            VStack(alignment: .leading, spacing: 6) {
                                                RemoteAssetImage(media: store.assetMedia, paths: [asset.thumbnailPath, asset.imagePath], revision: store.assetMediaRevision, contentMode: .fill, allowsRetry: false, showsFailureMessage: false)
                                                    .aspectRatio(4 / 3, contentMode: .fit)
                                                    .background(.quaternary)
                                                    .clipShape(RoundedRectangle(cornerRadius: 10))
                                                Text(asset.fileName).font(.caption).accessibleLineLimit(1)
                                            }
                                        }.buttonStyle(.plain)
                                        .contextMenu {
                                            Button("重新加载图片", systemImage: "arrow.clockwise") { store.reloadAssetImages() }
                                        }
                                    }
                                }
                            }
                            Text(detail.text.isEmpty ? history.preview : detail.text)
                                .frame(maxWidth: .infinity, alignment: .leading).textSelection(.enabled)
                        }.padding()
                    }
                } else {
                    ProgressView("载入完整历史…")
                }
            }
            .navigationTitle(history.resultName.isEmpty ? (history.groupName.isEmpty ? "生成结果" : history.groupName) : history.resultName)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } }
                if let text = store.historyDetail?.text, !text.isEmpty {
                    ToolbarItem(placement: .confirmationAction) { ShareLink(item: text) }
                }
            }
            .task(id: history.id) { await store.loadHistoryDetail(history) }
            .sheet(item: $selectedAsset) { asset in HistoryAssetPreview(asset: asset) }
        }.platformSheetFrame(minWidth: 620, minHeight: 520)
    }
}

private struct HistoryAssetPreview: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let asset: HistoryAsset
    var body: some View {
        NavigationStack {
            RemoteAssetImage(media: store.assetMedia, paths: [asset.imagePath, asset.thumbnailPath], revision: store.assetMediaRevision)
                .padding()
            .navigationTitle(asset.fileName)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } } }
        }.platformSheetFrame(minWidth: 620, minHeight: 520)
    }
}

private struct QuotesView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @State private var showingAddQuotes = false
    @State private var showingAddGroup = false
    @State private var showingSpotlightSettings = false
    @State private var editorQuote: QuoteItem?
    @State private var managedGroup: QuoteGroup?
    @State private var spotlightDetail: QuoteItem?
    @State private var pendingDeleteQuote: QuoteItem?
    @State private var quoteSearchTask: Task<Void, Never>?

    private var selectedQuoteGroup: QuoteGroup? {
        store.snapshot.quoteGroups.first { $0.id == store.selectedQuoteGroupID }
    }

    var body: some View {
        // 顶部聚焦内容和条目使用同一滚动容器，最大辅助字号也不会覆盖导航或挤掉列表。
        List {
            if store.snapshot.settings.string("quoteSpotlightVisibility", default: "auto") != "hidden" {
                QuoteSpotlightCard(
                    showSettings: { showingSpotlightSettings = true },
                    showDetail: { spotlightDetail = $0 }
                )
                // 多个操作各自响应，避免 List 的自动按钮样式把整行作为同一动作。
                .buttonStyle(.borderless)
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
            }
            Picker(selection: Binding(
                get: { store.selectedQuoteGroupID },
                set: { store.selectQuoteGroup($0) }
            )) {
                ForEach(store.snapshot.quoteGroups) { group in
                    Text("\(group.name)（\(group.itemCount)）").tag(Optional(group.id))
                }
            } label: {
                AppleReadableText("语录库")
            }
            .pickerStyle(.menu)
            .accessibilityIdentifier("quotes.group-picker")
            .disabled(store.snapshot.quoteGroups.isEmpty)
            HStack {
                AppleReadableText("已载入 \(store.filteredQuotes.count) / \(store.snapshot.quoteTotal) 条",
                                  style: .caption, color: AppleSemanticColor.secondaryText)
                Spacer()
            }
            if store.isLoadingQuotes {
                ProgressView("正在加载语录…")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if store.filteredQuotes.isEmpty {
                EmptyState(
                    title: store.quoteSearch.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "没有语录" : "没有匹配的语录",
                    systemImage: "quote.bubble",
                    detail: store.quoteSearch.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                        ? "新建语录库，或向当前语录库添加内容。"
                        : "尝试其他关键词或清空搜索。"
                )
            } else {
                ForEach(store.filteredQuotes) { quote in
                    Button { editorQuote = quote } label: {
                        VStack(alignment: .leading, spacing: 5) {
                            HStack {
                                if quote.pinned {
                                    Image(systemName: "pin.fill").foregroundStyle(AppleSemanticColor.warning).accessibilityHidden(true)
                                }
                                if !quote.enabled {
                                    Image(systemName: "pause.circle").foregroundStyle(.secondary).accessibilityHidden(true)
                                }
                                Text(quote.value).accessibleLineLimit(3)
                                Spacer()
                            }
                            Text("权重 \(quote.weight.formatted()) · 点击 \(quote.clickCount)")
                                .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(quote.value)
                    .accessibilityValue(quoteAccessibilityValue(quote))
                    .accessibilityHint("打开编辑")
                    .accessibilityIdentifier("quotes.item.\(quote.id)")
                    .contextMenu {
                        Button("编辑", systemImage: "pencil") { editorQuote = quote }
                        Button("移到回收站", systemImage: "trash", role: .destructive) { pendingDeleteQuote = quote }
                    }
                    .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                        Button("移到回收站", systemImage: "trash", role: .destructive) { pendingDeleteQuote = quote }
                        Button("编辑", systemImage: "pencil") { editorQuote = quote }
                            .tint(.accentColor)
                    }
                    .task { await store.loadMoreQuotesIfNeeded(after: quote) }
                }
                if store.isLoadingMoreQuotes {
                    HStack {
                        Spacer()
                        ProgressView().controlSize(.small).accessibilityLabel("正在加载更多语录")
                        Spacer()
                    }
                } else if store.snapshot.quoteHasMore {
                    HStack {
                        Spacer()
                        Button("载入更多", systemImage: "arrow.down.circle") {
                            guard let lastQuote = store.filteredQuotes.last else { return }
                            Task { await store.loadMoreQuotesIfNeeded(after: lastQuote) }
                        }
                        Spacer()
                    }
                }
            }
        }
        .isolatedSearchable(text: $store.quoteSearch, prompt: "搜索语录", onDebounced: { _ in
            reloadQuotes()
        })
        .onChange(of: store.quoteStatusFilter) { _ in reloadQuotes() }
        .onChange(of: store.quoteTagFilter) { _ in reloadQuotes() }
        .onChange(of: store.quoteSortMode) { _ in reloadQuotes() }
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                #if os(iOS)
                Menu("更多语录操作", systemImage: "ellipsis.circle") {
                    Button("语录聚焦", systemImage: "quote.bubble") { showingSpotlightSettings = true }
                    Button("新建语录库", systemImage: "folder.badge.plus") { showingAddGroup = true }
                    Button("管理语录库", systemImage: "folder") { managedGroup = selectedQuoteGroup }
                        .disabled(selectedQuoteGroup == nil)
                }
                #else
                Button("语录聚焦", systemImage: "quote.bubble") { showingSpotlightSettings = true }
                Button("新建语录库", systemImage: "folder.badge.plus") { showingAddGroup = true }
                Button("管理语录库", systemImage: "folder") { managedGroup = selectedQuoteGroup }
                    .disabled(selectedQuoteGroup == nil)
                #endif
                Menu("筛选与排序", systemImage: "line.3.horizontal.decrease.circle") {
                    Picker("状态", selection: $store.quoteStatusFilter) {
                        Text("全部状态").tag("all")
                        Text("已启用").tag("enabled")
                        Text("已停用").tag("disabled")
                        Text("已置顶").tag("pinned")
                    }
                    Picker("标签", selection: $store.quoteTagFilter) {
                        Text("全部标签").tag("")
                        if !store.quoteTagFilter.isEmpty,
                           !store.quoteAvailableTags.contains(store.quoteTagFilter) {
                            Text("#\(store.quoteTagFilter)").tag(store.quoteTagFilter)
                        }
                        ForEach(store.quoteAvailableTags, id: \.self) { tag in
                            Text("#\(tag)").tag(tag)
                        }
                    }
                    Picker("排序", selection: $store.quoteSortMode) {
                        Text("最近更新").tag("updated_desc")
                        Text("置顶优先").tag("pinned_first")
                        Text("权重从高到低").tag("weight_desc")
                        Text("权重从低到高").tag("weight_asc")
                        Text("最近创建").tag("created_desc")
                    }
                }
                .disabled(store.selectedQuoteGroupID == nil)
                Button("添加语录", systemImage: "plus") { showingAddQuotes = true }
                    .disabled(store.selectedQuoteGroupID == nil)
                    .accessibilityIdentifier("quotes.add")
            }
        }
        .sheet(item: $editorQuote) { quote in QuoteEditor(quote: quote) }
        .sheet(isPresented: $showingAddQuotes) { AddQuotesSheet() }
        .sheet(isPresented: $showingAddGroup) { AddQuoteGroupSheet() }
        .sheet(isPresented: $showingSpotlightSettings) { QuoteSpotlightSettingsSheet() }
        .sheet(item: $managedGroup) { group in QuoteGroupManagementSheet(group: group) }
        .sheet(item: $spotlightDetail) { quote in QuoteSpotlightDetailSheet(quote: quote) }
        .confirmationDialog("将语录移到回收站？", isPresented: Binding(
            get: { pendingDeleteQuote != nil },
            set: { if !$0 { pendingDeleteQuote = nil } }
        ), titleVisibility: .visible) {
            Button("移到回收站", role: .destructive) {
                guard let quote = pendingDeleteQuote else { return }
                pendingDeleteQuote = nil
                Task { await store.deleteQuote(quote) }
            }
            Button("取消", role: .cancel) { pendingDeleteQuote = nil }
        } message: {
            Text("删除后可在数据治理中恢复。")
        }
        .task(id: store.selectedQuoteGroupID) {
            await store.loadQuotes(reset: true)
            await store.loadQuoteSpotlight()
        }
        .onDisappear {
            quoteSearchTask?.cancel()
            quoteSearchTask = nil
        }
    }

    private func quoteAccessibilityValue(_ quote: QuoteItem) -> String {
        var values = [quote.enabled ? "已启用" : "已停用"]
        if quote.pinned { values.append("已置顶") }
        values.append("权重 \(quote.weight.formatted())")
        values.append("点击 \(quote.clickCount) 次")
        return values.joined(separator: "，")
    }

    private func reloadQuotes() {
        quoteSearchTask?.cancel()
        quoteSearchTask = Task { await store.loadQuotes(reset: true) }
    }
}

private struct QuoteSpotlightCard: View {
    @EnvironmentObject private var store: WorkspaceStore
    let showSettings: () -> Void
    let showDetail: (QuoteItem) -> Void
    @State private var isRefreshing = false

    private var visibility: String {
        store.snapshot.settings.string("quoteSpotlightVisibility", default: "auto")
    }

    private var modeLabel: String {
        switch store.snapshot.settings.string("quoteSpotlightMode", default: "daily") {
        case "random": return "随机聚焦"
        case "fixed": return "固定语录"
        default: return "每日语录"
        }
    }

    var body: some View {
        GroupBox {
            if let quote = store.quoteSpotlight {
                VStack(alignment: .leading, spacing: 10) {
                    Button {
                        showDetail(quote)
                    } label: {
                        VStack(alignment: .leading, spacing: 7) {
                            spotlightHeader(for: quote)
                            Text(quote.value)
                                .font(visibility == "compact" ? .body : .title3)
                                .fontWeight(visibility == "compact" ? .regular : .medium)
                                .accessibleLineLimit(visibility == "compact" ? 1 : 3)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    // 调整布局而不重新创建操作节点，字号变化时保持焦点和控件身份。
                    AppleAdaptiveRow(spacing: 8) {
                        spotlightRefreshButton
                        ShareLink(item: quote.value) { spotlightActionLabel("共享", systemImage: "square.and.arrow.up") }
                        spotlightSettingsButton
                    }
                    .labelStyle(.titleAndIcon)
                }
            } else {
                HStack {
                    Label("当前语录库没有可用的聚焦内容", systemImage: "quote.bubble")
                        .foregroundStyle(AppleSemanticColor.secondaryText)
                    Spacer()
                    spotlightSettingsButton
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("quotes.spotlight")
    }

    private func spotlightHeader(for quote: QuoteItem) -> some View {
        let groupName = store.snapshot.quoteGroups.first(where: { $0.id == quote.groupID })?.name
        return AppleAdaptiveRow(spacing: 6) {
            Label(modeLabel, systemImage: "quote.opening")
            if let groupName { Text("· \(groupName)").foregroundStyle(AppleSemanticColor.secondaryText) }
        }
        .font(.caption)
        .fontWeight(.semibold)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func spotlightActionLabel(_ title: LocalizedStringKey, systemImage: String) -> some View {
        Label(title, systemImage: systemImage)
            .font(.body)
            .fixedSize(horizontal: true, vertical: true)
            .frame(minHeight: actionMinimumHeight)
            .contentShape(Rectangle())
    }

    private var actionMinimumHeight: CGFloat {
        #if os(iOS)
        return 44
        #else
        return 0
        #endif
    }

    private var spotlightSettingsButton: some View {
        Button(action: showSettings) { spotlightActionLabel("设置", systemImage: "slider.horizontal.3") }
    }

    @ViewBuilder
    private var spotlightRefreshButton: some View {
        // 每日和固定模式没有换一条操作，避免显示不可用的低对比度动作。
        if store.snapshot.settings.string("quoteSpotlightMode", default: "daily") == "random" {
            Button {
                guard !isRefreshing else { return }
                isRefreshing = true
                Task {
                    await store.loadQuoteSpotlight()
                    isRefreshing = false
                }
            } label: {
                spotlightActionLabel("换一条", systemImage: "arrow.triangle.2.circlepath")
            }
            .disabled(isRefreshing)
        }
    }
}

private struct QuoteSpotlightSettingsSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var mode = "daily"
    @State private var visibility = "auto"
    @State private var groupID: Int?
    @State private var fixedQuoteID: Int?
    @State private var initialized = false
    @State private var saving = false
    @State private var candidateSearch = ""
    @State private var candidateSearchTask: Task<Void, Never>?

    private var canSave: Bool {
        visibility == "hidden" || (groupID != nil && (mode != "fixed" || fixedQuoteID != nil))
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("展示方式") {
                    Picker("更新规则", selection: $mode) {
                        Text("每日固定").tag("daily")
                        Text("每次随机").tag("random")
                        Text("固定一条").tag("fixed")
                    }
                    Picker("显示密度", selection: $visibility) {
                        Text("标准").tag("auto")
                        Text("紧凑").tag("compact")
                        Text("隐藏").tag("hidden")
                    }
                }
                Section("内容来源") {
                    Picker("语录库", selection: $groupID) {
                        Text("请选择").tag(nil as Int?)
                        ForEach(store.snapshot.quoteGroups) { group in
                            Text(group.name).tag(Optional(group.id))
                        }
                    }
                    if mode == "fixed" {
                        TextField("搜索语录", text: $candidateSearch)
                        if let fixedQuoteID {
                            Text("已选：\(store.quoteSpotlightCandidates.first(where: { $0.id == fixedQuoteID })?.value ?? "#\(fixedQuoteID)")")
                                .accessibleLineLimit(2)
                                .foregroundStyle(AppleSemanticColor.secondaryText)
                        }
                        if store.isLoadingQuoteCandidates {
                            ProgressView("正在加载可选语录…")
                        } else if store.quoteSpotlightCandidates.isEmpty {
                            Text(candidateSearch.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                                 ? "该语录库没有已启用的语录。"
                                 : "没有匹配的语录。")
                                .foregroundStyle(AppleSemanticColor.secondaryText)
                        } else {
                            ForEach(store.quoteSpotlightCandidates) { quote in
                                Button {
                                    fixedQuoteID = quote.id
                                } label: {
                                    HStack {
                                        Text(quote.value).accessibleLineLimit(2)
                                        Spacer()
                                        if quote.id == fixedQuoteID {
                                            Image(systemName: "checkmark")
                                        }
                                    }
                                }
                                .buttonStyle(.plain)
                                .onAppear {
                                    Task { await store.loadMoreQuoteSpotlightCandidatesIfNeeded(after: quote) }
                                }
                            }
                            if store.isLoadingMoreQuoteCandidates {
                                ProgressView().controlSize(.small)
                            }
                        }
                    }
                }
                Section {
                    Text("“每日固定”在同一天内保持一致；“每次随机”会尽量避开最近展示过的内容。")
                        .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                }
            }
            .formStyle(.grouped)
            .navigationTitle("语录聚焦")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("存储") {
                        Task {
                            saving = true
                            defer { saving = false }
                            let succeeded = await store.saveQuoteSpotlightPreference(
                                mode: mode,
                                visibility: visibility,
                                groupID: groupID,
                                fixedQuoteID: mode == "fixed" ? fixedQuoteID : nil
                            )
                            if succeeded { dismiss() }
                        }
                    }
                    .disabled(!canSave || saving || store.isLoadingQuoteCandidates)
                }
            }
            .task {
                guard !initialized else { return }
                mode = store.snapshot.settings.string("quoteSpotlightMode", default: "daily")
                visibility = store.snapshot.settings.string("quoteSpotlightVisibility", default: "auto")
                groupID = store.snapshot.settings["quoteSpotlightGroupId"]?.intValue
                    ?? store.selectedQuoteGroupID
                    ?? store.snapshot.quoteGroups.first?.id
                fixedQuoteID = store.snapshot.settings["quoteSpotlightFixedQuoteId"]?.intValue
                initialized = true
                if mode == "fixed" {
                    await store.loadQuoteSpotlightCandidates(groupID: groupID, searchTerm: candidateSearch)
                }
            }
            .onChange(of: mode) { value in
                guard initialized, value == "fixed" else { return }
                Task { await store.loadQuoteSpotlightCandidates(groupID: groupID, searchTerm: candidateSearch) }
            }
            .onChange(of: groupID) { value in
                guard initialized, mode == "fixed" else { return }
                fixedQuoteID = nil
                Task { await store.loadQuoteSpotlightCandidates(groupID: value, searchTerm: candidateSearch) }
            }
            .onChange(of: candidateSearch) { value in
                guard initialized, mode == "fixed" else { return }
                candidateSearchTask?.cancel()
                candidateSearchTask = Task {
                    try? await Task.sleep(nanoseconds: 250_000_000)
                    guard !Task.isCancelled else { return }
                    await store.loadQuoteSpotlightCandidates(groupID: groupID, searchTerm: value)
                }
            }
            .onDisappear {
                candidateSearchTask?.cancel()
                candidateSearchTask = nil
            }
        }
        .platformSheetFrame(minWidth: 480, minHeight: 420)
        .interactiveDismissDisabled(saving)
    }
}

private struct QuoteSpotlightDetailSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let quote: QuoteItem

    private var currentQuote: QuoteItem {
        store.snapshot.quoteItems.first(where: { $0.id == quote.id })
            ?? (store.quoteSpotlight?.id == quote.id ? store.quoteSpotlight : nil)
            ?? quote
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    Image(systemName: "quote.opening").font(.largeTitle).foregroundStyle(.secondary)
                    Text(currentQuote.value).font(.title2).textSelection(.enabled)
                    if !currentQuote.tags.isEmpty {
                        Text(currentQuote.tags.map { "#\($0)" }.joined(separator: "  "))
                            .font(.callout).foregroundStyle(AppleSemanticColor.secondaryText)
                    }
                    Divider()
                    LabeledContent("所属语录库", value: store.snapshot.quoteGroups.first(where: { $0.id == currentQuote.groupID })?.name ?? "未知")
                    LabeledContent("点击次数", value: currentQuote.clickCount.formatted())
                }
                .frame(maxWidth: 680, alignment: .leading)
                .padding(28)
            }
            .navigationTitle("语录详情")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { ShareLink(item: currentQuote.value) }
            }
            .task(id: quote.id) { await store.recordQuoteClick(quote) }
        }
        .platformSheetFrame(minWidth: 560, minHeight: 420)
    }
}

private struct QuoteEditor: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let quote: QuoteItem
    @State private var value: String
    @State private var enabled: Bool
    @State private var pinned: Bool
    @State private var weight: Double
    @State private var submitting = false

    init(quote: QuoteItem) {
        self.quote = quote
        _value = State(initialValue: quote.value)
        _enabled = State(initialValue: quote.enabled)
        _pinned = State(initialValue: quote.pinned)
        _weight = State(initialValue: quote.weight)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("内容") {
                    TextEditor(text: $value)
                        .frame(minHeight: 160)
                        .accessibilityLabel("语录内容")
                }
                Section("状态") {
                    Toggle("启用", isOn: $enabled)
                    Toggle("置顶", isOn: $pinned)
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text("权重")
                            Spacer()
                            Text(weight.formatted(.number.precision(.fractionLength(1)))).monospacedDigit()
                        }
                        Slider(value: $weight, in: 0...100)
                            .accessibilityLabel("语录权重")
                            .accessibilityValue(weight.formatted(.number.precision(.fractionLength(1))))
                    }
                }
            }
            .formStyle(.grouped)
            .navigationTitle("编辑语录")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") {
                        Task {
                            submitting = true
                            defer { submitting = false }
                            if await store.updateQuote(quote, value: value, enabled: enabled, pinned: pinned, weight: weight) {
                                dismiss()
                            }
                        }
                    }
                    .disabled(submitting || value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
        .platformSheetFrame(minWidth: 440, minHeight: 340)
        .interactiveDismissDisabled(submitting)
    }
}

private struct AddQuotesSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var submitting = false

    var body: some View {
        NavigationStack {
            Form {
                if let group = store.snapshot.quoteGroups.first(where: { $0.id == store.selectedQuoteGroupID }) {
                    LabeledContent("目标语录库", value: group.name)
                }
                Section("每行保存为一条语录") {
                    TextEditor(text: $text).frame(minHeight: 220).accessibilityLabel("待添加语录")
                }
            }
                .formStyle(.grouped).navigationTitle("添加语录")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("添加") {
                            Task {
                                submitting = true
                                defer { submitting = false }
                                if await store.addQuotes(text) { dismiss() }
                            }
                        }
                        .disabled(submitting || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
        }
        .platformSheetFrame(minWidth: 480, minHeight: 380)
        .interactiveDismissDisabled(submitting)
    }
}

private struct AddQuoteGroupSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var submitting = false

    var body: some View {
        NavigationStack {
            Form { TextField("语录库名称", text: $name) }
                .formStyle(.grouped).navigationTitle("新建语录库")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("创建") {
                            Task {
                                submitting = true
                                defer { submitting = false }
                                if await store.createQuoteGroup(name: name) { dismiss() }
                            }
                        }
                        .disabled(submitting || name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
        }
        .platformSheetFrame(minWidth: 380, minHeight: 180)
        .interactiveDismissDisabled(submitting)
    }
}

private struct MemoryView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @State private var detailReview: MemoryReview?
    @State private var exportDocument: MemoryCSVDocument?
    @State private var exportFileName = "memory-reviews"
    @State private var exporting = false
    @State private var confirmingLeechReset = false

    var body: some View {
        Group {
            if store.snapshot.dueReviews.isEmpty && store.snapshot.upcomingReviews.isEmpty {
                EmptyState(title: "当前没有复习", systemImage: "brain.head.profile", detail: "启用记忆计划后，到期内容会显示在这里。")
            } else {
                List {
                    Section {
                        ForEach(store.snapshot.dueReviews) { review in
                            MemoryReviewRow(review: review) { detailReview = review }
                        }
                    } header: {
                        Text("待复习").font(.subheadline.weight(.semibold))
                            .foregroundStyle(AppleSemanticColor.secondaryText).fixedSize(horizontal: false, vertical: true)
                    }
                    Section {
                        ForEach(store.snapshot.upcomingReviews) { review in
                            MemoryReviewRow(review: review) { detailReview = review }
                        }
                    } header: {
                        Text("即将到期").font(.subheadline.weight(.semibold))
                            .foregroundStyle(AppleSemanticColor.secondaryText).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu("记忆工具", systemImage: "ellipsis.circle") {
                    Button("撤销上次反馈", systemImage: "arrow.uturn.backward") { Task { await store.undoLastMemoryReview() } }
                    Button("稍后提醒", systemImage: "bell.badge") { Task { await store.snoozeMemoryReminder() } }
                        .disabled(!store.snapshot.settings.bool("memoryAppleNotificationsEnabled"))
                    Button("导出复习记录", systemImage: "square.and.arrow.up") {
                        Task {
                            if let exported = await store.exportMemoryReviews() {
                                exportDocument = MemoryCSVDocument(content: exported.content)
                                exportFileName = exported.fileName
                                exporting = true
                            }
                        }
                    }
                    Divider()
                    Button("补建旧历史计划", systemImage: "clock.badge.checkmark") { Task { await store.backfillMemoryPlans() } }
                    Button("按记忆表现调整权重", systemImage: "scale.3d") { Task { await store.adjustMemoryWeights() } }
                    Button("推迟所有难记项", systemImage: "clock.badge.plus") { Task { await store.handleMemoryLeeches(action: "postpone") } }
                    Button("重置所有难记项", systemImage: "arrow.counterclockwise", role: .destructive) { confirmingLeechReset = true }
                }
            }
        }
        .sheet(item: $detailReview) { review in MemoryReviewDetailSheet(review: review) }
        .fileExporter(isPresented: $exporting, document: exportDocument, contentType: .commaSeparatedText, defaultFilename: exportFileName) { _ in
            exportDocument = nil
        }
        .confirmationDialog("重置所有难记项？", isPresented: $confirmingLeechReset, titleVisibility: .visible) {
            Button("重置", role: .destructive) { Task { await store.handleMemoryLeeches(action: "reset") } }
            Button("取消", role: .cancel) {}
        } message: {
            Text("难记项会回到初始学习阶段，已保存的历史内容不会删除。")
        }
    }
}

private struct MemoryReviewRow: View {
    @EnvironmentObject private var store: WorkspaceStore
    let review: MemoryReview
    let showDetails: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            AppleAdaptiveRow { Text(review.groupName).font(.headline); Spacer(); Text(review.intervalLabel).foregroundStyle(AppleSemanticColor.secondaryText) }
            Text(review.preview).accessibleLineLimit(3)
            if review.status == "pending" {
                AppleAdaptiveRow {
                    Button("重来") { Task { await store.rate(review, rating: "again") } }
                    Button("困难") { Task { await store.rate(review, rating: "hard") } }
                    Button("记住") { Task { await store.rate(review, rating: "good") } }.buttonStyle(ApplePrimaryButtonStyle())
                    Button("轻松") { Task { await store.rate(review, rating: "easy") } }
                }.buttonStyle(.bordered)
                // 详情独立一行，窄窗口也不挤压评分或把标签拆成竖排。
                Button("详情", systemImage: "info.circle", action: showDetails).buttonStyle(.bordered)
            } else {
                Button("查看详情", systemImage: "info.circle", action: showDetails)
            }
        }
        .padding(.vertical, 4)
        .contextMenu {
            Button("查看详情", systemImage: "info.circle", action: showDetails)
            if review.status == "pending" {
                Button("推迟两小时", systemImage: "clock.badge.plus") { Task { await store.updateMemoryStatus(review, status: "postponed") } }
                Button("跳过本次", systemImage: "forward", role: .destructive) { Task { await store.updateMemoryStatus(review, status: "skipped") } }
            }
        }
    }
}

private struct ImportsView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @State private var showingImporter = false
    @State private var showingImageImporter = false
    @State private var showingImageReview = false
    @State private var pendingImages: [MaterialImageUpload] = []
    @State private var imageImportMessage = ""
    @State private var documentImportMessage = ""
    @State private var selectedSession: ImportSession?
    @State private var confirmingCleanup = false

    var body: some View {
        Group {
            if store.importSessions.isEmpty {
                EmptyState(title: "没有导入任务", systemImage: "square.and.arrow.down", detail: "选择文本、Markdown 或 PDF 文件导入当前素材库。")
            } else {
                List(store.importSessions) { session in
                    Button {
                        selectedSession = session
                    } label: {
                        ImportSessionRow(session: session)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("查看导入任务 \(session.fileName)")
                    .contextMenu {
                        Button("查看详情", systemImage: "info.circle") { selectedSession = session }
                        if ["queued", "running"].contains(session.status) {
                            Button("暂停", systemImage: "pause") { Task { await store.pauseImport(session) } }
                            Button("取消", systemImage: "xmark", role: .destructive) { Task { await store.cancelImport(session) } }
                        }
                        if ["failed", "paused", "cancelled"].contains(session.status), session.failedCount > 0 {
                            Button("重试失败项", systemImage: "arrow.clockwise") { Task { await store.retryImport(session) } }
                        }
                        if session.status == "completed" {
                            Button("回滚导入", systemImage: "arrow.uturn.backward", role: .destructive) { Task { await store.rollbackImport(session) } }
                        }
                    }
                }
            }
        }
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                Button("清理已结束任务", systemImage: "trash") { confirmingCleanup = true }
                    .disabled(!store.importSessions.contains { ["completed", "rolled_back"].contains($0.status) })
                Menu("导入", systemImage: "square.and.arrow.down") {
                    Button("文本、Markdown 或 PDF", systemImage: "doc.text") { showingImporter = true }
                    Button("图片或图集", systemImage: "photo.on.rectangle.angled") { showingImageImporter = true }
                }
                .disabled(store.selectedGroupID == nil)
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            if let template = store.activeImportTemplate {
                VStack(spacing: 0) {
                    HStack {
                        Label("导入模板：\(template.name)", systemImage: "doc.badge.gearshape")
                        Spacer()
                        Button("停用") { store.clearActiveImportTemplate() }.buttonStyle(.borderless)
                    }
                    .font(.callout)
                    .padding(.horizontal).padding(.vertical, 9)
                    .background(.bar)
                    Divider()
                }
            }
        }
        .sheet(item: $selectedSession) { session in
            ImportDetailView(session: session)
        }
        .sheet(isPresented: $showingImageReview, onDismiss: { pendingImages = []; imageImportMessage = "" }) {
            ImageImportReviewSheet(images: pendingImages, validationMessage: imageImportMessage)
        }
        .confirmationDialog("清理已结束的导入任务？", isPresented: $confirmingCleanup, titleVisibility: .visible) {
            Button("清理任务与暂存文件", role: .destructive) { Task { await store.cleanupFinishedImports() } }
            Button("取消", role: .cancel) {}
        } message: {
            Text("只会移除已完成或已回滚的任务记录及暂存文件，不会删除已经导入的素材。")
        }
        .fileImporter(isPresented: $showingImporter, allowedContentTypes: [.plainText, .commaSeparatedText, .pdf], allowsMultipleSelection: false) { result in
            Task {
                guard case .success(let urls) = result, let url = urls.first else { return }
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                let imported = await readMaterialDocument(url)
                guard imported.message.isEmpty else { documentImportMessage = imported.message; return }
                await store.importDocument(
                    text: imported.text,
                    sourceData: imported.data,
                    fileName: url.lastPathComponent,
                    sourceType: imported.sourceType
                )
            }
        }
        .fileImporter(isPresented: $showingImageImporter, allowedContentTypes: [.image], allowsMultipleSelection: true) { result in
            Task {
                guard case .success(let urls) = result else { return }
                let imported = await readMaterialImages(urls)
                pendingImages = imported.images
                imageImportMessage = imported.message
                showingImageReview = !pendingImages.isEmpty
            }
        }
        .alert("无法导入图片", isPresented: Binding(
            get: { !imageImportMessage.isEmpty && pendingImages.isEmpty },
            set: { if !$0 { imageImportMessage = "" } }
        )) {
            Button("好", role: .cancel) { imageImportMessage = "" }
        } message: {
            Text(imageImportMessage)
        }
        .alert("无法导入文档", isPresented: Binding(
            get: { !documentImportMessage.isEmpty },
            set: { if !$0 { documentImportMessage = "" } }
        )) {
            Button("好", role: .cancel) { documentImportMessage = "" }
        } message: {
            Text(documentImportMessage)
        }
    }
}

private struct ImportSessionRow: View {
    let session: ImportSession

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            AppleAdaptiveRow {
                Text(session.fileName).font(.headline).accessibleLineLimit(1)
                Spacer()
                // 小状态文字使用真实 caption 度量，保持原有状态语义色与自然高度。
                AppleReadableText(verbatim: importStatusLabel(session.status), style: .caption,
                                  color: session.status == "failed" ? AppleSemanticColor.danger : AppleSemanticColor.secondaryText)
                    .fixedSize(horizontal: true, vertical: true)
            }
            ProgressView(value: Double(session.savedCount + session.skippedCount), total: Double(max(1, session.totalCount)))
            HStack {
                Text("已保存 \(session.savedCount) / \(session.totalCount)，失败 \(session.failedCount)")
                Spacer()
                if session.priority != 0 { Text("优先级 \(session.priority)") }
            }
            .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
        }
        .padding(.vertical, 4)
    }
}

private struct ImportDetailView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let session: ImportSession
    @State private var priority: Int

    init(session: ImportSession) {
        self.session = session
        _priority = State(initialValue: session.priority)
    }

    private var current: ImportSession {
        if let detail = store.importDetail, detail.id == session.id { return detail }
        return session
    }

    var body: some View {
        NavigationStack {
            List {
                Section("任务") {
                    LabeledContent("状态", value: importStatusLabel(current.status))
                    LabeledContent("目标素材库", value: current.targetGroupName.isEmpty ? "—" : current.targetGroupName)
                    LabeledContent("来源", value: current.sourceType.uppercased())
                    LabeledContent("文件大小", value: ByteCountFormatter.string(fromByteCount: Int64(current.sourceFileSize), countStyle: .file))
                    LabeledContent("更新时间", value: current.updatedAt)
                    ProgressView(value: Double(current.savedCount + current.skippedCount), total: Double(max(1, current.totalCount)))
                    Text("准备 \(current.preparedCount) · 上传 \(current.uploadedCount) · 保存 \(current.savedCount) · 跳过 \(current.skippedCount) · 失败 \(current.failedCount)")
                        .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                    if !current.errorMessage.isEmpty {
                        Label(current.errorMessage, systemImage: "exclamationmark.triangle.fill")
                            .foregroundStyle(AppleSemanticColor.danger).textSelection(.enabled)
                    }
                }
                if !["completed", "rolled_back"].contains(current.status) {
                    Section("队列调度") {
                        Stepper("优先级：\(priority)", value: $priority, in: -20...20)
                        Text("数值越高越早执行；相同优先级按进入队列的时间排序。")
                            .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                        Button("应用优先级") { Task { await store.updateImportPriority(current, priority: priority) } }
                            .disabled(priority == current.priority || store.isBusy)
                    }
                }
                Section("任务操作") {
                    if ["pending", "preparing", "queued", "running"].contains(current.status) {
                        Button("暂停任务", systemImage: "pause") { Task { await store.pauseImport(current) } }
                        Button("取消任务", systemImage: "xmark", role: .destructive) { Task { await store.cancelImport(current) } }
                    }
                    if ["failed", "paused", "cancelled"].contains(current.status), current.failedCount > 0 {
                        Button("重试全部失败项", systemImage: "arrow.clockwise") { Task { await store.retryImport(current) } }
                    }
                    if current.status == "completed" {
                        Button("回滚已导入素材", systemImage: "arrow.uturn.backward", role: .destructive) { Task { await store.rollbackImport(current) } }
                    }
                    if ["completed", "rolled_back"].contains(current.status) {
                        Button("清理暂存文件", systemImage: "trash") { Task { await store.cleanupImportStaging(current) } }
                    }
                }
                Section("导入明细（\(current.items.count)）") {
                    if store.importDetail == nil {
                        ProgressView().frame(maxWidth: .infinity)
                    } else if current.items.isEmpty {
                        Text("没有导入明细").foregroundStyle(AppleSemanticColor.secondaryText)
                    } else {
                        ForEach(current.items) { item in
                            ImportItemRow(item: item, session: current)
                        }
                    }
                }
            }
            .navigationTitle(current.fileName)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } }
                ToolbarItem(placement: .primaryAction) {
                    Button("刷新", systemImage: "arrow.clockwise") { Task { await store.loadImportDetail(current) } }
                }
            }
            .task(id: session.id) { await store.loadImportDetail(session) }
            .onChange(of: store.importDetail?.priority) { newPriority in
                if let newPriority { priority = newPriority }
            }
        }
        #if os(macOS)
        .frame(minWidth: 720, minHeight: 600)
        #endif
    }
}

private struct ImportItemRow: View {
    @EnvironmentObject private var store: WorkspaceStore
    let item: ImportItem
    let session: ImportSession
    @State private var showingAssetPreview = false

    private var title: String {
        if !item.title.isEmpty { return item.title }
        if !item.textPreview.isEmpty { return item.textPreview }
        return "导入项 #\(item.id)"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            AppleAdaptiveRow {
                Text(title).font(.headline).accessibleLineLimit(1)
                Spacer()
                Text(importStatusLabel(item.status)).font(.caption).foregroundStyle(item.status == "failed" ? AppleSemanticColor.danger : AppleSemanticColor.secondaryText)
                    .fixedSize(horizontal: true, vertical: true)
            }
            if !item.textPreview.isEmpty, item.textPreview != item.title {
                Text(item.textPreview).accessibleLineLimit(2).foregroundStyle(AppleSemanticColor.secondaryText)
            }
            if !item.errorMessage.isEmpty {
                Text(item.errorMessage).font(.caption).foregroundStyle(AppleSemanticColor.danger).textSelection(.enabled)
            }
            HStack {
                if let materialItemID = item.materialItemID { Text("素材 #\(materialItemID)") }
                if item.retryCount > 0 { Text("已重试 \(item.retryCount) 次") }
                Spacer()
                if item.itemType != "text", !["saved", "rolled_back"].contains(item.status) {
                    Button("预览图片") { showingAssetPreview = true }
                    .buttonStyle(.borderless)
                }
                if item.status == "failed", ["failed", "paused", "cancelled"].contains(session.status) {
                    Button("重试此项") { Task { await store.retryImportItem(item, session: session) } }
                        .buttonStyle(.borderless)
                }
            }
            .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
        }
        .padding(.vertical, 3)
        .sheet(isPresented: $showingAssetPreview) {
            ImportStagedAssetPreview(title: title, item: item, session: session)
        }
    }
}

private func importStatusLabel(_ status: String) -> String {
    switch status {
    case "pending": return "等待准备"
    case "preparing": return "正在准备"
    case "queued": return "队列中"
    case "running": return "正在导入"
    case "paused": return "已暂停"
    case "cancelled": return "已取消"
    case "failed": return "失败"
    case "completed": return "已完成"
    case "rolled_back": return "已回滚"
    case "draft": return "草稿"
    case "rendered": return "已渲染"
    case "compressed": return "已压缩"
    case "uploaded": return "已上传"
    case "saved": return "已保存"
    case "skipped": return "已跳过"
    default: return status
    }
}

private struct BackgroundsView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var showingImporter = false
    @State private var editorAsset: BackgroundAsset?
    @State private var pendingUpload: MaterialImageUpload?
    @State private var previewAsset: BackgroundAsset?
    @State private var imageImportError = ""

    // 辅助字号为卡片保留整行宽度，元数据纵排后仍能完整阅读。
    private var columns: [GridItem] {
        typeSize.isAccessibilitySize ? [GridItem(.flexible())] : [GridItem(.adaptive(minimum: 180), spacing: 16)]
    }

    var body: some View {
        Group {
            if store.backgrounds.isEmpty {
                EmptyState(title: "没有背景", systemImage: "photo.on.rectangle.angled", detail: "添加图片后，可在展示模式中随机或固定使用。")
            } else {
                ScrollView {
                    LazyVGrid(columns: columns, spacing: 16) {
                        ForEach(store.backgrounds) { asset in
                            Button { editorAsset = asset } label: {
                                GroupBox {
                                    RemoteAssetImage(media: store.assetMedia, paths: [asset.thumbnailPath, asset.imagePath], revision: store.assetMediaRevision, contentMode: .fill, allowsRetry: false, showsFailureMessage: false)
                                        .aspectRatio(16 / 10, contentMode: .fit)
                                        .background(.quaternary)
                                        .clipShape(RoundedRectangle(cornerRadius: 10))
                                    Text(asset.title).font(.headline).accessibleLineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
                                    AppleAdaptiveRow {
                                        AppleReadableText(verbatim: backgroundMotionLabel(asset.motionPreset),
                                                          style: .caption, color: AppleSemanticColor.secondaryText)
                                        AppleReadableText("权重 \(asset.weight.formatted(.number.precision(.fractionLength(1))))",
                                                          style: .caption, color: AppleSemanticColor.secondaryText)
                                            .frame(maxWidth: .infinity, alignment: .leading)
                                        Image(systemName: asset.enabled ? "checkmark.circle.fill" : "circle")
                                            .foregroundStyle(asset.enabled ? AppleSemanticColor.success : Color.secondary)
                                    }
                                    .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                                    if !asset.tags.isEmpty {
                                        AppleReadableText(verbatim: asset.tags.prefix(3).map { "#\($0)" }.joined(separator: "  "),
                                                          style: .caption, color: AppleSemanticColor.secondaryText, lineLimit: 1)
                                            .frame(maxWidth: .infinity, alignment: .leading)
                                    }
                                }
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("\(asset.title)，\(asset.enabled ? "已启用" : "已停用")")
                            .contextMenu {
                                Button("重新加载图片", systemImage: "arrow.clockwise") { store.reloadAssetImages() }
                                Button("编辑", systemImage: "pencil") { editorAsset = asset }
                                Button("预览", systemImage: "eye") { previewAsset = asset }
                                Button(asset.enabled ? "停用" : "启用", systemImage: asset.enabled ? "pause.circle" : "play.circle") {
                                    Task { await store.toggleBackground(asset) }
                                }
                                Button("移到回收站", systemImage: "trash", role: .destructive) { Task { await store.deleteBackground(asset) } }
                            }
                        }
                    }.padding()
                    if store.backgroundHasMore {
                        Button { Task { await store.loadMoreBackgrounds() } } label: {
                            if store.isLoadingMoreBackgrounds { ProgressView() }
                            else { Text("加载更多背景") }
                        }
                        .disabled(store.isLoadingMoreBackgrounds)
                        .padding(.bottom)
                    }
                }
            }
        }
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                Button("随机背景", systemImage: "shuffle") {
                    Task {
                        await store.pickBackground(previousID: store.backgroundSpotlight?.id)
                        previewAsset = store.backgroundSpotlight
                    }
                }
                .disabled(store.isBusy)
                Button("添加背景", systemImage: "photo.badge.plus") { showingImporter = true }
            }
        }
        .fileImporter(isPresented: $showingImporter, allowedContentTypes: [.image], allowsMultipleSelection: false) { result in
            Task {
                guard case .success(let urls) = result else { return }
                let imported = await readMaterialImages(urls)
                pendingUpload = imported.images.first
                imageImportError = imported.message
            }
        }
        .sheet(item: $editorAsset) { asset in BackgroundEditorSheet(asset: asset) }
        .sheet(item: $pendingUpload) { image in BackgroundUploadSheet(image: image) }
        .sheet(item: $previewAsset) { asset in BackgroundPreviewSheet(asset: asset) }
        .alert("无法加入背景", isPresented: Binding(
            get: { !imageImportError.isEmpty },
            set: { if !$0 { imageImportError = "" } }
        )) {
            Button("好", role: .cancel) { imageImportError = "" }
        } message: {
            Text(imageImportError)
        }
    }
}

private struct BackgroundEditorSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let asset: BackgroundAsset
    @State private var title: String
    @State private var enabled: Bool
    @State private var weight: Double
    @State private var motionPreset: String
    @State private var tags: String

    init(asset: BackgroundAsset) {
        self.asset = asset
        _title = State(initialValue: asset.title)
        _enabled = State(initialValue: asset.enabled)
        _weight = State(initialValue: asset.weight)
        _motionPreset = State(initialValue: asset.motionPreset)
        _tags = State(initialValue: asset.tags.joined(separator: " "))
    }

    var body: some View {
        NavigationStack {
            Form {
                RemoteAssetImage(media: store.assetMedia, paths: [asset.thumbnailPath, asset.imagePath], revision: store.assetMediaRevision)
                    .frame(height: 180)
                Section("基本信息") {
                    TextField("标题", text: $title)
                    Toggle("启用", isOn: $enabled)
                    HStack {
                        Text("选中权重")
                        Slider(value: $weight, in: 0.1...100)
                            .accessibilityLabel("背景选中权重")
                            .accessibilityValue(weight.formatted(.number.precision(.fractionLength(1))))
                        Text(weight.formatted(.number.precision(.fractionLength(1)))).monospacedDigit()
                    }
                    Picker("展示动效", selection: $motionPreset) {
                        Text("静止").tag("still")
                        Text("慢速").tag("slow")
                        Text("柔和").tag("soft")
                    }
                    TextField("标签（空格或逗号分隔）", text: $tags)
                }
            }
            .formStyle(.grouped)
            .navigationTitle("编辑背景")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("存储") {
                        Task {
                            await store.updateBackground(
                                asset,
                                title: title,
                                enabled: enabled,
                                weight: weight,
                                motionPreset: motionPreset,
                                tags: materialTags(tags)
                            )
                            if store.errorMessage.isEmpty { dismiss() }
                        }
                    }
                    .disabled(title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
        .platformSheetFrame(minWidth: 520, minHeight: 560)
    }
}

private struct BackgroundUploadSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let image: MaterialImageUpload
    @State private var title: String
    @State private var weight = 1.0
    @State private var motionPreset = "soft"
    @State private var tags = ""

    init(image: MaterialImageUpload) {
        self.image = image
        _title = State(initialValue: URL(fileURLWithPath: image.fileName).deletingPathExtension().lastPathComponent)
    }

    var body: some View {
        NavigationStack {
            Form {
                BackgroundImagePreview(image: image)
                Section("基本信息") {
                    TextField("标题", text: $title)
                    LabeledContent("文件", value: image.fileName)
                    LabeledContent("大小", value: ByteCountFormatter.string(fromByteCount: Int64(image.data.count), countStyle: .file))
                    HStack {
                        Text("选中权重")
                        Slider(value: $weight, in: 0.1...100)
                            .accessibilityLabel("背景选中权重")
                            .accessibilityValue(weight.formatted(.number.precision(.fractionLength(1))))
                        Text(weight.formatted(.number.precision(.fractionLength(1)))).monospacedDigit()
                    }
                    Picker("展示动效", selection: $motionPreset) {
                        Text("静止").tag("still")
                        Text("慢速").tag("slow")
                        Text("柔和").tag("soft")
                    }
                    TextField("标签（空格或逗号分隔）", text: $tags)
                }
            }
            .formStyle(.grouped)
            .navigationTitle("添加背景")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("添加") {
                        Task {
                            await store.uploadBackground(
                                data: image.data,
                                fileName: image.fileName,
                                mimeType: image.mimeType,
                                title: title,
                                weight: weight,
                                motionPreset: motionPreset,
                                tags: materialTags(tags)
                            )
                            if store.errorMessage.isEmpty { dismiss() }
                        }
                    }
                    .disabled(title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
        .platformSheetFrame(minWidth: 520, minHeight: 590)
    }
}

private struct BackgroundPreviewSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let asset: BackgroundAsset

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ZStack {
                    Rectangle().fill(.black)
                    RemoteAssetImage(media: store.assetMedia, paths: [asset.imagePath, asset.thumbnailPath], revision: store.assetMediaRevision)
                        .tint(.white).foregroundStyle(.white)
                }
                HStack(spacing: 16) {
                    Label(backgroundMotionLabel(asset.motionPreset), systemImage: "sparkles")
                    Label("权重 \(asset.weight.formatted(.number.precision(.fractionLength(1))))", systemImage: "scalemass")
                    if asset.fileSize > 0 {
                        Label(ByteCountFormatter.string(fromByteCount: Int64(asset.fileSize), countStyle: .file), systemImage: "doc")
                    }
                    Spacer()
                    Text(asset.tags.map { "#\($0)" }.joined(separator: "  ")).accessibleLineLimit(1)
                }
                .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText).padding()
            }
            .navigationTitle(asset.title)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } } }
        }
        .platformSheetFrame(minWidth: 760, minHeight: 620)
    }
}

private struct BackgroundImagePreview: View {
    let image: MaterialImageUpload

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 12).fill(.quaternary)
            LocalImagePreview(data: image.data, sourceID: image.id.uuidString)
                .clipShape(RoundedRectangle(cornerRadius: 12))
        }
        .frame(minHeight: 220, maxHeight: 280)
        .accessibilityLabel("背景图像预览")
    }
}

private func backgroundMotionLabel(_ value: String) -> String {
    switch value {
    case "still": return "静止"
    case "slow": return "慢速"
    default: return "柔和"
    }
}

private struct BaziView: View {
    @State private var date = BaziView.initialDate
    @State private var includesTime = true
    @State private var timeZoneIdentifier = BaziView.initialTimeZoneIdentifier
    @State private var boundary: BaziDayBoundary = .ziStartNextDay
    @State private var candidates: [BaziFourPillars] = []
    @State private var errorMessage = ""

    var body: some View {
        Form {
            Section {
                DatePicker("日期", selection: $date, displayedComponents: includesTime ? [.date, .hourAndMinute] : [.date])
                    .environment(\.timeZone, TimeZone(identifier: timeZoneIdentifier) ?? TimeZone.current)
                Toggle("包含时辰", isOn: $includesTime)
                TextField("IANA 时区", text: $timeZoneIdentifier)
                Picker("换日口径", selection: $boundary) {
                    ForEach(BaziDayBoundary.allCases) { rule in Text(rule.title).tag(rule) }
                }
                Button("排盘", systemImage: "calendar.badge.clock") { calculate() }
                    .buttonStyle(ApplePrimaryButtonStyle())
            } header: {
                Text("出生时间").font(.subheadline.weight(.semibold))
                    .foregroundStyle(AppleSemanticColor.secondaryText).fixedSize(horizontal: false, vertical: true)
            }
            if !errorMessage.isEmpty {
                Section { Text(errorMessage).foregroundStyle(AppleSemanticColor.danger) }
            }
            if candidates.isEmpty {
                Section {
                    AppleReadableText("使用与 Web 端相同的 1900–2100 年冻结节气事实和四柱规则；时辰未知时会列出所有不重复候选。",
                                      color: AppleSemanticColor.secondaryText)
                }
            } else {
                Section(candidates.count == 1 ? "四柱" : "候选四柱（\(candidates.count)）") {
                    ForEach(candidates) { candidate in
                        VStack(alignment: .leading, spacing: 10) {
                            Grid(horizontalSpacing: 16, verticalSpacing: 5) {
                                GridRow {
                                    Text("年柱"); Text("月柱"); Text("日柱"); Text("时柱")
                                }.font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                                GridRow {
                                    Text(candidate.year.text); Text(candidate.month.text)
                                    Text(candidate.day.text); Text(candidate.hour.text)
                                }.font(.title2).fontWeight(.semibold)
                            }
                            Text(candidate.id).font(.caption).foregroundStyle(AppleSemanticColor.secondaryText).textSelection(.enabled)
                        }
                        .padding(.vertical, 6)
                        .accessibilityElement(children: .combine)
                        .accessibilityLabel("四柱 \(candidate.id)")
                    }
                }
            }
        }.formStyle(.grouped)
    }

    private func calculate() {
        guard let timeZone = TimeZone(identifier: timeZoneIdentifier) else {
            candidates = []
            errorMessage = "请输入有效的 IANA 时区"
            return
        }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let components = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
        guard let year = components.year, let month = components.month, let day = components.day else { return }
        let time = includesTime ? BaziCivilTime(
            hour: components.hour ?? 0,
            minute: components.minute ?? 0,
            second: components.second ?? 0
        ) : nil
        do {
            candidates = try BaziCalendarEngine.shared.calculate(
                date: BaziCivilDate(year: year, month: month, day: day),
                time: time,
                timeZoneIdentifier: timeZoneIdentifier,
                boundary: boundary
            )
            errorMessage = ""
        } catch {
            candidates = []
            errorMessage = error.localizedDescription
        }
    }

    private static var initialTimeZoneIdentifier: String {
        #if DEBUG
        if ProcessInfo.processInfo.environment["SHICAI_UI_TEST_FIXTURE"] == "1" { return "Asia/Shanghai" }
        #endif
        return TimeZone.current.identifier
    }

    private static var initialDate: Date {
        #if DEBUG
        if ProcessInfo.processInfo.environment["SHICAI_UI_TEST_FIXTURE"] == "1" {
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = TimeZone(identifier: "Asia/Shanghai")!
            return calendar.date(from: DateComponents(year: 1991, month: 4, day: 12, hour: 9, minute: 41))!
        }
        #endif
        return Date()
    }
}

private struct SettingsView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.locale) private var locale
    // 地址编辑只是草稿，连接成功后由 Store 连同对应凭据保存。
    @State private var serviceURL = ""
    @State private var servicePassword = ""
    @State private var showingGovernance = false
    @State private var exportingBackup = false
    @State private var backupDocument: BackupArchiveDocument?
    @State private var backupExportTask: Task<Void, Never>?
    @State private var showingBackupImporter = false
    @State private var confirmingBackupRestore = false
    @State private var pendingBackupURL: URL?
    @State private var pendingBackupMaximumBytes = 512 * 1024 * 1024
    @State private var pendingBackupName = ""
    @State private var backupImportError = ""
    @State private var showingAnalytics = false
    @State private var showingConfigTemplates = false
    @State private var showingOpenCapabilities = false
    @State private var showingDatabaseSettings = false
    @State private var desiredRetention = 0.9

    private var retentionSlider: some View {
        Slider(value: $desiredRetention, in: 0.7...0.99, step: 0.01) { editing in
            if !editing { Task { await store.saveSetting(key: "memoryDesiredRetention", value: .number(desiredRetention)) } }
        }
        .frame(maxWidth: typeSize.isAccessibilitySize ? .infinity : 240)
        .accessibilityLabel("目标记忆率")
    }

    private var memoryEnabled: Binding<Bool> {
        Binding(
            get: { store.snapshot.settings.bool("memoryEnabled") },
            set: { value in Task { await store.saveSetting(key: "memoryEnabled", value: .bool(value)) } }
        )
    }

    var body: some View {
        Form {
            Section {
                LabeledContent("数据服务", value: store.serviceDescription)
                LabeledContent("数据库", value: store.snapshot.database.driver == "mysql" ? "MySQL" : "SQLite")
                LabeledContent("素材库", value: store.snapshot.groups.count.formatted())
                LabeledContent("当前素材", value: store.snapshot.materials.count.formatted())
            } header: {
                AppleReadableText("状态", style: .headline)
            }
            Section {
                Toggle("启用记忆计划", isOn: memoryEnabled)
                Toggle("默认允许重复", isOn: Binding(
                    get: { store.snapshot.settings.bool("defaultAllowRepeat") },
                    set: { value in Task { await store.saveSetting(key: "defaultAllowRepeat", value: .bool(value)) } }
                ))
                Toggle("生成历史自动加入记忆", isOn: Binding(
                    get: { store.snapshot.settings.bool("memoryAutoAddHistory") },
                    set: { value in Task { await store.saveSetting(key: "memoryAutoAddHistory", value: .bool(value)) } }
                ))
                Stepper("每日最多复习：\(store.snapshot.settings.int("memoryMaxDailyReviews", default: 50))", value: Binding(
                    get: { store.snapshot.settings.int("memoryMaxDailyReviews", default: 50) },
                    set: { value in Task { await store.saveSetting(key: "memoryMaxDailyReviews", value: .number(Double(value))) } }
                ), in: 1...500)
                // 单份标签与值随布局纵排，字号切换不会替换辅助功能节点。
                AppleAdaptiveRow(spacing: 12) {
                    AppleReadableText("目标记忆率")
                        .frame(maxWidth: .infinity, alignment: .leading)
                    AppleReadableText(verbatim: desiredRetention.formatted(.percent.precision(.fractionLength(0)).locale(locale)),
                                      color: AppleSemanticColor.secondaryText)
                    retentionSlider
                }
                .font(.body)
            } header: {
                AppleReadableText("生成与记忆", style: .headline)
            }
            Section {
                Toggle("Apple 本地通知", isOn: Binding(
                    get: { store.snapshot.settings.bool("memoryAppleNotificationsEnabled") },
                    set: { value in Task { await store.setAppleMemoryNotificationsEnabled(value) } }
                ))
                DatePicker(
                    "每日提醒时间",
                    selection: timeBinding(key: "memoryNotifyTime", fallback: "19:00"),
                    displayedComponents: .hourAndMinute
                )
                Toggle("启用安静时段", isOn: Binding(
                    get: { store.snapshot.settings.bool("memoryQuietHoursEnabled") },
                    set: { value in Task { await store.saveSetting(key: "memoryQuietHoursEnabled", value: .bool(value)) } }
                ))
                if store.snapshot.settings.bool("memoryQuietHoursEnabled") {
                    DatePicker(
                        "安静开始",
                        selection: timeBinding(key: "memoryQuietStart", fallback: "22:00"),
                        displayedComponents: .hourAndMinute
                    )
                    DatePicker(
                        "安静结束",
                        selection: timeBinding(key: "memoryQuietEnd", fallback: "08:00"),
                        displayedComponents: .hourAndMinute
                    )
                }
                Picker("稍后提醒", selection: Binding(
                    get: { store.snapshot.settings.int("memorySnoozeMinutes", default: 120) },
                    set: { value in Task { await store.saveSetting(key: "memorySnoozeMinutes", value: .number(Double(value))) } }
                )) {
                    Text("30 分钟").tag(30)
                    Text("1 小时").tag(60)
                    Text("2 小时").tag(120)
                    Text("4 小时").tag(240)
                    Text("8 小时").tag(480)
                    Text("1 天").tag(1_440)
                }
                Button("按当前时长稍后提醒", systemImage: "clock.badge.plus") {
                    Task { await store.snoozeMemoryReminder() }
                }
                .disabled(!store.snapshot.settings.bool("memoryAppleNotificationsEnabled"))
                AppleReadableText("本地提醒登记到系统后，即使退出应用也会按时出现；安静时段内的提醒会顺延到结束时间。",
                                  style: .caption, color: AppleSemanticColor.secondaryText)
            } header: {
                AppleReadableText("复习提醒", style: .headline)
            }
            Section("外观") {
                Picker("主题", selection: Binding(
                    get: { store.snapshot.settings.string("theme", default: "system") },
                    set: { value in Task { await store.saveSetting(key: "theme", value: .string(value)) } }
                )) {
                    Text("跟随系统").tag("system")
                    Text("浅色").tag("light")
                    Text("深色").tag("dark")
                }
            }
            Section("数据与治理") {
                Button("分析与公平性", systemImage: "chart.xyaxis.line") { showingAnalytics = true }
                Button("配置模板", systemImage: "square.stack.3d.up") { showingConfigTemplates = true }
                Button("数据库连接", systemImage: "cylinder.split.1x2") { showingDatabaseSettings = true }
                Button("开放能力", systemImage: "network") { showingOpenCapabilities = true }
                Button("导出 ZIP 备份", systemImage: "externaldrive.badge.timemachine") {
                    backupExportTask?.cancel()
                    backupExportTask = Task {
                        if let archive = await store.prepareBackupArchiveFile(), !Task.isCancelled {
                            backupDocument = BackupArchiveDocument(archive: archive)
                            exportingBackup = true
                        }
                    }
                }
                Button("恢复 ZIP 备份", systemImage: "externaldrive.badge.arrow.down") {
                    showingBackupImporter = true
                }
                Button("诊断与回收站", systemImage: "stethoscope") {
                    showingGovernance = true
                    Task { await store.loadGovernance() }
                }
            }
            Section("关于与隐私") {
                LabeledContent("版本", value: appVersionDescription)
                NavigationLink("隐私与数据") { PrivacyDisclosureView() }
            }
            Section("服务连接") {
                TextField("https://example.com", text: $serviceURL)
                    #if os(iOS)
                    .textContentType(.URL)
                    #endif
                    .autocorrectionDisabled()
                AppleLabeledTextField("访问密码", text: $servicePassword, isSecure: true)
                Button("连接") { Task { await store.connect(baseURL: serviceURL, password: servicePassword) } }
                Text("公网地址必须使用 HTTPS；HTTP 仅允许 localhost、.local 与私有局域网地址。")
                    .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
            }
        }
        .formStyle(.grouped)
        .onAppear {
            desiredRetention = store.snapshot.settings.double("memoryDesiredRetention", default: 0.9)
            serviceURL = UserDefaults.standard.string(forKey: "apple.serviceURL") ?? ""
        }
        .sheet(isPresented: $showingGovernance) { GovernanceView() }
        .sheet(isPresented: $showingAnalytics) { AnalyticsDashboardSheet() }
        .sheet(isPresented: $showingConfigTemplates) { ConfigTemplateCenterSheet() }
        .sheet(isPresented: $showingDatabaseSettings) { DatabaseSettingsView() }
        .sheet(isPresented: $showingOpenCapabilities) { OpenCapabilitiesView() }
        .fileExporter(
            isPresented: $exportingBackup,
            document: backupDocument,
            contentType: .zip,
            defaultFilename: "shicai-backup"
        ) { _ in
            backupDocument = nil
            store.cancelBackupArchiveExport()
        }
        .onChange(of: store.backupArchiveFile?.url) { url in
            if url == nil { exportingBackup = false; backupDocument = nil }
        }
        .onDisappear {
            backupExportTask?.cancel()
            backupExportTask = nil
            backupDocument = nil
            store.cancelBackupArchiveExport()
        }
        .fileImporter(isPresented: $showingBackupImporter, allowedContentTypes: [.zip], allowsMultipleSelection: false) { result in
            guard case .success(let urls) = result, let url = urls.first else { return }
            Task {
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                let capabilities = try? await store.client.call(.load_library_file_capabilities)
                let maximumBytes = min(4 * 1024 * 1024 * 1024,
                    Int(ProcessInfo.processInfo.environment["SHICAI_BACKUP_IMPORT_MAX_BYTES"] ?? "")
                        ?? capabilities?["maxZipRestoreBytes"]?.intValue ?? 512 * 1024 * 1024)
                guard let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize,
                      size > 0, size <= maximumBytes else {
                    backupImportError = "\(url.lastPathComponent)：备份为空、无法读取或超过当前恢复上限"
                    return
                }
                pendingBackupURL = url; pendingBackupMaximumBytes = maximumBytes
                pendingBackupName = url.lastPathComponent
                confirmingBackupRestore = true
            }
        }
        .confirmationDialog("恢复“\(pendingBackupName)”？", isPresented: $confirmingBackupRestore, titleVisibility: .visible) {
            Button("恢复并替换现有数据", role: .destructive) {
                guard let url = pendingBackupURL else { return }
                pendingBackupURL = nil
                Task { await store.restoreBackupArchiveFile(url, maximumBytes: pendingBackupMaximumBytes) }
            }
            Button("取消", role: .cancel) { pendingBackupURL = nil }
        } message: {
            Text("恢复会替换当前素材、语录、历史、记忆计划、背景和设置。操作会记录在服务端操作日志中，可按服务端策略撤销。")
        }
        .alert("无法读取备份", isPresented: Binding(
            get: { !backupImportError.isEmpty },
            set: { if !$0 { backupImportError = "" } }
        )) {
            Button("好", role: .cancel) { backupImportError = "" }
        } message: {
            Text(backupImportError)
        }
    }

    private func timeBinding(key: String, fallback: String) -> Binding<Date> {
        Binding(
            get: { dateForTime(store.snapshot.settings.string(key, default: fallback), fallback: fallback) },
            set: { date in
                let components = Calendar.current.dateComponents([.hour, .minute], from: date)
                let value = String(format: "%02d:%02d", components.hour ?? 0, components.minute ?? 0)
                Task { await store.saveSetting(key: key, value: .string(value)) }
            }
        )
    }

    private func dateForTime(_ value: String, fallback: String) -> Date {
        let source = value.split(separator: ":").compactMap { Int($0) }
        let fallbackParts = fallback.split(separator: ":").compactMap { Int($0) }
        let parts = source.count == 2 ? source : fallbackParts
        return Calendar.current.date(
            bySettingHour: parts.first ?? 0,
            minute: parts.count > 1 ? parts[1] : 0,
            second: 0,
            of: Date()
        ) ?? Date()
    }
}

private struct PrivacyDisclosureView: View {
    var body: some View {
        List {
            Section("数据位置") {
                Text("macOS 默认把素材、语录和历史保存在本机应用支持目录；iPhone 与 iPad 只连接您配置的数据服务。")
                Text("导入的文件和背景图片只会发送到当前数据服务，用于您主动执行的导入、备份和同步操作。")
            }
            Section("设备存储") {
                LabeledContent("服务地址", value: "系统偏好设置")
                LabeledContent("访问密码", value: "系统钥匙串")
            }
            Section("当前客户端") {
                Label("不包含广告或跨应用跟踪", systemImage: "hand.raised")
                Label("不包含第三方分析 SDK", systemImage: "chart.bar.xaxis")
                Text("发行方若改变服务器数据流或加入遥测，必须同步更新应用内说明、PrivacyInfo.xcprivacy 和 App Store 隐私标签。")
                    .foregroundStyle(AppleSemanticColor.secondaryText)
            }
        }
        .navigationTitle("隐私与数据")
    }
}

private var appVersionDescription: String {
    let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "—"
    let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "—"
    return "\(version) (\(build))"
}

private struct GovernanceView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var diagnosticDocument: DiagnosticBundleDocument?
    @State private var diagnosticFileName = "random-token-diagnostic"
    @State private var exportingDiagnostic = false
    @State private var confirmingRevokeOthers = false
    @State private var pendingUndo: OperationJournalEntry?

    var body: some View {
        NavigationStack {
            List {
                Section("访问控制") {
                    if let audit = store.accessAudit {
                        Toggle("只读访问模式", isOn: Binding(
                            get: { audit.readOnly },
                            set: { value in Task { await store.setReadOnlyAccess(value) } }
                        ))
                        .disabled(!audit.writable)
                        LabeledContent("访问密码", value: audit.required ? "已启用" : "未启用")
                        LabeledContent("活动会话", value: audit.sessions.count.formatted())
                        if !audit.failures.isEmpty || audit.lockedSourceCount > 0 {
                            Label("失败记录 \(audit.failures.count)，锁定来源 \(audit.lockedSourceCount)", systemImage: "exclamationmark.shield")
                                .foregroundStyle(AppleSemanticColor.warning)
                        }
                        if !audit.failures.isEmpty {
                            DisclosureGroup("查看访问失败记录") {
                                ForEach(audit.failures) { failure in
                                    VStack(alignment: .leading, spacing: 3) {
                                        HStack {
                                            Text(failure.ip.isEmpty ? "未知来源" : failure.ip).font(.headline)
                                            Spacer()
                                            Text("\(failure.count) 次")
                                            if failure.locked { Text("已锁定").foregroundStyle(AppleSemanticColor.danger) }
                                        }
                                        Text("\(failure.reason) · \(failure.createdAt)")
                                            .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                                    }.padding(.vertical, 2)
                                }
                            }
                        }
                        Button("登出其他会话", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
                            confirmingRevokeOthers = true
                        }
                        .disabled(!audit.sessions.contains { !$0.current })
                        ForEach(audit.sessions) { session in
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(session.current ? "当前会话" : session.scope == "feedback-watch" ? "Apple Watch 反馈连接" : session.ip).font(.headline)
                                    Spacer()
                                    if session.current { Text("当前").foregroundStyle(AppleSemanticColor.secondaryText) }
                                    else { Button("登出", role: .destructive) { Task { await store.revokeAccessSession(session) } } }
                                }
                                Text(session.userAgent).accessibleLineLimit(2).foregroundStyle(AppleSemanticColor.secondaryText)
                                Text(session.scope == "feedback-watch" ? "仅允许反馈同步，可随时撤销" : "权限范围：\(session.scope)")
                                    .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                                if session.scope == "feedback-watch" {
                                    Text(watchSessionSummary(session))
                                        .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                                }
                                Text("最近活动 \(session.lastSeenAt) · 到期 \(session.expiresAt)")
                                    .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                            }.padding(.vertical, 3)
                        }
                    } else {
                        ProgressView()
                    }
                }
                Section("媒体一致性") {
                    if let report = store.mediaConsistency {
                        LabeledContent("已检查", value: report.checkedFileCount.formatted())
                        LabeledContent("缺失文件", value: report.missingCount.formatted())
                        LabeledContent("孤立文件", value: report.orphanCount.formatted())
                        LabeledContent("大小不符", value: report.sizeMismatchCount.formatted())
                        LabeledContent("内容不符", value: report.hashMismatchCount.formatted())
                        if !report.checkedAt.isEmpty { Text(report.checkedAt).font(.caption).foregroundStyle(AppleSemanticColor.secondaryText) }
                    } else {
                        Text("尚未在本次会话执行媒体巡检").foregroundStyle(AppleSemanticColor.secondaryText)
                    }
                    Button("运行媒体一致性巡检", systemImage: "externaldrive.badge.checkmark") {
                        Task { await store.runMediaConsistencyCheck() }
                    }
                }
                Section("可撤销操作") {
                    if store.operationJournal.isEmpty {
                        Text("没有操作记录").foregroundStyle(AppleSemanticColor.secondaryText)
                    } else {
                        ForEach(store.operationJournal) { entry in
                            VStack(alignment: .leading, spacing: 5) {
                                HStack {
                                    Text(entry.summary).font(.headline)
                                    Spacer()
                                    if entry.reversible && entry.status == "active" {
                                        Button("撤销") { pendingUndo = entry }
                                    } else {
                                        Text(entry.status == "undone" ? "已撤销" : "不可撤销").foregroundStyle(AppleSemanticColor.secondaryText)
                                    }
                                }
                                Text("\(entry.actorLabel) · \(entry.createdAt)").font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                            }.padding(.vertical, 3)
                        }
                    }
                }
                Section("回收站") {
                    if store.recycleEntries.isEmpty {
                        Text("回收站为空").foregroundStyle(AppleSemanticColor.secondaryText)
                    } else {
                        ForEach(store.recycleEntries) { entry in
                            VStack(alignment: .leading, spacing: 5) {
                                HStack { Text(entry.label).font(.headline); Spacer(); Button("恢复") { Task { await store.restoreRecycleEntry(entry) } } }
                                if !entry.summary.isEmpty { Text(entry.summary).accessibleLineLimit(2).foregroundStyle(AppleSemanticColor.secondaryText) }
                                Text(entry.deletedAt).font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                            }.padding(.vertical, 3)
                        }
                    }
                }
                Section("诊断报告") {
                    if store.diagnosticsReport.isEmpty { ProgressView() }
                    else { Text(store.diagnosticsReport).font(.system(.caption, design: .monospaced)).textSelection(.enabled) }
                }
            }
            .navigationTitle("数据治理")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } }
                ToolbarItemGroup(placement: .primaryAction) {
                    Button("导出诊断包", systemImage: "square.and.arrow.up") {
                        Task {
                            await store.prepareDiagnosticBundle()
                            if let bundle = store.diagnosticBundle {
                                diagnosticDocument = DiagnosticBundleDocument(content: bundle.content)
                                diagnosticFileName = URL(fileURLWithPath: bundle.fileName).deletingPathExtension().lastPathComponent
                                exportingDiagnostic = true
                            }
                        }
                    }
                    Button("刷新") { Task { await store.loadGovernance() } }
                }
            }
        }
        .fileExporter(
            isPresented: $exportingDiagnostic,
            document: diagnosticDocument,
            contentType: .json,
            defaultFilename: diagnosticFileName
        ) { _ in diagnosticDocument = nil }
        .confirmationDialog("登出所有其他会话？", isPresented: $confirmingRevokeOthers, titleVisibility: .visible) {
            Button("登出其他会话", role: .destructive) { Task { await store.revokeOtherAccessSessions() } }
            Button("取消", role: .cancel) {}
        } message: {
            Text("其他设备需要重新验证访问密码，当前会话不会退出。")
        }
        .confirmationDialog("撤销“\(pendingUndo?.summary ?? "此操作")”？", isPresented: Binding(
            get: { pendingUndo != nil }, set: { if !$0 { pendingUndo = nil } }
        ), titleVisibility: .visible) {
            Button("撤销操作", role: .destructive) {
                guard let entry = pendingUndo else { return }
                pendingUndo = nil
                Task { await store.undoOperation(entry) }
            }
            Button("取消", role: .cancel) { pendingUndo = nil }
        } message: {
            Text("将按操作日志恢复之前的数据状态。")
        }
        #if os(macOS)
        .frame(minWidth: 720, minHeight: 560)
        #endif
    }

    private func watchSessionSummary(_ session: AccessSession) -> String {
        let transport = session.lastTransport.isEmpty ? "尚未同步" : session.lastTransport
        return "\(session.deviceName) · \(transport) · 成功请求 \(session.syncCount) · 待同步 \(session.pendingCount) · 重试 \(session.retryCount)"
    }
}

private struct DiagnosticBundleDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    let content: String

    init(content: String) { self.content = content }

    init(configuration: ReadConfiguration) throws {
        content = String(data: configuration.file.regularFileContents ?? Data(), encoding: .utf8) ?? ""
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: Data(content.utf8))
    }
}

private struct BackupArchiveDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.zip] }
    let archive: TemporaryBackupArchive

    init(archive: TemporaryBackupArchive) { self.archive = archive }

    init(configuration: ReadConfiguration) throws {
        // 中文注释：此文档仅用于导出，恢复仍走既有受预算约束的导入路径。
        throw CocoaError(.fileReadUnsupportedScheme)
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        // 中文注释：延迟从文件读取，应用不再同时持有 Store、Document 两份完整 ZIP。
        try FileWrapper(url: archive.url, options: [])
    }
}

struct EmptyState: View {
    let title: String
    let systemImage: String
    let detail: String
    @ScaledMetric(relativeTo: .largeTitle) private var iconSize = 38

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: systemImage).font(.system(size: iconSize)).foregroundStyle(.secondary)
                .accessibilityHidden(true)
            Text(title).font(.title3).fontWeight(.semibold)
            Text(detail).foregroundStyle(AppleSemanticColor.secondaryText).multilineTextAlignment(.center)
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .combine)
    }
}

private struct NativeTestAccessibilityEnvironment: ViewModifier {
    @ViewBuilder
    func body(content: Content) -> some View {
        // iOS 使用真实系统字号，审计才能在运行中切换大小；macOS 预览保留环境覆盖。
        #if DEBUG && os(macOS)
        if ProcessInfo.processInfo.environment["SHICAI_UI_TEST_VARIANT"] == "largest-text" {
            content.dynamicTypeSize(.accessibility5)
        } else if ProcessInfo.processInfo.environment["SHICAI_UI_TEST_VARIANT"] == "large-text" {
            content.dynamicTypeSize(.accessibility2)
        } else {
            content
        }
        #else
        content
        #endif
    }
}

private extension View {
    @ViewBuilder
    func platformFullScreenCover<Content: View>(
        isPresented: Binding<Bool>,
        @ViewBuilder content: @escaping () -> Content
    ) -> some View {
        #if os(macOS)
        sheet(isPresented: isPresented, content: content)
        #else
        fullScreenCover(isPresented: isPresented, content: content)
        #endif
    }

    @ViewBuilder
    func platformSheetFrame(minWidth: CGFloat, minHeight: CGFloat) -> some View {
        #if os(macOS)
        frame(minWidth: minWidth, minHeight: minHeight)
        #else
        self
        #endif
    }
}
