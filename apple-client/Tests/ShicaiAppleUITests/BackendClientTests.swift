import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import ShicaiAppleUI

final class BackendClientTests: XCTestCase {
    override func tearDown() {
        BackendURLProtocol.handler = nil
        ConcurrentResourceURLProtocol.reset()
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

    func testSuccessfulJSONResponseRejectsHTMLBody() async throws {
        BackendURLProtocol.handler = { request in
            if request.url?.path == "/api/load_app_data" {
                return BackendStubResponse(
                    status: 200,
                    headers: ["content-type": "text/html"],
                    data: Data("<html>ok</html>".utf8)
                )
            }
            return .json(404, ["error": "unknown"])
        }
        let client = makeClient()
        do {
            _ = try await client.call(.load_app_data)
            XCTFail("2xx HTML 不应被当成成功 JSON")
        } catch BackendClientError.invalidResponse {
            // Expected: 2xx 必须是可解码 JSON。
        }
    }

    func testFourConcurrentExpiredRequestsShareOneAuthenticationRefresh() async throws {
        let lock = NSLock()
        var verificationCount = 0
        let refreshStarted = expectation(description: "刷新认证已开始")
        let refreshGate = DispatchSemaphore(value: 0)
        defer { refreshGate.signal() }
        BackendURLProtocol.handler = { request in
            if request.url?.path == "/api/verify_access" {
                lock.lock()
                verificationCount += 1
                let count = verificationCount
                lock.unlock()
                if count == 2 {
                    refreshStarted.fulfill()
                    _ = refreshGate.wait(timeout: .now() + 2)
                }
                return .json(200, ["token": "token-\(count)"])
            }
            if request.url?.path == "/api/load_app_data" {
                let token = request.value(forHTTPHeaderField: "x-access-token") ?? ""
                return token == "token-1"
                    ? .json(401, ["error": "访问会话已过期"])
                    : .json(200, ["status": ["message": "已恢复"]])
            }
            return .json(404, ["error": "unknown"])
        }

        let client = makeClient()
        try await client.authenticate(password: "secret")
        async let first = client.call(.load_app_data)
        async let second = client.call(.load_app_data)
        async let third = client.call(.load_app_data)
        async let fourth = client.call(.load_app_data)
        await fulfillment(of: [refreshStarted], timeout: 1)
        refreshGate.signal()
        let results = try await [first, second, third, fourth]

        XCTAssertEqual(results.compactMap { $0["status"]?["message"]?.stringValue }, ["已恢复", "已恢复", "已恢复", "已恢复"])
        let recordedVerificationCount = lock.withLock { verificationCount }
        XCTAssertEqual(recordedVerificationCount, 2)
    }

    func testLateAuthenticationCannotRestoreSupersededEndpoint() async throws {
        let oldAuthenticationStarted = expectation(description: "旧端点认证已开始")
        let oldAuthenticationGate = DispatchSemaphore(value: 0)
        defer { oldAuthenticationGate.signal() }
        BackendURLProtocol.handler = { request in
            if request.url?.lastPathComponent == "verify_access" {
                if request.url?.host == "old.example.com" {
                    oldAuthenticationStarted.fulfill()
                    _ = oldAuthenticationGate.wait(timeout: .now() + 2)
                    return .json(200, ["token": "old-token"])
                }
                return .json(200, ["token": "new-token"])
            }
            return .json(200, ["status": ["message": request.value(forHTTPHeaderField: "x-access-token") ?? ""]])
        }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [BackendURLProtocol.self]
        let client = BackendClient(
            endpoint: BackendEndpoint(baseURL: URL(string: "https://old.example.com")!),
            session: URLSession(configuration: configuration)
        )

        let oldAuthentication = Task { try await client.authenticate(password: "old-password") }
        await fulfillment(of: [oldAuthenticationStarted], timeout: 1)
        await client.configure(BackendEndpoint(baseURL: URL(string: "https://new.example.com")!))
        try await client.authenticate(password: "new-password")
        oldAuthenticationGate.signal()

        do {
            try await oldAuthentication.value
            XCTFail("被替换端点的旧认证不应提交")
        } catch is CancellationError {
            // Expected: configure() invalidates an authentication suspended in URLSession.
        }
        let configuredHost = await client.configuredBaseURL()?.host
        XCTAssertEqual(configuredHost, "new.example.com")
        let result = try await client.call(.load_app_data)
        XCTAssertEqual(result["status"]?["message"]?.stringValue, "new-token")
    }

    func testLateUnauthorizedMutationCannotReplayOnNewEndpoint() async throws {
        let mutationStarted = expectation(description: "旧端点修改已发出")
        let mutationGate = DispatchSemaphore(value: 0)
        defer { mutationGate.signal() }
        let lock = NSLock()
        var mutationHosts: [String] = []
        BackendURLProtocol.handler = { request in
            if request.url?.lastPathComponent == "verify_access" {
                return .json(200, ["token": "token-\(request.url?.host ?? "")"])
            }
            lock.lock()
            mutationHosts.append(request.url?.host ?? "")
            lock.unlock()
            if request.url?.host == "native.example.com" {
                mutationStarted.fulfill()
                _ = mutationGate.wait(timeout: .now() + 2)
                return .json(401, ["error": "旧会话已过期"])
            }
            return .json(200, [:])
        }
        let client = makeClient()
        try await client.authenticate(password: "old-password")
        let mutation = Task { try await client.call(.update_item, payload: .object(["id": .number(1)])) }
        await fulfillment(of: [mutationStarted], timeout: 1)
        await client.configure(BackendEndpoint(baseURL: URL(string: "https://new.example.com")!))
        try await client.authenticate(password: "new-password")
        mutationGate.signal()
        do {
            _ = try await mutation.value
            XCTFail("旧请求不能在切换端点后重放")
        } catch is CancellationError {
            // Expected: the request remains bound to its original configuration.
        }
        XCTAssertEqual(mutationHosts, ["native.example.com"])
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

    func testAuthenticatedResourcesHonorConfiguredConcurrencyLimit() async throws {
        ConcurrentResourceURLProtocol.reset()
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [ConcurrentResourceURLProtocol.self]
        configuration.httpMaximumConnectionsPerHost = 20
        let client = BackendClient(
            endpoint: BackendEndpoint(baseURL: URL(string: "https://native.example.com")!),
            session: URLSession(configuration: configuration),
            maximumConcurrentResourceRequests: 3
        )

        let values = try await withThrowingTaskGroup(of: Data.self, returning: [Data].self) { group in
            for index in 0..<12 {
                group.addTask { try await client.resourceData(path: "/media/\(index).png") }
            }
            var result: [Data] = []
            for try await value in group { result.append(value) }
            return result
        }

        let metrics = ConcurrentResourceURLProtocol.metrics
        XCTAssertEqual(values.count, 12)
        XCTAssertEqual(metrics.requestCount, 12)
        XCTAssertLessThanOrEqual(metrics.maximumActiveCount, 3)
        XCTAssertEqual(metrics.activeCount, 0)
    }

    func testResourceDownloadBudgetRejectsDeclaredAndActualOversizeAndReleasesGate() async throws {
        BackendURLProtocol.handler = { request in
            switch request.url?.lastPathComponent {
            case "declared":
                return BackendStubResponse(status: 200, headers: ["Content-Length": "100"], data: Data([1]))
            case "actual":
                return BackendStubResponse(status: 200, headers: [:], data: Data([1, 2, 3, 4, 5]))
            default:
                return BackendStubResponse(status: 200, headers: [:], data: Data([1, 2, 3, 4]))
            }
        }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [BackendURLProtocol.self]
        let client = BackendClient(
            endpoint: BackendEndpoint(baseURL: URL(string: "https://native.example.com")!),
            session: URLSession(configuration: configuration),
            maximumConcurrentResourceRequests: 1,
            maximumResourceBytes: 4
        )
        for path in ["/media/declared", "/media/actual"] {
            do {
                _ = try await client.resourceData(path: path)
                XCTFail("声明大小和实际数据都必须遵守下载预算")
            } catch BackendClientError.resourceTooLarge(let maximumBytes) {
                XCTAssertEqual(maximumBytes, 4)
            }
        }
        let data = try await client.resourceData(path: "/media/within-budget")
        XCTAssertEqual(data, Data([1, 2, 3, 4]), "超限取消必须释放并发名额；等于预算的资源仍可读取")
    }

    func testBackupBudgetIsIndependentFromMediaAndRemainsConfigurable() async throws {
        BackendURLProtocol.handler = { _ in
            BackendStubResponse(status: 200, headers: ["Content-Length": "8"], data: Data(repeating: 1, count: 8))
        }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [BackendURLProtocol.self]
        let session = URLSession(configuration: configuration)
        let client = BackendClient(
            endpoint: BackendEndpoint(baseURL: URL(string: "https://native.example.com")!), session: session,
            maximumConcurrentResourceRequests: 1, maximumResourceBytes: 4, maximumBackupArchiveBytes: 8
        )
        let backup = try await client.backupArchiveData()
        XCTAssertEqual(backup.count, 8)
        do {
            _ = try await client.resourceData(path: "/media/image.png")
            XCTFail("备份预算不能放宽图片预算")
        } catch BackendClientError.resourceTooLarge(let maximumBytes) { XCTAssertEqual(maximumBytes, 4) }
        BackendURLProtocol.handler = { _ in
            BackendStubResponse(status: 200, headers: [:], data: Data(repeating: 1, count: 9))
        }
        do {
            _ = try await client.backupArchiveData()
            XCTFail("无 Content-Length 的 ZIP 也必须受独立预算保护")
        } catch BackendClientError.resourceTooLarge(let maximumBytes) { XCTAssertEqual(maximumBytes, 8) }
        BackendURLProtocol.handler = { _ in BackendStubResponse(status: 200, headers: [:], data: Data([1])) }
        let recovered = try await client.backupArchiveData()
        XCTAssertEqual(recovered, Data([1]), "备份超限也必须释放下载名额")
    }

    func testDefaultBackupBudgetAcceptsArchiveAboveImageBudget() async throws {
        // 只模拟声明长度，不分配大文件；此例验证错误发生在预算选择，而非 ZIP 解析。
        BackendURLProtocol.handler = { _ in
            BackendStubResponse(status: 200, headers: ["Content-Length": String(32 * 1_024 * 1_024 + 1)], data: Data([80, 75]))
        }
        let backup = try await makeClient().backupArchiveData()
        XCTAssertEqual(backup, Data([80, 75]))
    }

    func testPermanentReadFailuresAreNotRetried() async throws {
        for status in [400, 403, 404, 409, 422] {
            let lock = NSLock()
            var requestCount = 0
            BackendURLProtocol.handler = { _ in
                lock.lock()
                requestCount += 1
                lock.unlock()
                return .json(status, ["error": "permanent failure"])
            }
            do {
                _ = try await makeClient().call(.load_app_data)
                XCTFail("Permanent failures must remain failures")
            } catch BackendClientError.rejected(let receivedStatus, _, _) {
                XCTAssertEqual(receivedStatus, status)
            }
            XCTAssertEqual(requestCount, 1, "HTTP \(status) cannot recover by replaying the same request")
        }
    }

    func testTransientReadFailureStillRetries() async throws {
        let lock = NSLock()
        var requestCount = 0
        BackendURLProtocol.handler = { _ in
            lock.lock()
            defer { lock.unlock() }
            requestCount += 1
            return requestCount == 1 ? .json(503, ["error": "temporarily unavailable"]) : .json(200, ["ok": true])
        }
        let value = try await makeClient().call(.load_app_data)
        XCTAssertEqual(value["ok"]?.boolValue, true)
        XCTAssertEqual(requestCount, 2)
    }

    func testCancelledQueuedResourceFinishesBeforeAnActiveDownload() async throws {
        let activeStarted = expectation(description: "active download started")
        let cancelledFinished = expectation(description: "queued download cancelled")
        let activeGate = DispatchSemaphore(value: 0)
        defer { activeGate.signal() }
        BackendURLProtocol.handler = { _ in
            activeStarted.fulfill()
            _ = activeGate.wait(timeout: .now() + 3)
            return .json(200, [:])
        }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [BackendURLProtocol.self]
        let client = BackendClient(
            endpoint: BackendEndpoint(baseURL: URL(string: "https://native.example.com")!),
            session: URLSession(configuration: configuration),
            maximumConcurrentResourceRequests: 1
        )
        let active = Task { try await client.resourceData(path: "/media/active") }
        await fulfillment(of: [activeStarted], timeout: 1)
        let queued = Task {
            do {
                _ = try await client.resourceData(path: "/media/cancelled")
                XCTFail("Cancelled resource must not start a request")
            } catch is CancellationError {
                cancelledFinished.fulfill()
            } catch {
                XCTFail("Unexpected cancellation error: \(error)")
            }
        }
        // Allow the request to enter the occupied gate before cancellation.
        try await Task.sleep(nanoseconds: 30_000_000)
        queued.cancel()
        await fulfillment(of: [cancelledFinished], timeout: 0.3)
        activeGate.signal()
        _ = try await active.value
        await queued.value
    }

    func testQueuedResourceCannotMoveToAReconfiguredEndpoint() async throws {
        let activeStarted = expectation(description: "original resource started")
        let activeGate = DispatchSemaphore(value: 0)
        defer { activeGate.signal() }
        let lock = NSLock()
        var requestedHosts: [String] = []
        BackendURLProtocol.handler = { request in
            lock.lock()
            requestedHosts.append(request.url?.host ?? "")
            lock.unlock()
            if request.url?.path == "/media/active" {
                activeStarted.fulfill()
                _ = activeGate.wait(timeout: .now() + 3)
            }
            return .json(200, [:])
        }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [BackendURLProtocol.self]
        let client = BackendClient(
            endpoint: BackendEndpoint(baseURL: URL(string: "https://old.example.com")!),
            session: URLSession(configuration: configuration),
            maximumConcurrentResourceRequests: 1
        )
        let active = Task { try await client.resourceData(path: "/media/active") }
        await fulfillment(of: [activeStarted], timeout: 1)
        let queued = Task { try await client.resourceData(path: "/media/queued") }
        try await Task.sleep(nanoseconds: 30_000_000)
        await client.configure(BackendEndpoint(baseURL: URL(string: "https://new.example.com")!))
        activeGate.signal()
        _ = try? await active.value
        do {
            _ = try await queued.value
            XCTFail("Queued resources belong to the original configuration")
        } catch is CancellationError {
            // No request using the old resource path should reach the new endpoint.
        }
        XCTAssertEqual(requestedHosts, ["old.example.com"])
    }

    func testQueuedLibraryTicketCannotMoveToAReconfiguredEndpoint() async throws {
        let activeStarted = expectation(description: "original resource started")
        let activeGate = DispatchSemaphore(value: 0)
        defer { activeGate.signal() }
        let lock = NSLock()
        var requestedHosts: [String] = []
        BackendURLProtocol.handler = { request in
            lock.lock()
            requestedHosts.append(request.url?.host ?? "")
            lock.unlock()
            if request.url?.path == "/media/active" {
                activeStarted.fulfill()
                _ = activeGate.wait(timeout: .now() + 3)
            }
            return .json(200, [:])
        }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [BackendURLProtocol.self]
        let client = BackendClient(
            endpoint: BackendEndpoint(baseURL: URL(string: "https://old.example.com")!),
            session: URLSession(configuration: configuration),
            maximumConcurrentResourceRequests: 1
        )
        let active = Task { try await client.resourceData(path: "/media/active") }
        await fulfillment(of: [activeStarted], timeout: 1)
        let queued = Task { try await client.downloadLibraryFile(
            path: "/api/library-files/7/original?ticket=old-service-ticket",
            fileName: "original.bin", maximumBytes: 1_024
        ) }
        try await Task.sleep(nanoseconds: 30_000_000)
        await client.configure(BackendEndpoint(baseURL: URL(string: "https://new.example.com")!))
        activeGate.signal()
        _ = try? await active.value
        do {
            _ = try await queued.value
            XCTFail("Queued resources belong to the original configuration")
        } catch is CancellationError {
            // No request using the old resource path should reach the new endpoint.
        }
        XCTAssertEqual(requestedHosts, ["old.example.com"])
    }

    func testDelayedAuthenticationCannotSendPasswordToAReconfiguredEndpoint() async throws {
        let lock = NSLock()
        var requestedHosts: [String] = []
        BackendURLProtocol.handler = { request in
            lock.lock()
            requestedHosts.append(request.url?.host ?? "")
            lock.unlock()
            return .json(200, ["token": "unexpected-token"])
        }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [BackendURLProtocol.self]
        let oldURL = URL(string: "https://old.example.com")!
        let client = BackendClient(endpoint: BackendEndpoint(baseURL: oldURL), session: URLSession(configuration: configuration))
        let resume = AsyncStream<Void>.makeStream()
        let delayedLogin = Task {
            for await _ in resume.stream { break }
            try await client.authenticate(password: "old-service-password", expectedBaseURL: oldURL)
        }
        await client.configure(BackendEndpoint(baseURL: URL(string: "https://new.example.com")!))
        resume.continuation.yield(())
        resume.continuation.finish()
        do {
            try await delayedLogin.value
            XCTFail("An old login must be rejected before transmitting its password")
        } catch is CancellationError {}
        XCTAssertEqual(requestedHosts, [])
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

final class WorkspaceStoreConnectionTests: XCTestCase {
    override func tearDown() {
        BackendURLProtocol.handler = nil
        super.tearDown()
    }

    @MainActor
    func testNewestConnectionSnapshotWinsWhenRequestsFinishOutOfOrder() async {
        let oldSnapshotStarted = expectation(description: "旧连接快照已开始")
        let oldSnapshotGate = DispatchSemaphore(value: 0)
        defer { oldSnapshotGate.signal() }
        BackendURLProtocol.handler = { request in
            switch request.url?.lastPathComponent {
            case "load_app_data":
                if request.url?.host == "old.example.com" {
                    oldSnapshotStarted.fulfill()
                    _ = oldSnapshotGate.wait(timeout: .now() + 2)
                    return .json(200, ["status": ["message": "旧连接"], "settings": [:], "groups": []])
                }
                return .json(200, ["status": ["message": "新连接"], "settings": [:], "groups": []])
            case "load_feedback_state":
                return .json(200, ["settings": ["enabled": false]])
            default:
                return .json(404, ["error": "unexpected command"])
            }
        }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [BackendURLProtocol.self]
        let client = BackendClient(session: URLSession(configuration: configuration))
        let store = WorkspaceStore(client: client, notifications: .disabled)

        let oldConnection = Task {
            await store.connect(baseURL: "https://old.example.com", password: "", remember: false)
        }
        await fulfillment(of: [oldSnapshotStarted], timeout: 1)
        await store.connect(baseURL: "https://new.example.com", password: "", remember: false)
        oldSnapshotGate.signal()
        await oldConnection.value

        let configuredHost = await client.configuredBaseURL()?.host
        XCTAssertEqual(configuredHost, "new.example.com")
        XCTAssertEqual(store.serviceDescription, "新连接")
        XCTAssertTrue(store.errorMessage.isEmpty)
    }

    @MainActor
    func testFeedbackExportRejectsOutOfRangePaginationIntegers() async {
        BackendURLProtocol.handler = { request in
            guard request.url?.lastPathComponent == "export_feedback_archive" else {
                return .json(404, ["error": "unexpected command"])
            }
            return .json(200, [
                "archive": ["events": []],
                "cursor": 0,
                "hasMore": false,
                "snapshotMaxId": 1e100,
                "totalEventCount": 0,
            ])
        }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [BackendURLProtocol.self]
        let client = BackendClient(
            endpoint: BackendEndpoint(baseURL: URL(string: "https://native.example.com")!),
            session: URLSession(configuration: configuration)
        )
        let store = WorkspaceStore(client: client, notifications: .disabled)

        let archive = await store.exportFeedbackArchive()
        XCTAssertNil(archive)
        XCTAssertFalse(store.errorMessage.isEmpty)
    }
}

final class WorkspaceStoreResourceTests: XCTestCase {
    override func tearDown() {
        BackendURLProtocol.handler = nil
        super.tearDown()
    }

    @MainActor
    func testClosedTokenPageRejectsLateIssueResponse() async {
        let started = expectation(description: "token 请求已开始")
        BackendURLProtocol.handler = { _ in
            started.fulfill()
            Thread.sleep(forTimeInterval: 0.08)
            return .json(200, ["token": "test-only-token", "bookmarkToken": "test-only-bookmark"])
        }
        let store = makeStore()
        let pending = Task { await store.issueAPIToken() }
        await fulfillment(of: [started], timeout: 1)
        store.clearIssuedAPIToken()
        await pending.value
        XCTAssertNil(store.issuedAPIToken)
        XCTAssertTrue(store.errorMessage.isEmpty)
    }

    @MainActor
    func testFailedBackupCannotExportPreviousArchive() async {
        var requests = 0
        BackendURLProtocol.handler = { _ in
            requests += 1
            return requests == 1
                ? BackendStubResponse(status: 200, headers: [:], data: Data([80, 75]))
                : .json(403, ["error": "备份被拒绝"])
        }
        let store = makeStore()
        let first = await store.prepareBackupArchive()
        let failed = await store.prepareBackupArchive()
        XCTAssertEqual(first, Data([80, 75]))
        XCTAssertNil(failed)
        XCTAssertNil(store.backupArchiveData)
    }

    @MainActor
    func testBackgroundPagingReachesAssetsBeyondFirstTwoHundredWithoutImagePrefetch() async {
        var offsets: [Int] = []
        BackendURLProtocol.handler = { request in
            guard request.url?.lastPathComponent == "list_background_assets" else {
                XCTFail("分页列表不得预下载固定前缀图片")
                return .json(404, [:])
            }
            let body = requestBodyData(request)
            let payload = (try? JSONDecoder().decode(JSONValue.self, from: body)) ?? .emptyObject
            let offset = payload["offset"]?.intValue ?? 0
            offsets.append(offset)
            let end = min(220, offset + 60)
            return .json(200, [
                "items": (offset..<end).map { ["id": $0 + 1, "title": "背景", "url": "/media/\($0 + 1).png"] },
                "hasMore": end < 220, "nextCursor": end < 220 ? "page-\(end)" : NSNull(),
            ])
        }
        let store = makeStore()
        await store.loadBackgrounds()
        for _ in 0..<4 where store.backgroundHasMore { await store.loadMoreBackgrounds() }
        XCTAssertFalse(store.backgroundHasMore, "分页必须在预计页数内结束，回归时也不允许测试无限等待")
        XCTAssertEqual(store.backgrounds.map(\.id), Array(1...220))
        XCTAssertEqual(offsets, [0, 60, 120, 180])
    }

    @MainActor
    private func makeStore() -> WorkspaceStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [BackendURLProtocol.self]
        return WorkspaceStore(client: BackendClient(endpoint: BackendEndpoint(baseURL: URL(string: "https://native.example.com")!), session: URLSession(configuration: configuration)), notifications: .disabled)
    }
}

final class WorkspaceStoreQuoteTests: XCTestCase {
    override func tearDown() {
        BackendURLProtocol.handler = nil
        super.tearDown()
    }

    @MainActor
    func testNewestSearchResponseWinsWhenRequestsFinishOutOfOrder() async {
        let oldRequestStarted = expectation(description: "旧搜索请求已发出")
        BackendURLProtocol.handler = { request in
            let payload = Self.payload(request)
            let searchTerm = payload["searchTerm"]?.stringValue ?? ""
            if searchTerm == "旧" {
                oldRequestStarted.fulfill()
                Thread.sleep(forTimeInterval: 0.15)
                return .json(200, Self.quotePage(items: [Self.quote(id: 1, value: "旧结果")]))
            }
            return .json(200, Self.quotePage(items: [Self.quote(id: 2, value: "新结果")]))
        }
        let store = makeQuoteStore()
        store.quoteSearch = "旧"

        let oldTask = Task { await store.loadQuotes(reset: true) }
        await fulfillment(of: [oldRequestStarted], timeout: 1)
        store.quoteSearch = "新"
        let newTask = Task { await store.loadQuotes(reset: true) }
        await newTask.value
        await oldTask.value

        XCTAssertEqual(store.snapshot.quoteItems.map(\.value), ["新结果"])
        XCTAssertEqual(store.snapshot.quoteTotal, 1)
        XCTAssertFalse(store.isLoadingQuotes)
    }

    @MainActor
    func testNewestCandidateGroupWinsAndKeepsEnabledZeroWeightQuotes() async {
        let firstRequestStarted = expectation(description: "第一个候选请求已发出")
        BackendURLProtocol.handler = { request in
            let groupID = Self.payload(request)["groupId"]?.intValue
            if groupID == 1 {
                firstRequestStarted.fulfill()
                Thread.sleep(forTimeInterval: 0.15)
                return .json(200, Self.quotePage(items: [Self.quote(id: 1, groupID: 1, value: "旧库候选")]))
            }
            return .json(200, Self.quotePage(items: [
                Self.quote(id: 2, groupID: 2, value: "可用候选"),
                Self.quote(id: 3, groupID: 2, value: "零权重候选", weight: 0),
            ]))
        }
        let store = makeQuoteStore()

        let firstTask = Task { await store.loadQuoteSpotlightCandidates(groupID: 1) }
        await fulfillment(of: [firstRequestStarted], timeout: 1)
        let secondTask = Task { await store.loadQuoteSpotlightCandidates(groupID: 2) }
        await secondTask.value
        await firstTask.value

        XCTAssertEqual(store.quoteSpotlightCandidates.map(\.id), [2, 3])
        XCTAssertFalse(store.isLoadingQuoteCandidates)
    }

    @MainActor
    func testCandidateLoadingFollowsEveryCursorPage() async {
        let lock = NSLock()
        var cursors: [String?] = []
        BackendURLProtocol.handler = { request in
            let cursor = Self.payload(request)["cursor"]?.stringValue
            lock.lock()
            cursors.append(cursor)
            lock.unlock()
            if cursor == "candidate-cursor-1" {
                return .json(200, Self.quotePage(
                    items: [Self.quote(id: 2, value: "第二页零权重", weight: 0)],
                    total: 2,
                    offset: 1,
                    hasMore: false
                ))
            }
            return .json(200, Self.quotePage(
                items: [Self.quote(id: 1, value: "第一页")],
                total: 2,
                offset: 0,
                hasMore: true,
                nextCursor: "candidate-cursor-1"
            ))
        }
        let store = makeQuoteStore(itemCount: 2)

        await store.loadQuoteSpotlightCandidates(groupID: 1)
        XCTAssertEqual(store.quoteSpotlightCandidates.map(\.id), [1])
        XCTAssertTrue(store.quoteSpotlightCandidateHasMore)
        await store.loadMoreQuoteSpotlightCandidates()

        XCTAssertEqual(cursors.compactMap { $0 }, ["candidate-cursor-1"])
        XCTAssertEqual(cursors.count, 2)
        XCTAssertEqual(store.quoteSpotlightCandidates.map(\.id), [1, 2])
        XCTAssertTrue(store.errorMessage.isEmpty)
    }

    @MainActor
    func testCandidateLoadingStopsWhenServerRepeatsCursor() async {
        let lock = NSLock()
        var requestCount = 0
        BackendURLProtocol.handler = { _ in
            lock.lock()
            requestCount += 1
            lock.unlock()
            return .json(200, Self.quotePage(
                items: [Self.quote(id: requestCount, value: "候选")],
                total: 3,
                offset: requestCount - 1,
                hasMore: true,
                nextCursor: "repeated-cursor"
            ))
        }
        let store = makeQuoteStore(itemCount: 3)

        await store.loadQuoteSpotlightCandidates(groupID: 1)
        await store.loadMoreQuoteSpotlightCandidates()

        XCTAssertEqual(requestCount, 2)
        XCTAssertEqual(store.quoteSpotlightCandidates.map(\.id), [1])
        XCTAssertTrue(store.errorMessage.contains("分页游标重复"))
        XCTAssertFalse(store.quoteSpotlightCandidateHasMore)
        XCTAssertFalse(store.isLoadingQuoteCandidates)
    }

    @MainActor
    func testQuotePaginationUsesServerCursorAndAppendsWithoutDuplicates() async {
        let lock = NSLock()
        var payloads: [JSONValue] = []
        BackendURLProtocol.handler = { request in
            let payload = Self.payload(request)
            lock.lock()
            payloads.append(payload)
            lock.unlock()
            if payload["cursor"]?.stringValue == "quote-cursor-1" {
                return .json(200, Self.quotePage(
                    items: [Self.quote(id: 2, value: "第二条", revision: 4)],
                    total: 2,
                    offset: 1,
                    hasMore: false
                ))
            }
            return .json(200, Self.quotePage(
                items: [Self.quote(id: 1, value: "第一条", revision: 3)],
                total: 2,
                offset: 0,
                hasMore: true,
                nextCursor: "quote-cursor-1"
            ))
        }
        let store = makeQuoteStore(itemCount: 2)

        await store.loadQuotes(reset: true)
        let first = try! XCTUnwrap(store.snapshot.quoteItems.last)
        await store.loadMoreQuotesIfNeeded(after: first)

        let recordedPayloads = payloads
        XCTAssertEqual(recordedPayloads.count, 2)
        XCTAssertNil(recordedPayloads[0]["cursor"]?.stringValue)
        XCTAssertEqual(recordedPayloads[1]["cursor"]?.stringValue, "quote-cursor-1")
        XCTAssertEqual(recordedPayloads[1]["offset"]?.intValue, 1)
        XCTAssertEqual(store.snapshot.quoteItems.map(\.id), [1, 2])
        XCTAssertEqual(store.snapshot.quoteItems.map(\.revision), [3, 4])
        XCTAssertFalse(store.snapshot.quoteHasMore)
    }

    @MainActor
    func testQuotePaginationRejectsAStalledPage() async {
        BackendURLProtocol.handler = { _ in
            .json(200, Self.quotePage(items: [], total: 2, offset: 0, hasMore: true))
        }
        let store = makeQuoteStore(itemCount: 2)

        await store.loadQuotes(reset: true)

        XCTAssertTrue(store.snapshot.quoteItems.isEmpty)
        XCTAssertFalse(store.snapshot.quoteHasMore)
        XCTAssertTrue(store.errorMessage.contains("分页没有返回下一页数据"))
        XCTAssertFalse(store.isLoadingQuotes)
    }

    @MainActor
    func testQuotePaginationStopsRetryingAfterAStalledContinuation() async {
        let lock = NSLock()
        var requestCount = 0
        BackendURLProtocol.handler = { _ in
            lock.lock()
            requestCount += 1
            let currentRequest = requestCount
            lock.unlock()
            if currentRequest == 1 {
                return .json(200, Self.quotePage(
                    items: [Self.quote(id: 1, value: "第一页")],
                    total: 2,
                    hasMore: true,
                    nextCursor: "quote-cursor-1"
                ))
            }
            return .json(200, Self.quotePage(items: [], total: 2, offset: 1, hasMore: true))
        }
        let store = makeQuoteStore(itemCount: 2)

        await store.loadQuotes(reset: true)
        let lastQuote = try! XCTUnwrap(store.snapshot.quoteItems.last)
        await store.loadMoreQuotesIfNeeded(after: lastQuote)
        await store.loadMoreQuotesIfNeeded(after: lastQuote)

        let recordedRequestCount = lock.withLock { requestCount }
        XCTAssertEqual(recordedRequestCount, 2)
        XCTAssertFalse(store.snapshot.quoteHasMore)
        XCTAssertTrue(store.errorMessage.contains("分页没有返回下一页数据"))
        XCTAssertFalse(store.isLoadingMoreQuotes)
    }

    @MainActor
    func testServerSearchResultsAreNotDiscardedByLocalPageFiltering() async {
        BackendURLProtocol.handler = { _ in
            .json(200, Self.quotePage(items: [Self.quote(id: 6, value: "服务端匹配结果")]))
        }
        let store = makeQuoteStore()
        store.quoteSearch = "normalized-query"

        await store.loadQuotes(reset: true)

        XCTAssertEqual(store.filteredQuotes.map(\.id), [6])
    }

    @MainActor
    func testQuotePageSendsServerFiltersAndPublishesGroupTags() async {
        var receivedPayload: JSONValue?
        BackendURLProtocol.handler = { request in
            receivedPayload = Self.payload(request)
            var page = Self.quotePage(items: [Self.quote(id: 7, value: "筛选结果")])
            page["tags"] = ["产品", "设计"]
            return .json(200, page)
        }
        let store = makeQuoteStore()
        store.quoteSearch = "关键词"
        store.quoteStatusFilter = "pinned"
        store.quoteTagFilter = "产品"
        store.quoteSortMode = "weight_desc"

        await store.loadQuotes(reset: true)

        XCTAssertEqual(receivedPayload?["searchTerm"]?.stringValue, "关键词")
        XCTAssertEqual(receivedPayload?["statusFilter"]?.stringValue, "pinned")
        XCTAssertEqual(receivedPayload?["tagFilter"]?.stringValue, "产品")
        XCTAssertEqual(receivedPayload?["sortMode"]?.stringValue, "weight_desc")
        XCTAssertEqual(store.quoteAvailableTags, ["产品", "设计"])
    }

    @MainActor
    func testDeletingSelectedQuoteGroupSelectsAndLoadsRemainingGroup() async {
        var loadedGroupID: Int?
        BackendURLProtocol.handler = { request in
            switch request.url?.lastPathComponent {
            case "delete_quote_group":
                return .json(200, [:])
            case "load_app_resources":
                return .json(200, Self.resourcesWithQuoteGroups([
                    ["id": 2, "name": "保留库", "itemCount": 1],
                ]))
            case "load_quote_page":
                loadedGroupID = Self.payload(request)["groupId"]?.intValue
                return .json(200, Self.quotePage(items: [Self.quote(id: 22, groupID: 2, value: "保留内容")]))
            default:
                return .json(500, ["error": "unexpected command"])
            }
        }
        let store = makeQuoteStore()
        store.snapshot = WorkspaceSnapshot(.object([
            "settings": .object(["quoteSpotlightVisibility": .string("hidden")]),
            "quoteGroups": .array([
                .object(["id": .number(1), "name": .string("待删除"), "itemCount": .number(1)]),
                .object(["id": .number(2), "name": .string("保留库"), "itemCount": .number(1)]),
            ]),
        ]))
        store.selectedQuoteGroupID = 1
        let deletedGroup = store.snapshot.quoteGroups[0]

        let succeeded = await store.deleteQuoteGroup(deletedGroup)

        XCTAssertTrue(succeeded)
        XCTAssertEqual(store.selectedQuoteGroupID, 2)
        XCTAssertEqual(loadedGroupID, 2)
        XCTAssertEqual(store.snapshot.quoteItems.map(\.id), [22])
    }

    @MainActor
    func testJSONArchiveFollowsAllPagesAndPreservesMetadataWhileTextExportRemainsAvailable() async throws {
        var commands: [String] = []
        BackendURLProtocol.handler = { request in
            let command = request.url?.lastPathComponent ?? ""
            commands.append(command)
            if command == "export_quote_group" {
                return .json(200, ["content": "第一条\n第二条", "total": 2])
            }
            let cursor = Self.payload(request)["cursor"]?.stringValue
            if cursor == "archive-cursor-1" {
                return .json(200, Self.quotePage(
                    items: [Self.quote(id: 2, value: "第二条", revision: 4, weight: 0)],
                    total: 2,
                    offset: 1
                ))
            }
            var first = Self.quote(id: 1, value: "第一条", revision: 3, weight: 2.5)
            first["tags"] = ["完整", "导出"]
            first["pinned"] = true
            return .json(200, Self.quotePage(
                items: [first], total: 2, offset: 0, hasMore: true, nextCursor: "archive-cursor-1"
            ))
        }
        let store = makeQuoteStore(itemCount: 2)
        let group = try XCTUnwrap(store.snapshot.quoteGroups.first)

        let text = await store.exportQuoteGroup(group)
        let optionalArchiveData = await store.exportQuoteGroupArchive(group)
        let archiveData = try XCTUnwrap(optionalArchiveData)
        let archive = try JSONDecoder().decode(JSONValue.self, from: archiveData)
        let archiveItems = try XCTUnwrap(archive["items"]?.arrayValue)
        let firstArchivedQuote = try XCTUnwrap(archiveItems.first)
        let lastArchivedQuote = try XCTUnwrap(archiveItems.last)

        XCTAssertEqual(text, "第一条\n第二条")
        XCTAssertTrue(commands.contains("export_quote_group"))
        XCTAssertEqual(commands.filter { $0 == "load_quote_page" }.count, 2)
        XCTAssertEqual(archive["format"]?.stringValue, "shicai.quote-library")
        XCTAssertEqual(archive["version"]?.intValue, 1)
        XCTAssertEqual(archiveItems.count, 2)
        XCTAssertEqual(firstArchivedQuote["revision"]?.intValue, 3)
        XCTAssertEqual(firstArchivedQuote["tags"]?.arrayValue?.compactMap(\.stringValue), ["完整", "导出"])
        XCTAssertEqual(firstArchivedQuote["pinned"]?.boolValue, true)
        XCTAssertEqual(lastArchivedQuote["weight"]?.doubleValue, 0)
    }

    @MainActor
    func testFailedQuoteUpdateReturnsFalseAndSendsConflictMetadata() async {
        let lock = NSLock()
        var updatePayload: JSONValue?
        BackendURLProtocol.handler = { request in
            lock.lock()
            updatePayload = Self.payload(request)
            lock.unlock()
            return .json(409, ["error": "语录已被其他设备修改", "requestId": "server-request"])
        }
        let store = makeQuoteStore(items: [Self.quote(id: 8, value: "原文", revision: 7)])
        let quote = QuoteItem(Self.jsonValue(Self.quote(id: 8, value: "原文", revision: 7)))

        let succeeded = await store.updateQuote(quote, value: "新文", enabled: true, pinned: false, weight: 2)

        let payload = updatePayload
        XCTAssertFalse(succeeded)
        XCTAssertEqual(payload?["expectedRevision"]?.intValue, 7)
        XCTAssertFalse(payload?["requestId"]?.stringValue?.isEmpty ?? true)
        XCTAssertTrue(store.errorMessage.contains("语录已被其他设备修改"))
    }

    @MainActor
    func testQuoteDeleteSendsConflictAndIdempotencyMetadata() async {
        let lock = NSLock()
        var deletePayload: JSONValue?
        BackendURLProtocol.handler = { request in
            lock.lock()
            deletePayload = Self.payload(request)
            lock.unlock()
            return .json(200, ["data": ["quoteGroups": [] as [[String: Any]]]])
        }
        let store = makeQuoteStore(items: [Self.quote(id: 8, value: "待删除", revision: 7)])
        let quote = QuoteItem(Self.jsonValue(Self.quote(id: 8, value: "待删除", revision: 7)))

        let succeeded = await store.deleteQuote(quote)

        let payload = lock.withLock { deletePayload }
        XCTAssertTrue(succeeded)
        XCTAssertEqual(payload?["expectedRevision"]?.intValue, 7)
        XCTAssertFalse(payload?["requestId"]?.stringValue?.isEmpty ?? true)
    }

    @MainActor
    func testQuoteMutationResponseDoesNotReplaceTheSelectedMaterialGroup() async {
        BackendURLProtocol.handler = { request in
            if request.url?.lastPathComponent == "load_quote_page" {
                return .json(200, Self.quotePage(items: [Self.quote(id: 8, value: "新文", revision: 8)]))
            }
            return .json(200, ["data": [
                "settings": ["quoteSpotlightVisibility": "hidden"],
                "groups": [["id": 1, "name": "旧素材库"]],
                "activeGroupId": 1,
                "quoteGroups": [["id": 1, "name": "测试语录库", "itemCount": 1]],
            ]])
        }
        let store = makeQuoteStore(items: [Self.quote(id: 8, value: "原文", revision: 7)])
        store.selectedGroupID = 2
        let quote = QuoteItem(Self.jsonValue(Self.quote(id: 8, value: "原文", revision: 7)))

        let succeeded = await store.updateQuote(quote, value: "新文", enabled: true, pinned: false, weight: 1)

        XCTAssertTrue(succeeded)
        XCTAssertEqual(store.selectedGroupID, 2)
        XCTAssertEqual(store.snapshot.quoteGroups.first?.itemCount, 1)
        XCTAssertEqual(store.snapshot.quoteItems.first?.value, "新文")
    }

    @MainActor
    func testQuoteSettingSaveSendsOnlyTheChangedSetting() async {
        var savedPayload: JSONValue?
        BackendURLProtocol.handler = { request in
            savedPayload = Self.payload(request)
            return .json(200, ["message": "设置已保存"])
        }
        let store = makeQuoteStore()
        store.snapshot.settings["unrelatedSetting"] = .string("保留")

        await store.saveSetting(key: "quoteSpotlightVisibility", value: .string("compact"))

        XCTAssertEqual(savedPayload?["partial"]?.boolValue, true)
        XCTAssertEqual(savedPayload?["settings"]?.objectValue?.count, 1)
        XCTAssertEqual(savedPayload?["settings"]?["quoteSpotlightVisibility"]?.stringValue, "compact")
        XCTAssertEqual(store.snapshot.settings["unrelatedSetting"]?.stringValue, "保留")
    }

    @MainActor
    func testRecordingClickUpdatesListAndSpotlightProjection() async {
        BackendURLProtocol.handler = { _ in
            .json(200, ["id": 5, "clickCount": 9, "lastClickedAt": "2026-08-30 12:00:00"])
        }
        let source = Self.quote(id: 5, value: "点击语录", clickCount: 8)
        let store = makeQuoteStore(items: [source])
        let quote = QuoteItem(Self.jsonValue(source))
        store.quoteSpotlight = quote

        await store.recordQuoteClick(quote)

        XCTAssertEqual(store.snapshot.quoteItems.first?.clickCount, 9)
        XCTAssertEqual(store.snapshot.quoteItems.first?.lastClickedAt, "2026-08-30 12:00:00")
        XCTAssertEqual(store.quoteSpotlight?.clickCount, 9)
    }

    @MainActor
    private func makeQuoteStore(itemCount: Int = 1, items: [[String: Any]] = []) -> WorkspaceStore {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [BackendURLProtocol.self]
        let client = BackendClient(
            endpoint: BackendEndpoint(baseURL: URL(string: "https://native.example.com")!),
            session: URLSession(configuration: configuration)
        )
        let store = WorkspaceStore(client: client, notifications: .disabled)
        store.snapshot = WorkspaceSnapshot(.object([
            "settings": .object(["quoteSpotlightVisibility": .string("hidden")]),
            "quoteGroups": .array([
                .object(["id": .number(1), "name": .string("测试语录库"), "itemCount": .number(Double(itemCount))]),
            ]),
            "quoteItems": Self.jsonValue(items),
        ]))
        store.selectedQuoteGroupID = 1
        return store
    }

    private static func payload(_ request: URLRequest) -> JSONValue {
        let data = requestBodyData(request)
        return (try? JSONDecoder().decode(JSONValue.self, from: data)) ?? .emptyObject
    }

    private static func quotePage(
        items: [[String: Any]],
        total: Int? = nil,
        offset: Int = 0,
        hasMore: Bool = false,
        nextCursor: String? = nil
    ) -> [String: Any] {
        var result: [String: Any] = [
            "items": items,
            "total": total ?? items.count,
            "offset": offset,
            "hasMore": hasMore,
        ]
        if let nextCursor { result["nextCursor"] = nextCursor }
        return result
    }

    private static func quote(
        id: Int,
        groupID: Int = 1,
        value: String,
        revision: Int = 1,
        weight: Double = 1,
        clickCount: Int = 0
    ) -> [String: Any] {
        [
            "id": id, "revision": revision, "groupId": groupID, "value": value,
            "tags": [], "enabled": true, "pinned": false, "weight": weight,
            "clickCount": clickCount, "lastClickedAt": "",
        ]
    }

    private static func jsonValue(_ value: Any) -> JSONValue {
        let data = try! JSONSerialization.data(withJSONObject: value)
        return try! JSONDecoder().decode(JSONValue.self, from: data)
    }

    private static func resourcesWithQuoteGroups(_ groups: [[String: Any]]) -> [String: Any] {
        ["resources": [
            "materials": [
                "categories": [], "groups": [], "activeGroupId": NSNull(), "items": [],
                "materialPage": ["total": 0, "hasMore": false],
            ],
            "history": ["history": [], "historyPage": ["total": 0, "hasMore": false]],
            "settings": ["settings": ["quoteSpotlightVisibility": "hidden"], "presets": []],
            "memory": ["memory": ["dueReviews": [], "upcomingReviews": [], "summary": ["dueCount": 0], "dayCounts": []]],
            "quotes": ["quoteGroups": groups],
        ]]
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

private final class ConcurrentResourceURLProtocol: URLProtocol {
    private static let lock = NSLock()
    private static var activeCount = 0
    private static var maximumActiveCount = 0
    private static var requestCount = 0

    static var metrics: (activeCount: Int, maximumActiveCount: Int, requestCount: Int) {
        lock.lock()
        defer { lock.unlock() }
        return (activeCount, maximumActiveCount, requestCount)
    }

    static func reset() {
        lock.lock()
        activeCount = 0
        maximumActiveCount = 0
        requestCount = 0
        lock.unlock()
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        Self.lock.lock()
        Self.activeCount += 1
        Self.requestCount += 1
        Self.maximumActiveCount = max(Self.maximumActiveCount, Self.activeCount)
        Self.lock.unlock()
        DispatchQueue.global().asyncAfter(deadline: .now() + 0.04) {
            let response = HTTPURLResponse(
                url: self.request.url!, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: nil
            )!
            self.client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            self.client?.urlProtocol(self, didLoad: Data([1]))
            Self.lock.lock()
            Self.activeCount -= 1
            Self.lock.unlock()
            self.client?.urlProtocolDidFinishLoading(self)
        }
    }

    override func stopLoading() {}
}
