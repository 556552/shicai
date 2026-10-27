import Foundation
import XCTest
@testable import ShicaiClipboardCore

final class ClipboardOutboxStorageTests: XCTestCase {
    private func record(_ value: String) -> HelperCapture {
        HelperCapture(capturedAt: "2026-10-27T00:00:00Z", plainText: value, html: nil, sourceApp: "Fixture", parts: [HelperSourcePart(mimeType: "text/plain", data: Data(value.utf8))], images: [], warnings: [])
    }

    @MainActor
    func testStorageOperationsLeaveMainActorAndSerializeConcurrentCommits() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("clipboard-actor-" + UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let connection = HelperConnection(server: "https://example.invalid", workspaceScope: "fixture", deviceId: "11111111-2222-3333-4444-555555555555", deviceName: "Fixture")
        let key = Data(repeating: 7, count: 32)
        let storage = ClipboardOutboxStorage(directory: directory, identity: connection.storageIdentity, keyData: key)
        let offMain = try await storage.perform { _ in !Thread.isMainThread }
        XCTAssertTrue(offMain, "主线程调用也必须在存储 executor 打开和执行文件操作")
        let records = (0..<16).map { ("event-\($0)", record("内容 \($0)")) }
        try await withThrowingTaskGroup(of: Void.self) { group in
            for (id, capture) in records {
                group.addTask { try await storage.perform { try $0.enqueue(capture, connection: connection, preferences: HelperPreferences(), eventId: id) } }
            }
            try await group.waitForAll()
        }
        let saved = try await storage.snapshot()
        XCTAssertEqual(Set(saved.state.records.map(\.eventId)), Set(records.map { $0.0 }))
        let reopened = ClipboardOutboxStorage(directory: directory, identity: connection.storageIdentity, keyData: key)
        let recovered = try await reopened.snapshot()
        XCTAssertEqual(recovered.state.records, saved.state.records, "每次调用返回前已完成原子的加密快照")
        let pendingBatch = try await storage.perform { try $0.prepareBatch(connection: connection, maxRecords: 5, maxBytes: 1_000_000) }
        let batch = try XCTUnwrap(pendingBatch)
        let extra = record("上传期间的新记录")
        try await storage.perform { try $0.enqueue(extra, connection: connection, preferences: HelperPreferences(), eventId: "later") }
        try await storage.perform { try $0.markFailure("retry", retryable: true) }
        let retry = try await storage.perform { try $0.prepareBatch(connection: connection, maxRecords: 1, maxBytes: 1) }
        XCTAssertEqual(retry, batch, "重试必须保留原批次及内容摘要")
        let ack = ClipboardUploadAcknowledgement(scope: batch.scope, deviceId: batch.deviceId, batchId: batch.batchId, outcomes: batch.captures.map {
            ClipboardUploadOutcome(eventId: $0.eventId, captureHash: $0.captureHash, recordId: "native:\(batch.deviceId):\($0.eventId)", status: "accepted")
        })
        try await storage.perform { try $0.acknowledge(ack) }
        let remaining = try await storage.snapshot()
        XCTAssertGreaterThan(remaining.revision, saved.revision)
        XCTAssertEqual(remaining.state.records.count, 12)
        XCTAssertTrue(remaining.state.records.contains { $0.eventId == "later" })
        XCTAssertTrue(Set(remaining.state.records.map(\.eventId)).isDisjoint(with: batch.captures.map(\.eventId)))
        XCTAssertNil(remaining.state.batch)
        XCTAssertNil(remaining.state.lastError)
    }

    func testStagedSnapshotSurvivesBackgroundCommitAndInvalidAcknowledgement() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("clipboard-stage-" + UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let connection = HelperConnection(server: "https://example.invalid", workspaceScope: "fixture", deviceId: "11111111-2222-3333-4444-555555555555", deviceName: "Fixture")
        let key = Data(repeating: 9, count: 32)
        let storage = ClipboardOutboxStorage(directory: directory, identity: connection.storageIdentity, keyData: key)
        let raw = NativeClipboardSnapshot(changeCount: 3, items: [NativeClipboardItem(["public.utf8-plain-text": Data("原文".utf8)])])
        try await storage.perform { try $0.stage(raw, maxBytes: 1024) }
        let staged = try await storage.snapshot()
        XCTAssertTrue(staged.hasStagedSnapshot)
        let capture = record("原文")
        try await storage.perform { try $0.finishStagedSnapshot(capture, snapshot: raw, connection: connection, preferences: HelperPreferences()) }
        let committed = try await storage.snapshot()
        XCTAssertFalse(committed.hasStagedSnapshot)
        XCTAssertEqual(committed.state.lastCommittedStagingEventId, raw.eventId)
        let pendingBatch = try await storage.perform { try $0.prepareBatch(connection: connection, maxRecords: 5, maxBytes: 1_000_000) }
        let batch = try XCTUnwrap(pendingBatch)
        let invalid = ClipboardUploadAcknowledgement(scope: batch.scope, deviceId: batch.deviceId, batchId: batch.batchId, outcomes: [])
        do { try await storage.perform { try $0.acknowledge(invalid) }; XCTFail("部分回执不能删除任何记录") }
        catch {}
        let reopened = ClipboardOutboxStorage(directory: directory, identity: connection.storageIdentity, keyData: key)
        let recovered = try await reopened.snapshot()
        XCTAssertEqual(recovered.state.records, committed.state.records)
        XCTAssertEqual(recovered.state.batch, batch)
    }

    func testAgentRoutesWritesThroughStorageExecutor() throws {
        let root = ProcessInfo.processInfo.environment["SHICAI_CLIPBOARD_SOURCE_ROOT"].map { URL(fileURLWithPath: $0) }
            ?? URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let source = try String(contentsOf: root.appendingPathComponent("Sources/ShicaiClipboardAgent/ClipboardAgentStore.swift"), encoding: .utf8)
        XCTAssertTrue(source.contains("private var outbox: ClipboardOutboxStorage?"))
        for method in ["stage(", "finishStagedSnapshot(", "prepareBatch(", "acknowledge(", "markFailure(", "retryNow("] {
            XCTAssertFalse(source.contains("try outbox." + method), "主线程不得直接调用同步持久化：" + method)
        }
        XCTAssertTrue(source.contains("snapshot.revision >= (outboxSnapshot?.revision ?? 0)"))
        XCTAssertTrue(source.contains("guard operation == generation && !stoppingUpload && preferences.uploadEnabled else { return }"))
    }
}