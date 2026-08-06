import XCTest
@testable import ShicaiFeedbackWatchCore

final class FeedbackWatchCoreTests: XCTestCase {
    private var defaults: UserDefaults!
    private var suiteName = ""

    override func setUp() {
        super.setUp()
        suiteName = "feedback-watch-tests-\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suiteName)
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suiteName)
        defaults = nil
        suiteName = ""
        super.tearDown()
    }

    func testActionDictionaryRoundTripKeepsIdempotencyIdentity() throws {
        let action = FeedbackWatchAction(
            id: "watch-action-1",
            kind: .verification,
            loopID: "loop-1",
            context: .work,
            value: "effective",
            note: "返工减少",
            occurredAt: Date(timeIntervalSince1970: 1_700_000_000)
        )
        XCTAssertEqual(FeedbackWatchAction(dictionary: action.dictionary), action)
    }

    func testOutboxDeduplicatesAndWaitsForAcknowledgement() {
        let action = FeedbackWatchAction.signal(.deviation, context: .learning)
        FeedbackWatchStorage.enqueue(action, defaults: defaults)
        FeedbackWatchStorage.enqueue(action, defaults: defaults)
        XCTAssertEqual(FeedbackWatchStorage.pendingActions(defaults: defaults), [action])

        FeedbackWatchStorage.markTransferAttempt(action.id, at: Date(), defaults: defaults)
        XCTAssertTrue(FeedbackWatchStorage.actionsReadyForTransfer(defaults: defaults).isEmpty)

        FeedbackWatchStorage.remove([action.id], defaults: defaults)
        XCTAssertTrue(FeedbackWatchStorage.pendingActions(defaults: defaults).isEmpty)
    }

    func testProjectionPrioritizesVerification() {
        let projection = FeedbackWatchProjection(prompts: [
            FeedbackWatchPrompt(id: "outcome", kind: .outcome, context: .work, title: "记录结果", detail: "实际发生了什么"),
            FeedbackWatchPrompt(id: "verify", kind: .verification, context: .learning, title: "验证调整", detail: "是否有效"),
        ], dueCount: 1, pendingCount: 2, upcomingCount: 1)
        FeedbackWatchStorage.saveProjection(projection, defaults: defaults)
        XCTAssertEqual(FeedbackWatchStorage.projection(defaults: defaults), projection)
        XCTAssertEqual(projection.primaryPrompt?.id, "verify")
        XCTAssertEqual(projection.dueCount, 1)
        XCTAssertEqual(projection.upcomingCount, 1)
    }

    func testOutboxRefusesNewWorkAtCapacityWithoutEvictingOldestAction() throws {
        let first = FeedbackWatchAction.signal(.blocked, context: .learning)
        XCTAssertEqual(FeedbackWatchStorage.tryEnqueue(first, defaults: defaults), .accepted)
        for index in 1..<500 {
            let action = FeedbackWatchAction(
                id: "capacity-\(index)",
                kind: .signal,
                loopID: "capacity-loop-\(index)",
                context: .work,
                value: FeedbackWatchSignalType.deviation.rawValue
            )
            XCTAssertEqual(FeedbackWatchStorage.tryEnqueue(action, defaults: defaults), .accepted)
        }
        let overflow = FeedbackWatchAction.signal(.surprise, context: .life)
        XCTAssertEqual(FeedbackWatchStorage.tryEnqueue(overflow, defaults: defaults), .full(limit: 500))
        let pending = FeedbackWatchStorage.pendingActions(defaults: defaults)
        XCTAssertEqual(pending.count, 500)
        XCTAssertEqual(pending.first, first)
        XCTAssertFalse(pending.contains(overflow))
    }

    func testRemoteConfigurationRequiresUnexpiredHTTPSCredential() {
        let future = ISO8601DateFormatter().string(from: Date().addingTimeInterval(3_600))
        XCTAssertTrue(FeedbackWatchRemoteConfiguration(
            baseURL: "https://feedback.example.com",
            token: "scoped",
            expiresAt: future
        ).isUsable)
        XCTAssertFalse(FeedbackWatchRemoteConfiguration(
            baseURL: "http://feedback.example.com",
            token: "scoped",
            expiresAt: future
        ).isUsable)
    }
}
