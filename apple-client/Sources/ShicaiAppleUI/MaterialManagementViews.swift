import SwiftUI

struct GroupManagementSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let group: MaterialGroup
    @State private var name: String
    @State private var pendingAction: GroupAction?
    @State private var showingMerge = false
    @State private var showingDisplayConfig = false

    init(group: MaterialGroup) {
        self.group = group
        _name = State(initialValue: group.name)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("素材库") {
                    LabeledContent("素材总数", value: group.itemCount.formatted())
                    LabeledContent("已启用", value: group.enabledCount.formatted())
                }
                Section("名称") {
                    TextField("素材库名称", text: $name)
                    Button("保存名称") {
                        Task { await store.renameGroup(group, name: name); dismiss() }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || name == group.name)
                }
                Section("整理") {
                    Button("复制素材库", systemImage: "doc.on.doc") {
                        Task { await store.copyGroup(group); dismiss() }
                    }
                    Button("合并其他素材库到此处", systemImage: "arrow.triangle.merge") { showingMerge = true }
                        .disabled(store.snapshot.groups.count < 2)
                    Button("展示配置", systemImage: "rectangle.3.group") { showingDisplayConfig = true }
                    Button("归档素材库", systemImage: "archivebox") { pendingAction = .archive }
                    Button("清空素材", systemImage: "rectangle.stack.badge.minus", role: .destructive) { pendingAction = .clear }
                        .disabled(group.itemCount == 0)
                    Button("移到回收站", systemImage: "trash", role: .destructive) { pendingAction = .delete }
                }
            }
            .formStyle(.grouped)
            .navigationTitle("管理素材库")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } } }
        }
        .confirmationDialog(pendingAction?.title ?? "", isPresented: Binding(
            get: { pendingAction != nil },
            set: { if !$0 { pendingAction = nil } }
        ), titleVisibility: .visible) {
            if let pendingAction {
                Button(pendingAction.title, role: .destructive) {
                    Task {
                        switch pendingAction {
                        case .archive: await store.archiveGroup(group)
                        case .clear: await store.clearGroupItems(group)
                        case .delete: await store.deleteGroup(group)
                        }
                        dismiss()
                    }
                }
            }
            Button("取消", role: .cancel) { pendingAction = nil }
        } message: {
            Text(pendingAction?.message ?? "")
        }
        .sheet(isPresented: $showingMerge) { MergeGroupsSheet(target: group) }
        .sheet(isPresented: $showingDisplayConfig) { GroupDisplayConfigSheet(group: group) }
        .materialManagementFrame(minWidth: 460, minHeight: 430)
    }

    private enum GroupAction: String, Identifiable {
        case archive
        case clear
        case delete
        var id: String { rawValue }
        var title: String {
            switch self {
            case .archive: return "归档素材库"
            case .clear: return "清空素材"
            case .delete: return "移到回收站"
            }
        }
        var message: String {
            switch self {
            case .archive: return "归档后不会出现在当前素材库列表中，已有素材会保留。"
            case .clear: return "当前素材库中的所有素材会移到回收站，素材库本身保留。"
            case .delete: return "素材库及其素材会进入回收站，可在数据治理中恢复。"
            }
        }
    }
}

private struct MergeGroupsSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let target: MaterialGroup
    @State private var sourceIDs: Set<Int> = []
    @State private var archiveSources = true

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent("目标素材库", value: target.name)
                }
                Section("选择要合并的素材库") {
                    ForEach(store.snapshot.groups.filter { $0.id != target.id }) { group in
                        Toggle(isOn: Binding(
                            get: { sourceIDs.contains(group.id) },
                            set: { if $0 { sourceIDs.insert(group.id) } else { sourceIDs.remove(group.id) } }
                        )) {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(group.name)
                                Text("\(group.itemCount) 条素材").font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                            }
                        }
                    }
                }
                Section {
                    Toggle("合并后归档来源素材库", isOn: $archiveSources)
                } footer: {
                    Text("素材会移入“\(target.name)”；同名或相同内容不会自动删除。")
                }
            }
            .formStyle(.grouped)
            .navigationTitle("合并素材库")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("合并") {
                        Task {
                            await store.mergeGroups(into: target, sourceIDs: sourceIDs, archiveSources: archiveSources)
                            dismiss()
                        }
                    }.disabled(sourceIDs.isEmpty)
                }
            }
        }
        .materialManagementFrame(minWidth: 560, minHeight: 460)
    }
}

private struct GroupDisplayConfigSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let group: MaterialGroup
    @State private var presetID: String
    @State private var defaultMode: String
    @State private var preferReader: Bool
    @State private var rawFallback: Bool
    @State private var fieldLabels: String
    @State private var actionWords: String
    @State private var resultWords: String

    init(group: MaterialGroup) {
        self.group = group
        let config = group.displayConfig
        _presetID = State(initialValue: config.string("presetId", default: "default"))
        _defaultMode = State(initialValue: config.string("defaultMode", default: "auto"))
        _preferReader = State(initialValue: config.bool("preferReaderForLongText", default: true))
        _rawFallback = State(initialValue: config.bool("forceRawWhenLowConfidence", default: true))
        _fieldLabels = State(initialValue: config.array("fieldLabels").compactMap(\.stringValue).joined(separator: "，"))
        _actionWords = State(initialValue: config.array("actionWords").compactMap(\.stringValue).joined(separator: "，"))
        _resultWords = State(initialValue: config.array("resultWords").compactMap(\.stringValue).joined(separator: "，"))
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("展示策略") {
                    Picker("展示预设", selection: $presetID) {
                        Text("通用自动").tag("default")
                        Text("考试题库").tag("exam")
                        Text("业务流程").tag("workflow")
                        Text("知识库").tag("knowledge")
                        Text("语录短句").tag("quote")
                        Text("长文档").tag("longform")
                        Text("图文素材").tag("media")
                        Text("表格字段").tag("table")
                        Text("代码日志").tag("code")
                    }
                    Picker("默认模式", selection: $defaultMode) {
                        Text("自动").tag("auto")
                        Text("卡片").tag("card")
                        Text("列表").tag("list")
                        Text("表格").tag("table")
                        Text("原文").tag("raw")
                    }
                    Toggle("长文本优先阅读模式", isOn: $preferReader)
                    Toggle("低置信度自动显示原文", isOn: $rawFallback)
                }
                Section("字段识别") {
                    TextField("字段标签（逗号分隔）", text: $fieldLabels)
                    TextField("动作词（逗号分隔）", text: $actionWords)
                    TextField("结果词（逗号分隔）", text: $resultWords)
                }
                Section {
                    Text("配置会保存在素材库上，并随备份、复制和配置模板传递。")
                        .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                }
            }
            .formStyle(.grouped)
            .navigationTitle("\(group.name) · 展示")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") {
                        var config = group.displayConfig
                        config["presetId"] = .string(presetID)
                        config["defaultMode"] = .string(defaultMode)
                        config["preferReaderForLongText"] = .bool(preferReader)
                        config["forceRawWhenLowConfidence"] = .bool(rawFallback)
                        config["fieldLabels"] = .array(words(fieldLabels).map { .string($0) })
                        config["actionWords"] = .array(words(actionWords).map { .string($0) })
                        config["resultWords"] = .array(words(resultWords).map { .string($0) })
                        Task { await store.saveGroupDisplayConfig(group, config: config); dismiss() }
                    }
                }
            }
        }
        .materialManagementFrame(minWidth: 620, minHeight: 560)
    }

    private func words(_ value: String) -> [String] {
        value.components(separatedBy: CharacterSet(charactersIn: ",，、;；\n"))
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
    }
}

struct BatchMoveSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let ids: Set<Int>
    @State private var targetGroupID: Int?

    var body: some View {
        NavigationStack {
            Form {
                Section("移动 \(ids.count) 条素材") {
                    Picker("目标素材库", selection: $targetGroupID) {
                        Text("请选择").tag(nil as Int?)
                        ForEach(store.snapshot.groups.filter { $0.id != store.selectedGroupID }) { group in
                            Text(group.name).tag(Optional(group.id))
                        }
                    }
                }
            }
            .formStyle(.grouped)
            .navigationTitle("移动素材")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("移动") {
                        guard let targetGroupID else { return }
                        Task { await store.moveMaterials(ids, to: targetGroupID); dismiss() }
                    }.disabled(targetGroupID == nil)
                }
            }
        }
        .materialManagementFrame(minWidth: 420, minHeight: 250)
    }
}

struct BatchNewGroupSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let ids: Set<Int>
    @State private var name = ""

    var body: some View {
        NavigationStack {
            Form { TextField("新素材库名称", text: $name) }
                .formStyle(.grouped)
                .navigationTitle("移动到新素材库")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("创建并移动") {
                            Task { await store.moveMaterialsToNewGroup(ids, name: name); dismiss() }
                        }.disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
        }
        .materialManagementFrame(minWidth: 420, minHeight: 220)
    }
}

struct BatchWeightSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let ids: Set<Int>
    @State private var weight = 1.0

    var body: some View {
        NavigationStack {
            Form {
                LabeledContent("统一权重") {
                    Text(weight.formatted(.number.precision(.fractionLength(1)))).monospacedDigit()
                    Slider(value: $weight, in: 0...100, step: 0.1).frame(maxWidth: 260)
                }
            }
            .formStyle(.grouped)
            .navigationTitle("设置 \(ids.count) 条素材")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") { Task { await store.batchSetMaterialWeight(ids, weight: weight); dismiss() } }
                }
            }
        }
        .materialManagementFrame(minWidth: 460, minHeight: 230)
    }
}

struct BatchReplaceSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let ids: Set<Int>
    @State private var findText = ""
    @State private var replacement = ""

    var body: some View {
        NavigationStack {
            Form {
                TextField("查找", text: $findText)
                TextField("替换为（可留空）", text: $replacement)
            }
            .formStyle(.grouped)
            .navigationTitle("批量替换")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("替换 \(ids.count) 条") {
                        Task { await store.batchReplaceMaterials(ids, find: findText, replacement: replacement); dismiss() }
                    }.disabled(findText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
        .materialManagementFrame(minWidth: 460, minHeight: 270)
    }
}

struct MaterialVersionsSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let item: MaterialItem
    @State private var pendingRestore: MaterialVersion?

    var body: some View {
        NavigationStack {
            Group {
                if store.materialVersions.isEmpty {
                    if store.isBusy { ProgressView("正在读取版本…") }
                    else {
                        VStack(spacing: 12) {
                            Image(systemName: "clock.arrow.circlepath").font(.largeTitle).foregroundStyle(.secondary)
                            Text("没有历史版本").font(.headline)
                        }.frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                } else {
                    List(store.materialVersions) { version in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Label(actionTitle(version.action), systemImage: "clock.arrow.circlepath")
                                    .font(.headline)
                                Spacer()
                                Text(version.createdAt).font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                            }
                            Text(version.preview).accessibleLineLimit(3).foregroundStyle(AppleSemanticColor.secondaryText)
                            HStack {
                                Text(version.actorLabel).font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                                Spacer()
                                if version.canRestore {
                                    Button("恢复此版本") { pendingRestore = version }
                                }
                            }
                        }.padding(.vertical, 4)
                    }
                }
            }
            .navigationTitle("素材版本")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } } }
        }
        .task { await store.loadMaterialVersions(item) }
        .confirmationDialog("恢复素材版本？", isPresented: Binding(
            get: { pendingRestore != nil },
            set: { if !$0 { pendingRestore = nil } }
        ), titleVisibility: .visible) {
            if let pendingRestore {
                Button("恢复", role: .destructive) {
                    Task { await store.restoreMaterialVersion(pendingRestore, item: item) }
                }
            }
            Button("取消", role: .cancel) { pendingRestore = nil }
        } message: {
            Text("当前文本、标签、元数据和仍存在的图片顺序会替换为该快照。")
        }
        .materialManagementFrame(minWidth: 660, minHeight: 520)
    }

    private func actionTitle(_ action: String) -> String {
        switch action {
        case "create": return "创建"
        case "update_item": return "编辑内容"
        case "update_item_meta": return "更新信息"
        case "restore_material_version": return "恢复版本"
        default: return action.replacingOccurrences(of: "_", with: " ")
        }
    }
}

private extension View {
    @ViewBuilder
    func materialManagementFrame(minWidth: CGFloat, minHeight: CGFloat) -> some View {
        #if os(macOS)
        frame(minWidth: minWidth, minHeight: minHeight)
        #else
        self
        #endif
    }
}
