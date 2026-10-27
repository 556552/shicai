import CryptoKit
import Darwin
import Foundation

public enum ClipboardHelperError: LocalizedError {
    case clipboardChanged, invalidServer, storage(String), capacity, protocolMismatch(String), rejected(String)
    public var errorDescription: String? {
        switch self {
        case .clipboardChanged: return "读取期间剪贴板已变化，将在下一轮重试最新内容"
        case .invalidServer: return "服务器地址必须使用 HTTPS，且不能包含用户名、密码、查询或片段。开发环境仅允许 localhost HTTP。"
        case .storage(let message): return "本机加密存储不可用：\(message)"
        case .capacity: return "本机队列容量已满，未覆盖旧记录。请上传、导出或明确删除后重试当前内容。"
        case .protocolMismatch(let message): return "服务端回执无法确认：\(message)。本机记录保留。"
        case .rejected(let message): return message
        }
    }
}

public enum HelperJSON: Codable, Equatable, Sendable {
    case string(String), number(Double), bool(Bool), object([String: HelperJSON]), array([HelperJSON]), null
    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let value = try? c.decode(Bool.self) { self = .bool(value) }
        else if let value = try? c.decode(Double.self) { self = .number(value) }
        else if let value = try? c.decode(String.self) { self = .string(value) }
        else if let value = try? c.decode([HelperJSON].self) { self = .array(value) }
        else { self = .object(try c.decode([String: HelperJSON].self)) }
    }
    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .bool(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .null: try c.encodeNil()
        }
    }
}

public struct HelperSourcePart: Codable, Equatable, Sendable {
    public var mimeType: String
    public var role: String
    public var encoding: String
    public var dataBase64: String
    public var byteLength: Int
    public var sha256: String
    public var itemIndex: Int?
    public var nativeType: String?
    public init(mimeType: String, data: Data, role: String = "original", encoding: String = "binary", itemIndex: Int? = nil, nativeType: String? = nil) {
        self.mimeType = mimeType; self.role = role; self.encoding = encoding
        dataBase64 = data.base64EncodedString(); byteLength = data.count; sha256 = helperHash(data)
        self.itemIndex = itemIndex; self.nativeType = nativeType
    }
}

public struct HelperSourceArtifact: Codable, Equatable, Sendable {
    public var schemaVersion = 2
    public var sourceKind = "clipboard"
    public var captureMode = "native-clipboard"
    public var capturedAt: String
    public var primaryMimeType: String
    public var parts: [HelperSourcePart]
    public var files: [HelperJSON] = []
    public init(capturedAt: String, primaryMimeType: String, parts: [HelperSourcePart]) {
        self.capturedAt = capturedAt; self.primaryMimeType = primaryMimeType; self.parts = parts
    }
}

public struct HelperImage: Codable, Equatable, Sendable {
    public var fileName: String
    public var mimeType: String
    public var dataBase64: String
    public init(fileName: String, mimeType: String, data: Data) {
        self.fileName = fileName; self.mimeType = mimeType; dataBase64 = data.base64EncodedString()
    }
}

public struct HelperCapture: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    public var contentHash: String
    public var capturedAt: String
    public var title: String
    public var plainText: String
    public var html: String?
    public var text: String
    public var sourceLabel: String
    public var captureMode = "native-clipboard"
    public var normalizationVersion = 0
    public var status = "pending"
    public var materialId: String? = nil
    public var sourceApp: String?
    public var sourceArtifact: HelperSourceArtifact
    public var images: [HelperImage]
    public var warnings: [String]
    public init(id: String = UUID().uuidString.lowercased(), capturedAt: String, plainText: String, html: String?, sourceApp: String?, parts: [HelperSourcePart], images: [HelperImage], warnings: [String]) {
        self.id = id; self.capturedAt = capturedAt; self.plainText = plainText; self.html = html
        text = plainText; title = helperUTF16Prefix(plainText.split(separator: "\n", maxSplits: 1).first.map(String.init) ?? "剪贴板图片", limit: 180)
        if title.isEmpty { title = "剪贴板内容" }
        sourceLabel = helperUTF16Prefix(sourceApp ?? "macOS 剪贴板", limit: 200); self.sourceApp = sourceApp.map { helperUTF16Prefix($0, limit: 240) }; self.images = images; self.warnings = warnings
        sourceArtifact = HelperSourceArtifact(capturedAt: capturedAt, primaryMimeType: html != nil ? "text/html" : !plainText.isEmpty ? "text/plain" : parts.first?.mimeType ?? "application/octet-stream", parts: parts)
        // The original byte hashes stay distinct from the derived image/display hash.
        contentHash = helperHash(Data(parts.map { "\($0.mimeType):\($0.sha256)" }.joined(separator: "\n").utf8))
    }

    enum CodingKeys: String, CodingKey { case id, contentHash, capturedAt, title, plainText, html, text, sourceLabel, captureMode, normalizationVersion, status, materialId, sourceApp, sourceArtifact, images, warnings }
    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id); try c.encode(contentHash, forKey: .contentHash); try c.encode(capturedAt, forKey: .capturedAt)
        try c.encode(title, forKey: .title); try c.encode(plainText, forKey: .plainText); try c.encodeIfPresent(html, forKey: .html)
        try c.encode(text, forKey: .text); try c.encode(sourceLabel, forKey: .sourceLabel); try c.encode(captureMode, forKey: .captureMode)
        try c.encode(normalizationVersion, forKey: .normalizationVersion); try c.encode(status, forKey: .status)
        // A new capture is explicitly unmaterialized; omitted nil is not a valid protocol record.
        if let materialId { try c.encode(materialId, forKey: .materialId) } else { try c.encodeNil(forKey: .materialId) }
        try c.encodeIfPresent(sourceApp, forKey: .sourceApp); try c.encode(sourceArtifact, forKey: .sourceArtifact)
        try c.encode(images, forKey: .images); try c.encode(warnings, forKey: .warnings)
    }
}

public struct HelperConnection: Codable, Equatable, Sendable {
    public var server: String
    public var workspaceScope: String
    public var deviceId: String
    public var deviceName: String
    public init(server: String, workspaceScope: String, deviceId: String, deviceName: String) {
        self.server = server; self.workspaceScope = workspaceScope; self.deviceId = deviceId.lowercased(); self.deviceName = deviceName
    }
    public var storageIdentity: String { helperHash(Data("\(server)|\(workspaceScope)|\(deviceId)".utf8)) }
}

public struct HelperPreferences: Codable, Sendable {
    public var captureEnabled = false
    public var uploadEnabled = true
    public var includeText = true
    public var includeRichText = true
    public var includeImages = true
    public var excludedBundleIds = ["com.agilebits.onepassword7", "com.1password.1password", "com.apple.keychainaccess"]
    public var pollSeconds = 1.0
    public var maxRecords = 100
    public var maxBytes = 16 * 1024 * 1024
    public var maxRecordBytes = 6 * 1024 * 1024
    public var maxImagePixels = 16_000_000
    public var maxDerivedImageDimension = 4096
    public var updateManifestURL = ""
    public init() {}
    public mutating func clamp() {
        pollSeconds = pollSeconds.isFinite ? min(10, max(0.5, pollSeconds)) : 1; maxRecords = min(1000, max(1, maxRecords))
        maxBytes = min(32 * 1024 * 1024, max(1024 * 1024, maxBytes))
        maxRecordBytes = min(maxBytes, min(12 * 1024 * 1024, max(64 * 1024, maxRecordBytes)))
        maxImagePixels = min(40_000_000, max(1_000_000, maxImagePixels))
        maxDerivedImageDimension = min(4096, max(256, maxDerivedImageDimension))
    }
}

// Web schema lengths count UTF-16 units. Clip display metadata at character boundaries;
// the clipboard body and original bytes remain complete, even for combined emoji.
private func helperUTF16Prefix(_ text: String, limit: Int) -> String {
    var units = 0
    return String(text.prefix { character in
        let count = String(character).utf16.count
        guard count <= limit - units else { return false }
        units += count; return true
    })
}

public func helperHash(_ data: Data) -> String { SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() }
public func helperISODate(_ date: Date = Date()) -> String { ISO8601DateFormatter().string(from: date) }
public func helperParseDate(_ value: String) -> Date? {
    let formatter = ISO8601DateFormatter(); formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter.date(from: value) ?? ISO8601DateFormatter().date(from: value)
}
/** Release defaults never replace an existing connection or a manually entered address. */
public func helperInitialServer(existing: String?, bundledDefault: String?) throws -> String {
    if let existing, !existing.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return existing }
    guard let bundledDefault, !bundledDefault.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return "" }
    return try normalizedHelperServer(bundledDefault).absoluteString
}

public func normalizedHelperServer(_ value: String) throws -> URL {
    let raw = value.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !raw.contains("\\"), !raw.contains(where: { $0.isNewline || $0 == "\t" }),
          var components = URLComponents(string: raw), let host = components.host, !host.isEmpty,
          components.user == nil, components.password == nil, components.query == nil, components.fragment == nil,
          components.port.map({ (0...65535).contains($0) }) ?? true
    else { throw ClipboardHelperError.invalidServer }
    // Browsers retain these literal path characters while Foundation escapes them;
    // require their percent-encoded form so a published preset has one stable identity.
    if let authority = raw.range(of: "://"), let pathStart = raw[authority.upperBound...].firstIndex(of: "/"),
       raw[pathStart...].rangeOfCharacter(from: CharacterSet(charactersIn: "^|[]")) != nil { throw ClipboardHelperError.invalidServer }
    let scheme = components.scheme?.lowercased()
    var address = host.lowercased()
    if address.hasPrefix("[") && address.hasSuffix("]") {
        // Canonical IPv6 text keeps the native URL and browser release identity aligned.
        var bytes = in6_addr(); var text = [CChar](repeating: 0, count: Int(INET6_ADDRSTRLEN))
        guard inet_pton(AF_INET6, String(address.dropFirst().dropLast()), &bytes) == 1,
              inet_ntop(AF_INET6, &bytes, &text, socklen_t(text.count)) != nil else { throw ClipboardHelperError.invalidServer }
        var canonical = String(cString: text)
        if canonical.contains("."), let separator = canonical.lastIndex(of: ":") {
            // inet_ntop uses dotted IPv4 for mapped IPv6; browser URLs use hexadecimal words.
            let octets = canonical[canonical.index(after: separator)...].split(separator: ".").compactMap { UInt16($0) }
            guard octets.count == 4 else { throw ClipboardHelperError.invalidServer }
            canonical = String(canonical[..<separator]) + ":" + String(octets[0] * 256 + octets[1], radix: 16) + ":" + String(octets[2] * 256 + octets[3], radix: 16)
        }
        address = "[" + canonical + "]"
    } else if let last = address.split(separator: ".", omittingEmptySubsequences: true).last,
              last.allSatisfy({ $0.isNumber }) || last.lowercased().hasPrefix("0x") {
        // Reject browser-specific shortened/octal/hex IPv4 spellings instead of guessing their host.
        let parts = address.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 4, parts.allSatisfy({ part in
            guard let number = UInt8(part) else { return false }; return String(number) == part
        }) else { throw ClipboardHelperError.invalidServer }
    }
    guard scheme == "https" || scheme == "http" && ["localhost", "127.0.0.1", "[::1]"].contains(address) else { throw ClipboardHelperError.invalidServer }
    components.scheme = scheme; components.host = address
    let port = components.port
    components.port = scheme == "https" && port == 443 || scheme == "http" && port == 80 ? nil : port
    // Resolve literal/encoded dot segments without decoding %2F into another path level.
    var segments = [String]()
    for segment in components.percentEncodedPath.split(separator: "/", omittingEmptySubsequences: false) {
        let dots = segment.replacingOccurrences(of: "%2e", with: ".", options: .caseInsensitive)
        if dots == "." { continue }
        if dots == ".." { if !segments.isEmpty { segments.removeLast() }; continue }
        segments.append(String(segment))
    }
    let path = segments.joined(separator: "/").trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    components.percentEncodedPath = path.isEmpty ? "" : "/" + path
    guard let url = components.url else { throw ClipboardHelperError.invalidServer }; return url
}