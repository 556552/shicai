import Foundation
import XCTest
@testable import ShicaiFeedbackWatchCore

final class FeedbackWatchStorageWorkerTests: XCTestCase {
    @MainActor func testWorkerLeavesMainThreadAndSerializesEnqueueWithAcknowledgements() async throws {
        let suite = "feedback-worker-tests-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let worker = FeedbackWatchStorageWorker.shared
        let ranOnMain = await worker.perform { Thread.isMainThread }
        XCTAssertFalse(ranOnMain)
        let actions = (0..<40).map { index in FeedbackWatchAction(id: "worker-\(index)", kind: .signal,
            loopID: "loop-\(index)", context: .work, value: "blocked") }
        await withTaskGroup(of: Void.self) { group in
            for action in actions {
                group.addTask {
                    _ = await worker.perform { FeedbackWatchStorage.tryEnqueue(action, defaults: UserDefaults(suiteName: suite)!) }
                }
            }
        }
        let before = await worker.perform { FeedbackWatchStorage.pendingActions(defaults: UserDefaults(suiteName: suite)!) }
        XCTAssertEqual(Set(before.map(\.id)), Set(actions.map(\.id)))
        await withTaskGroup(of: Void.self) { group in
            for action in actions.prefix(20) {
                group.addTask { await worker.perform { FeedbackWatchStorage.remove([action.id], defaults: UserDefaults(suiteName: suite)!) } }
            }
        }
        let after = await worker.perform { FeedbackWatchStorage.pendingActions(defaults: UserDefaults(suiteName: suite)!) }
        XCTAssertEqual(Set(after.map(\.id)), Set(actions.suffix(20).map(\.id)))
        let encoded = try FeedbackWatchStorage.encodeOutboxEnvelopeForTesting(after)
        XCTAssertEqual(FeedbackWatchStorage.decodeOutboxEnvelopeForTesting(encoded), after)
    }

    func testWatchUIOnlyPublishesAfterDurableEnqueueAndUsesOneSnapshotRead() throws {
        let root = ProcessInfo.processInfo.environment["SHICAI_PERFORMANCE_SOURCE_ROOT"].map { URL(fileURLWithPath: $0) }
            ?? URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let store = try String(contentsOf: root.appendingPathComponent("Sources/ShicaiWatch/FeedbackWatchStore.swift"), encoding: .utf8)
        XCTAssertTrue(store.contains("switch await storage.perform({ FeedbackWatchStorage.tryEnqueue(action) })"))
        XCTAssertTrue(store.contains("await previous?.value"))
        XCTAssertTrue(store.contains("guard pendingOperationCount == 0, lastAction == nil else"))
        XCTAssertTrue(store.contains("self?.resumeRequestedFlush()"))
        XCTAssertTrue(store.contains("guard snapshot.revision >= storageRevision"))
        XCTAssertFalse(store.contains("pendingCount = FeedbackWatchStorage.pendingActions().count"))
        XCTAssertTrue(store.contains("pendingCount = snapshot.diagnostics.pendingCount"))
    }
}