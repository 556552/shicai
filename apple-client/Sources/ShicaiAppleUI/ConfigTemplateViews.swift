import SwiftUI

struct ConfigTemplateCenterSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var selectedType = "random"
    @State private var showingSave = false
    @State private var applyingTemplate: ConfigTemplate?
    @State private var deletingTemplate: ConfigTemplate?

    private var templates: [ConfigTemplate] {
        store.configTemplates.filter { $0.templateType == selectedType }
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("模板类型", selection: $selectedType) {
                    Text("随机").tag("random")
                    Text("展示").tag("display")
                    Text("导入").tag("import")
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .padding()
                Divider()
                if templates.isEmpty {
                    VStack(spacing: 12) {
                        Image(systemName: typeSymbol(selectedType)).font(.largeTitle).foregroundStyle(.secondary)
                        Text("还没有\(typeTitle(selectedType))模板").font(.headline)
                        Text("保存当前配置后，可在其他素材库或设备会话中快速复用。")
                            .foregroundStyle(AppleSemanticColor.secondaryText).multilineTextAlignment(.center)
                        Button("保存当前配置", systemImage: "plus") { showingSave = true }
                            .buttonStyle(ApplePrimaryButtonStyle())
                    }
                    .padding()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    List(templates) { template in
                        ConfigTemplateRow(
                            template: template,
                            isActiveImport: store.activeImportTemplate?.id == template.id,
                            apply: { apply(template) },
                            copy: { Task { await store.copyConfigTemplate(template) } },
                            delete: { deletingTemplate = template }
                        )
                    }
                    .listStyle(.inset)
                }
            }
            .navigationTitle("配置模板")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } }
                ToolbarItem(placement: .primaryAction) {
                    Button("保存当前配置", systemImage: "plus") { showingSave = true }
                }
            }
        }
        .task { await store.loadConfigTemplates() }
        .sheet(isPresented: $showingSave) { SaveConfigTemplateSheet(initialType: selectedType) }
        .sheet(item: $applyingTemplate) { template in
            ApplyDisplayTemplateSheet(template: template) { targetGroupID in
                Task {
                    await store.applyConfigTemplate(template, targetGroupID: targetGroupID)
                    dismiss()
                }
            }
        }
        .confirmationDialog("删除“\(deletingTemplate?.name ?? "此模板")”？", isPresented: Binding(
            get: { deletingTemplate != nil },
            set: { if !$0 { deletingTemplate = nil } }
        ), titleVisibility: .visible) {
            if let deletingTemplate {
                Button("删除模板", role: .destructive) {
                    Task { await store.deleteConfigTemplate(deletingTemplate) }
                    self.deletingTemplate = nil
                }
            }
            Button("取消", role: .cancel) { deletingTemplate = nil }
        } message: {
            Text("已应用到素材库的展示配置不会被撤销；删除只会移除模板本身。")
        }
        .configTemplateFrame(minWidth: 760, minHeight: 600)
    }

    private func apply(_ template: ConfigTemplate) {
        if template.templateType == "display" {
            applyingTemplate = template
        } else {
            Task {
                await store.applyConfigTemplate(template, targetGroupID: store.selectedGroupID)
                dismiss()
            }
        }
    }
}

private struct ConfigTemplateRow: View {
    let template: ConfigTemplate
    let isActiveImport: Bool
    let apply: () -> Void
    let copy: () -> Void
    let delete: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: typeSymbol(template.templateType))
                .font(.title3)
                .foregroundStyle(AppleSemanticColor.actionText)
                .frame(width: 28, height: 28)
                .background(Color.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: 7, style: .continuous))
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 7) {
                    Text(template.name).font(.headline)
                    if isActiveImport {
                        Text("使用中").font(.caption2).foregroundStyle(AppleSemanticColor.success)
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .background(AppleSemanticColor.success.opacity(0.12), in: Capsule())
                    }
                }
                if !template.description.isEmpty {
                    Text(template.description).foregroundStyle(AppleSemanticColor.secondaryText).accessibleLineLimit(2)
                }
                Text(templateSummary(template)).font(.caption).foregroundStyle(AppleSemanticColor.secondaryText).accessibleLineLimit(2)
                if !template.updatedAt.isEmpty {
                    Text("更新于 \(template.updatedAt)").font(.caption2).foregroundStyle(AppleSemanticColor.secondaryText)
                }
            }
            Spacer(minLength: 12)
            Button("应用", action: apply).buttonStyle(ApplePrimaryButtonStyle())
            Menu("更多", systemImage: "ellipsis.circle") {
                Button("创建副本", systemImage: "plus.square.on.square", action: copy)
                Button("删除模板", systemImage: "trash", role: .destructive, action: delete)
            }.labelStyle(.iconOnly)
        }
        .padding(.vertical, 5)
    }
}

private struct SaveConfigTemplateSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var templateType: String
    @State private var name = ""
    @State private var description = ""
    @State private var splitMode = "auto"
    @State private var separator = "---"
    @State private var minimumCharacters = 0
    @State private var maximumCharacters = 2_000

    init(initialType: String) {
        _templateType = State(initialValue: initialType)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("基本信息") {
                    Picker("类型", selection: $templateType) {
                        Text("随机配置").tag("random")
                        Text("展示配置").tag("display")
                        Text("导入配置").tag("import")
                    }
                    TextField("模板名称", text: $name)
                    TextField("说明（可选）", text: $description, axis: .vertical).lineLimit(2...4)
                }
                if templateType == "random" {
                    Section("保存内容") {
                        Label("数量、重复、种子、输出格式与模板", systemImage: "text.badge.checkmark")
                        Label("混合素材库、筛选、权重与比例", systemImage: "square.stack.3d.up")
                        Label("公平策略、排除上次与最近历史", systemImage: "scale.3d")
                    }
                } else if templateType == "display" {
                    Section("保存内容") {
                        Text("保存当前素材库的展示模式、排版和关联展示预设。应用时可选择目标素材库。")
                        if let group = store.snapshot.groups.first(where: { $0.id == store.selectedGroupID }) {
                            LabeledContent("来源素材库", value: group.name)
                        } else {
                            Label("请先选择素材库", systemImage: "exclamationmark.triangle").foregroundStyle(AppleSemanticColor.warning)
                        }
                    }
                } else {
                    Section("文本切分") {
                        Picker("切分方式", selection: $splitMode) {
                            Text("逐行").tag("auto")
                            Text("空行分段").tag("blank")
                            Text("指定分隔符").tag("separator")
                            Text("分页符").tag("page")
                            Text("Markdown 标题").tag("heading")
                            Text("固定字数").tag("fixed")
                        }
                        if splitMode == "separator" { TextField("分隔符", text: $separator) }
                        Stepper("忽略少于 \(minimumCharacters) 字的片段", value: $minimumCharacters, in: 0...10_000)
                        if splitMode == "fixed" {
                            Stepper("每段最多 \(maximumCharacters) 字", value: $maximumCharacters, in: 100...100_000, step: 100)
                        }
                    }
                    Section {
                        Text("应用后，下一次从原生文件选择器导入文本、Markdown 或 PDF 时会使用这些规则。")
                            .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                    }
                }
            }
            .formStyle(.grouped)
            .navigationTitle("保存配置模板")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") {
                        Task {
                            await store.saveCurrentConfigTemplate(
                                type: templateType,
                                name: name,
                                description: description,
                                configuration: templateType == "import" ? importConfiguration : nil
                            )
                            dismiss()
                        }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || (templateType == "display" && store.selectedGroupID == nil))
                }
            }
        }
        .configTemplateFrame(minWidth: 520, minHeight: 480)
    }

    private var importConfiguration: [String: JSONValue] {
        [
            "splitOptions": .object([
                "mode": .string(splitMode), "separator": .string(separator),
                "minChars": .number(Double(minimumCharacters)), "maxChars": .number(Double(maximumCharacters)),
                "smartMode": .string("balanced"), "sourceType": .string("text"),
            ]),
            "renderScale": .number(1.55), "imageOutputFormat": .string("image/webp"),
            "imageQuality": .number(0.9), "autoSliceHeight": .number(720),
            "skipBlankSlices": .bool(true), "trimBlankMargins": .bool(true),
            "titleTemplate": .string("{文件名}-第{页码}页-{类型}{序号}"), "version": .number(1),
            "selectedTargetGroupId": store.selectedGroupID.map { .number(Double($0)) } ?? .null,
        ]
    }
}

private struct ApplyDisplayTemplateSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let template: ConfigTemplate
    let apply: (Int) -> Void
    @State private var targetGroupID: Int?

    init(template: ConfigTemplate, apply: @escaping (Int) -> Void) {
        self.template = template
        self.apply = apply
        _targetGroupID = State(initialValue: template.sourceGroupID)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("目标素材库", selection: $targetGroupID) {
                        Text("请选择").tag(Int?.none)
                        ForEach(store.snapshot.groups) { group in Text(group.name).tag(Int?.some(group.id)) }
                    }
                } footer: {
                    Text("模板会替换目标素材库当前的展示配置，不会修改素材内容。")
                }
            }
            .formStyle(.grouped)
            .navigationTitle("应用“\(template.name)”")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("应用") { if let targetGroupID { apply(targetGroupID) } }
                        .disabled(targetGroupID == nil)
                }
            }
        }
        .onAppear {
            if !store.snapshot.groups.contains(where: { $0.id == targetGroupID }) { targetGroupID = store.selectedGroupID }
        }
        .configTemplateFrame(minWidth: 480, minHeight: 300)
    }
}

private func typeTitle(_ type: String) -> String {
    switch type {
    case "display": return "展示"
    case "import": return "导入"
    default: return "随机"
    }
}

private func typeSymbol(_ type: String) -> String {
    switch type {
    case "display": return "rectangle.3.group"
    case "import": return "square.and.arrow.down"
    default: return "wand.and.stars"
    }
}

private func templateSummary(_ template: ConfigTemplate) -> String {
    switch template.templateType {
    case "display":
        let mode = template.config.string("defaultMode", default: template.config.string("mode", default: "系统默认"))
        return "展示模式：\(mode)"
    case "import":
        let split = template.config.object("splitOptions")
        let mode: String
        switch split.string("mode", default: "auto") {
        case "blank": mode = "空行分段"
        case "separator": mode = "分隔符“\(split.string("separator", default: "---"))”"
        case "page": mode = "分页符"
        case "heading": mode = "Markdown 标题"
        case "fixed": mode = "每段最多 \(split.int("maxChars", default: 2_000)) 字"
        default: mode = "逐行"
        }
        return "切分：\(mode) · 忽略少于 \(split.int("minChars")) 字的片段"
    default:
        let count = template.config.int("countRequested", default: 1)
        let mixedCount = template.config.array("activeMixedGroupIds").count
        let fairness = template.config.string("randomFairnessMode", default: "off")
        return "生成 \(count) 项 · \(mixedCount > 0 ? "混合 \(mixedCount) 个素材库" : "当前素材库") · 公平策略 \(fairness)"
    }
}

private extension View {
    @ViewBuilder
    func configTemplateFrame(minWidth: CGFloat, minHeight: CGFloat) -> some View {
        #if os(macOS)
        frame(minWidth: minWidth, minHeight: minHeight)
        #else
        self
        #endif
    }
}
