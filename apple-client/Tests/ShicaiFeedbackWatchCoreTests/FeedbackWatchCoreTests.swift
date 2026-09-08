import XCTest
@testable import ShicaiFeedbackWatchCore
#if canImport(Security)
import Security
#endif

final class FeedbackWatchCoreTests: XCTestCase {
    private var defaults: UserDefaults!
    private var suiteName = ""

    override func setUp() {
        super.setUp()
        suiteName = "feedback-watch-tests-\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suiteName)
    }

    override func tearDown() {
        FeedbackWatchStorage.outboxDirectoryOverride = nil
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

    func testReadyActionsStayWithinServerBatchContract() {
        for index in 0..<250 {
            let action = FeedbackWatchAction(
                id: "batch-\(index)",
                kind: .signal,
                loopID: "batch-loop-\(index)",
                context: .work,
                value: FeedbackWatchSignalType.deviation.rawValue
            )
            XCTAssertEqual(FeedbackWatchStorage.tryEnqueue(action, defaults: defaults), .accepted)
        }
        let ready = FeedbackWatchStorage.actionsReadyForTransfer(defaults: defaults)
        XCTAssertEqual(ready.count, FeedbackWatchStorage.maximumTransferBatchSize)
        XCTAssertEqual(ready.first?.id, "batch-0")
        XCTAssertEqual(ready.last?.id, "batch-199")
        XCTAssertEqual(
            FeedbackWatchStorage.actionsReadyForTransfer(maximumCount: 1_000, defaults: defaults).count,
            FeedbackWatchStorage.maximumTransferBatchSize
        )
    }

    func testBatchTransferAttemptUpdatesAllSelectedActionsTogether() {
        let actions = (0..<3).map { index in
            FeedbackWatchAction(
                id: "attempt-\(index)",
                kind: .signal,
                loopID: "attempt-loop-\(index)",
                context: .work,
                value: FeedbackWatchSignalType.deviation.rawValue
            )
        }
        actions.forEach { XCTAssertEqual(FeedbackWatchStorage.tryEnqueue($0, defaults: defaults), .accepted) }
        let attemptedAt = Date(timeIntervalSince1970: 1_700_000_000)

        FeedbackWatchStorage.markTransferAttempts(actions.prefix(2).map(\.id), at: attemptedAt, defaults: defaults)

        XCTAssertEqual(
            FeedbackWatchStorage.actionsReadyForTransfer(now: attemptedAt.addingTimeInterval(1), defaults: defaults),
            [actions[2]]
        )
        XCTAssertEqual(FeedbackWatchStorage.diagnostics(defaults: defaults).retryCount, 2)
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

    #if canImport(Security)
    func testConcurrentCredentialAddConflictRetriesLatestUpdate() {
        let adapter = FeedbackWatchCredentialAdapterStub(
            updateStatuses: [errSecItemNotFound, errSecSuccess],
            addStatus: errSecDuplicateItem
        )
        let configuration = FeedbackWatchRemoteConfiguration(
            baseURL: "https://feedback.example.com",
            token: "latest-token",
            expiresAt: ISO8601DateFormatter().string(from: Date().addingTimeInterval(3_600))
        )

        XCTAssertTrue(FeedbackWatchRemoteCredentialStore.save(configuration, adapter: adapter))
        XCTAssertEqual(adapter.calls, [.update, .add, .update])
        XCTAssertEqual(adapter.savedConfiguration?.token, "latest-token")
    }

    func testCredentialUpdateFailureDoesNotAttemptDestructiveReplacement() {
        let adapter = FeedbackWatchCredentialAdapterStub(updateStatuses: [errSecInteractionNotAllowed])
        let configuration = FeedbackWatchRemoteConfiguration(
            baseURL: "https://feedback.example.com",
            token: "preserved-token",
            expiresAt: ISO8601DateFormatter().string(from: Date().addingTimeInterval(3_600))
        )

        XCTAssertFalse(FeedbackWatchRemoteCredentialStore.save(configuration, adapter: adapter))
        XCTAssertEqual(adapter.calls, [.update])
    }
    #endif

    func testOutboxDiagnosticsAndManualRetryPreservePendingAction() {
        let action = FeedbackWatchAction(
            id: "diagnostic-action",
            kind: .signal,
            loopID: "diagnostic-loop",
            context: .work,
            value: FeedbackWatchSignalType.blocked.rawValue,
            occurredAt: Date(timeIntervalSince1970: 1_700_000_000)
        )
        XCTAssertEqual(FeedbackWatchStorage.tryEnqueue(action, defaults: defaults), .accepted)
        FeedbackWatchStorage.markTransferAttempt(action.id, at: Date(timeIntervalSince1970: 1_700_000_100), defaults: defaults)
        let diagnostics = FeedbackWatchStorage.diagnostics(defaults: defaults)
        XCTAssertEqual(diagnostics.pendingCount, 1)
        XCTAssertEqual(diagnostics.retryCount, 1)
        XCTAssertEqual(diagnostics.oldestPendingAt, action.occurredAt)

        FeedbackWatchStorage.resetTransferCooldowns(defaults: defaults)
        XCTAssertEqual(FeedbackWatchStorage.actionsReadyForTransfer(defaults: defaults), [action])
    }

    func testProjectionCarriesIndependentReminderPolicy() throws {
        let reminder = FeedbackWatchPrompt(
            id: "reminder-loop",
            kind: .verification,
            context: .life,
            title: "晚间复盘",
            detail: "验证调整",
            dueAt: "2026-08-08T12:00:00.000Z"
        )
        let projection = FeedbackWatchProjection(
            quietHoursEnd: 7,
            quietHoursStart: 21,
            reminderPrompt: reminder
        )
        let decoded = try JSONDecoder().decode(
            FeedbackWatchProjection.self,
            from: JSONEncoder().encode(projection)
        )
        XCTAssertEqual(decoded.reminderPrompt, reminder)
        XCTAssertEqual(decoded.quietHoursStart, 21)
        XCTAssertEqual(decoded.quietHoursEnd, 7)
    }

    func testOutboxEnvelopeRoundTripKeepsActionsAcrossOneHundredReencodes() throws {
        var actions = [
            FeedbackWatchAction(
                id: "round-trip-1",
                kind: .signal,
                loopID: "round-trip-loop",
                context: .work,
                value: FeedbackWatchSignalType.blocked.rawValue,
                note: "校验字节而不是再编码",
                occurredAt: Date(timeIntervalSince1970: 1_700_000_000)
            ),
            FeedbackWatchAction.signal(.surprise, context: .life),
        ]
        var data = try FeedbackWatchStorage.encodeOutboxEnvelopeForTesting(actions)
        for _ in 0..<100 {
            let decoded = try XCTUnwrap(FeedbackWatchStorage.decodeOutboxEnvelopeForTesting(data))
            XCTAssertEqual(decoded, actions)
            data = try FeedbackWatchStorage.encodeOutboxEnvelopeForTesting(decoded)
            actions = decoded
        }
        XCTAssertEqual(try XCTUnwrap(FeedbackWatchStorage.decodeOutboxEnvelopeForTesting(data)), actions)
    }

    func testCorruptPrimaryAndBackupDoNotClearOutbox() {
        let primary = Data("not-json-primary".utf8)
        let backup = Data("<html>broken</html>".utf8)
        XCTAssertNil(FeedbackWatchStorage.resolveOutboxSourcesForTesting(primary: primary, backup: backup, defaults: defaults))
        XCTAssertEqual(defaults.integer(forKey: FeedbackWatchStorage.decodeFailureCountKey), 1)
        XCTAssertNil(FeedbackWatchStorage.resolveOutboxSourcesForTesting(primary: primary, backup: backup, defaults: defaults))
        XCTAssertEqual(defaults.integer(forKey: FeedbackWatchStorage.decodeFailureCountKey), 2)
        XCTAssertTrue(FeedbackWatchStorage.pendingActions(defaults: defaults).isEmpty)
    }

    func testNextTransferEligibleAtUsesEarliestCooldown() {
        let first = FeedbackWatchAction(
            id: "cooldown-1",
            kind: .signal,
            loopID: "cooldown-loop-1",
            context: .work,
            value: FeedbackWatchSignalType.blocked.rawValue
        )
        let second = FeedbackWatchAction(
            id: "cooldown-2",
            kind: .signal,
            loopID: "cooldown-loop-2",
            context: .work,
            value: FeedbackWatchSignalType.deviation.rawValue
        )
        XCTAssertEqual(FeedbackWatchStorage.tryEnqueue(first, defaults: defaults), .accepted)
        XCTAssertEqual(FeedbackWatchStorage.tryEnqueue(second, defaults: defaults), .accepted)
        let attemptedAt = Date(timeIntervalSince1970: 1_700_000_000)
        FeedbackWatchStorage.markTransferAttempt(first.id, at: attemptedAt, defaults: defaults)
        let eligible = FeedbackWatchStorage.nextTransferEligibleAt(now: attemptedAt.addingTimeInterval(1), defaults: defaults)
        XCTAssertEqual(eligible, attemptedAt.addingTimeInterval(1))
        FeedbackWatchStorage.markTransferAttempt(second.id, at: attemptedAt, defaults: defaults)
        let waiting = FeedbackWatchStorage.nextTransferEligibleAt(
            now: attemptedAt.addingTimeInterval(1),
            minimumCooldown: 15,
            defaults: defaults
        )
        XCTAssertEqual(waiting, attemptedAt.addingTimeInterval(15))
    }

    func testDirectSyncRedirectPolicyRejectsTokenExfiltration() throws {
        let origin = try XCTUnwrap(URL(string: "https://feedback.example.com"))
        XCTAssertTrue(FeedbackWatchSameOriginRedirectDelegate.sameOrigin(
            try XCTUnwrap(URL(string: "https://feedback.example.com/api/next")),
            origin
        ))
        XCTAssertFalse(FeedbackWatchSameOriginRedirectDelegate.sameOrigin(
            try XCTUnwrap(URL(string: "https://attacker.example/api/next")),
            origin
        ))
        XCTAssertFalse(FeedbackWatchSameOriginRedirectDelegate.sameOrigin(
            try XCTUnwrap(URL(string: "http://feedback.example.com/api/next")),
            origin
        ))
    }

    func testOutboxEnvelopeChecksumStaysStableAcrossRoundTrips() throws {
        var actions = [
            FeedbackWatchAction(
                id: "checksum-stable-1",
                kind: .signal,
                loopID: "checksum-loop",
                context: .work,
                value: FeedbackWatchSignalType.blocked.rawValue,
                note: "校验已写入的 payload 字节",
                occurredAt: Date(timeIntervalSince1970: 1_700_000_000)
            ),
            FeedbackWatchAction.signal(.surprise, context: .life),
        ]
        var data = try FeedbackWatchStorage.encodeOutboxEnvelopeForTesting(actions)
        for _ in 0..<50 {
            let decoded = try XCTUnwrap(FeedbackWatchStorage.decodeOutboxEnvelopeForTesting(data))
            XCTAssertEqual(decoded, actions)
            data = try FeedbackWatchStorage.encodeOutboxEnvelopeForTesting(decoded)
            actions = decoded
        }
        XCTAssertEqual(try XCTUnwrap(FeedbackWatchStorage.decodeOutboxEnvelopeForTesting(data)), actions)
    }

    func testCorruptPrimaryAndBackupOutboxDoesNotResetQueue() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("watch-outbox-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        FeedbackWatchStorage.outboxDirectoryOverride = directory
        defer {
            FeedbackWatchStorage.outboxDirectoryOverride = nil
            try? FileManager.default.removeItem(at: directory)
        }
        let garbage = Data("not-json-primary".utf8)
        let primary = directory.appendingPathComponent("feedback-watch-outbox-v2.json")
        let backup = directory.appendingPathComponent("feedback-watch-outbox-v2.backup.json")
        try garbage.write(to: primary)
        try Data("<html>broken</html>".utf8).write(to: backup)
        XCTAssertNil(FeedbackWatchStorage.resolveOutboxSourcesForTesting(
            primary: garbage,
            backup: Data("<html>broken</html>".utf8),
            defaults: defaults
        ))
        XCTAssertGreaterThan(FeedbackWatchStorage.diagnostics(defaults: defaults).decodeFailureCount, 0)
        let action = FeedbackWatchAction.signal(.blocked, context: .work)
        XCTAssertEqual(
            FeedbackWatchStorage.tryEnqueue(action, defaults: FeedbackWatchStorage.sharedDefaults),
            .storageUnavailable
        )
        XCTAssertEqual(try Data(contentsOf: primary), garbage)
        XCTAssertEqual(try Data(contentsOf: backup), Data("<html>broken</html>".utf8))
        XCTAssertTrue(FeedbackWatchStorage.pendingActions(defaults: defaults).isEmpty)
    }
}

#if canImport(Security)
private final class FeedbackWatchCredentialAdapterStub: FeedbackWatchCredentialStoreAdapter {
    enum Call: Equatable { case copy, update, add }

    private var updateStatuses: [OSStatus]
    private let addStatus: OSStatus
    private(set) var calls: [Call] = []
    private(set) var savedConfiguration: FeedbackWatchRemoteConfiguration?

    init(updateStatuses: [OSStatus], addStatus: OSStatus = errSecSuccess) {
        self.updateStatuses = updateStatuses
        self.addStatus = addStatus
    }

    func copyMatching(_ query: [String: Any]) -> (status: OSStatus, data: Data?) {
        calls.append(.copy)
        return (errSecItemNotFound, nil)
    }

    func update(_ query: [String: Any], attributes: [String: Any]) -> OSStatus {
        calls.append(.update)
        capture(attributes)
        return updateStatuses.count > 1 ? updateStatuses.removeFirst() : updateStatuses[0]
    }

    func add(_ attributes: [String: Any]) -> OSStatus {
        calls.append(.add)
        capture(attributes)
        return addStatus
    }

    private func capture(_ attributes: [String: Any]) {
        guard let data = attributes[kSecValueData as String] as? Data else { return }
        savedConfiguration = try? JSONDecoder().decode(FeedbackWatchRemoteConfiguration.self, from: data)
    }
}
#endif
