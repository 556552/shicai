import SwiftUI
import Foundation
import ImageIO

/// 服务只提供受限结构化正文；原生控件呈现标题、代码、表格和资源，不执行文档脚本。
struct LibraryNativeDocumentView: View {
    let nodes: [JSONValue]
    let client: BackendClient
    let maximumBytes: Int
    let target: String
    let onOpen: (String, String) -> Void
    var renderLimits = LibraryNativeRenderLimits.standard
    @State private var revealedTarget = ""

    private var anchors: [Int: String] { libraryDocumentAnchors(nodes) }
    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    ForEach(Array(nodes.enumerated()), id: \.offset) { entry in
                        LibraryNativeNodeView(node: entry.element, path: "node-\(entry.offset)", client: client,
                                              maximumBytes: maximumBytes, onOpen: onOpen)
                    }
                }.frame(maxWidth: .infinity, alignment: .leading).padding()
            }
            .environment(\.libraryNativeLimits, renderLimits)
            .environment(\.libraryNativeTarget, revealedTarget)
            .task(id: target) {
                guard target.hasPrefix("line:"), let line = Int(target.dropFirst(5).split(separator: "|").first ?? ""), let id = anchors[line] else { return }
                revealedTarget = id + "|" + target
                // 先实现外层惰性节点，再定位其自动揭示的内部页；同一源行重复跳转也有效。
                let root = id.split(separator: "-").prefix(2).joined(separator: "-")
                proxy.scrollTo(root, anchor: .top)
                await Task.yield()
                guard !Task.isCancelled else { return }
                proxy.scrollTo(id, anchor: .top)
            }
        }
        .environment(\.openURL, OpenURLAction { url in
            if url.path.hasPrefix("/api/library-files/") {
                onOpen(url.relativeString, url.lastPathComponent); return .handled
            }
            return .systemAction
        })
    }
}

/// 同一行可能同时包含表格与单元格，定位到最先出现的可见容器，保留源行而不伪造标题。
func libraryDocumentAnchors(_ nodes: [JSONValue]) -> [Int: String] {
    var result: [Int: String] = [:]
    func visit(_ values: [JSONValue], prefix: String, visibleContainer: String? = nil) {
        for (index, value) in values.enumerated() {
            let path = "\(prefix)-\(index)"
            let visiblePath = visibleContainer ?? path
            if let line = value["position"]?["start"]?["line"]?.intValue, result[line] == nil { result[line] = visiblePath }
            let type = value["type"]?.stringValue ?? "text"
            let children = value["children"]?.arrayValue ?? []
            let rendersChildren = ["list", "listItem", "root", "blockquote", "table", "tableRow"].contains(type)
                || children.contains(where: libraryNodeContainsMedia)
            visit(children, prefix: path, visibleContainer: visibleContainer ?? (rendersChildren ? nil : path))
        }
    }
    visit(nodes, prefix: "node")
    return result
}

private struct LibraryNativeNodeView: View {
    let node: JSONValue
    let path: String
    let client: BackendClient
    let maximumBytes: Int
    let onOpen: (String, String) -> Void
    @Environment(\.libraryNativeLimits) private var limits
    private var children: [JSONValue] { node["children"]?.arrayValue ?? [] }
    private var type: String { node["type"]?.stringValue ?? "text" }

    var body: some View { rendered.id(path) }
    private var rendered: AnyView {
        switch type {
        case "heading":
            return AnyView(Text(libraryInlineText(node)).font(headingFont).fontWeight(.semibold).textSelection(.enabled))
        case "code", "math":
            return AnyView(ScrollView(.horizontal) {
                Text(node["value"]?.stringValue ?? "").font(.system(.body, design: .monospaced)).textSelection(.enabled)
                    .padding(12).frame(maxWidth: .infinity, alignment: .leading)
            }.background(.quaternary, in: RoundedRectangle(cornerRadius: 8)))
        case "thematicBreak": return AnyView(Divider())
        case "image":
            return AnyView(LibraryNativeImage(path: node["url"]?.stringValue ?? "", alt: node["alt"]?.stringValue ?? "图片",
                                               client: client, maximumBytes: maximumBytes, onOpen: onOpen))
        case "media":
            return AnyView(Button(node["title"]?.stringValue ?? "打开媒体") { onOpen(node["url"]?.stringValue ?? "", node["title"]?.stringValue ?? "media") })
        case "blockquote":
            return AnyView(HStack(alignment: .top, spacing: 12) { Rectangle().fill(.secondary).frame(width: 3); childBlocks }.fixedSize(horizontal: false, vertical: true))
        case "list":
            return AnyView(LibraryNativePage(count: children.count, pageSize: limits.childrenPerPage, path: path) { range in
                LazyVStack(alignment: .leading, spacing: 8) {
                    ForEach(range, id: \.self) { index in
                        HStack(alignment: .top) {
                            Text(node["ordered"]?.boolValue == true ? "\((node["start"]?.intValue ?? 1) + index)." : "•")
                            LibraryNativeNodeView(node: children[index], path: "\(path)-\(index)", client: client, maximumBytes: maximumBytes, onOpen: onOpen)
                        }
                    }
                }
            })
        case "table":
            let columns = children.map { $0["children"]?.arrayValue?.count ?? 0 }.max() ?? 0
            return AnyView(LibraryNativePage(count: children.count, pageSize: limits.tableRowsPerPage, path: path, label: "行") { rows in
                LibraryNativeTable(node: node, path: path, rows: rows, columns: columns, client: client, maximumBytes: maximumBytes, onOpen: onOpen)
            })
        case "listItem", "root": return AnyView(childBlocks)
        default:
            if children.contains(where: libraryNodeContainsMedia) {
                return AnyView(childBlocks)
            }
            return AnyView(Text(libraryInlineText(node)).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading))
        }
    }
    private var childBlocks: some View {
        LibraryNativePage(count: children.count, pageSize: limits.childrenPerPage, path: path) { range in
            LazyVStack(alignment: .leading, spacing: 10) {
                ForEach(range, id: \.self) { index in
                    LibraryNativeNodeView(node: children[index], path: "\(path)-\(index)", client: client, maximumBytes: maximumBytes, onOpen: onOpen)
                }
            }
        }
    }
    private var headingFont: Font {
        switch node["depth"]?.intValue ?? 1 {
        case 1: return .largeTitle
        case 2: return .title
        case 3: return .title2
        case 4: return .title3
        default: return .headline
        }
    }
}

private struct LibraryNativeTable: View {
    let node: JSONValue
    let path: String
    let rows: Range<Int>
    let columns: Int
    let client: BackendClient
    let maximumBytes: Int
    let onOpen: (String, String) -> Void
    @Environment(\.libraryNativeLimits) private var limits
    @Environment(\.libraryNativeTarget) private var target
    private var targetRow: Int { libraryNativeTargetIndex(target, container: path) ?? rows.lowerBound }
    private var rowIndices: [Int] { rows.lowerBound > 0 ? [0] + Array(rows) : Array(rows) }
    var body: some View {
        LibraryNativePage(count: columns, pageSize: limits.tableColumnsPerPage, path: "\(path)-\(targetRow)", label: "列") { range in
            ScrollView(.horizontal) {
                Grid(alignment: .topLeading, horizontalSpacing: 20, verticalSpacing: 10) {
                    ForEach(rowIndices, id: \.self) { row in
                        let cells = node["children"]?.arrayValue?[row]["children"]?.arrayValue ?? []
                        GridRow {
                            ForEach(range, id: \.self) { column in
                                if column < cells.count {
                                    LibraryNativeNodeView(node: cells[column], path: "\(path)-\(row)-\(column)", client: client, maximumBytes: maximumBytes, onOpen: onOpen)
                                        .fontWeight(row == 0 ? .semibold : .regular)
                                } else { Text("") }
                            }
                        }.id("\(path)-\(row)")
                    }
                }.padding(12)
            }.background(.quaternary, in: RoundedRectangle(cornerRadius: 8))
        }
    }
}

func libraryNodeContainsMedia(_ node: JSONValue) -> Bool {
    ["image", "media"].contains(node["type"]?.stringValue ?? "")
        || (node["children"]?.arrayValue ?? []).contains(where: libraryNodeContainsMedia)
}

func libraryInlineText(_ node: JSONValue) -> AttributedString {
    let type = node["type"]?.stringValue ?? "text"
    var value = AttributedString(node["value"]?.stringValue ?? (type == "break" ? "\n" : ""))
    for child in node["children"]?.arrayValue ?? [] { value.append(libraryInlineText(child)) }
    switch type {
    case "strong": value.font = .body.bold()
    case "emphasis": value.font = .body.italic()
    case "inlineCode", "inlineMath": value.font = .system(.body, design: .monospaced)
    case "delete": value.strikethroughStyle = .single
    case "link":
        if let source = node["url"]?.stringValue, let url = URL(string: source),
           source.hasPrefix("/api/library-files/") || ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
            value.link = url
        }
    case "image": value = AttributedString(node["alt"]?.stringValue ?? "图片")
    default: break
    }
    return value
}

private struct LibraryNativeImage: View {
    let path: String
    let alt: String
    let client: BackendClient
    let maximumBytes: Int
    let onOpen: (String, String) -> Void
    @State private var image: CGImage?
    @State private var error = ""
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let image {
                Image(decorative: image, scale: 1).resizable().scaledToFit().accessibilityLabel(alt)
            } else if !error.isEmpty { Text(error).font(.caption).foregroundStyle(.secondary) }
            else { ProgressView() }
            if path.prefix(11).lowercased() == "data:image/" { Text(alt).font(.caption) }
            else { Button(alt) { onOpen(path, ((path.components(separatedBy: "?").first ?? "image") as NSString).lastPathComponent) } }
        }
        .task(id: path) {
            do {
                // 未归档的外部链接只供打开，不携带当前数据服务的访问凭据。
                if let prepared = try await prepareInBackground({
                    guard let bytes = try libraryInlineImageData(path, maximumBytes: maximumBytes) else { return nil as CGImage? }
                    guard let source = CGImageSourceCreateWithData(bytes as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { throw BackendClientError.invalidResponse }
                    return try libraryImageThumbnail(source)
                }) {
                    try Task.checkCancellation(); image = prepared; error = ""; return
                }
                guard path.hasPrefix("/api/library-files/") else { error = "图片未归档，可打开原链接"; return }
                let file = try await client.downloadLibraryFile(path: path, fileName: "image", maximumBytes: maximumBytes)
                defer { file.remove() }
                let prepared = try await libraryImageFromFile(file.url)
                try Task.checkCancellation(); image = prepared; error = ""
            } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
        }
    }
}

/// 内嵌位图只在阅读预算内解码，避免 base64 图像绕过图片下载预算。
func libraryInlineImageData(_ path: String, maximumBytes: Int) throws -> Data? {
    guard path.prefix(11).lowercased() == "data:image/" else { return nil }
    guard let comma = path.firstIndex(of: ","), path[..<comma].lowercased().hasSuffix(";base64") else { throw BackendClientError.invalidResponse }
    let payload = path[path.index(after: comma)...]
    guard payload.utf8.count <= maximumBytes * 4 / 3 + 8 else { throw BackendClientError.resourceTooLarge(maximumBytes: maximumBytes) }
    guard let data = Data(base64Encoded: String(payload)), data.count <= maximumBytes else { throw BackendClientError.invalidResponse }
    return data
}

nonisolated func libraryImageThumbnail(_ source: CGImageSource) throws -> CGImage {
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceShouldCacheImmediately: true,
        kCGImageSourceThumbnailMaxPixelSize: 2048] as CFDictionary) else {
        throw BackendClientError.invalidResponse
    }
    return image
}

nonisolated func libraryImageFromFile(_ url: URL) async throws -> CGImage {
    try Task.checkCancellation()
    guard let source = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary) else { throw BackendClientError.invalidResponse }
    return try libraryImageThumbnail(source)
}