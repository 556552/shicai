import SwiftUI

struct LibraryOrganizerSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var editingCategory: MaterialCategory?
    @State private var showingNewCategory = false
    @State private var newCategoryParentID: Int?
    @State private var deletingCategory: MaterialCategory?

    var body: some View {
        NavigationStack {
            List {
                Section("分类") {
                    if store.snapshot.categories.isEmpty {
                        Text("还没有分类").foregroundStyle(AppleSemanticColor.secondaryText)
                    } else {
                        ForEach(store.snapshot.categories) { category in
                            Button { editingCategory = category } label: {
                                HStack {
                                    Image(systemName: category.childCount > 0 ? "folder.fill" : "folder")
                                        .foregroundStyle(category.childCount > 0 ? AppleSemanticColor.actionText : Color.secondary)
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(category.name).font(.headline)
                                        Text("\(category.groupCount) 个素材库 · \(category.itemCount) 条素材 · 层级 \(category.depth + 1)")
                                            .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                                    }
                                    Spacer()
                                    Image(systemName: "chevron.right").foregroundStyle(.tertiary)
                                }
                                .padding(.leading, CGFloat(min(category.depth, 12) * 14))
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .contextMenu {
                                Button("新建子分类", systemImage: "folder.badge.plus") {
                                    newCategoryParentID = category.id
                                    showingNewCategory = true
                                }
                                Button("上移", systemImage: "arrow.up") { Task { await store.moveMaterialCategory(category, direction: -1) } }
                                Button("下移", systemImage: "arrow.down") { Task { await store.moveMaterialCategory(category, direction: 1) } }
                                Button("重命名", systemImage: "pencil") { editingCategory = category }
                                Button("删除分类", systemImage: "trash", role: .destructive) { deletingCategory = category }
                            }
                        }
                    }
                }
                Section("素材库归类") {
                    ForEach(store.snapshot.groups) { group in
                        HStack {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(group.name).font(.headline)
                                Text("\(group.itemCount) 条素材").font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                            }
                            Spacer()
                            Menu(categoryName(for: group.categoryID)) {
                                Button("未分类") { Task { await store.assignGroup(group, to: nil) } }
                                ForEach(store.snapshot.categories) { category in
                                    Button(store.categoryPath(category.id)) { Task { await store.assignGroup(group, to: category.id) } }
                                }
                            }
                        }.padding(.vertical, 3)
                    }
                }
            }
            .navigationTitle("素材库分类")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } }
                ToolbarItem(placement: .primaryAction) {
                    Button("新建分类", systemImage: "folder.badge.plus") {
                        newCategoryParentID = MaterialCategoryCreationPreference.rememberedParentID(
                            scope: preferenceScope,
                            categories: store.snapshot.categories
                        )
                        showingNewCategory = true
                    }
                }
            }
        }
        .sheet(isPresented: $showingNewCategory) { CategoryEditorSheet(category: nil, initialParentID: newCategoryParentID) }
        .sheet(item: $editingCategory) { category in CategoryEditorSheet(category: category) }
        .confirmationDialog("删除“\(deletingCategory?.name ?? "此分类")”？", isPresented: Binding(
            get: { deletingCategory != nil }, set: { if !$0 { deletingCategory = nil } }
        ), titleVisibility: .visible) {
            if let deletingCategory {
                Button("删除分类", role: .destructive) {
                    Task { await store.deleteMaterialCategory(deletingCategory) }
                    self.deletingCategory = nil
                }
            }
            Button("取消", role: .cancel) { deletingCategory = nil }
        } message: {
            Text("直属子分类会提升一级，直属素材库会移到父分类或“未分类”；素材和素材库本身不会被删除。")
        }
        .libraryOrganizationFrame(minWidth: 680, minHeight: 560)
    }

    private func categoryName(for id: Int?) -> String {
        guard let id else { return "未分类" }
        return store.categoryPath(id)
    }

    private var preferenceScope: String {
        MaterialCategoryCreationPreference.dataSourceScope(
            serviceURL: UserDefaults.standard.string(forKey: "apple.serviceURL") ?? "",
            database: store.snapshot.database
        )
    }
}

private struct CategoryEditorSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let category: MaterialCategory?
    @State private var name: String
    @State private var parentID: Int?
    @FocusState private var nameFocused: Bool

    init(category: MaterialCategory?, initialParentID: Int? = nil) {
        self.category = category
        _name = State(initialValue: category?.name ?? "")
        _parentID = State(initialValue: category?.parentID ?? initialParentID)
    }

    private var invalidParentIDs: Set<Int> {
        guard let category else { return [] }
        return store.categoryDescendantIDs(category.id)
    }

    var body: some View {
        let excludedParentIDs = invalidParentIDs
        NavigationStack {
            Form {
                Section("分类") {
                    TextField("分类名称", text: $name)
                        .focused($nameFocused)
                }
                Section("保存目录") {
                    Picker("父分类", selection: $parentID) {
                        Text("根分类").tag(nil as Int?)
                        ForEach(store.snapshot.categories.filter { !excludedParentIDs.contains($0.id) }) { candidate in
                            Text(store.categoryPath(candidate.id)).tag(Optional(candidate.id))
                        }
                    }
                    if category == nil {
                        Text("保存成功后保留这个目录，可继续输入下一个同级分类。")
                            .font(.caption)
                            .foregroundStyle(AppleSemanticColor.secondaryText)
                    }
                }
            }
                .formStyle(.grouped)
                .navigationTitle(category == nil ? "新建分类" : "重命名分类")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button(category == nil ? "完成" : "取消") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button(category == nil ? "保存并继续" : "保存") {
                            Task {
                                if let category {
                                    if name.trimmingCharacters(in: .whitespacesAndNewlines) != category.name {
                                        await store.renameMaterialCategory(category, name: name)
                                    }
                                    if parentID != category.parentID {
                                        await store.moveMaterialCategory(category, parentID: parentID)
                                    }
                                    dismiss()
                                } else {
                                    guard await store.createMaterialCategory(name: name, parentID: parentID) else { return }
                                    MaterialCategoryCreationPreference.save(
                                        parentID: parentID,
                                        scope: preferenceScope,
                                        categories: store.snapshot.categories
                                    )
                                    name = ""
                                    nameFocused = true
                                }
                            }
                        }
                        .disabled(store.isBusy || name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || (name == category?.name && parentID == category?.parentID))
                    }
                }
        }
        .onAppear { nameFocused = true }
        .libraryOrganizationFrame(minWidth: 400, minHeight: 260)
    }

    private var preferenceScope: String {
        MaterialCategoryCreationPreference.dataSourceScope(
            serviceURL: UserDefaults.standard.string(forKey: "apple.serviceURL") ?? "",
            database: store.snapshot.database
        )
    }
}

struct TagCenterSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var selectedTab = "tags"
    @State private var editingTag: TagCenterEntry?
    @State private var mergingTag: TagCenterEntry?
    @State private var deletingTag: TagCenterEntry?
    @State private var editingRule: AutoTagRule?
    @State private var showingNewRule = false
    @State private var deletingRule: AutoTagRule?
    @State private var confirmingCleanup = false
    @State private var confirmingApplyRules = false

    var body: some View {
        NavigationStack {
            TabView(selection: $selectedTab) {
                tagList
                    .tabItem { Label("标签", systemImage: "tag") }
                    .tag("tags")
                ruleList
                    .tabItem { Label("自动规则", systemImage: "wand.and.stars") }
                    .tag("rules")
            }
            .navigationTitle("标签中心")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } }
                ToolbarItemGroup(placement: .primaryAction) {
                    if selectedTab == "tags" {
                        Menu("标签范围", systemImage: "line.3.horizontal.decrease.circle") {
                            Picker("来源", selection: $store.tagSource) {
                                Text("全部").tag("all")
                                Text("仅素材").tag("material")
                                Text("仅语录").tag("quote")
                                Text("两者共用").tag("mixed")
                                Text("未使用").tag("unused")
                            }
                            Divider()
                            Button("清理未使用标签", systemImage: "trash", role: .destructive) { confirmingCleanup = true }
                        }
                    } else {
                        Button("应用全部规则", systemImage: "wand.and.stars") { confirmingApplyRules = true }
                            .disabled(store.autoTagRules.filter(\.enabled).isEmpty)
                        Button("新建规则", systemImage: "plus") { showingNewRule = true }
                    }
                }
            }
        }
        .task { await store.loadTagCenter() }
        .onChange(of: store.tagSource) { _ in Task { await store.loadTagCenter() } }
        .sheet(item: $editingTag) { tag in TagEditorSheet(tag: tag) }
        .sheet(item: $mergingTag) { tag in TagMergeSheet(tag: tag) }
        .sheet(item: $editingRule) { rule in AutoTagRuleEditorSheet(rule: rule) }
        .sheet(isPresented: $showingNewRule) { AutoTagRuleEditorSheet(rule: nil) }
        .confirmationDialog("删除标签 #\(deletingTag?.name ?? "")？", isPresented: Binding(
            get: { deletingTag != nil }, set: { if !$0 { deletingTag = nil } }
        ), titleVisibility: .visible) {
            if let deletingTag {
                Button("从所有内容中删除标签", role: .destructive) {
                    Task { await store.deleteTag(deletingTag) }
                    self.deletingTag = nil
                }
            }
            Button("取消", role: .cancel) { deletingTag = nil }
        } message: {
            Text("标签会从所有素材、语录和自动规则目标中移除，内容本身不会删除。")
        }
        .confirmationDialog("删除自动规则“\(deletingRule?.name ?? "")”？", isPresented: Binding(
            get: { deletingRule != nil }, set: { if !$0 { deletingRule = nil } }
        ), titleVisibility: .visible) {
            if let deletingRule {
                Button("删除规则", role: .destructive) {
                    Task { await store.deleteAutoTagRule(deletingRule) }
                    self.deletingRule = nil
                }
            }
            Button("取消", role: .cancel) { deletingRule = nil }
        }
        .confirmationDialog("清理未使用标签？", isPresented: $confirmingCleanup, titleVisibility: .visible) {
            Button("清理", role: .destructive) { Task { await store.cleanupUnusedTags() } }
            Button("取消", role: .cancel) {}
        } message: {
            Text("只会删除没有关联任何有效素材或语录的标签及失效索引。")
        }
        .confirmationDialog("将自动规则应用到全部内容？", isPresented: $confirmingApplyRules, titleVisibility: .visible) {
            Button("应用规则") { Task { await store.applyAutoTagRules() } }
            Button("取消", role: .cancel) {}
        } message: {
            Text("所有已启用规则会扫描现有素材与语录，只添加目标标签，不删除已有标签。")
        }
        .libraryOrganizationFrame(minWidth: 760, minHeight: 620)
    }

    private var tagList: some View {
        Group {
            if store.tagEntries.isEmpty {
                VStack(spacing: 12) {
                    Image(systemName: "tag").font(.largeTitle).foregroundStyle(.secondary)
                    Text(store.tagSearch.isEmpty ? "没有标签" : "没有匹配标签").font(.headline)
                }.frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                List(store.tagEntries) { tag in
                    Button { editingTag = tag } label: {
                        HStack(spacing: 12) {
                            Circle().fill(tagColor(tag.color)).frame(width: 12, height: 12)
                            VStack(alignment: .leading, spacing: 4) {
                                Text("#\(tag.name)").font(.headline)
                                HStack {
                                    Text("素材 \(tag.materialCount)")
                                    Text("语录 \(tag.quoteCount)")
                                    if !tag.groupName.isEmpty { Text(tag.groupName) }
                                }.font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                            }
                            Spacer()
                            Text(tag.totalCount.formatted()).foregroundStyle(AppleSemanticColor.secondaryText)
                        }.contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .contextMenu {
                        Button("编辑", systemImage: "pencil") { editingTag = tag }
                        Button("合并到…", systemImage: "arrow.triangle.merge") { mergingTag = tag }
                        Button("删除", systemImage: "trash", role: .destructive) { deletingTag = tag }
                    }
                }
            }
        }
        .isolatedSearchable(text: $store.tagSearch, prompt: "搜索标签", onSearch: {
            Task { await store.loadTagCenter() }
        })
        .onChange(of: store.tagSearch) { query in
            if query.isEmpty { Task { await store.loadTagCenter() } }
        }
    }

    private var ruleList: some View {
        Group {
            if store.autoTagRules.isEmpty {
                VStack(spacing: 12) {
                    Image(systemName: "wand.and.stars").font(.largeTitle).foregroundStyle(.secondary)
                    Text("没有自动打标签规则").font(.headline)
                }.frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                List(store.autoTagRules) { rule in
                    Button { editingRule = rule } label: {
                        VStack(alignment: .leading, spacing: 5) {
                            HStack {
                                Text(rule.name).font(.headline)
                                Spacer()
                                Text(rule.enabled ? "已启用" : "已停用")
                                    .foregroundStyle(rule.enabled ? AppleSemanticColor.success : Color.secondary)
                            }
                            Text(rule.matchMode == "tagless" ? "匹配无标签内容" : "\(ruleMatchLabel(rule.matchMode))“\(rule.pattern)”")
                                .foregroundStyle(AppleSemanticColor.secondaryText)
                            Text("添加：\(rule.targetTags.map { "#\($0)" }.joined(separator: "  ")) · 优先级 \(rule.priority)")
                                .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                        }.contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .contextMenu {
                        Button("编辑", systemImage: "pencil") { editingRule = rule }
                        Button("删除", systemImage: "trash", role: .destructive) { deletingRule = rule }
                    }
                }
            }
        }
    }
}

private struct TagEditorSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let tag: TagCenterEntry
    @State private var name: String
    @State private var color: String
    @State private var groupName: String

    init(tag: TagCenterEntry) {
        self.tag = tag
        _name = State(initialValue: tag.name)
        _color = State(initialValue: tag.color)
        _groupName = State(initialValue: tag.groupName)
    }

    var body: some View {
        NavigationStack {
            Form {
                TextField("标签名称", text: $name)
                TextField("颜色（例如 #007AFF，可留空）", text: $color)
                TextField("标签分组（可留空）", text: $groupName)
            }
            .formStyle(.grouped).navigationTitle("编辑标签")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") { Task { await store.saveTag(tag, name: name, color: color, groupName: groupName); dismiss() } }
                        .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }.libraryOrganizationFrame(minWidth: 460, minHeight: 300)
    }
}

private struct TagMergeSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let tag: TagCenterEntry
    @State private var targetName = ""

    var body: some View {
        NavigationStack {
            Form {
                LabeledContent("源标签", value: "#\(tag.name)")
                TextField("目标标签名称", text: $targetName)
                if !store.tagSuggestions.filter({ $0.name != tag.name }).isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack {
                            ForEach(store.tagSuggestions.filter { $0.name != tag.name }.prefix(12)) { suggestion in
                                Button("#\(suggestion.name)") { targetName = suggestion.name }
                                    .buttonStyle(.bordered)
                            }
                        }
                    }
                    .accessibilityLabel("目标标签建议")
                }
                Text("目标标签不存在时会自动创建；源标签的内容和自动规则目标都会迁移。")
                    .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
            }
            .task(id: targetName) {
                try? await Task.sleep(nanoseconds: 250_000_000)
                guard !Task.isCancelled else { return }
                await store.loadTagSuggestions(targetName)
            }
            .formStyle(.grouped).navigationTitle("合并标签")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("合并") { Task { await store.mergeTag(tag, into: targetName); dismiss() } }
                        .disabled(targetName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || targetName == tag.name)
                }
            }
        }.libraryOrganizationFrame(minWidth: 460, minHeight: 280)
    }
}

private struct AutoTagRuleEditorSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let rule: AutoTagRule?
    @State private var name: String
    @State private var sourceType: String
    @State private var matchMode: String
    @State private var pattern: String
    @State private var targetText: String
    @State private var enabled: Bool
    @State private var priority: Int

    init(rule: AutoTagRule?) {
        self.rule = rule
        _name = State(initialValue: rule?.name ?? "")
        _sourceType = State(initialValue: rule?.sourceType ?? "all")
        _matchMode = State(initialValue: rule?.matchMode ?? "contains")
        _pattern = State(initialValue: rule?.pattern ?? "")
        _targetText = State(initialValue: rule?.targetTags.joined(separator: "，") ?? "")
        _enabled = State(initialValue: rule?.enabled ?? true)
        _priority = State(initialValue: rule?.priority ?? 100)
    }

    private var targetTags: [String] {
        targetText.components(separatedBy: CharacterSet(charactersIn: ",，;； \n\t"))
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "#", with: "") }
            .filter { !$0.isEmpty }
    }

    var body: some View {
        NavigationStack {
            Form {
                TextField("规则名称", text: $name)
                Picker("内容来源", selection: $sourceType) {
                    Text("素材与语录").tag("all")
                    Text("仅素材").tag("material")
                    Text("仅语录").tag("quote")
                }
                Picker("匹配方式", selection: $matchMode) {
                    Text("包含").tag("contains")
                    Text("开头是").tag("starts_with")
                    Text("结尾是").tag("ends_with")
                    Text("完全相等").tag("equals")
                    Text("尚无标签").tag("tagless")
                }
                if matchMode != "tagless" { TextField("匹配内容", text: $pattern) }
                TextField("目标标签（逗号分隔）", text: $targetText)
                Toggle("启用规则", isOn: $enabled)
                Stepper("优先级：\(priority)", value: $priority, in: 0...10_000)
            }
            .formStyle(.grouped).navigationTitle(rule == nil ? "新建自动规则" : "编辑自动规则")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") {
                        Task {
                            await store.saveAutoTagRule(
                                id: rule?.id, name: name, sourceType: sourceType, matchMode: matchMode,
                                pattern: pattern, targetTags: targetTags, enabled: enabled, priority: priority
                            )
                            dismiss()
                        }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || targetTags.isEmpty || (matchMode != "tagless" && pattern.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty))
                }
            }
        }.libraryOrganizationFrame(minWidth: 520, minHeight: 430)
    }
}

private func tagColor(_ value: String) -> Color {
    let hex = value.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
    guard hex.count == 6, let rgb = UInt64(hex, radix: 16) else { return .accentColor }
    return Color(
        red: Double((rgb >> 16) & 0xff) / 255,
        green: Double((rgb >> 8) & 0xff) / 255,
        blue: Double(rgb & 0xff) / 255
    )
}

private func ruleMatchLabel(_ value: String) -> String {
    switch value {
    case "starts_with": return "开头是"
    case "ends_with": return "结尾是"
    case "equals": return "完全等于"
    default: return "包含"
    }
}

private extension View {
    @ViewBuilder
    func libraryOrganizationFrame(minWidth: CGFloat, minHeight: CGFloat) -> some View {
        #if os(macOS)
        frame(minWidth: minWidth, minHeight: minHeight)
        #else
        self
        #endif
    }
}
