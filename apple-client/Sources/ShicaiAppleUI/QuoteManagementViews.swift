import SwiftUI
import UniformTypeIdentifiers

struct QuoteGroupManagementSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let group: QuoteGroup
    @State private var name: String
    @State private var confirmingDelete = false
    @State private var exportingText = false
    @State private var exportingArchive = false
    @State private var textDocument: QuoteTextDocument?
    @State private var archiveDocument: QuoteArchiveDocument?
    @State private var operationInFlight = false

    init(group: QuoteGroup) {
        self.group = group
        _name = State(initialValue: group.name)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("语录库") {
                    LabeledContent("语录数量", value: group.itemCount.formatted())
                }
                Section("名称") {
                    TextField("语录库名称", text: $name)
                    Button("保存名称") {
                        Task {
                            operationInFlight = true
                            defer { operationInFlight = false }
                            if await store.renameQuoteGroup(group, name: name) { dismiss() }
                        }
                    }
                    .disabled(operationInFlight || normalizedName.isEmpty || normalizedName == group.name)
                }
                Section("数据") {
                    Button("导出纯文本（仅内容）", systemImage: "doc.plaintext") {
                        Task {
                            operationInFlight = true
                            defer { operationInFlight = false }
                            if let content = await store.exportQuoteGroup(group) {
                                textDocument = QuoteTextDocument(content: content)
                                exportingText = true
                            }
                        }
                    }
                    .disabled(operationInFlight)
                    Button("导出 JSON（内容与设置）", systemImage: "archivebox") {
                        Task {
                            operationInFlight = true
                            defer { operationInFlight = false }
                            if let data = await store.exportQuoteGroupArchive(group) {
                                archiveDocument = QuoteArchiveDocument(data: data)
                                exportingArchive = true
                            }
                        }
                    }
                    .disabled(operationInFlight)
                    Text("纯文本仅包含正文；JSON 还会保留标签、状态、权重和置顶等设置。")
                        .font(.caption)
                        .foregroundStyle(AppleSemanticColor.secondaryText)
                    Button("移到回收站", systemImage: "trash", role: .destructive) { confirmingDelete = true }
                        .disabled(operationInFlight || store.snapshot.quoteGroups.count <= 1)
                }
            }
            .formStyle(.grouped)
            .navigationTitle("管理语录库")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("关闭") { dismiss() }.disabled(operationInFlight)
                }
            }
        }
        .confirmationDialog("将语录库移到回收站？", isPresented: $confirmingDelete, titleVisibility: .visible) {
            Button("移到回收站", role: .destructive) {
                Task {
                    operationInFlight = true
                    defer { operationInFlight = false }
                    if await store.deleteQuoteGroup(group) { dismiss() }
                }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("语录库及其中语录可在数据治理中恢复；至少会保留一个语录库。")
        }
        .fileExporter(
            isPresented: $exportingText,
            document: textDocument,
            contentType: .plainText,
            defaultFilename: safeFileName(group.name)
        ) { _ in textDocument = nil }
        .fileExporter(
            isPresented: $exportingArchive,
            document: archiveDocument,
            contentType: .json,
            defaultFilename: "\(safeFileName(group.name))-quotes"
        ) { _ in archiveDocument = nil }
        .quoteManagementFrame(minWidth: 460, minHeight: 390)
        .interactiveDismissDisabled(operationInFlight)
    }

    private var normalizedName: String {
        name.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func safeFileName(_ value: String) -> String {
        let invalid = CharacterSet(charactersIn: "/\\:?%*|\"<>")
        let sanitized = value.components(separatedBy: invalid).joined(separator: "-")
        return sanitized.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "quotes" : sanitized
    }
}

private struct QuoteTextDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.plainText] }
    let content: String

    init(content: String) { self.content = content }

    init(configuration: ReadConfiguration) throws {
        let data = configuration.file.regularFileContents ?? Data()
        content = String(data: data, encoding: .utf8) ?? ""
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: Data(content.utf8))
    }
}

private struct QuoteArchiveDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    let data: Data

    init(data: Data) { self.data = data }

    init(configuration: ReadConfiguration) throws {
        data = configuration.file.regularFileContents ?? Data()
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: data)
    }
}

private extension View {
    @ViewBuilder
    func quoteManagementFrame(minWidth: CGFloat, minHeight: CGFloat) -> some View {
        #if os(macOS)
        frame(minWidth: minWidth, minHeight: minHeight)
        #else
        self
        #endif
    }
}
