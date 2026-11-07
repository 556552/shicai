import Foundation

public enum HelperError: LocalizedError {
    case invalidURL, invalidPairing, expired, invalidResponse
    case service(String)

    public var errorDescription: String? {
        switch self {
        case .invalidURL: return "服务地址须为 HTTPS（本机开发可用 HTTP），不能含账号、查询参数或片段。"
        case .invalidPairing: return "配对信息无效，请从预览页面重新导出。"
        case .expired: return "配对已过期，请回到预览页面重新配对。"
        case .invalidResponse: return "服务器响应无效，已停止键盘接管。"
        case .service(let message): return message
        }
    }
}

public enum ServiceAddress {
    public static func parse(_ text: String) throws -> URL {
        guard var value = URLComponents(string: text.trimmingCharacters(in: .whitespacesAndNewlines)),
              let scheme = value.scheme?.lowercased(), let host = value.host?.lowercased(), !host.isEmpty,
              value.user == nil, value.password == nil, value.query == nil, value.fragment == nil,
              value.port.map({ (1...65535).contains($0) }) ?? true else { throw HelperError.invalidURL }
        let loopback = ["localhost", "127.0.0.1", "::1", "[::1]"].contains(host)
        guard scheme == "https" || (scheme == "http" && loopback),
              !value.path.split(separator: "/").contains(where: { $0 == "." || $0 == ".." }) else {
            throw HelperError.invalidURL
        }
        value.scheme = scheme
        while value.percentEncodedPath.hasSuffix("/") { value.percentEncodedPath.removeLast() }
        guard let result = value.url else { throw HelperError.invalidURL }
        return result
    }

    public static func endpoint(_ base: URL, _ name: String) -> URL {
        // Appending to the path keeps installations under /studio (or another prefix) working.
        base.appendingPathComponent("api").appendingPathComponent("preview-control").appendingPathComponent(name)
    }
}

public struct PairingPackage: Decodable {
    public let protocolVersion: Int
    public let serverURL: String
    public let sessionId: String
    public let pairingCode: String
    public let expiresAt: TimeInterval

    public static func decode(_ data: Data, now: Date = Date()) throws -> PairingPackage {
        guard data.count <= 16_384,
              let value = try? JSONDecoder().decode(PairingPackage.self, from: data),
              value.protocolVersion == 1, !value.sessionId.isEmpty, !value.pairingCode.isEmpty,
              let expiry = parseExpiry(value.expiresAt) else { throw HelperError.invalidPairing }
        _ = try ServiceAddress.parse(value.serverURL)
        guard expiry > now else { throw HelperError.expired }
        return value
    }
}

public func parseExpiry(_ value: TimeInterval) -> Date? {
    guard value.isFinite, value > 0 else { return nil }
    return Date(timeIntervalSince1970: value / 1_000)
}

public enum ControlAction: String, Codable { case next, undo, pause, resume }

public struct PreviewStatus: Codable, Equatable {
    public let paused: Bool
    public let markedCount: Int
    public let totalCount: Int

    public init(paused: Bool, markedCount: Int, totalCount: Int) {
        self.paused = paused
        self.markedCount = markedCount
        self.totalCount = totalCount
    }

    public var isValid: Bool { totalCount >= 0 && markedCount >= 0 && markedCount <= totalCount }
}

public struct DeviceConnection {
    public let serverURL: URL
    public let sessionId: String
    public let deviceToken: String
    public let expiresAt: Date

    public init(serverURL: URL, sessionId: String, deviceToken: String, expiresAt: Date) {
        self.serverURL = serverURL
        self.sessionId = sessionId
        self.deviceToken = deviceToken
        self.expiresAt = expiresAt
    }
}

public struct StatusReply: Decodable {
    public let connected: Bool
    public let paused: Bool
    public let markedCount: Int
    public let totalCount: Int
    public let expiresAt: TimeInterval
    public var status: PreviewStatus { PreviewStatus(paused: paused, markedCount: markedCount, totalCount: totalCount) }
}

public struct CommandReply: Decodable {
    public let ok: Bool
    public let status: PreviewStatus?
    public let error: String?
    public let code: String?
}

// This queue is memory-only and deliberately tiny: stale presses must never replay after reconnecting.
public struct CommandBuffer {
    private var entries: [(ControlAction, Date)] = []
    public let capacity: Int
    public let lifetime: TimeInterval
    public private(set) var generation = 0

    public init(capacity: Int = 8, lifetime: TimeInterval = 1.5) {
        self.capacity = capacity
        self.lifetime = lifetime
    }

    public mutating func append(_ action: ControlAction, now: Date = Date()) -> Bool {
        entries.removeAll { ($0.0 == .next || $0.0 == .undo) && now.timeIntervalSince($0.1) > lifetime }
        guard entries.count < capacity else { return false }
        entries.append((action, now))
        return true
    }

    public mutating func pop(now: Date = Date()) -> ControlAction? {
        entries.removeAll { ($0.0 == .next || $0.0 == .undo) && now.timeIntervalSince($0.1) > lifetime }
        return entries.isEmpty ? nil : entries.removeFirst().0
    }

    public mutating func invalidate() {
        entries.removeAll()
        generation += 1
    }
}