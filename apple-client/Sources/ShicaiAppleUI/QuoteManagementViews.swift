import SwiftUI
import UniformTypeIdentifiers

struct QuoteGroupManagementSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let group: QuoteGroup
    @State private var name: String
    @State private var confirmingDelete = false
    @State private var exporting = false
    @State private var document: QuoteTextDocument?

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
                        Task { await store.renameQuoteGroup(group, name: name); dismiss() }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || name == group.name)
                }
                Section("数据") {
                    Button("导出纯文本", systemImage: "square.and.arrow.up") {
                        Task {
                            if let content = await store.exportQuoteGroup(group) {
                                document = QuoteTextDocument(content: content)
                                exporting = true
                            }
                        }
                    }
                    Button("移到回收站", systemImage: "trash", role: .destructive) { confirmingDelete = true }
                }
            }
            .formStyle(.grouped)
            .navigationTitle("管理语录库")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } } }
        }
        .confirmationDialog("将语录库移到回收站？", isPresented: $confirmingDelete, titleVisibility: .visible) {
            Button("移到回收站", role: .destructive) {
                Task { await store.deleteQuoteGroup(group); dismiss() }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("语录库及其中语录可在数据治理中恢复；至少会保留一个语录库。")
        }
        .fileExporter(
            isPresented: $exporting,
            document: document,
            contentType: .plainText,
            defaultFilename: safeFileName(group.name)
        ) { _ in document = nil }
        .quoteManagementFrame(minWidth: 460, minHeight: 390)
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
