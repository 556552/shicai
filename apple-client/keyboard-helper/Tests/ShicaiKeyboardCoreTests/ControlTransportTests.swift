import XCTest
@testable import ShicaiKeyboardCore

private final class MockURLProtocol: URLProtocol {
    static var respond: ((URLRequest) throws -> (Int, [String: Any]))?
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        do {
            let (code, object) = try Self.respond!(request)
            let data = try JSONSerialization.data(withJSONObject: object)
            client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: code, httpVersion: "HTTP/1.1",
                                                                headerFields: ["Content-Type": "application/json"])!, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch { client?.urlProtocol(self, didFailWithError: error) }
    }
    override func stopLoading() {}
}

final class ControlTransportTests: XCTestCase {
    private var transport: ControlTransport!
    private let future = Date().addingTimeInterval(3_600).timeIntervalSince1970 * 1_000

    override func setUp() {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [MockURLProtocol.self]
        transport = ControlTransport(configuration: config)
    }

    override func tearDown() { MockURLProtocol.respond = nil; transport = nil }

    private func body(_ request: URLRequest) throws -> [String: Any] {
        var data = request.httpBody ?? Data()
        if data.isEmpty, let stream = request.httpBodyStream {
            stream.open()
            defer { stream.close() }
            var bytes = [UInt8](repeating: 0, count: 1024)
            while stream.hasBytesAvailable {
                let length = stream.read(&bytes, maxLength: bytes.count)
                if length <= 0 { break }
                data.append(contentsOf: bytes.prefix(length))
            }
        }
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    func testPairUsesJSONAndKeepsDeviceTokenOutOfURL() async throws {
        MockURLProtocol.respond = { request in
            XCTAssertEqual(request.url?.absoluteString, "https://example.com/studio/api/preview-control/pair")
            XCTAssertEqual(request.httpMethod, "POST")
            let payload = try self.body(request)
            XCTAssertEqual(payload["sessionId"] as? String, "session")
            XCTAssertEqual(payload["pairingCode"] as? String, "one-use")
            return (200, ["protocolVersion": 1, "sessionId": "session", "deviceToken": "secret", "expiresAt": self.future])
        }
        let result = try await transport.pair(serverURL: ServiceAddress.parse("https://example.com/studio"), sessionId: "session", pairingCode: "one-use")
        XCTAssertEqual(result.deviceToken, "secret")
    }

    func testCommandWaitsForAcknowledgementAndUsesStableID() async throws {
        let commandId = UUID()
        MockURLProtocol.respond = { request in
            let payload = try self.body(request)
            XCTAssertEqual(payload["commandId"] as? String, commandId.uuidString)
            XCTAssertEqual(payload["action"] as? String, "next")
            XCTAssertEqual(payload["deviceToken"] as? String, "secret")
            XCTAssertNil(request.url?.query)
            return (200, ["ok": true, "status": ["paused": false, "markedCount": 1, "totalCount": 100]])
        }
        let result = try await transport.command(.next, connection: connection(), commandId: commandId)
        XCTAssertTrue(result.ok)
        XCTAssertEqual(result.status?.markedCount, 1)
    }

    func testSemanticRefusalKeepsServerStatus() async throws {
        MockURLProtocol.respond = { _ in (409, ["ok": false, "code": "CONTROL_PAUSED", "error": "paused",
                                              "status": ["paused": true, "markedCount": 1, "totalCount": 100]]) }
        let result = try await transport.command(.next, connection: connection())
        XCTAssertFalse(result.ok)
        XCTAssertEqual(result.code, "CONTROL_PAUSED")
        XCTAssertEqual(result.status?.paused, true)
    }

    func testTimeoutIsNotRetried() async throws {
        var calls = 0
        MockURLProtocol.respond = { _ in calls += 1; throw URLError(.timedOut) }
        do { _ = try await transport.command(.next, connection: connection()); XCTFail("Expected timeout") }
        catch { XCTAssertEqual(calls, 1) }
    }

    func testStatusRejectsInvalidCounts() async throws {
        MockURLProtocol.respond = { _ in (200, ["connected": true, "paused": false, "markedCount": 101,
                                              "totalCount": 100, "expiresAt": self.future]) }
        do { _ = try await transport.status(connection()); XCTFail("Expected invalid response") }
        catch { XCTAssertTrue(error is HelperError) }
    }

    private func connection() throws -> DeviceConnection {
        DeviceConnection(serverURL: try ServiceAddress.parse("https://example.com/studio"), sessionId: "session",
                         deviceToken: "secret", expiresAt: Date().addingTimeInterval(3_600))
    }
}