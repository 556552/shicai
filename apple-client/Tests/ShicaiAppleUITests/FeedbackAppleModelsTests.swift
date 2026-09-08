import ShicaiFeedbackWatchCore
import UserNotifications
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
        XCTAssertEqual(event["meta"]?["nextFollowUpAt"]?.stringValue, "2026-08-31T09:00:00.000Z")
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

    func testFeedbackStateConstructionMicrobenchmarkIsNotAnAppFrameBudget() {
        // 微基准仅用于回归观察，不是发布 App 帧预算。
        let events = (0..<80).map { index -> JSONValue in
            .object([
                "context": .string("work"),
                "createdAt": .string("2026-08-01T08:00:00.000Z"),
                "id": .string("bench-\(index)"),
                "label": .string("基准"),
                "loopId": .string("loop-\(index / 4)"),
                "meta": .object(["training": .bool(true), "trainingStage": .string("prediction"), "goal": .string("目标")]),
                "phase": .string("intent"),
                "value": .string("predicted"),
            ])
        }
        measure {
            _ = AppleFeedbackState(.object(["events": .array(events)]))
        }
    }

    func testNotificationVerificationOutboxIsIdempotentByActionID() {
        let suite = "feedback-notification-outbox-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let action = FeedbackNotificationVerificationAction(actionID: "iphone-notification-a-loop-effective", loopID: "loop", value: "effective")
        FeedbackNotificationScheduler.persistPendingVerification(action, defaults: defaults)
        FeedbackNotificationScheduler.persistPendingVerification(action, defaults: defaults)
        XCTAssertEqual(FeedbackNotificationScheduler.pendingVerificationActions(defaults: defaults).map(\.actionID), [action.actionID])
        FeedbackNotificationScheduler.acknowledgePendingVerification(actionID: action.actionID, defaults: defaults)
        XCTAssertTrue(FeedbackNotificationScheduler.pendingVerificationActions(defaults: defaults).isEmpty)
    }
}

final class NotificationSchedulerTests: XCTestCase {
    func testNotificationCoordinatorKeepsOnlyTheLatestWaitingOperation() async throws {
        let synchronization = NotificationSynchronizationCoordinator()
        let acquiredFirst = await synchronization.acquire()
        let first = try XCTUnwrap(acquiredFirst)
        XCTAssertEqual(first, 1)

        let secondTask = Task { await synchronization.acquire() }
        let reachedSecond = await waitForGeneration(2, in: synchronization)
        XCTAssertTrue(reachedSecond)
        let thirdTask = Task { await synchronization.acquire() }
        let reachedThird = await waitForGeneration(3, in: synchronization)
        XCTAssertTrue(reachedThird)

        let second = await secondTask.value
        XCTAssertNil(second)
        await synchronization.release()
        let third = await thirdTask.value
        XCTAssertEqual(third, 3)
        await synchronization.release()
    }

    func testMemoryDisableWinsWhenAnOlderAuthorizationQueryFinishesLater() async throws {
        let authorizationStarted = expectation(description: "旧复习提醒开始查询授权")
        let center = SuspendedNotificationSchedulingCenter(
            suspension: .authorization,
            operationStarted: authorizationStarted
        )
        let synchronization = NotificationSynchronizationCoordinator()
        let suiteName = "NotificationSchedulerTests.memory.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }
        let scheduler = MemoryNotificationScheduler(
            center: center,
            defaults: defaults,
            synchronization: synchronization
        )
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let enabled = memorySnapshot(notificationsEnabled: true)
        let disabled = memorySnapshot(notificationsEnabled: false)

        let olderTask = Task { await scheduler.synchronize(enabled, now: now) }
        await fulfillment(of: [authorizationStarted], timeout: 1)
        let newerTaskStarted = expectation(description: "禁用同步已调用")
        let newerTask = Task {
            newerTaskStarted.fulfill()
            await scheduler.synchronize(disabled, now: now)
        }
        await fulfillment(of: [newerTaskStarted], timeout: 1)
        let wasSuperseded = await waitForGeneration(2, in: synchronization)
        XCTAssertTrue(wasSuperseded)
        await center.resumeOperation()
        await olderTask.value
        await newerTask.value

        let pendingIdentifiers = await center.pendingIdentifiers()
        let addedIdentifiers = await center.addedIdentifiers()
        XCTAssertTrue(addedIdentifiers.isEmpty)
        XCTAssertTrue(pendingIdentifiers.isEmpty)
        XCTAssertNil(defaults.string(forKey: "apple.memoryNotificationScheduledKey"))
    }

    func testFeedbackDisableWinsWhenAnOlderReminderAddFinishesLater() async {
        let addStarted = expectation(description: "旧反馈提醒开始登记")
        let center = SuspendedNotificationSchedulingCenter(suspension: .add, operationStarted: addStarted)
        let synchronization = NotificationSynchronizationCoordinator()
        let scheduler = FeedbackNotificationScheduler(center: center, synchronization: synchronization)
        let now = Date(timeIntervalSince1970: 1_775_203_200)
        var enabled = scheduledVerificationState()
        enabled.settings.enabled = true
        enabled.settings.adaptiveInterventionsEnabled = true
        enabled.settings.trainingReminders = true
        var disabled = enabled
        disabled.settings.trainingReminders = false

        let olderTask = Task { await scheduler.synchronize(enabled, now: now) }
        await fulfillment(of: [addStarted], timeout: 1)
        let newerTaskStarted = expectation(description: "反馈禁用同步已调用")
        let newerTask = Task {
            newerTaskStarted.fulfill()
            return await scheduler.synchronize(disabled, now: now)
        }
        await fulfillment(of: [newerTaskStarted], timeout: 1)
        let wasSuperseded = await waitForGeneration(2, in: synchronization)
        XCTAssertTrue(wasSuperseded)
        await center.resumeOperation()
        let olderLease = await olderTask.value
        _ = await newerTask.value

        let pendingIdentifiers = await center.pendingIdentifiers()
        let addedIdentifiers = await center.addedIdentifiers()
        XCTAssertEqual(addedIdentifiers, ["shicai.feedback-verification"])
        XCTAssertTrue(pendingIdentifiers.isEmpty)
        XCTAssertNil(olderLease)
    }

    func testMemoryEnableRebuildsReminderAfterOlderRemovalFinishesLater() async throws {
        let removalStarted = expectation(description: "旧复习提醒开始删除")
        let center = SuspendedNotificationSchedulingCenter(
            suspension: .remove,
            operationStarted: removalStarted
        )
        let synchronization = NotificationSynchronizationCoordinator()
        let suiteName = "NotificationSchedulerTests.memory-removal.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }
        let scheduler = MemoryNotificationScheduler(
            center: center,
            defaults: defaults,
            synchronization: synchronization
        )
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        defaults.set("daily:\(localDayKey(now))", forKey: "apple.memoryNotificationScheduledKey")

        let olderTask = Task { await scheduler.synchronize(memorySnapshot(notificationsEnabled: false), now: now) }
        await fulfillment(of: [removalStarted], timeout: 1)
        let newerTask = Task { await scheduler.synchronize(memorySnapshot(notificationsEnabled: true), now: now) }
        let wasSuperseded = await waitForGeneration(2, in: synchronization)
        XCTAssertTrue(wasSuperseded)
        await center.resumeOperation()
        await olderTask.value
        await newerTask.value

        let pendingIdentifiers = await center.pendingIdentifiers()
        let addedIdentifiers = await center.addedIdentifiers()
        XCTAssertEqual(addedIdentifiers, ["shicai.memory-reminder"])
        XCTAssertEqual(pendingIdentifiers, Set(["shicai.memory-reminder"]))
        XCTAssertNotNil(defaults.string(forKey: "apple.memoryNotificationScheduledKey"))
    }

    private func memorySnapshot(notificationsEnabled: Bool) -> WorkspaceSnapshot {
        WorkspaceSnapshot(.object([
            "settings": .object([
                "memoryAppleNotificationsEnabled": .bool(notificationsEnabled),
                "memoryEnabled": .bool(true),
            ]),
            "memory": .object([
                "summary": .object(["dueCount": .number(1)]),
            ]),
        ]))
    }

    private func waitForGeneration(
        _ generation: UInt64,
        in synchronization: NotificationSynchronizationCoordinator
    ) async -> Bool {
        for _ in 0..<10_000 {
            if await synchronization.currentGeneration() >= generation { return true }
            await Task.yield()
        }
        return false
    }

    private func localDayKey(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.calendar = .current
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }
}

private enum NotificationSchedulingSuspension: Equatable {
    case authorization
    case add
    case remove
}

private actor SuspendedNotificationSchedulingCenter: NotificationSchedulingCenter {
    private let suspension: NotificationSchedulingSuspension
    private let operationStarted: XCTestExpectation
    private var operationContinuation: CheckedContinuation<Void, Never>?
    private var didSuspend = false
    private var added: [String] = []
    private var pending: Set<String> = []

    init(suspension: NotificationSchedulingSuspension, operationStarted: XCTestExpectation) {
        self.suspension = suspension
        self.operationStarted = operationStarted
    }

    func authorizationStatus() async -> UNAuthorizationStatus {
        if suspension == .authorization, !didSuspend { await suspendOperation() }
        return .authorized
    }

    func requestAuthorization(options: UNAuthorizationOptions) async throws -> Bool {
        true
    }

    func removePendingNotificationRequests(withIdentifiers identifiers: [String]) async {
        if suspension == .remove, !didSuspend { await suspendOperation() }
        pending.subtract(identifiers)
    }

    func add(_ request: UNNotificationRequest) async throws {
        if suspension == .add, !didSuspend { await suspendOperation() }
        added.append(request.identifier)
        pending.insert(request.identifier)
    }

    func resumeOperation() {
        let continuation = operationContinuation
        operationContinuation = nil
        continuation?.resume()
    }

    private func suspendOperation() async {
        didSuspend = true
        await withCheckedContinuation { continuation in
            operationContinuation = continuation
            operationStarted.fulfill()
        }
    }

    func pendingIdentifiers() -> Set<String> {
        pending
    }

    func addedIdentifiers() -> [String] {
        added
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
