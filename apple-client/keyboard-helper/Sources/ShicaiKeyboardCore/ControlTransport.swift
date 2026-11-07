import Foundation

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    // Never forward a pairing code/device token through a redirect, even to another path.
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

public final class ControlTransport {
    private struct Failure: Decodable { let error: String? }
    private let session: URLSession

    public init(configuration: URLSessionConfiguration = .ephemeral) {
        configuration.timeoutIntervalForRequest = 5
        configuration.timeoutIntervalForResource = 6
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        session = URLSession(configuration: configuration, delegate: NoRedirect(), delegateQueue: nil)
    }

    deinit { session.invalidateAndCancel() }

    public func pair(serverURL: URL, sessionId: String, pairingCode: String) async throws -> DeviceConnection {
        struct Request: Encodable { let sessionId: String; let pairingCode: String }
        struct Reply: Decodable {
            let protocolVersion: Int
            let sessionId: String
            let deviceToken: String
            let expiresAt: TimeInterval
        }
        let reply: Reply = try await post(serverURL, "pair", Request(sessionId: sessionId, pairingCode: pairingCode))
        guard reply.protocolVersion == 1, reply.sessionId == sessionId, !reply.deviceToken.isEmpty,
              let expiry = parseExpiry(reply.expiresAt), expiry > Date() else { throw HelperError.invalidResponse }
        return DeviceConnection(serverURL: serverURL, sessionId: reply.sessionId, deviceToken: reply.deviceToken, expiresAt: expiry)
    }

    public func status(_ connection: DeviceConnection) async throws -> StatusReply {
        struct Request: Encodable { let sessionId: String; let deviceToken: String }
        let reply: StatusReply = try await post(connection.serverURL, "status", Request(sessionId: connection.sessionId, deviceToken: connection.deviceToken))
        guard reply.status.isValid, let expiry = parseExpiry(reply.expiresAt), expiry > Date() else { throw HelperError.invalidResponse }
        return reply
    }

    public func command(_ action: ControlAction, connection: DeviceConnection, commandId: UUID = UUID()) async throws -> CommandReply {
        struct Request: Encodable { let sessionId: String; let deviceToken: String; let commandId: String; let action: ControlAction }
        let body = Request(sessionId: connection.sessionId, deviceToken: connection.deviceToken, commandId: commandId.uuidString, action: action)
        let reply: CommandReply = try await post(connection.serverURL, "command", body, includeServiceFailure: true)
        guard reply.status?.isValid != false, !reply.ok || reply.status != nil else { throw HelperError.invalidResponse }
        return reply
    }

    private func post<Body: Encodable, Reply: Decodable>(_ base: URL, _ endpoint: String, _ body: Body, includeServiceFailure: Bool = false) async throws -> Reply {
        var request = URLRequest(url: ServiceAddress.endpoint(base, endpoint))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try JSONEncoder().encode(body)
        let (data, response) = try await session.data(for: request)
        guard data.count <= 65_536, let response = response as? HTTPURLResponse else { throw HelperError.invalidResponse }
        guard (200...299).contains(response.statusCode) || includeServiceFailure else {
            let reason = (try? JSONDecoder().decode(Failure.self, from: data))?.error
            throw HelperError.service(reason ?? "服务暂不可用（HTTP \(response.statusCode)），已暂停。")
        }
        do { return try JSONDecoder().decode(Reply.self, from: data) }
        catch { throw HelperError.invalidResponse }
    }
}