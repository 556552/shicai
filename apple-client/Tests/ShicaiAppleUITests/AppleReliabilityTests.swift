import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ShicaiAppleUI

final class AppleReliabilityTests: XCTestCase {
    override func tearDown() {
        ReliabilityURLProtocol.handler = nil
        super.tearDown()
    }

    func testDesktopServiceRestartPolicyIsBoundedAndBacksOff() {
        let policy = DesktopServiceRestartPolicy.standard

        XCTAssertNil(policy.delayNanoseconds(forAttempt: 0))
        XCTAssertEqual((1...8).map { policy.delayNanoseconds(forAttempt: $0) }, [
            500_000_000,
            1_000_000_000,
            2_000_000_000,
            4_000_000_000,
            8_000_000_000,
            16_000_000_000,
            30_000_000_000,
            30_000_000_000,
        ])
        XCTAssertNil(policy.delayNanoseconds(forAttempt: 9))
        XCTAssertEqual(policy.stableRunNanoseconds, 60_000_000_000)
    }

    @MainActor
    func testDesktopServiceReconnectsAllLiveClientsAcrossEndpointGenerations() async throws {
        let lock = NSLock()
        var authenticationHosts: [String] = []
        ReliabilityURLProtocol.handler = { request in
            switch request.url?.lastPathComponent {
            case "health":
                return .json(200, ["ok": true])
            case "verify_access":
                lock.lock()
                authenticationHosts.append(request.url?.host ?? "")
                lock.unlock()
                return .json(200, ["token": "desktop-session"])
            default:
                return .json(404, ["error": "unexpected command"])
            }
        }

        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [ReliabilityURLProtocol.self]
        let session = URLSession(configuration: configuration)
        let registry = DesktopServiceClientRegistry()
        var firstClient: BackendClient? = BackendClient(session: session)
        let secondClient = BackendClient(session: session)
        registry.register(try XCTUnwrap(firstClient))
        registry.register(secondClient)
        registry.register(secondClient)
        XCTAssertEqual(registry.activeClientCount, 2)

        let firstEndpoint = BackendEndpoint(baseURL: URL(string: "https://sidecar-a.example")!)
        let secondEndpoint = BackendEndpoint(baseURL: URL(string: "https://sidecar-b.example")!)
        let firstResult = await registry.reconnectAll(endpoint: firstEndpoint, password: "first-password")
        let secondResult = await registry.reconnectAll(endpoint: secondEndpoint, password: "second-password")

        XCTAssertEqual(firstResult.attemptedCount, 2)
        XCTAssertEqual(firstResult.successfulCount, 2)
        XCTAssertEqual(secondResult.attemptedCount, 2)
        XCTAssertEqual(secondResult.successfulCount, 2)
        let firstBaseURL = await firstClient?.configuredBaseURL()
        let secondBaseURL = await secondClient.configuredBaseURL()
        XCTAssertEqual(firstBaseURL, secondEndpoint.baseURL)
        XCTAssertEqual(secondBaseURL, secondEndpoint.baseURL)
        lock.lock()
        let recordedHosts = authenticationHosts
        lock.unlock()
        XCTAssertEqual(recordedHosts.filter { $0 == "sidecar-a.example" }.count, 2)
        XCTAssertEqual(recordedHosts.filter { $0 == "sidecar-b.example" }.count, 2)

        weak var releasedClient = firstClient
        firstClient = nil
        XCTAssertNil(releasedClient)
        XCTAssertEqual(registry.activeClientCount, 1)
    }

    @MainActor
    func testDesktopServiceReconnectFailureDoesNotBlockLaterClient() async {
        let failingConfiguration = URLSessionConfiguration.ephemeral
        failingConfiguration.protocolClasses = [FailingReliabilityURLProtocol.self]
        let healthyConfiguration = URLSessionConfiguration.ephemeral
        healthyConfiguration.protocolClasses = [ReliabilityURLProtocol.self]
        let lock = NSLock()
        var healthyAuthenticationCount = 0
        ReliabilityURLProtocol.handler = { request in
            switch request.url?.lastPathComponent {
            case "health":
                return .json(200, ["ok": true])
            case "verify_access":
                lock.lock()
                healthyAuthenticationCount += 1
                lock.unlock()
                return .json(200, ["token": "desktop-session"])
            default:
                return .json(404, ["error": "unexpected command"])
            }
        }

        let registry = DesktopServiceClientRegistry()
        let failingClient = BackendClient(session: URLSession(configuration: failingConfiguration))
        let healthyClient = BackendClient(session: URLSession(configuration: healthyConfiguration))
        registry.register(failingClient)
        registry.register(healthyClient)

        let endpoint = BackendEndpoint(baseURL: URL(string: "https://sidecar.example")!)
        let result = await registry.reconnectAll(endpoint: endpoint, password: "desktop-password")

        XCTAssertEqual(result.attemptedCount, 2)
        XCTAssertEqual(result.successfulCount, 1)
        XCTAssertFalse(result.reconnected(failingClient))
        XCTAssertEqual((result.failure(for: failingClient) as? URLError)?.code, URLError.Code.cannotConnectToHost)
        XCTAssertTrue(result.reconnected(healthyClient))
        XCTAssertNil(result.failure(for: healthyClient))
        lock.lock()
        let recordedHealthyAuthenticationCount = healthyAuthenticationCount
        lock.unlock()
        let healthyBaseURL = await healthyClient.configuredBaseURL()
        XCTAssertEqual(recordedHealthyAuthenticationCount, 1)
        XCTAssertEqual(healthyBaseURL, endpoint.baseURL)
    }

    @MainActor
    func testRapidGroupSelectionCoalescesPersistenceAndRejectsOldPage() async {
        let firstSaveStarted = expectation(description: "首个默认组写入已开始")
        let oldPageStarted = expectation(description: "旧素材页请求已开始")
        let firstSaveGate = DispatchSemaphore(value: 0)
        let oldPageGate = DispatchSemaphore(value: 0)
        let lock = NSLock()
        var activeSaveCount = 0
        var maximumActiveSaveCount = 0
        var savedGroupIDs: [Int] = []
        var savedSettingCounts: [Int] = []
        var savedPartialFlags: [Bool] = []
        var serverDefaultGroupID: Int?

        ReliabilityURLProtocol.handler = { request in
            let payload = Self.payload(request)
            switch request.url?.lastPathComponent {
            case "save_app_settings":
                let groupID = payload["settings"]?["defaultGroupId"]?.intValue ?? 0
                lock.lock()
                activeSaveCount += 1
                maximumActiveSaveCount = max(maximumActiveSaveCount, activeSaveCount)
                savedGroupIDs.append(groupID)
                savedSettingCounts.append(payload["settings"]?.objectValue?.count ?? 0)
                savedPartialFlags.append(payload["partial"]?.boolValue ?? false)
                let isFirstSave = savedGroupIDs.count == 1
                lock.unlock()
                if isFirstSave {
                    firstSaveStarted.fulfill()
                    _ = firstSaveGate.wait(timeout: .now() + 2)
                }
                lock.lock()
                serverDefaultGroupID = groupID
                activeSaveCount -= 1
                lock.unlock()
                return .json(200, ["message": "设置已保存"])
            case "load_app_resources":
                let groupID = payload["groupId"]?.intValue ?? 0
                if groupID == 1 {
                    oldPageStarted.fulfill()
                    _ = oldPageGate.wait(timeout: .now() + 2)
                }
                return .json(200, Self.materialResources(groupID: groupID))
            default:
                return .json(404, ["error": "unexpected command"])
            }
        }

        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [ReliabilityURLProtocol.self]
        let client = BackendClient(
            endpoint: BackendEndpoint(baseURL: URL(string: "https://native.example.com")!),
            session: URLSession(configuration: configuration)
        )
        let store = WorkspaceStore(client: client)
        store.snapshot = WorkspaceSnapshot(Self.snapshot())

        let firstSelection = Task { await store.selectGroup(1) }
        await fulfillment(of: [firstSaveStarted, oldPageStarted], timeout: 1)
        await store.selectGroup(2)
        await store.selectGroup(3)
        oldPageGate.signal()
        firstSaveGate.signal()
        await firstSelection.value
        await store.waitForDefaultGroupPersistence()

        lock.lock()
        let recordedGroupIDs = savedGroupIDs
        let recordedSettingCounts = savedSettingCounts
        let recordedPartialFlags = savedPartialFlags
        let recordedMaximumActive = maximumActiveSaveCount
        let recordedServerDefault = serverDefaultGroupID
        lock.unlock()
        XCTAssertEqual(recordedGroupIDs, [1, 3])
        XCTAssertEqual(recordedSettingCounts, [1, 1])
        XCTAssertEqual(recordedPartialFlags, [true, true])
        XCTAssertEqual(recordedMaximumActive, 1)
        XCTAssertEqual(recordedServerDefault, 3)
        XCTAssertEqual(store.selectedGroupID, 3)
        XCTAssertEqual(store.snapshot.activeGroupID, 3)
        XCTAssertEqual(store.snapshot.materials.map(\.groupID), [3])
        XCTAssertEqual(store.snapshot.settings["defaultGroupId"]?.intValue, 3)
    }

    @MainActor
    func testNewestMaterialSearchPageWinsWhenResponsesFinishOutOfOrder() async {
        let oldRequestStarted = expectation(description: "旧素材搜索请求已开始")
        let oldRequestGate = DispatchSemaphore(value: 0)
        defer { oldRequestGate.signal() }
        ReliabilityURLProtocol.handler = { request in
            let searchTerm = Self.payload(request)["searchTerm"]?.stringValue ?? ""
            if searchTerm == "旧" {
                oldRequestStarted.fulfill()
                _ = oldRequestGate.wait(timeout: .now() + 2)
                return .json(200, Self.materialPage(id: 1, value: "旧素材"))
            }
            return .json(200, Self.materialPage(id: 2, value: "新素材"))
        }
        let store = makeStore()
        store.selectedGroupID = 1
        store.materialSearch = "旧"

        let oldTask = Task { await store.reloadMaterialsForCurrentSearch() }
        await fulfillment(of: [oldRequestStarted], timeout: 1)
        store.materialSearch = "新"
        await store.reloadMaterialsForCurrentSearch()
        oldRequestGate.signal()
        await oldTask.value

        XCTAssertEqual(store.snapshot.materials.map(\.id), [2])
        XCTAssertEqual(store.snapshot.materials.map(\.value), ["新素材"])
    }

    @MainActor
    func testNewestHistoryPageWinsWhenResponsesFinishOutOfOrder() async {
        let oldRequestStarted = expectation(description: "旧历史分页请求已开始")
        let oldRequestGate = DispatchSemaphore(value: 0)
        defer { oldRequestGate.signal() }
        ReliabilityURLProtocol.handler = { request in
            let searchTerm = Self.payload(request)["searchTerm"]?.stringValue ?? ""
            if searchTerm == "旧" {
                oldRequestStarted.fulfill()
                _ = oldRequestGate.wait(timeout: .now() + 2)
                return .json(200, Self.historyPage(id: 1, preview: "旧记录"))
            }
            return .json(200, Self.historyPage(id: 2, preview: "新记录"))
        }
        let store = makeStore()
        store.historySearch = "旧"

        let oldTask = Task { await store.loadHistory() }
        await fulfillment(of: [oldRequestStarted], timeout: 1)
        store.historySearch = "新"
        await store.loadHistory()
        oldRequestGate.signal()
        await oldTask.value

        XCTAssertEqual(store.snapshot.history.map(\.id), [2])
        XCTAssertEqual(store.snapshot.history.map(\.preview), ["新记录"])
    }

    @MainActor
    private func makeStore() -> WorkspaceStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [ReliabilityURLProtocol.self]
        let client = BackendClient(
            endpoint: BackendEndpoint(baseURL: URL(string: "https://native.example.com")!),
            session: URLSession(configuration: configuration)
        )
        let store = WorkspaceStore(client: client)
        store.snapshot = WorkspaceSnapshot(Self.snapshot())
        return store
    }

    private static func payload(_ request: URLRequest) -> JSONValue {
        guard let data = request.httpBody else { return .emptyObject }
        return (try? JSONDecoder().decode(JSONValue.self, from: data)) ?? .emptyObject
    }

    private static func snapshot() -> JSONValue {
        .object([
            "settings": .object(["defaultGroupId": .null]),
            "groups": .array((1...3).map { id in
                .object(["id": .number(Double(id)), "name": .string("素材库 \(id)")])
            }),
            "activeGroupId": .null,
            "items": .array([]),
        ])
    }

    private static func materialResources(groupID: Int) -> [String: Any] {
        ["resources": ["materials": [
            "categories": [],
            "groups": (1...3).map { ["id": $0, "name": "素材库 \($0)"] },
            "activeGroupId": groupID,
            "items": [["id": groupID * 10, "groupId": groupID, "value": "素材 \(groupID)"]],
            "materialPage": ["total": 1, "hasMore": false],
        ]]]
    }

    private static func materialPage(id: Int, value: String) -> [String: Any] {
        [
            "items": [["id": id, "groupId": 1, "value": value]],
            "total": 1,
            "hasMore": false,
        ]
    }

    private static func historyPage(id: Int, preview: String) -> [String: Any] {
        [
            "items": [["id": id, "resultPreview": preview]],
            "total": 1,
            "hasMore": false,
        ]
    }
}

private struct ReliabilityStubResponse {
    let status: Int
    let data: Data

    static func json(_ status: Int, _ value: [String: Any]) -> ReliabilityStubResponse {
        ReliabilityStubResponse(
            status: status,
            data: try! JSONSerialization.data(withJSONObject: value)
        )
    }
}

private final class ReliabilityURLProtocol: URLProtocol {
    static var handler: ((URLRequest) -> ReliabilityStubResponse)?

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        guard let handler = Self.handler, let url = request.url else {
            client?.urlProtocol(self, didFailWithError: BackendClientError.invalidResponse)
            return
        }
        let result = handler(request)
        let response = HTTPURLResponse(
            url: url,
            statusCode: result.status,
            httpVersion: "HTTP/1.1",
            headerFields: ["content-type": "application/json"]
        )!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: result.data)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

private final class FailingReliabilityURLProtocol: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        client?.urlProtocol(self, didFailWithError: URLError(.cannotConnectToHost))
    }

    override func stopLoading() {}
}
