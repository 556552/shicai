import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
#if canImport(Security)
import Security

protocol FeedbackWatchCredentialStoreAdapter {
    func copyMatching(_ query: [String: Any]) -> (status: OSStatus, data: Data?)
    func update(_ query: [String: Any], attributes: [String: Any]) -> OSStatus
    func add(_ attributes: [String: Any]) -> OSStatus
}

private struct SystemFeedbackWatchCredentialStoreAdapter: FeedbackWatchCredentialStoreAdapter {
    func copyMatching(_ query: [String: Any]) -> (status: OSStatus, data: Data?) {
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        return (status, result as? Data)
    }

    func update(_ query: [String: Any], attributes: [String: Any]) -> OSStatus {
        SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
    }

    func add(_ attributes: [String: Any]) -> OSStatus {
        SecItemAdd(attributes as CFDictionary, nil)
    }
}
#endif

public struct FeedbackWatchSyncResult: Sendable {
    public let acknowledgedActionIDs: [String]
    public let projection: FeedbackWatchProjection?
    public let terminalActionIDs: [String]
    public let terminalMessage: String?

    public init(
        acknowledgedActionIDs: [String],
        projection: FeedbackWatchProjection?,
        terminalActionIDs: [String],
        terminalMessage: String?
    ) {
        self.acknowledgedActionIDs = acknowledgedActionIDs
        self.projection = projection
        self.terminalActionIDs = terminalActionIDs
        self.terminalMessage = terminalMessage
    }
}

public enum FeedbackWatchRemoteError: LocalizedError {
    case configurationExpired
    case invalidResponse
    case rejected(status: Int, message: String)

    public var errorDescription: String? {
        switch self {
        case .configurationExpired: return "手表独立连接凭据已过期"
        case .invalidResponse: return "服务器返回了无法识别的手表同步结果"
        case .rejected(_, let message): return message
        }
    }
}

/// Keeps the short-lived, feedback-only token in this Watch app's Keychain instead of shared preferences.
public enum FeedbackWatchRemoteCredentialStore {
    private static let account = "feedback-watch-direct-sync"
    private static let service = "com.lishihe.random-token-studio.feedback-watch"

    public static func load() -> FeedbackWatchRemoteConfiguration? {
        #if canImport(Security)
        return load(adapter: SystemFeedbackWatchCredentialStoreAdapter())
        #else
        return nil
        #endif
    }

    #if canImport(Security)
    static func load(adapter: any FeedbackWatchCredentialStoreAdapter) -> FeedbackWatchRemoteConfiguration? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: account,
            kSecAttrService as String: service,
            kSecMatchLimit as String: kSecMatchLimitOne,
            kSecReturnData as String: true,
        ]
        let result = adapter.copyMatching(query)
        guard result.status == errSecSuccess, let data = result.data else { return nil }
        return try? JSONDecoder().decode(FeedbackWatchRemoteConfiguration.self, from: data)
    }
    #endif

    @discardableResult
    public static func save(_ configuration: FeedbackWatchRemoteConfiguration) -> Bool {
        #if canImport(Security)
        return save(configuration, adapter: SystemFeedbackWatchCredentialStoreAdapter())
        #else
        return false
        #endif
    }

    #if canImport(Security)
    static func save(
        _ configuration: FeedbackWatchRemoteConfiguration,
        adapter: any FeedbackWatchCredentialStoreAdapter
    ) -> Bool {
        guard let data = try? JSONEncoder().encode(configuration) else { return false }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: account,
            kSecAttrService as String: service,
        ]
        let attributes: [String: Any] = [
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            kSecValueData as String: data,
        ]
        let status = adapter.update(query, attributes: attributes)
        if status == errSecSuccess { return true }
        guard status == errSecItemNotFound else { return false }
        let addStatus = adapter.add(query.merging(attributes) { _, new in new })
        if addStatus == errSecDuplicateItem {
            // 中文注释：并发保存可能都先看到 not-found；输掉 add 竞态的一方改为覆盖最新值。
            return adapter.update(query, attributes: attributes) == errSecSuccess
        }
        return addStatus == errSecSuccess
    }
    #endif

    public static func clear() {
        #if canImport(Security)
        SecItemDelete([
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: account,
            kSecAttrService as String: service,
        ] as CFDictionary)
        #endif
    }
}

public actor FeedbackWatchRemoteClient {
    private struct TerminalError: Decodable {
        let id: String
        let message: String
    }

    private struct Response: Decodable {
        let acknowledgedActionIds: [String]
        let projection: FeedbackWatchProjection?
        let terminalActionIds: [String]
        let terminalErrors: [TerminalError]?
    }

    private struct ErrorResponse: Decodable {
        let error: String?
    }

    private let decoder = JSONDecoder()
    private let session: URLSession

    public init(session: URLSession? = nil) {
        if let session {
            self.session = session
        } else {
            let configuration = URLSessionConfiguration.ephemeral
            configuration.timeoutIntervalForRequest = 20
            configuration.waitsForConnectivity = false
            self.session = URLSession(configuration: configuration)
        }
    }

    public func sync(
        _ actions: [FeedbackWatchAction],
        configuration: FeedbackWatchRemoteConfiguration
    ) async throws -> FeedbackWatchSyncResult {
        guard configuration.isUsable,
              let baseURL = URL(string: configuration.baseURL) else {
            throw FeedbackWatchRemoteError.configurationExpired
        }
        let url = baseURL.appendingPathComponent("api/sync_feedback_watch_actions")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 20
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.setValue(configuration.token, forHTTPHeaderField: "x-access-token")
        request.setValue(UUID().uuidString.lowercased(), forHTTPHeaderField: "x-request-id")
        let diagnostics = FeedbackWatchStorage.diagnostics()
        request.httpBody = try JSONSerialization.data(withJSONObject: [
            "actions": actions.map(\.dictionary),
            "diagnostics": [
                "oldestPendingAt": diagnostics.oldestPendingAt.map { $0 as Any } ?? NSNull(),
                "pendingCount": diagnostics.pendingCount,
                "retryCount": diagnostics.retryCount,
                "transport": "direct",
            ],
        ])
        let (data, response) = try await session.data(
            for: request,
            delegate: FeedbackWatchSameOriginRedirectDelegate(origin: baseURL)
        )
        guard let http = response as? HTTPURLResponse else { throw FeedbackWatchRemoteError.invalidResponse }
        guard (200..<300).contains(http.statusCode) else {
            let message = (try? decoder.decode(ErrorResponse.self, from: data).error)
                ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            throw FeedbackWatchRemoteError.rejected(status: http.statusCode, message: message)
        }
        let value = try decoder.decode(Response.self, from: data)
        return FeedbackWatchSyncResult(
            acknowledgedActionIDs: value.acknowledgedActionIds,
            projection: value.projection,
            terminalActionIDs: value.terminalActionIds,
            terminalMessage: value.terminalErrors?.first?.message
        )
    }
}

/// Reused by App Intents and watchOS background refresh so queued work can sync without opening the UI.
public actor FeedbackWatchDirectOutboxSync {
    public static let shared = FeedbackWatchDirectOutboxSync()
    private let client = FeedbackWatchRemoteClient()

    public func synchronize() async -> Set<String> {
        let actions = FeedbackWatchStorage.actionsReadyForTransfer()
        guard !actions.isEmpty,
              let configuration = FeedbackWatchRemoteCredentialStore.load(),
              configuration.isUsable else { return [] }
        FeedbackWatchStorage.markTransferAttempts(actions.map(\.id))
        do {
            let result = try await client.sync(actions, configuration: configuration)
            let completed = Set(result.acknowledgedActionIDs + result.terminalActionIDs)
            FeedbackWatchStorage.remove(completed)
            if let projection = result.projection { FeedbackWatchStorage.saveProjection(projection) }
            if !completed.isEmpty { FeedbackWatchStorage.markSyncCompleted() }
            return completed
        } catch let error as FeedbackWatchRemoteError {
            if case .rejected(let status, _) = error, status == 401 || status == 403 {
                FeedbackWatchRemoteCredentialStore.clear()
            }
            return []
        } catch {
            return []
        }
    }
}

final class FeedbackWatchSameOriginRedirectDelegate: NSObject, URLSessionTaskDelegate {
    private let origin: URL

    init(origin: URL) {
        self.origin = origin
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(request.url.map { Self.sameOrigin($0, origin) } == true ? request : nil)
    }

    static func sameOrigin(_ candidate: URL, _ expected: URL) -> Bool {
        func port(_ url: URL) -> Int? {
            url.port ?? (url.scheme?.lowercased() == "https" ? 443 : nil)
        }
        return candidate.scheme?.lowercased() == expected.scheme?.lowercased()
            && candidate.host?.lowercased() == expected.host?.lowercased()
            && port(candidate) == port(expected)
            && candidate.user == nil
            && candidate.password == nil
    }
}
