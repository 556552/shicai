import Foundation
import XCTest
@testable import ShicaiClipboardCore

final class DeliveryBoundaryTests: XCTestCase {
    func testIPv6LoopbackPreservesPortAndServicePrefix() throws {
        XCTAssertEqual(try normalizedHelperServer("http://[::1]:3000/prefix/").absoluteString, "http://[::1]:3000/prefix")
        for raw in ["http://[::2]:3000", "http://[2001:db8::1]:3000", "http://192.168.1.2:3000", "http://localhost.example:3000"] {
            XCTAssertThrowsError(try normalizedHelperServer(raw), raw)
        }
    }
    func testServerCanonicalizationMatchesBrowserReleaseAddresses() throws {
        let fixtures = [
            (" HTTPS://EXAMPLE.invalid:443/studio/./old/../ ", "https://example.invalid/studio"),
            ("http://[0:0:0:0:0:0:0:1]:80/studio/", "http://[::1]/studio"),
            ("https://example.invalid//a/%2E%2E/b/%2Fitem///", "https://example.invalid/b/%2Fitem"),
            ("https://example.invalid/a//../b/", "https://example.invalid/a/b"),
            ("https://example.invalid:0/", "https://example.invalid:0"),
            ("https://[::ffff:192.0.2.1]/prefix", "https://[::ffff:c000:201]/prefix"),
            ("https://example.invalid/a%5Eb/%5Bitem%5D", "https://example.invalid/a%5Eb/%5Bitem%5D"),
        ]
        for (raw, expected) in fixtures { XCTAssertEqual(try normalizedHelperServer(raw).absoluteString, expected, raw) }
        for raw in ["https://", "https://:443", "https://example.invalid:65536", "https://example.invalid:-1", "https://example.invalid?", "https://example.invalid#", "https://0177.0.0.1", "https://127.1", "https://example.invalid/a\\b", "https://exa\tmple.invalid", "https://example.invalid/a^b", "https://example.invalid/a|b", "https://example.invalid/[item]"] {
            XCTAssertThrowsError(try normalizedHelperServer(raw), raw)
        }
    }
    func testBundledServerDefaultIsValidatedOnlyWhenNoExistingAddress() throws {
        XCTAssertEqual(try helperInitialServer(existing: nil, bundledDefault: " https://EXAMPLE.invalid/studio/ "), "https://example.invalid/studio")
        XCTAssertEqual(try helperInitialServer(existing: "", bundledDefault: "http://[::1]:3000/prefix/"), "http://[::1]:3000/prefix")
        for existing in ["https://existing.invalid/prefix", "https://manually-entered.invalid"] {
            XCTAssertEqual(try helperInitialServer(existing: existing, bundledDefault: "http://unsafe.invalid"), existing)
        }
        for invalid in ["http://unsafe.invalid", "https://user:secret@example.invalid", "https://example.invalid?token=secret"] {
            XCTAssertThrowsError(try helperInitialServer(existing: nil, bundledDefault: invalid))
        }
        XCTAssertEqual(try helperInitialServer(existing: nil, bundledDefault: nil), "")
        XCTAssertEqual(try helperInitialServer(existing: "", bundledDefault: " "), "")
    }
    func testOnlyNumericallyNewerVersionsAreUpdates() {
        XCTAssertFalse(HelperUpdateService.isNewerVersion("0.0.9", than: "0.1.0"))
        XCTAssertFalse(HelperUpdateService.isNewerVersion("0.1.0", than: "0.1.0"))
        XCTAssertTrue(HelperUpdateService.isNewerVersion("0.1.10", than: "0.1.9"))
        XCTAssertTrue(HelperUpdateService.isNewerVersion("0.10.0", than: "0.9.99"))
        XCTAssertTrue(HelperUpdateService.isNewerVersion("2.0.0", than: "1.99.99"))
        XCTAssertTrue(HelperUpdateService.isNewerVersion("100000000000000000000000000000.0.0", than: "99999999999999999999999999999.0.0"))
    }
    func testPrereleaseOrderingAndStableRelease() {
        let versions = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0"]
        for (older, newer) in zip(versions, versions.dropFirst()) {
            XCTAssertTrue(HelperUpdateService.isNewerVersion(newer, than: older), "\(newer) > \(older)")
            XCTAssertFalse(HelperUpdateService.isNewerVersion(older, than: newer))
        }
    }
    func testBuildMetadataDoesNotTriggerAnUpdate() {
        XCTAssertFalse(HelperUpdateService.isNewerVersion("1.0.0+build.2", than: "1.0.0+build.1"))
        XCTAssertFalse(HelperUpdateService.isNewerVersion("1.0.0+build.2", than: "1.0.0"))
        XCTAssertTrue(HelperUpdateService.isNewerVersion("1.0.1+build.1", than: "1.0.0+build.99"))
    }
    func testInvalidManifestVersionsCannotOfferAnUpdate() {
        for version in ["", "1.0", "1.0.0.0", "01.0.0", "1.0.0-01", "1.0.0-alpha..1", "1.0.0+", "1.0.0+a+b", "1.0.0-中文", "1.0.0 "] {
            XCTAssertFalse(HelperUpdateService.isNewerVersion(version, than: "0.1.0"), version)
        }
        XCTAssertFalse(HelperUpdateService.isNewerVersion("1.0.0", than: "unknown"))
    }
    func testRawSnapshotExportsEvenWhenPrimaryQueueIsDamaged() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("helper-delivery-" + UUID().uuidString, isDirectory: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let key = Data(repeating: 7, count: 32), identity = "fixture-identity"
        let outbox = try EncryptedClipboardOutbox(directory: directory, identity: identity, keyData: key)
        let original = Data("raw retained text".utf8)
        let snapshot = NativeClipboardSnapshot(changeCount: 3, items: [NativeClipboardItem(["public.utf8-plain-text": original])])
        try outbox.stage(snapshot, maxBytes: 1024)
        let queueFile = directory.appendingPathComponent(identity + ".sealed"), snapshotFile = directory.appendingPathComponent(identity + ".snapshot.sealed")
        let damaged = Data("damaged encrypted queue".utf8); try damaged.write(to: queueFile)
        let sealedSnapshot = try Data(contentsOf: snapshotFile)
        XCTAssertThrowsError(try EncryptedClipboardOutbox(directory: directory, identity: identity, keyData: key))
        let destination = directory.appendingPathComponent("recovered.json")
        try EncryptedClipboardOutbox.exportStagedSnapshot(from: snapshotFile, identity: identity, keyData: key, to: destination)
        let recovered = try helperDecoder().decode(NativeClipboardSnapshot.self, from: Data(contentsOf: destination))
        XCTAssertEqual(recovered.eventId, snapshot.eventId)
        XCTAssertEqual(recovered.items[0].representations["public.utf8-plain-text"], original)
        XCTAssertEqual(try Data(contentsOf: queueFile), damaged)
        XCTAssertEqual(try Data(contentsOf: snapshotFile), sealedSnapshot)
        XCTAssertEqual((try FileManager.default.attributesOfItem(atPath: destination.path)[.posixPermissions] as? NSNumber)?.intValue, 0o600)
    }
    func testSnapshotExportRequiresOriginalKeyAndIdentityAndCannotOverwriteStorage() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("helper-delivery-" + UUID().uuidString, isDirectory: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let key = Data(repeating: 7, count: 32), identity = "fixture-identity"
        let outbox = try EncryptedClipboardOutbox(directory: directory, identity: identity, keyData: key)
        try outbox.stage(NativeClipboardSnapshot(changeCount: 1, items: []), maxBytes: 1024)
        let snapshotFile = directory.appendingPathComponent(identity + ".snapshot.sealed"), queueFile = directory.appendingPathComponent(identity + ".sealed")
        let destination = directory.appendingPathComponent("recovered.json"), original = try Data(contentsOf: snapshotFile)
        XCTAssertThrowsError(try EncryptedClipboardOutbox.exportStagedSnapshot(from: snapshotFile, identity: "wrong-identity", keyData: key, to: destination))
        for wrongKey in [Data(repeating: 0, count: 31), Data(repeating: 0, count: 32)] {
            XCTAssertThrowsError(try EncryptedClipboardOutbox.exportStagedSnapshot(from: snapshotFile, identity: identity, keyData: wrongKey, to: destination))
        }
        for protectedFile in [snapshotFile, queueFile] {
            XCTAssertThrowsError(try EncryptedClipboardOutbox.exportStagedSnapshot(from: snapshotFile, identity: identity, keyData: key, to: protectedFile))
        }
        XCTAssertEqual(try Data(contentsOf: snapshotFile), original)
        XCTAssertFalse(FileManager.default.fileExists(atPath: destination.path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: queueFile.path))
    }
    func testOversizedRawSnapshotIsRejectedBeforeRecovery() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("helper-delivery-" + UUID().uuidString, isDirectory: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let snapshotFile = directory.appendingPathComponent("fixture.snapshot.sealed"), destination = directory.appendingPathComponent("recovered.json")
        XCTAssertTrue(FileManager.default.createFile(atPath: snapshotFile.path, contents: nil))
        let handle = try FileHandle(forWritingTo: snapshotFile)
        try handle.truncate(atOffset: 32 * 1024 * 1024 + 1); try handle.close()
        XCTAssertThrowsError(try EncryptedClipboardOutbox.exportStagedSnapshot(from: snapshotFile, identity: "fixture", keyData: Data(repeating: 7, count: 32), to: destination))
        XCTAssertFalse(FileManager.default.fileExists(atPath: destination.path))
    }
    func testStatusAddsCurrentVersionWithoutChangingLegacyPayload() async throws {
        let configuration = URLSessionConfiguration.ephemeral; configuration.protocolClasses = [DeliveryFixtureURLProtocol.self]
        let session = URLSession(configuration: configuration)
        defer { session.invalidateAndCancel(); DeliveryFixtureURLProtocol.handler = nil }
        let transport = try ClipboardHelperTransport(server: "https://example.invalid/prefix", session: session)
        let connection = HelperConnection(server: "https://example.invalid/prefix", workspaceScope: "workspace-test", deviceId: "11111111-2222-3333-4444-555555555555", deviceName: "Fixture")
        var expectedVersion: String? = "0.2.0"
        DeliveryFixtureURLProtocol.handler = { request in
            let payload = try XCTUnwrap(try JSONSerialization.jsonObject(with: Self.body(request)) as? [String: Any])
            XCTAssertEqual(request.url?.path, "/prefix/api/clipboard_collector_status")
            XCTAssertEqual(request.value(forHTTPHeaderField: "x-clipboard-token"), "fixture-token")
            XCTAssertEqual(payload["agentVersion"] as? String, expectedVersion)
            XCTAssertEqual(payload["protocolVersion"] as? Int, 1)
            return Data("{\"protocolVersion\":1,\"scope\":\"workspace-test\",\"revision\":0,\"pendingCount\":0,\"limits\":{}}".utf8)
        }
        _ = try await transport.status(connection, accessToken: "fixture-token", agentVersion: expectedVersion)
        expectedVersion = nil
        _ = try await transport.status(connection, accessToken: "fixture-token")
    }
    private static func body(_ request: URLRequest) throws -> Data {
        if let body = request.httpBody { return body }
        let stream = try XCTUnwrap(request.httpBodyStream); stream.open(); defer { stream.close() }
        var bytes = Data(); var buffer = [UInt8](repeating: 0, count: 1024)
        while true {
            let count = stream.read(&buffer, maxLength: buffer.count)
            if count == 0 { return bytes }
            guard count > 0 else { throw URLError(.badServerResponse) }
            bytes.append(contentsOf: buffer.prefix(count))
        }
    }
}

private final class DeliveryFixtureURLProtocol: URLProtocol {
    static var handler: ((URLRequest) throws -> Data)?
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        do {
            let handler = try XCTUnwrap(Self.handler)
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: [:])!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: try handler(request)); client?.urlProtocolDidFinishLoading(self)
        } catch { client?.urlProtocol(self, didFailWithError: error) }
    }
    override func stopLoading() {}
}