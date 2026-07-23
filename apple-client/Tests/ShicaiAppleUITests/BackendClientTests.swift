import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ShicaiAppleUI

final class BackendClientTests: XCTestCase {
    override func tearDown() {
        BackendURLProtocol.handler = nil
        super.tearDown()
    }

    func testExpiredSessionReauthenticatesOnceBeforeReplayingCommand() async throws {
        let lock = NSLock()
        var verificationCount = 0
        var commandTokens: [String] = []
        BackendURLProtocol.handler = { request in
            lock.lock()
            defer { lock.unlock() }
            if request.url?.path == "/api/verify_access" {
                verificationCount += 1
                return .json(200, ["token": "token-\(verificationCount)"])
            }
            if request.url?.path == "/api/load_app_data" {
                let token = request.value(forHTTPHeaderField: "x-access-token") ?? ""
                commandTokens.append(token)
                return token == "token-1"
                    ? .json(401, ["error": "访问会话已过期"])
                    : .json(200, ["status": ["message": "已恢复"]])
            }
            return .json(404, ["error": "unknown"])
        }

        let client = makeClient()
        try await client.authenticate(password: "secret")
        let result = try await client.call(.load_app_data)

        XCTAssertEqual(result["status"]?["message"]?.stringValue, "已恢复")
        XCTAssertEqual(verificationCount, 2)
        XCTAssertEqual(commandTokens, ["token-1", "token-2"])
    }

    func testExpiredSessionRefreshAlsoCoversAuthenticatedResources() async throws {
        let lock = NSLock()
        var verificationCount = 0
        var resourceTokens: [String] = []
        BackendURLProtocol.handler = { request in
            lock.lock()
            defer { lock.unlock() }
            if request.url?.path == "/api/verify_access" {
                verificationCount += 1
                return .json(200, ["token": "token-\(verificationCount)"])
            }
            if request.url?.path == "/media/example.png" {
                let token = request.value(forHTTPHeaderField: "x-access-token") ?? ""
                resourceTokens.append(token)
                return token == "token-1"
                    ? .json(401, ["error": "访问会话已过期"])
                    : BackendStubResponse(status: 200, headers: ["content-type": "image/png"], data: Data([1, 2, 3]))
            }
            return .json(404, ["error": "unknown"])
        }

        let client = makeClient()
        try await client.authenticate(password: "secret")
        let data = try await client.resourceData(path: "/media/example.png")

        XCTAssertEqual(data, Data([1, 2, 3]))
        XCTAssertEqual(verificationCount, 2)
        XCTAssertEqual(resourceTokens, ["token-1", "token-2"])
    }

    func testConcurrentExpiredRequestsReuseOneRefreshedSession() async throws {
        let lock = NSLock()
        var verificationCount = 0
        var refreshedRequestCount = 0
        BackendURLProtocol.handler = { request in
            lock.lock()
            defer { lock.unlock() }
            if request.url?.path == "/api/verify_access" {
                verificationCount += 1
                return .json(200, ["token": "token-\(verificationCount)"])
            }
            if request.url?.path == "/api/load_app_data" {
                let token = request.value(forHTTPHeaderField: "x-access-token") ?? ""
                if token == "token-1" { return .json(401, ["error": "访问会话已过期"]) }
                refreshedRequestCount += 1
                return .json(200, ["status": ["message": "已恢复"]])
            }
            return .json(404, ["error": "unknown"])
        }

        let client = makeClient()
        try await client.authenticate(password: "secret")
        async let first = client.call(.load_app_data)
        async let second = client.call(.load_app_data)
        let results = try await [first, second]

        XCTAssertEqual(results.compactMap { $0["status"]?["message"]?.stringValue }, ["已恢复", "已恢复"])
        XCTAssertEqual(verificationCount, 2)
        XCTAssertEqual(refreshedRequestCount, 2)
    }

    func testAuthenticatedResourceRejectsCrossOriginURLBeforeSendingToken() async throws {
        let lock = NSLock()
        var resourceRequestCount = 0
        BackendURLProtocol.handler = { request in
            lock.lock()
            defer { lock.unlock() }
            resourceRequestCount += 1
            return .json(200, [:])
        }

        let client = makeClient()
        do {
            _ = try await client.resourceData(path: "https://untrusted.example/resource.png")
            XCTFail("跨来源资源地址不应发起请求")
        } catch BackendClientError.untrustedResourceURL {
            // Expected: access token must never be sent to an unrelated origin.
        }

        XCTAssertEqual(resourceRequestCount, 0)
    }

    private func makeClient() -> BackendClient {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [BackendURLProtocol.self]
        return BackendClient(
            endpoint: BackendEndpoint(baseURL: URL(string: "https://native.example.com")!),
            session: URLSession(configuration: configuration)
        )
    }
}

private struct BackendStubResponse {
    let status: Int
    let headers: [String: String]
    let data: Data

    static func json(_ status: Int, _ value: [String: Any]) -> BackendStubResponse {
        BackendStubResponse(
            status: status,
            headers: ["content-type": "application/json"],
            data: try! JSONSerialization.data(withJSONObject: value)
        )
    }
}

private final class BackendURLProtocol: URLProtocol {
    static var handler: ((URLRequest) -> BackendStubResponse)?

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        guard let handler = Self.handler,
              let url = request.url else {
            client?.urlProtocol(self, didFailWithError: BackendClientError.invalidResponse)
            return
        }
        let result = handler(request)
        let response = HTTPURLResponse(
            url: url,
            statusCode: result.status,
            httpVersion: "HTTP/1.1",
            headerFields: result.headers
        )!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: result.data)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}
