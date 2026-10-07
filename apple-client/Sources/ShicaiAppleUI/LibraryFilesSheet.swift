import SwiftUI
import UniformTypeIdentifiers
import QuickLook
import PDFKit

/// 文件独立于抽取素材：原件下载到受限临时目录，系统预览不改变保存的字节。
struct LibraryFilesSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    let groupID: Int
    @State private var files: [JSONValue] = []
    @State private var detail: JSONValue?
    @State private var query = ""
    @State private var deleted = false
    @State private var total = 0
    @State private var busy = false
    @State private var error = ""
    @State private var importing = false
    @State private var confirmingClear = false
    @State private var attachmentRole: String?
    @State private var maximumBytes = 268_435_456
    @State private var archive: TemporaryBackupArchive?
    @State private var quickLookURL: URL?
    @State private var pdfURL: URL?
    @State private var pdfTarget = ""
    @State private var pdfOutline: [JSONValue] = []

    private var selectedID: Int? { detail?["file"]?["id"]?.intValue }
    private var resources: [JSONValue] { detail?["resources"]?.arrayValue ?? [] }
    private var outline: [JSONValue] { pdfOutline.isEmpty ? (detail?["outline"]?.arrayValue ?? []) : pdfOutline }
    private var resourceFolders: [String] {
        Array(Set((detail?["metadata"]?["directories"]?.arrayValue ?? []).compactMap(\.stringValue) + resources.flatMap { resource -> [String] in
            let parts = (resource["relativePath"]?.stringValue ?? "").split(separator: "/")
            return (1..<max(parts.count, 1)).map { parts.prefix($0).joined(separator: "/") }
        })).sorted()
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                HStack {
                    TextField("搜索文件", text: $query).onSubmit { Task { await reload() } }
                    Button("搜索") { Task { await reload() } }
                    Toggle("回收站", isOn: $deleted).toggleStyle(.switch)
                }.padding()
                if !error.isEmpty { Text(error).foregroundStyle(.red).textSelection(.enabled).padding(.horizontal) }
                if busy { ProgressView().padding(8) }
                if let detail {
                    viewer(detail)
                } else {
                    List {
                        ForEach(files, id: \.self) { file in
                            fileRow(file)
                        }
                        if files.count < total {
                            Button("加载更多（\(files.count) / \(total)）") { Task { await reload(append: true) } }
                        }
                    }
                }
            }
            .navigationTitle(detail?["file"]?["fileName"]?.stringValue ?? "文件保存")
            .toolbar {
                ToolbarItemGroup(placement: .primaryAction) {
                    if detail != nil { Button("文件列表") { detail = nil; pdfURL = nil; pdfOutline = []; archive = nil } }
                    Button("上传文件", systemImage: "arrow.up.doc") { attachmentRole = nil; importing = true }.disabled(busy)
                    if !deleted { Button("全部移到回收站", role: .destructive) { confirmingClear = true }.disabled(busy || files.isEmpty) }
                    Button("刷新", systemImage: "arrow.clockwise") { Task { await reload() } }.disabled(busy)
                    Button("完成") { dismiss() }
                }
            }
        }
        .frame(minWidth: 320, minHeight: 420)
        .fileImporter(isPresented: $importing, allowedContentTypes: attachmentRole == "snapshot" ? [.pdf, .html] : [.item], allowsMultipleSelection: true) { result in
            Task { await upload(result) }
        }
        .quickLookPreview($quickLookURL)
        .confirmationDialog("将此素材库的全部文件移到回收站？原件会保留，可以恢复。", isPresented: $confirmingClear, titleVisibility: .visible) {
            Button("全部移到回收站", role: .destructive) { Task { await clearFiles() } }
            Button("取消", role: .cancel) {}
        }
        .task {
            do {
                let capabilities = try await store.client.call(.load_library_file_capabilities)
                maximumBytes = capabilities["maxFileBytes"]?.intValue ?? maximumBytes
            } catch { self.error = error.localizedDescription }
            await reload()
        }
        .onChange(of: deleted) { _ in detail = nil; Task { await reload() } }
    }

    private func fileRow(_ file: JSONValue) -> some View {
        HStack {
            Button { Task { await open(file) } } label: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(file["fileName"]?.stringValue ?? "文件")
                    Text("\(ByteCountFormatter.string(fromByteCount: Int64(file["fileSize"]?.intValue ?? 0), countStyle: .file)) · \(file["previewStatus"]?.stringValue ?? "")")
                        .font(.caption).foregroundStyle(.secondary)
                }.frame(maxWidth: .infinity, alignment: .leading)
            }.buttonStyle(.plain)
            Menu("文件操作", systemImage: "ellipsis.circle") {
                if deleted {
                    Button("恢复") { Task { await mutate(.restore_library_file, id: file["id"]?.intValue) } }
                } else {
                    Button("重试预览") { Task { await mutate(.retry_library_file_preview, id: file["id"]?.intValue) } }
                    Menu("移动到素材库") {
                        ForEach(store.snapshot.groups.filter { $0.id != groupID }) { group in
                            Button(group.name) { Task { await move(file, to: group.id) } }
                        }
                    }
                    Button("移到回收站", role: .destructive) { Task { await mutate(.delete_library_file, id: file["id"]?.intValue) } }
                }
            }
        }
    }

    @ViewBuilder private func viewer(_ value: JSONValue) -> some View {
        let headingIDs = outline.reduce(into: [String: String]()) { result, entry in
            if let target = entry["target"]?.stringValue, target.hasPrefix("line:") { result[target] = entry["id"]?.stringValue }
        }
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 16) {
                    HStack {
                        Button("打开原文件") {
                            Task { await preview(path: value["originalUrl"]?.stringValue ?? "", name: value["file"]?["fileName"]?.stringValue ?? "file") }
                        }
                        Menu("补充资源") {
                            Button("图片、媒体或附件") { attachmentRole = "resource"; importing = true }
                            Button("本地 PDF / HTML 预览快照") { attachmentRole = "snapshot"; importing = true }
                            Button("归档外链资源") { Task { await archiveResources() } }
                        }.disabled(busy)
                    }
                    if let message = value["preview"]?["error"]?.stringValue, !message.isEmpty {
                        Text(message).foregroundStyle(.secondary).textSelection(.enabled)
                    }
                    if !outline.isEmpty {
                        Text("完整文档目录").font(.headline)
                        ForEach(outline, id: \.self) { entry in
                            Button(entry["title"]?.stringValue ?? "章节") {
                                pdfTarget = entry["target"]?.stringValue ?? ""
                                proxy.scrollTo(entry["id"]?.stringValue ?? "", anchor: .top)
                            }
                            .padding(.leading, CGFloat(max(0, (entry["level"]?.intValue ?? 1) - 1)) * 14)
                        }
                    }
                    if let content = value["content"]?.stringValue {
                        // 按完整行建立稳定定位，不截断文档；资源另列于完整层级中，支持系统预览。
                        ForEach(Array(content.components(separatedBy: "\n").enumerated()), id: \.offset) { line in
                            Text(attributedLine(line.element)).textSelection(.enabled)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .id(headingIDs["line:\(line.offset + 1)"] ?? "line-\(line.offset + 1)")
                        }
                    } else if let path = value["previewUrl"]?.stringValue, !path.isEmpty {
                        Button("打开文档预览") {
                            Task { await preview(path: path, name: value["preview"]?["kind"]?.stringValue == "pdf" ? "preview.pdf" : "preview.html") }
                        }
                    }
                    if let pdfURL {
                        LibraryNativePDFView(url: pdfURL, target: pdfTarget).frame(minHeight: 540)
                    }
                    if !resources.isEmpty {
                        Text("完整资源层级").font(.headline)
                        ForEach((resourceFolders + resources.compactMap { $0["relativePath"]?.stringValue }).sorted(), id: \.self) { path in
                            if let resource = resources.first(where: { $0["relativePath"]?.stringValue == path }) {
                                Button(path) {
                                    Task { await preview(path: resource["url"]?.stringValue ?? "", name: resource["fileName"]?.stringValue ?? "file") }
                                }.padding(.leading, CGFloat(max(0, path.split(separator: "/").count - 1)) * 14)
                            } else {
                                Label(path, systemImage: "folder")
                                    .font(.caption).padding(.leading, CGFloat(path.split(separator: "/").count - 1) * 14)
                            }
                        }
                    }
                }.padding()
            }
        }
    }

    private func attributedLine(_ line: String) -> AttributedString {
        (try? AttributedString(markdown: line, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(line)
    }

    @MainActor private func reload(append: Bool = false) async {
        guard !busy else { return }
        busy = true; defer { busy = false }
        do {
            if let selectedID, !append {
                detail = try await store.client.call(.get_library_file, payload: .object(["id": .number(Double(selectedID))]))
            }
            let result = try await store.client.call(.list_library_files, payload: .object([
                "groupId": .number(Double(groupID)), "query": .string(query), "status": .string(deleted ? "deleted" : "active"),
                "limit": .number(50), "offset": .number(Double(append ? files.count : 0)),
            ]))
            files = (append ? files : []) + (result["items"]?.arrayValue ?? [])
            total = result["total"]?.intValue ?? files.count
            error = ""
        } catch { self.error = error.localizedDescription }
    }

    @MainActor private func open(_ file: JSONValue) async {
        guard let id = file["id"]?.intValue, !deleted else { return }
        busy = true; defer { busy = false }
        do {
            detail = try await store.client.call(.get_library_file, payload: .object(["id": .number(Double(id))]))
            pdfURL = nil; pdfOutline = []; archive = nil; error = ""
        } catch { self.error = error.localizedDescription }
    }

    @MainActor private func mutate(_ command: BackendCommand, id: Int?) async {
        guard let id, !busy else { return }
        busy = true
        do { _ = try await store.client.call(command, payload: .object(["id": .number(Double(id))])); error = "" }
        catch { self.error = error.localizedDescription }
        busy = false
        await reload()
    }

    @MainActor private func move(_ file: JSONValue, to group: Int) async {
        guard let id = file["id"]?.intValue, !busy else { return }
        busy = true
        do {
            _ = try await store.client.call(.move_library_file, payload: .object(["id": .number(Double(id)), "groupId": .number(Double(group))]))
            error = ""
        } catch { self.error = error.localizedDescription }
        busy = false; await reload()
    }

    @MainActor private func archiveResources() async {
        guard let selectedID, !busy else { return }
        busy = true
        do {
            _ = try await store.client.call(.archive_library_file_resources, payload: .object(["id": .number(Double(selectedID)), "enabled": .bool(true)]))
            error = ""
        } catch { self.error = error.localizedDescription }
        busy = false; await reload()
    }

    @MainActor private func clearFiles() async {
        guard !busy else { return }
        busy = true
        do {
            _ = try await store.client.call(.clear_library_files, payload: .object(["groupId": .number(Double(groupID))]))
            detail = nil; error = ""
        } catch { self.error = error.localizedDescription }
        busy = false; await reload()
    }

    @MainActor private func upload(_ result: Result<[URL], Error>) async {
        guard !busy else { return }
        busy = true
        do {
            for url in try result.get() {
                let access = url.startAccessingSecurityScopedResource()
                defer { if access { url.stopAccessingSecurityScopedResource() } }
                let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                guard size <= maximumBytes else { throw BackendClientError.resourceTooLarge(maximumBytes: maximumBytes) }
                _ = try await store.client.uploadLibraryFile(url, groupID: groupID, parentFileID: attachmentRole == nil ? nil : selectedID, role: attachmentRole)
            }
            error = ""
        } catch { self.error = error.localizedDescription }
        busy = false; await reload()
    }

    @MainActor private func preview(path: String, name: String) async {
        guard !busy, !path.isEmpty else { return }
        busy = true; defer { busy = false }
        do {
            let downloaded = try await store.client.downloadLibraryFile(path: path, fileName: name, maximumBytes: maximumBytes)
            if name.lowercased().hasSuffix(".pdf") {
                quickLookURL = nil; archive = downloaded; pdfURL = downloaded.url
                pdfOutline = libraryPDFOutline(url: downloaded.url)
            } else {
                pdfURL = nil; pdfOutline = []; archive = downloaded; quickLookURL = downloaded.url
            }
            error = ""
        } catch { self.error = error.localizedDescription }
    }
}

/// PDFKit 保留文字选择及全部书签树；跳转通过目标页或书签名称完成。
#if os(macOS)
private struct LibraryNativePDFView: NSViewRepresentable {
    let url: URL
    let target: String
    func makeNSView(context: Context) -> PDFView { let view = PDFView(); view.autoScales = true; return view }
    func updateNSView(_ view: PDFView, context: Context) { updateLibraryPDF(view, url: url, target: target) }
}
#else
private struct LibraryNativePDFView: UIViewRepresentable {
    let url: URL
    let target: String
    func makeUIView(context: Context) -> PDFView { let view = PDFView(); view.autoScales = true; return view }
    func updateUIView(_ view: PDFView, context: Context) { updateLibraryPDF(view, url: url, target: target) }
}
#endif

private func updateLibraryPDF(_ view: PDFView, url: URL, target: String) {
    if view.document?.documentURL != url { view.document = PDFDocument(url: url) }
    if target.hasPrefix("page:"), let page = Int(target.dropFirst(5)), let destination = view.document?.page(at: page - 1) {
        view.go(to: destination)
    }
}


private func libraryPDFOutline(url: URL) -> [JSONValue] {
    guard let document = PDFDocument(url: url), let root = document.outlineRoot else { return [] }
    var result: [JSONValue] = []
    func visit(_ node: PDFOutline, level: Int) {
        if let label = node.label {
            let page = node.destination?.page.map { document.index(for: $0) + 1 }
            result.append(.object(["id": .string("pdf-outline-\(result.count)"), "title": .string(label),
                                  "level": .number(Double(level)), "target": .string(page.map { "page:\($0)" } ?? "")]))
        }
        for index in 0..<node.numberOfChildren {
            if let child = node.child(at: index) { visit(child, level: level + 1) }
        }
    }
    for index in 0..<root.numberOfChildren {
        if let child = root.child(at: index) { visit(child, level: 1) }
    }
    return result
}