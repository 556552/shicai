import Foundation

public struct HelperServerLimits: Codable {
    public var maxBatchRecords: Int?
    public var maxBatchBytes: Int?
    public var maxRecordBytes: Int?
    public var maxQueueAgeDays: Int?
    public init(maxBatchRecords: Int? = nil, maxBatchBytes: Int? = nil, maxRecordBytes: Int? = nil, maxQueueAgeDays: Int? = nil) {
        self.maxBatchRecords = maxBatchRecords; self.maxBatchBytes = maxBatchBytes; self.maxRecordBytes = maxRecordBytes; self.maxQueueAgeDays = maxQueueAgeDays
    }
}
public struct HelperPairClaim: Codable {
    public var protocolVersion = 1
    public var pairingId: String
    public var pairingCode: String
    public var deviceId: String
    public var refreshToken: String
    public var agentVersion: String
    public init(pairingId: String, pairingCode: String, deviceId: String, refreshToken: String, agentVersion: String) {
        self.pairingId = pairingId.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(); self.pairingCode = pairingCode.trimmingCharacters(in: .whitespacesAndNewlines); self.deviceId = deviceId.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(); self.refreshToken = refreshToken; self.agentVersion = agentVersion
    }
    public func normalizedIdentityMatches(pairingId: String, pairingCode: String) -> Bool {
        // Match the server's identity normalization before reusing a claim whose response was lost.
        func id(_ value: String) -> String { value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }
        func code(_ value: String) -> String { value.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "-", with: "").uppercased() }
        return id(self.pairingId) == id(pairingId) && code(self.pairingCode) == code(pairingCode)
    }
}
public struct HelperTokenResponse: Codable {
    public var protocolVersion: Int
    public var scope: String
    public var accessToken: String
    public var accessExpiresAt: String
    public var refreshExpiresAt: String
    public var limits: HelperServerLimits
}
public struct HelperDeviceStatus: Codable {
    public var protocolVersion: Int
    public var scope: String
    public var revision: Int
    public var pendingCount: Int
    public var limits: HelperServerLimits
}
public struct HelperCredential: Codable {
    public var server: String
    public var claim: HelperPairClaim
    public var scope: String?
    public var accessToken: String?
    public var accessExpiresAt: String?
    public var refreshExpiresAt: String?
    public var limits: HelperServerLimits?
    public init(server: String, claim: HelperPairClaim) { self.server = server; self.claim = claim }
    public mutating func accept(_ response: HelperTokenResponse) throws {
        guard response.protocolVersion == 1, !response.scope.isEmpty, !response.accessToken.isEmpty,
              scope == nil || scope == response.scope else { throw ClipboardHelperError.protocolMismatch("登录工作区已更换，请重新配对") }
        scope = response.scope; accessToken = response.accessToken; accessExpiresAt = response.accessExpiresAt
        refreshExpiresAt = response.refreshExpiresAt; limits = response.limits
    }
}
public struct HelperHTTPError: LocalizedError {
    public var status: Int
    public var code: String
    public var message: String
    public var retryAfter: TimeInterval?
    public var retryable: Bool { status == 408 || status == 429 || status >= 500 }
    public var errorDescription: String? { "\(message)（\(code.isEmpty ? String(status) : code)）" }
}

private final class NoClipboardRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        // Credentials must never follow a server redirect into another origin.
        completionHandler(nil)
    }
}

public final class ClipboardHelperTransport {
    private let server: URL
    private let session: URLSession
    public init(server: String, session: URLSession? = nil) throws {
        self.server = try normalizedHelperServer(server)
        if let session { self.session = session }
        else {
            let configuration = URLSessionConfiguration.ephemeral
            configuration.timeoutIntervalForRequest = 25; configuration.timeoutIntervalForResource = 40
            configuration.httpCookieStorage = nil; configuration.urlCache = nil
            self.session = URLSession(configuration: configuration, delegate: NoClipboardRedirects(), delegateQueue: nil)
        }
    }
    public func claim(_ request: HelperPairClaim) async throws -> HelperTokenResponse { try await post("claim_clipboard_collector_pairing", payload: request) }
    public func refresh(_ credentials: HelperCredential) async throws -> HelperTokenResponse {
        guard let scope = credentials.scope else { throw ClipboardHelperError.rejected("配对尚未完成") }
        let payload: [String: HelperJSON] = ["protocolVersion": .number(1), "deviceId": .string(credentials.claim.deviceId), "scope": .string(scope), "refreshToken": .string(credentials.claim.refreshToken)]
        return try await post("refresh_clipboard_collector_token", payload: payload)
    }
    public func append(_ batch: ClipboardUploadBatch, accessToken: String) async throws -> ClipboardUploadAcknowledgement {
        try await post("append_clipboard_captures", payload: batch, accessToken: accessToken)
    }
    public func status(_ connection: HelperConnection, accessToken: String, agentVersion: String? = nil) async throws -> HelperDeviceStatus {
        var payload: [String: HelperJSON] = ["protocolVersion": .number(1), "deviceId": .string(connection.deviceId), "scope": .string(connection.workspaceScope)]
        if let agentVersion { payload["agentVersion"] = .string(agentVersion) }
        return try await post("clipboard_collector_status", payload: payload, accessToken: accessToken)
    }
    private func post<P: Encodable, R: Decodable>(_ command: String, payload: P, accessToken: String? = nil) async throws -> R {
        var request = URLRequest(url: server.appendingPathComponent("api").appendingPathComponent(command))
        request.httpMethod = "POST"; request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let accessToken { request.setValue(accessToken, forHTTPHeaderField: "x-clipboard-token") }
        request.httpBody = try helperEncoder().encode(payload)
        let (stream, response) = try await session.bytes(for: request)
        let maximumResponseBytes = 2 * 1024 * 1024
        guard let response = response as? HTTPURLResponse, response.expectedContentLength <= maximumResponseBytes else { throw ClipboardHelperError.protocolMismatch("HTTP 回执格式或容量异常") }
        var data = Data()
        data.reserveCapacity(min(maximumResponseBytes, max(0, Int(response.expectedContentLength))))
        for try await byte in stream {
            guard data.count < maximumResponseBytes else { throw ClipboardHelperError.protocolMismatch("HTTP 回执超过容量") }
            data.append(byte)
        }
        guard (200..<300).contains(response.statusCode) else {
            let fields = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            let rawMessage = fields?["error"] as? String ?? fields?["message"] as? String ?? "服务暂不可用，队列已保留"
            throw HelperHTTPError(status: response.statusCode, code: fields?["code"] as? String ?? "", message: String(rawMessage.prefix(300)), retryAfter: response.value(forHTTPHeaderField: "Retry-After").flatMap(TimeInterval.init))
        }
        do { return try helperDecoder().decode(R.self, from: data) }
        catch { throw ClipboardHelperError.protocolMismatch("无法解析服务端返回的数据") }
    }
}