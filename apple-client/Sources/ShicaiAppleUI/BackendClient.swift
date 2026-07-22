import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

public struct BackendEndpoint: Equatable, Sendable {
    public let baseURL: URL
    public let accessToken: String?

    public init(baseURL: URL, accessToken: String? = nil) {
        self.baseURL = baseURL
        self.accessToken = accessToken
    }
}

public enum BackendClientError: LocalizedError {
    case unconfigured
    case invalidResponse
    case rejected(status: Int, message: String, requestID: String)

    public var errorDescription: String? {
        switch self {
        case .unconfigured: return "尚未配置数据服务"
        case .invalidResponse: return "数据服务返回了无法识别的响应"
        case .rejected(_, let message, let requestID):
            return requestID.isEmpty ? message : "\(message)（请求 ID：\(requestID)）"
        }
    }
}

public actor BackendClient {
    private var endpoint: BackendEndpoint?
    private let session: URLSession
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    public init(endpoint: BackendEndpoint? = nil, session: URLSession = .shared) {
        self.endpoint = endpoint
        self.session = session
    }

    public func configure(_ endpoint: BackendEndpoint) {
        self.endpoint = endpoint
    }

    public func configuredBaseURL() -> URL? {
        endpoint?.baseURL
    }

    public func authenticate(password: String) async throws {
        guard let endpoint else { throw BackendClientError.unconfigured }
        let value = try await request(.verify_access, payload: .object(["password": .string(password)]), endpoint: endpoint)
        guard let token = value["token"]?.stringValue, !token.isEmpty else {
            throw BackendClientError.invalidResponse
        }
        self.endpoint = BackendEndpoint(baseURL: endpoint.baseURL, accessToken: token)
    }

    public func call(_ command: BackendCommand, payload: JSONValue = .emptyObject) async throws -> JSONValue {
        guard let endpoint else { throw BackendClientError.unconfigured }
        let attempts = command.isRetryable ? 3 : 1
        var latestError: Error?
        for attempt in 1...attempts {
            do {
                return try await request(command, payload: payload, endpoint: endpoint)
            } catch {
                latestError = error
                if attempt < attempts {
                    try await Task.sleep(nanoseconds: UInt64(attempt) * 350_000_000)
                }
            }
        }
        throw latestError ?? BackendClientError.invalidResponse
    }

    public func health() async throws {
        guard let endpoint else { throw BackendClientError.unconfigured }
        var request = URLRequest(url: endpoint.baseURL.appendingPathComponent("api/health"))
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 3
        let (_, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
            throw BackendClientError.invalidResponse
        }
    }

    public func resourceData(path: String) async throws -> Data {
        guard let endpoint else { throw BackendClientError.unconfigured }
        let url: URL
        if let absolute = URL(string: path), absolute.scheme != nil {
            url = absolute
        } else {
            url = endpoint.baseURL.appendingPathComponent(path.trimmingCharacters(in: CharacterSet(charactersIn: "/")))
        }
        var request = URLRequest(url: url)
        request.timeoutInterval = 30
        if let token = endpoint.accessToken, !token.isEmpty {
            request.setValue(token, forHTTPHeaderField: "x-access-token")
        }
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw BackendClientError.invalidResponse
        }
        return data
    }

    public func restoreBackupArchive(_ data: Data) async throws -> JSONValue {
        guard let endpoint else { throw BackendClientError.unconfigured }
        let requestID = UUID().uuidString.lowercased()
        var request = URLRequest(url: endpoint.baseURL.appendingPathComponent("api/restore_backup_zip"))
        request.httpMethod = "POST"
        request.timeoutInterval = 180
        request.setValue("application/zip", forHTTPHeaderField: "content-type")
        request.setValue(requestID, forHTTPHeaderField: "x-request-id")
        if let token = endpoint.accessToken, !token.isEmpty {
            request.setValue(token, forHTTPHeaderField: "x-access-token")
        }
        let (responseData, response) = try await session.upload(for: request, from: data)
        guard let http = response as? HTTPURLResponse else { throw BackendClientError.invalidResponse }
        let decoded = try? decoder.decode(JSONValue.self, from: responseData)
        guard (200..<300).contains(http.statusCode) else {
            let message = decoded?["error"]?.stringValue ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            let responseID = http.value(forHTTPHeaderField: "x-request-id") ?? decoded?["requestId"]?.stringValue ?? requestID
            throw BackendClientError.rejected(status: http.statusCode, message: message, requestID: responseID)
        }
        return decoded ?? .null
    }

    private func request(_ command: BackendCommand, payload: JSONValue, endpoint: BackendEndpoint) async throws -> JSONValue {
        let requestID = UUID().uuidString.lowercased()
        var request = URLRequest(url: endpoint.baseURL.appendingPathComponent("api/\(command.rawValue)"))
        request.httpMethod = "POST"
        request.timeoutInterval = 45
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.setValue(requestID, forHTTPHeaderField: "x-request-id")
        if let token = endpoint.accessToken, !token.isEmpty {
            request.setValue(token, forHTTPHeaderField: "x-access-token")
        }
        request.httpBody = try encoder.encode(payload)
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw BackendClientError.invalidResponse }
        let decoded = try? decoder.decode(JSONValue.self, from: data)
        guard (200..<300).contains(http.statusCode) else {
            let message = decoded?["error"]?.stringValue ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            let responseID = http.value(forHTTPHeaderField: "x-request-id") ?? decoded?["requestId"]?.stringValue ?? requestID
            throw BackendClientError.rejected(status: http.statusCode, message: message, requestID: responseID)
        }
        return decoded ?? .null
    }
}
