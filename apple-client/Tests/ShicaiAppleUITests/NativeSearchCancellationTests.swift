import Foundation
import XCTest
@testable import ShicaiAppleUI

final class NativeSearchCancellationTests: XCTestCase {
    override func tearDown() {
        NativeSearchProtocol.started = nil
        NativeSearchProtocol.stopped = nil
        super.tearDown()
    }

    @MainActor
    func testClearingAndReplacingGlobalSearchCancelURLSessionRequests() async {
        for replacement in ["", "new"] {
            let started = expectation(description: "old request started")
            let stopped = expectation(description: "old request cancelled")
            NativeSearchProtocol.started = { started.fulfill() }
            NativeSearchProtocol.stopped = { stopped.fulfill() }
            let store = makeStore()
            let old = Task { await store.globalSearch("old") }
            await fulfillment(of: [started], timeout: 2)
            await store.globalSearch(replacement)
            await fulfillment(of: [stopped], timeout: 2)
            old.cancel() // 旧版本回归失败时也释放悬挂的测试请求。
            await old.value
            XCTAssertFalse(store.isBusy)
            XCTAssertTrue(store.errorMessage.isEmpty)
            XCTAssertEqual(store.globalSearchGroups.flatMap(\.items).map(\.title), replacement.isEmpty ? [] : ["new"])
        }
    }

    @MainActor
    func testLeavingMaterialSearchCancelsRequestAndReleasesBusyState() async {
        let started = expectation(description: "material request started")
        let stopped = expectation(description: "material request cancelled")
        NativeSearchProtocol.started = { started.fulfill() }
        NativeSearchProtocol.stopped = { stopped.fulfill() }
        let store = makeStore()
        store.materialSearch = "old"
        let old = Task { await store.reloadMaterialsForCurrentSearch() }
        await fulfillment(of: [started], timeout: 2)
        store.cancelMaterialSearch()
        await fulfillment(of: [stopped], timeout: 2)
        old.cancel()
        await old.value
        XCTAssertFalse(store.isBusy)
        XCTAssertTrue(store.errorMessage.isEmpty)
    }

    @MainActor
    private func makeStore() -> WorkspaceStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [NativeSearchProtocol.self]
        let client = BackendClient(endpoint: BackendEndpoint(baseURL: URL(string: "https://native.invalid")!), session: URLSession(configuration: configuration))
        return WorkspaceStore(client: client, notifications: .disabled)
    }
}

private final class NativeSearchProtocol: URLProtocol {
    static var started: (() -> Void)?
    static var stopped: (() -> Void)?
    private var isOld = false
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        let payload = (try? JSONDecoder().decode(JSONValue.self, from: requestBodyData(request))) ?? .emptyObject
        isOld = payload["query"]?.stringValue == "old" || payload["searchTerm"]?.stringValue == "old"
        if isOld { Self.started?(); return }
        let data = Data(#"{"groups":[{"kind":"material","label":"素材","items":[{"id":"new","kind":"material","title":"new"}]}]}"#.utf8)
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["content-type": "application/json"])!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: data)
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() { if isOld { Self.stopped?() } }
}