import SwiftUI

struct GroupManagementSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let group: MaterialGroup
    @State private var name: String
    @State private var pendingAction: GroupAction?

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
                    Button("归档素材库", systemImage: "archivebox") { pendingAction = .archive }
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
        .materialManagementFrame(minWidth: 460, minHeight: 430)
    }

    private enum GroupAction: String, Identifiable {
        case archive
        case delete
        var id: String { rawValue }
        var title: String { self == .archive ? "归档素材库" : "移到回收站" }
        var message: String {
            self == .archive
                ? "归档后不会出现在当前素材库列表中，已有素材会保留。"
                : "素材库及其素材会进入回收站，可在数据治理中恢复。"
        }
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
                                Text(version.createdAt).font(.caption).foregroundStyle(.secondary)
                            }
                            Text(version.preview).lineLimit(3).foregroundStyle(.secondary)
                            HStack {
                                Text(version.actorLabel).font(.caption).foregroundStyle(.secondary)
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
