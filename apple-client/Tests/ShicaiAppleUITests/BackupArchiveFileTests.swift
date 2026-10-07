import Foundation
import XCTest
@testable import ShicaiAppleUI

final class BackupArchiveFileTests: XCTestCase {
    private var directory: URL!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("shicai-backup-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        BackupStreamProtocol.handler = nil
        try FileManager.default.removeItem(at: directory)
    }

    func testArchiveIsWrittenBeforeDownloadCompletesAndRemovedWithItsOwner() async throws {
        let gate = DispatchSemaphore(value: 0)
        defer { gate.signal() }
        BackupStreamProtocol.handler = { _ in (200, [:], [Data([80, 75, 1, 2]), Data([3, 4, 5, 6])], gate) }
        let task = Task { try await self.makeClient().backupArchiveFile() }
        let partial = try await waitForPartialFile()
        XCTAssertEqual(try Data(contentsOf: partial), Data([80, 75, 1, 2]), "首个网络分块必须在整包完成前落盘")
        gate.signal()
        var archive: TemporaryBackupArchive? = try await task.value
        let url = try XCTUnwrap(archive?.url)
        XCTAssertEqual(try Data(contentsOf: url), Data([80, 75, 1, 2, 3, 4, 5, 6]))
        let permissions = try FileManager.default.attributesOfItem(atPath: url.path)[.posixPermissions] as? NSNumber
        XCTAssertEqual(permissions?.intValue, 0o600)
        // Task 也持有返回值；这里单独验证最后一个归档持有者释放的清理机制。
        archive?.remove()
        archive?.remove()
        archive = nil
        XCTAssertFalse(FileManager.default.fileExists(atPath: url.path))
        var owned: TemporaryBackupArchive? = try TemporaryBackupArchive(temporaryDirectory: directory)
        let ownedDirectory = try XCTUnwrap(owned?.url.deletingLastPathComponent())
        owned = nil
        XCTAssertFalse(FileManager.default.fileExists(atPath: ownedDirectory.path))
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: directory.path), [])
    }

    func testDeclaredAndChunkedOversizeCleanFilesAndReleaseTheDownloadSlot() async throws {
        let client = makeClient(maximumBytes: 4)
        for headers in [["Content-Length": "6"], [:]] {
            BackupStreamProtocol.handler = { _ in (200, headers, [Data([1, 2, 3]), Data([4, 5, 6])], nil) }
            do {
                _ = try await client.backupArchiveFile()
                XCTFail("声明长度和实际分块大小都必须遵守预算")
            } catch BackendClientError.resourceTooLarge(let maximumBytes) {
                XCTAssertEqual(maximumBytes, 4)
            }
            XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: directory.path), [])
        }
        BackupStreamProtocol.handler = { _ in (200, [:], [Data([80, 75, 1, 2])], nil) }
        let recovered = try await client.backupArchiveFile()
        XCTAssertEqual(try Data(contentsOf: recovered.url), Data([80, 75, 1, 2]))
        recovered.remove()
    }

    func testCancellationAndEndpointSwitchRemovePartialArchives() async throws {
        let client = makeClient()
        for switchEndpoint in [false, true] {
            let gate = DispatchSemaphore(value: 0)
            defer { gate.signal() }
            BackupStreamProtocol.handler = { _ in (200, [:], [Data([80, 75, 1, 2]), Data([3, 4])], gate) }
            let task = Task { try await client.backupArchiveFile() }
            _ = try await waitForPartialFile()
            if switchEndpoint {
                await client.configure(BackendEndpoint(baseURL: URL(string: "https://new.example.com")!))
            } else {
                task.cancel()
            }
            do {
                _ = try await task.value
                XCTFail("旧请求不能返回可导出的归档")
            } catch is CancellationError {
                // 调用任务主动取消时可能被 Swift 归一化。
            } catch let error as URLError {
                XCTAssertEqual(error.code, .cancelled)
            }
            XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: directory.path), [])
            gate.signal()
        }
        BackupStreamProtocol.handler = { _ in (200, [:], [Data([80, 75])], nil) }
        let recovered = try await client.backupArchiveFile()
        recovered.remove()
    }

    @MainActor
    func testStoreCancelClearsBothReadyAndInFlightExports() async throws {
        let store = WorkspaceStore(client: makeClient(), notifications: .disabled)
        BackupStreamProtocol.handler = { request in
            if request.url?.path == "/api/load_library_file_capabilities" {
                return (200, ["Content-Type": "application/json"], [Data("{\"maxZipRestoreBytes\":16}".utf8)], nil)
            }
            return (200, [:], [Data([80, 75])], nil)
        }
        let prepared = await store.prepareBackupArchiveFile()
        let ready = try XCTUnwrap(prepared)
        XCTAssertNil(store.backupArchiveData, "新导出接口不能把 ZIP 重新缓存到 Store")
        store.cancelBackupArchiveExport()
        XCTAssertNil(store.backupArchiveFile)
        XCTAssertFalse(FileManager.default.fileExists(atPath: ready.url.path))

        let gate = DispatchSemaphore(value: 0)
        defer { gate.signal() }
        BackupStreamProtocol.handler = { request in
            // 能力请求不参与归档分块阻塞，仍验证导出过程中的取消与文件清理。
            if request.url?.path == "/api/load_library_file_capabilities" {
                return (200, ["Content-Type": "application/json"], [Data("{\"maxZipRestoreBytes\":16}".utf8)], nil)
            }
            return (200, [:], [Data([80, 75]), Data([1, 2])], gate)
        }
        let task = Task { await store.prepareBackupArchiveFile() }
        _ = try await waitForPartialFile()
        store.cancelBackupArchiveExport()
        let cancelled = await task.value
        XCTAssertNil(cancelled)
        XCTAssertNil(store.backupArchiveFile)
        XCTAssertTrue(store.errorMessage.isEmpty, "关闭导出不能弹出已过期请求的失败提示")
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: directory.path), [])
    }

    private func makeClient(maximumBytes: Int = 16) -> BackendClient {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [BackupStreamProtocol.self]
        return BackendClient(endpoint: BackendEndpoint(baseURL: URL(string: "https://native.example.com")!),
                             session: URLSession(configuration: configuration), maximumConcurrentResourceRequests: 1,
                             maximumBackupArchiveBytes: maximumBytes, backupTemporaryDirectory: directory)
    }

    private func waitForPartialFile() async throws -> URL {
        for _ in 0..<100 {
            let directories = try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)
            for item in directories {
                let file = item.appendingPathComponent("backup.zip")
                if let size = try? FileManager.default.attributesOfItem(atPath: file.path)[.size] as? NSNumber,
                   size.intValue > 0 { return file }
            }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        throw XCTUnwrapError.missingPartialFile
    }
}

private enum XCTUnwrapError: Error { case missingPartialFile }

// 分块之间可暂停，确保用例验证的是下载中的文件，而不是下载完成后转存 Data。
private final class BackupStreamProtocol: URLProtocol {
    static var handler: ((URLRequest) -> (Int, [String: String], [Data], DispatchSemaphore?))?
    private let lock = NSLock()
    private var stopped = false
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard let plan = Self.handler?(request), let url = request.url else { return }
        DispatchQueue.global().async { [self] in
            let response = HTTPURLResponse(url: url, statusCode: plan.0, httpVersion: "HTTP/1.1", headerFields: plan.1.merging(["Content-Type": "application/zip"]) { first, _ in first })!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .allowed)
            for (index, chunk) in plan.2.enumerated() {
                if index > 0 { _ = plan.3?.wait(timeout: .now() + 2) }
                guard !lock.withLock({ stopped }) else { return }
                client?.urlProtocol(self, didLoad: chunk)
            }
            if !lock.withLock({ stopped }) { client?.urlProtocolDidFinishLoading(self) }
        }
    }
    override func stopLoading() { lock.withLock { stopped = true } }
}