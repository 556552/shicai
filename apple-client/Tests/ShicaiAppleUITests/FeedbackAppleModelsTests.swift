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
        XCTAssertEqual(event["meta"]?["contentWithheld"]?.boolValue, true)
    }

    func testWatchVerificationWaitsForTheScheduledObservationWindow() throws {
        let state = scheduledVerificationState()
        let earlyAction = FeedbackWatchAction(
            id: "early-verification", kind: .verification, loopID: "due-loop", context: .work,
            value: "effective", occurredAt: try XCTUnwrap(feedbackDate("2026-08-02T09:00:00.000Z"))
        )

        XCTAssertThrowsError(try AppleFeedbackEventFactory.watchEvent(earlyAction, state: state)) { error in
            XCTAssertEqual(error.localizedDescription, "还没有到验证时间")
        }
    }

    func testWatchVerificationRecordsAuditableRetentionMetadataOnceDue() throws {
        let dueDate = try XCTUnwrap(feedbackDate("2026-08-08T09:00:00.000Z"))
        let event = try AppleFeedbackEventFactory.watchEvent(FeedbackWatchAction(
            id: "due-verification", kind: .verification, loopID: "due-loop", context: .work,
            value: "effective", occurredAt: dueDate
        ), state: scheduledVerificationState())

        XCTAssertEqual(event["meta"]?["countsTowardRetention"]?.boolValue, true)
        XCTAssertEqual(event["meta"]?["scheduledFor"]?.stringValue, "2026-08-08T09:00:00.000Z")
        XCTAssertEqual(event["meta"]?["verificationHorizonDays"]?.intValue, 7)
        XCTAssertEqual(event["meta"]?["nextVerificationHorizonDays"]?.intValue, 30)
    }

    func testHistoricalEarlyVerificationRemainsVisibleButDoesNotBecomeCompletedEvidence() throws {
        let state = scheduledVerificationState(additionalEvents: [.object([
            "context": .string("work"), "createdAt": .string("2026-08-02T09:00:00.000Z"),
            "id": .string("legacy-early"), "label": .string("延迟验证"), "loopId": .string("due-loop"),
            "meta": .object([
                "countsTowardRetention": .bool(true), "scheduledFor": .string("2026-08-08T09:00:00.000Z"),
                "training": .bool(true), "trainingStage": .string("verification"), "verificationHorizonDays": .number(7),
            ]),
            "phase": .string("reflection"), "source": .string("explicit"), "value": .string("effective"),
        ])])
        let record = try XCTUnwrap(state.records.first)

        XCTAssertNotNil(record.activeVerificationEvent)
        XCTAssertNil(record.completedVerificationEvent)
        XCTAssertEqual(record.status, "待验证")
        XCTAssertTrue(record.isDue(now: try XCTUnwrap(feedbackDate("2026-08-08T09:00:00.000Z"))))
    }

    func testWatchOutcomeIsOnlyAMarkerUntilIPhoneAddsObservableEvidence() throws {
        let prediction: JSONValue = .object([
            "context": .string("work"),
            "createdAt": .string("2026-08-01T08:00:00.000Z"),
            "id": .string("prediction"),
            "label": .string("反馈训练 · 行动前预测"),
            "loopId": .string("marker-loop"),
            "meta": .object([
                "confidence": .number(70),
                "goal": .string("验证结果证据"),
                "training": .bool(true),
                "trainingStage": .string("prediction"),
            ]),
            "note": .string("预计可以完成"),
            "phase": .string("intent"),
            "source": .string("explicit"),
            "value": .string("predicted"),
        ])
        let initial = AppleFeedbackState(.object(["events": .array([prediction])]))
        let marker = try AppleFeedbackEventFactory.watchEvent(FeedbackWatchAction(
            id: "watch-marker",
            kind: .outcome,
            loopID: "marker-loop",
            context: .work,
            value: "partial"
        ), state: initial)
        XCTAssertEqual(marker["meta"]?["trainingStage"]?.stringValue, "result_marker")

        let marked = AppleFeedbackState(.object(["events": .array([prediction, marker])]))
        let record = try XCTUnwrap(marked.records.first)
        XCTAssertTrue(record.hasQuickOutcomeMarker)
        XCTAssertEqual(record.status, "待补充结果证据")
        XCTAssertEqual(record.outcome, "partial")
        XCTAssertNil(marked.watchProjection().primaryPrompt)
    }

    func testTrainingExperienceRemainsInTraceableHistoryWithoutCreatingALoop() {
        let experience = AppleFeedbackEventFactory.experience(
            target: "reminder",
            value: "unhelpful",
            reason: "too-early"
        )
        let state = AppleFeedbackState(.object(["events": .array([experience])]))
        XCTAssertTrue(state.records.isEmpty)
        XCTAssertEqual(state.experiences.count, 1)
        XCTAssertEqual(state.experiences[0].meta.string("reason"), "too-early")
    }

    func testPersonalExperimentMetadataRemainsAttachedToTheEvidenceChain() throws {
        let prediction = AppleFeedbackEventFactory.prediction(
            loopID: "experiment-loop",
            context: .work,
            title: "先写完成标准",
            prediction: "预计用时下降",
            confidence: 70,
            experimentID: "完成标准实验",
            experimentCondition: "intervention",
            metricName: "用时分钟"
        )
        let initial = AppleFeedbackState(.object(["events": .array([prediction])]))
        let record = try XCTUnwrap(initial.records.first)
        let result = AppleFeedbackEventFactory.outcome(record, value: "achieved", note: "实际完成", metricValue: 18)
        let completed = AppleFeedbackState(.object(["events": .array([prediction, result])]))
        let completedRecord = try XCTUnwrap(completed.records.first)
        XCTAssertEqual(completedRecord.experimentID, "完成标准实验")
        XCTAssertEqual(completedRecord.experimentCondition, "intervention")
        XCTAssertEqual(completedRecord.metricName, "用时分钟")
        XCTAssertEqual(completedRecord.metricValue, 18)
    }
}

private func scheduledVerificationState(additionalEvents: [JSONValue] = []) -> AppleFeedbackState {
    let events: [JSONValue] = [
        .object([
            "context": .string("work"), "createdAt": .string("2026-08-01T08:00:00.000Z"),
            "id": .string("prediction"), "label": .string("预测"), "loopId": .string("due-loop"),
            "meta": .object(["training": .bool(true), "trainingStage": .string("prediction")]),
            "phase": .string("intent"), "source": .string("explicit"), "value": .string("predicted"),
        ]),
        .object([
            "context": .string("work"), "createdAt": .string("2026-08-01T09:00:00.000Z"),
            "id": .string("adjustment"), "label": .string("调整"), "loopId": .string("due-loop"),
            "meta": .object([
                "followUpAt": .string("2026-08-08T09:00:00.000Z"), "followUpDays": .number(7),
                "training": .bool(true), "trainingStage": .string("adjustment"),
            ]),
            "phase": .string("action"), "source": .string("explicit"), "value": .string("adjusted"),
        ]),
    ] + additionalEvents
    return AppleFeedbackState(.object(["events": .array(events)]))
}
