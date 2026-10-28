import Foundation
import Darwin

func libraryURLQuery(_ path: String, values: [String: String]) -> String {
    guard var url = URLComponents(string: path) else { return path }
    var items = url.queryItems ?? []
    items.removeAll { values[$0.name] != nil }
    items += values.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
    url.queryItems = items
    return url.string ?? path
}

func libraryURLTicket(_ path: String) -> String {
    URLComponents(string: path)?.queryItems?.first { $0.name == "ticket" }?.value ?? ""
}

func libraryURLIdentity(_ path: String) -> String {
    guard var url = URLComponents(string: path) else { return path }
    url.queryItems = nil; url.fragment = nil
    return url.string ?? path
}

/// 文件名作为路径片段处理，保留 #、?、% 和中文，不把它们当成 URL 查询或转义。
func libraryLocalRelativePath(_ path: String) throws -> [String] {
    let parts = path.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
    guard !parts.isEmpty, !path.hasPrefix("/"), !path.contains("\\"),
          !parts.contains(where: { $0.isEmpty || $0 == "." || $0 == ".." }),
          !path.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }) else {
        throw BackendClientError.untrustedResourceURL
    }
    return parts
}

struct LibraryFolderFile: Sendable {
    let url: URL
    let relativePath: String
}

struct LibraryFolderDraft: Identifiable, Sendable {
    let id = UUID()
    let directory: URL
    let files: [LibraryFolderFile]
    let directories: [String]
    var preferredMainPath: String {
        files.first { ["readme.md", "index.md", "index.html"].contains($0.url.lastPathComponent.lowercased()) }?.relativePath
        ?? files.first { ["md", "markdown", "pdf", "doc", "docx", "html", "htm"].contains($0.url.pathExtension.lowercased()) }?.relativePath
        ?? files.first?.relativePath ?? ""
    }

    init(directory: URL, maximumFiles: Int = 5000, maximumDirectories: Int = 5000) throws {
        self.directory = directory
        var files: [LibraryFolderFile] = []
        var folders: [String] = [directory.lastPathComponent]
        guard let canonical = realpath(directory.path, nil) else { throw CocoaError(.fileReadUnknown) }
        let base = URL(fileURLWithPath: String(cString: canonical), isDirectory: true)
        free(canonical)
        var enumerationError: Error?
        guard let enumerator = FileManager.default.enumerator(at: base, includingPropertiesForKeys: [.isDirectoryKey, .isRegularFileKey, .isSymbolicLinkKey],
                                                              options: [], errorHandler: { _, error in enumerationError = error; return false }) else {
            throw CocoaError(.fileReadUnknown)
        }
        for case let url as URL in enumerator {
            try Task.checkCancellation()
            let values = try url.resourceValues(forKeys: [.isDirectoryKey, .isRegularFileKey, .isSymbolicLinkKey])
            guard values.isSymbolicLink != true else { throw BackendClientError.untrustedResourceURL }
            guard url.path.hasPrefix(base.path + "/") else { throw BackendClientError.untrustedResourceURL }
            let suffix = url.path.dropFirst(base.path.count + 1)
            let relative = "\(directory.lastPathComponent)/\(suffix)"
            _ = try libraryLocalRelativePath(relative)
            if values.isDirectory == true { folders.append(relative) }
            else if values.isRegularFile == true { files.append(.init(url: url, relativePath: relative)) }
            guard files.count <= maximumFiles, folders.count <= maximumDirectories else { throw LibraryFolderError.capacity }
        }
        if let enumerationError { throw enumerationError }
        self.files = files.sorted { $0.relativePath < $1.relativePath }
        self.directories = folders.sorted()
    }
}

enum LibraryFolderError: LocalizedError {
    case empty
    case capacity
    var errorDescription: String? {
        switch self {
        case .empty: return "此目录没有主文档；可在已保存文档的补充资源中保存空目录。"
        case .capacity: return "目录中的文件或目录数量超过当前保存上限。"
        }
    }
}

/// HTML 与全部依赖置于私有临时目录；系统预览期间持有，关闭后清除副本。
final class LibraryLocalSnapshot: @unchecked Sendable {
    let directory: URL
    let url: URL
    init(relativePath: String) throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("shicai-file-snapshot-\(UUID().uuidString)", isDirectory: true)
        let parts = try libraryLocalRelativePath(relativePath)
        url = parts.reduce(directory) { $0.appendingPathComponent($1) }
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    }
    func destination(_ relativePath: String) throws -> URL {
        let parts = try libraryLocalRelativePath(relativePath)
        let target = parts.reduce(directory) { $0.appendingPathComponent($1) }
        try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        return target
    }
    deinit { try? FileManager.default.removeItem(at: directory) }
}

extension BackendClient {
    /// 服务端统一去除 HTML 活动内容、改写本地依赖，原生侧只下载和保持层级。
    func libraryHtmlSnapshot(detail: JSONValue, resource: JSONValue?, maximumBytes: Int, original: Bool = false) async throws -> LibraryLocalSnapshot {
        let id = detail["file"]?["id"]?.intValue ?? 0
        let relativePath = resource?["relativePath"]?.stringValue
            ?? (original ? detail["file"]?["relativePath"]?.stringValue : detail["preview"]?["resourcePath"]?.stringValue)
            ?? detail["file"]?["relativePath"]?.stringValue ?? "index.html"
        let snapshot = try LibraryLocalSnapshot(relativePath: relativePath)
        let originalURL = detail["originalUrl"]?.stringValue ?? ""
        let path = resource != nil ? libraryURLQuery(resource?["url"]?.stringValue ?? "", values: ["reading": "local"])
            : original ? libraryURLQuery(originalURL, values: ["reading": "local"])
            : libraryURLQuery("/api/library-files/\(id)/reading", values: ["format": "local", "ticket": libraryURLTicket(originalURL)])
        var consumed = 0
        func save(_ remote: String, destination: URL) async throws {
            try Task.checkCancellation()
            guard consumed < maximumBytes else { throw BackendClientError.resourceTooLarge(maximumBytes: maximumBytes) }
            let temporary = try await downloadLibraryFile(path: remote, fileName: "resource", maximumBytes: maximumBytes - consumed)
            defer { temporary.remove() }
            let count = try temporary.url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
            consumed += count
            if FileManager.default.fileExists(atPath: destination.path) { try FileManager.default.removeItem(at: destination) }
            try FileManager.default.copyItem(at: temporary.url, to: destination)
        }
        try await save(path, destination: snapshot.url)
        // 按后端角色优先级去重同路径，避免快照依赖被旧资源覆盖。
        let values = detail["resources"]?.arrayValue ?? []
        let priority: (JSONValue) -> Int = { $0["role"]?.stringValue == "snapshot" ? 0 : $0["role"]?.stringValue == "resource" ? 1 : 2 }
        var chosen: [String: JSONValue] = [:]
        for value in values {
            guard let path = value["relativePath"]?.stringValue, path != relativePath else { continue }
            if let current = chosen[path], priority(current) <= priority(value) { continue }
            chosen[path] = value
        }
        for relative in chosen.keys.sorted() {
            guard let value = chosen[relative], let remote = value["url"]?.stringValue else { continue }
            let mime = value["mimeType"]?.stringValue ?? ""
            let request = libraryURLQuery(remote, values: mime == "text/html" ? ["reading": "local"] : mime == "text/css" ? ["local": "1"] : ["download": "1"])
            try await save(request, destination: snapshot.destination(relative))
        }
        for folder in detail["metadata"]?["directories"]?.arrayValue ?? [] {
            if let path = folder.stringValue {
                _ = try snapshot.destination("\(path)/.folder-marker")
            }
        }
        return snapshot
    }
}