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
    @State private var document: JSONValue?
    @State private var documentTarget = ""
    @State private var jumpRevision = 0
    @State private var selectedResourceID: Int?
    @State private var maximumTextBytes = 8 * 1024 * 1024
    @State private var maximumBundleBytes = 512 * 1024 * 1024
    @State private var maximumResources = 5000
    @State private var maximumDirectories = 5000
    @State private var importingDirectory = false
    @State private var folderDraft: LibraryFolderDraft?
    @State private var folderMainPath = ""
    @State private var snapshot: LibraryLocalSnapshot?
    @State private var readRenewalMilliseconds: UInt64 = 600_000
    @Environment(\.openURL) private var openURL

    private var selectedID: Int? { detail?["file"]?["id"]?.intValue }
    private var resources: [JSONValue] { detail?["resources"]?.arrayValue ?? [] }
    private var outline: [JSONValue] {
        if !pdfOutline.isEmpty { return pdfOutline }
        if let values = document?["outline"]?.arrayValue, !values.isEmpty { return values }
        if let values = detail?["outline"]?.arrayValue, !values.isEmpty { return values }
        return detail?["metadata"]?["documentOutline"]?.arrayValue ?? []
    }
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
                    if detail != nil { Button("文件列表") { resetViewer(); detail = nil } }
                    Button("上传文件", systemImage: "arrow.up.doc") { attachmentRole = nil; importingDirectory = false; importing = true }.disabled(busy)
                    Button("文档与资源目录", systemImage: "folder.badge.plus") { attachmentRole = nil; importingDirectory = true; importing = true }.disabled(busy)
                    if !deleted { Button("全部移到回收站", role: .destructive) { confirmingClear = true }.disabled(busy || files.isEmpty) }
                    Button("刷新", systemImage: "arrow.clockwise") { Task { await reload() } }.disabled(busy)
                    Button("完成") { dismiss() }
                }
            }
        }
        .frame(minWidth: 320, minHeight: 420)
        .fileImporter(isPresented: $importing, allowedContentTypes: importingDirectory ? [.folder] : attachmentRole == "snapshot" ? [.pdf, .html] : [.item], allowsMultipleSelection: true) { result in
            Task { await upload(result) }
        }
        .quickLookPreview($quickLookURL)
        .sheet(item: $folderDraft) { draft in
            NavigationStack {
                Form {
                    Picker("主文档", selection: $folderMainPath) {
                        ForEach(draft.files, id: \.relativePath) { file in Text(file.relativePath).tag(file.relativePath) }
                    }
                    Text("\(draft.files.count) 个文件、\(draft.directories.count) 个目录，全部按原层级保存。")
                    Button("保存完整文件包") { Task { await uploadFolder(draft) } }.disabled(busy || folderMainPath.isEmpty)
                    Button("取消") { folderDraft = nil }
                }.navigationTitle("保存文档目录")
            }.frame(minWidth: 320, minHeight: 260)
        }
        .confirmationDialog("将此素材库的全部文件移到回收站？原件会保留，可以恢复。", isPresented: $confirmingClear, titleVisibility: .visible) {
            Button("全部移到回收站", role: .destructive) { Task { await clearFiles() } }
            Button("取消", role: .cancel) {}
        }
        .task {
            do {
                let capabilities = try await store.client.call(.load_library_file_capabilities)
                maximumBytes = capabilities["maxFileBytes"]?.intValue ?? maximumBytes
                maximumTextBytes = capabilities["maxTextBytes"]?.intValue ?? maximumTextBytes
                maximumBundleBytes = capabilities["maxBundleBytes"]?.intValue ?? maximumBundleBytes
                maximumResources = capabilities["maxResources"]?.intValue ?? maximumResources
                maximumDirectories = capabilities["maxDirectories"]?.intValue ?? maximumDirectories
            } catch { self.error = error.localizedDescription }
            await reload()
        }
        .onChange(of: deleted) { _ in resetViewer(); detail = nil; Task { await reload() } }
        .task(id: selectedID) {
            // 同一短期读取会话续期只更新服务端到期时间，不重新载入正在阅读的正文。
            while !Task.isCancelled, selectedID != nil {
                try? await Task.sleep(nanoseconds: readRenewalMilliseconds * 1_000_000)
                guard !Task.isCancelled else { return }
                await reload()
            }
        }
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
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 16) {
                    HStack {
                        Button("打开原文件") {
                            Task { await preview(path: value["originalUrl"]?.stringValue ?? "", name: value["file"]?["fileName"]?.stringValue ?? "file") }
                        }
                        Menu("补充资源") {
                            Button("图片、媒体或附件") { attachmentRole = "resource"; importingDirectory = false; importing = true }
                            Button("原目录资源（包含空目录）") { attachmentRole = "resource"; importingDirectory = true; importing = true }
                            Button("本地 PDF / HTML 预览快照") { attachmentRole = "snapshot"; importingDirectory = false; importing = true }
                            Button("归档外链资源") { Task { await archiveResources() } }
                        }.disabled(busy)
                    }
                    if value["preview"]?["kind"]?.stringValue == "html" || resources.contains(where: { $0["id"]?.intValue == selectedResourceID && $0["mimeType"]?.stringValue == "text/html" }) {
                        Button("按原版式查看 HTML（包含资源）") {
                            let selected = resources.first { $0["id"]?.intValue == selectedResourceID }
                            Task { await preview(path: selected?["url"]?.stringValue ?? value["previewUrl"]?.stringValue ?? "", name: selected?["fileName"]?.stringValue ?? "preview.html") }
                        }.disabled(busy)
                    }
                    if let message = value["preview"]?["error"]?.stringValue, !message.isEmpty {
                        Text(message).foregroundStyle(.secondary).textSelection(.enabled)
                    }
                    if !outline.isEmpty {
                        Text("完整文档目录").font(.headline)
                        ForEach(outline, id: \.self) { entry in
                            Button(entry["title"]?.stringValue ?? "章节") {
                                let target = entry["target"]?.stringValue ?? ""
                                if target.hasPrefix("line:") {
                                    Task { await selectSourceHeading(target) }
                                } else {
                                    pdfTarget = target
                                    proxy.scrollTo("pdf-view", anchor: .top)
                                }
                            }
                            .padding(.leading, CGFloat(max(0, (entry["level"]?.intValue ?? 1) - 1)) * 14)
                        }
                    }
                    if let nodes = document?["nodes"]?.arrayValue {
                        LibraryNativeDocumentView(nodes: nodes, client: store.client, maximumBytes: maximumBytes,
                                                  target: documentTarget, onOpen: openDocumentResource)
                            .frame(minHeight: 460)
                    } else if let path = value["previewUrl"]?.stringValue, !path.isEmpty {
                        Button("打开文档预览") {
                            Task { await preview(path: path, name: value["preview"]?["kind"]?.stringValue == "pdf" ? "preview.pdf" : "preview.html") }
                        }
                    }
                    if let pdfURL {
                        LibraryNativePDFView(url: pdfURL, target: pdfTarget).frame(minHeight: 540).id("pdf-view")
                    }
                    if !resources.isEmpty || !resourceFolders.isEmpty {
                        Text("完整资源层级").font(.headline)
                        ForEach(resourceFolders, id: \.self) { path in
                            Label(path, systemImage: "folder").font(.caption)
                                .padding(.leading, CGFloat(max(0, path.split(separator: "/").count - 1)) * 14)
                        }
                        ForEach(resources, id: \.self) { resource in
                            let path = resource["relativePath"]?.stringValue ?? ""
                            Button("\(path)\(resource["role"]?.stringValue == "snapshot" ? " · 查看快照" : "")") {
                                Task { await openResource(resource) }
                            }.padding(.leading, CGFloat(max(0, path.split(separator: "/").count - 1)) * 14)
                        }
                    }
                }.padding()
            }
        }
    }

    private func resetViewer() {
        document = nil; selectedResourceID = nil; documentTarget = ""; pdfTarget = ""
        pdfURL = nil; pdfOutline = []; quickLookURL = nil; archive = nil; snapshot = nil
    }

    private func filePayload(_ id: Int) -> JSONValue {
        var value: [String: JSONValue] = ["id": .number(Double(id))]
        if let session = detail?["readSession"]?.stringValue { value["readSession"] = .string(session) }
        return .object(value)
    }

    @MainActor private func loadDocument(resource: JSONValue? = nil) async throws {
        guard let selectedID else { return }
        let path: String
        if let resource {
            path = libraryURLQuery(resource["url"]?.stringValue ?? "", values: ["reading": "native"])
        } else {
            let ticket = libraryURLTicket(detail?["originalUrl"]?.stringValue ?? "")
            path = libraryURLQuery("/api/library-files/\(selectedID)/reading", values: ["format": "native", "ticket": ticket])
        }
        document = try await store.client.libraryFileDocument(path: path, maximumBytes: maximumTextBytes * 6 + 1024 * 1024)
        selectedResourceID = resource?["id"]?.intValue
        pdfURL = nil; pdfOutline = []; quickLookURL = nil; archive = nil
    }

    @MainActor private func selectSourceHeading(_ target: String) async {
        guard !busy else { return }
        busy = true; defer { busy = false }
        do {
            if document == nil {
                let reading = resources.first { $0["relativePath"]?.stringValue == detail?["metadata"]?["readingRelativePath"]?.stringValue }
                try await loadDocument(resource: reading)
            }
            jumpRevision += 1; documentTarget = "\(target)|\(jumpRevision)"; error = ""
        } catch { self.error = error.localizedDescription }
    }

    private func openDocumentResource(_ path: String, _ name: String) {
        if path.hasPrefix("/api/library-files/") {
            if let resource = resources.first(where: { libraryURLIdentity($0["url"]?.stringValue ?? "") == libraryURLIdentity(path) }) {
                Task { await openResource(resource) }
            } else { Task { await preview(path: path, name: name) } }
        } else if let url = URL(string: path), ["http", "https"].contains(url.scheme?.lowercased() ?? "") { openURL(url) }
    }

    @MainActor private func openResource(_ resource: JSONValue) async {
        guard !busy else { return }
        let name = resource["fileName"]?.stringValue ?? "file"
        if ["md", "markdown", "txt", "html", "htm", "css", "json", "csv"].contains((name as NSString).pathExtension.lowercased()) {
            busy = true; defer { busy = false }
            do { try await loadDocument(resource: resource); error = "" }
            catch { self.error = error.localizedDescription }
        } else { await preview(path: resource["url"]?.stringValue ?? "", name: name) }
    }

    @MainActor private func reload(append: Bool = false) async {
        guard !busy else { return }
        busy = true; defer { busy = false }
        do {
            if let selectedID, !append {
                detail = try await store.client.call(.get_library_file, payload: filePayload(selectedID))
                readRenewalMilliseconds = UInt64(max(1000, (detail?["readSessionTtlMs"]?.intValue ?? 900_000) * 2 / 3))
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
            resetViewer(); error = ""
            readRenewalMilliseconds = UInt64(max(1000, (detail?["readSessionTtlMs"]?.intValue ?? 900_000) * 2 / 3))
            if ["markdown", "text", "html"].contains(detail?["preview"]?["kind"]?.stringValue ?? ""),
               detail?["preview"]?["status"]?.stringValue == "ready" {
                try await loadDocument()
            }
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
            let urls = try result.get()
            if importingDirectory, let directory = urls.first {
                let access = directory.startAccessingSecurityScopedResource()
                defer { if access { directory.stopAccessingSecurityScopedResource() } }
                let fileLimit = maximumResources + (attachmentRole == nil ? 1 : 0)
                let directoryLimit = maximumDirectories
                let draft = try await prepareInBackground {
                    try LibraryFolderDraft(directory: directory, maximumFiles: fileLimit, maximumDirectories: directoryLimit)
                }
                if attachmentRole != nil {
                    busy = false; await uploadFolder(draft); return
                }
                guard !draft.files.isEmpty else { throw LibraryFolderError.empty }
                folderMainPath = draft.preferredMainPath; folderDraft = draft
                busy = false; return
            }
            for url in urls {
                let access = url.startAccessingSecurityScopedResource()
                defer { if access { url.stopAccessingSecurityScopedResource() } }
                let size = try await prepareInBackground { try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0 }
                guard size <= maximumBytes else { throw BackendClientError.resourceTooLarge(maximumBytes: maximumBytes) }
                _ = try await store.client.uploadLibraryFile(url, groupID: groupID, parentFileID: attachmentRole == nil ? nil : selectedID, role: attachmentRole)
            }
            error = ""
        } catch { self.error = error.localizedDescription }
        busy = false; await reload()
    }

    @MainActor private func uploadFolder(_ draft: LibraryFolderDraft) async {
        guard !busy else { return }
        busy = true
        let access = draft.directory.startAccessingSecurityScopedResource()
        defer { if access { draft.directory.stopAccessingSecurityScopedResource() } }
        do {
            var parent = attachmentRole == nil ? nil : selectedID
            let selected = draft.files.first { $0.relativePath == folderMainPath }
            let ordered = attachmentRole == nil && selected != nil ? [selected!] + draft.files.filter { $0.relativePath != folderMainPath } : draft.files
            let bytes = try await prepareInBackground {
                try ordered.reduce(0) { total, file in
                    try Task.checkCancellation()
                    return total + (try file.url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0)
                }
            }
            guard bytes <= maximumBundleBytes else { throw BackendClientError.resourceTooLarge(maximumBytes: maximumBundleBytes) }
            for (index, file) in ordered.enumerated() {
                try Task.checkCancellation()
                let size = try await prepareInBackground { try file.url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0 }
                guard size <= maximumBytes else { throw BackendClientError.resourceTooLarge(maximumBytes: maximumBytes) }
                let result = try await store.client.uploadLibraryFile(file.url, groupID: groupID, parentFileID: parent,
                    role: parent == nil ? nil : "resource", relativePath: file.relativePath,
                    directories: index == 0 ? draft.directories : [])
                if parent == nil { parent = result["file"]?["id"]?.intValue }
            }
            if ordered.isEmpty, let parent {
                _ = try await store.client.call(.update_library_file_directories, payload: .object([
                    "id": .number(Double(parent)), "directories": .array(draft.directories.map(JSONValue.string)),
                ]))
            }
            folderDraft = nil; error = ""
        } catch { self.error = error.localizedDescription }
        busy = false; await reload()
    }

    @MainActor private func preview(path: String, name: String) async {
        guard !busy, !path.isEmpty else { return }
        busy = true; defer { busy = false }
        do {
            if ["html", "htm"].contains((name as NSString).pathExtension.lowercased()), let detail {
                let resource = resources.first { libraryURLIdentity($0["url"]?.stringValue ?? "") == libraryURLIdentity(path) }
                let prepared = try await store.client.libraryHtmlSnapshot(detail: detail, resource: resource, maximumBytes: maximumBundleBytes,
                    original: resource == nil && libraryURLIdentity(path) == libraryURLIdentity(detail["originalUrl"]?.stringValue ?? ""))
                snapshot = prepared; quickLookURL = prepared.url; pdfURL = nil; pdfOutline = []; error = ""; return
            }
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