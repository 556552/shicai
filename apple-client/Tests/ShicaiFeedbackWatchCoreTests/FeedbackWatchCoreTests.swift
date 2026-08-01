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
        ], pendingCount: 2)
        FeedbackWatchStorage.saveProjection(projection, defaults: defaults)
        XCTAssertEqual(FeedbackWatchStorage.projection(defaults: defaults), projection)
        XCTAssertEqual(projection.primaryPrompt?.id, "verify")
    }
}
