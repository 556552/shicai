import ShicaiFeedbackWatchCore
import XCTest
@testable import ShicaiAppleUI

final class FeedbackAppleModelsTests: XCTestCase {
    func testWatchSignalBecomesAResumableDraftWithoutInventingAPrediction() throws {
        let state = AppleFeedbackState(.object([
            "events": .array([.object([
                "context": .string("learning"),
                "createdAt": .string("2026-08-01T08:00:00.000Z"),
                "id": .string("watch-signal-1"),
                "label": .string("反馈训练 · 捕捉信号"),
                "loopId": .string("watch-loop-1"),
                "meta": .object([
                    "goal": .string("手表捕捉 · 卡住了"),
                    "training": .bool(true),
                    "trainingStage": .string("signal"),
                ]),
                "note": .string("读懂了但还不能复述"),
                "phase": .string("intent"),
                "value": .string("captured"),
            ])]),
        ]))

        let record = try XCTUnwrap(state.records.first)
        XCTAssertEqual(record.context, .learning)
        XCTAssertEqual(record.status, "待补充预测")
        XCTAssertEqual(record.signal, "读懂了但还不能复述")
        XCTAssertNil(record.predictionEvent)
        XCTAssertNil(state.watchProjection().primaryPrompt)
    }

    func testSensitiveWatchCaptureRedactsTheNewEventBody() throws {
        let state = AppleFeedbackState(.object([
            "settings": .object(["sensitiveMode": .bool(true)]),
        ]))
        let action = FeedbackWatchAction(
            id: "watch-signal-private",
            kind: .signal,
            loopID: "watch-loop-private",
            context: .work,
            value: FeedbackWatchSignalType.opportunity.rawValue,
            note: "不应进入事件正文",
            occurredAt: Date(timeIntervalSince1970: 1_700_000_000)
        )

        let event = try AppleFeedbackEventFactory.watchEvent(action, state: state)
        XCTAssertNil(event["note"])
        XCTAssertEqual(event["meta"]?["goal"]?.stringValue, "私密训练")
    }
}
