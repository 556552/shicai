import Foundation
import XCTest
@testable import ShicaiAppleUI

final class NativePerformanceTests: XCTestCase {
    private func event(_ id: String, loop: String = "loop", stage: String = "prediction", date: String = "2026-10-01T12:00:00.000Z", meta: [String: JSONValue] = [:], value: String = "effective") -> JSONValue {
        var fields: [String: JSONValue] = ["training": .bool(true), "trainingStage": .string(stage)]
        fields.merge(meta) { _, new in new }
        return .object(["id": .string(id), "loopId": .string(loop), "createdAt": .string(date), "value": .string(value), "meta": .object(fields)])
    }

    func testCachedVerificationMatchesOriginalDateAlgorithmAcrossMetadataVariants() throws {
        for index in 0..<180 {
            let horizon = [0, 1, 7, 30][index % 4]
            let date = ["2026-10-01T12:00:00Z", "2026-10-08T11:54:59.000Z", "2026-10-08T11:55:00.000Z", "2026-11-10T12:00:00.000Z"][index % 4]
            var meta: [String: JSONValue] = ["verificationHorizonDays": .number(Double(horizon)), "countsTowardRetention": .bool(index % 7 != 0)]
            if index % 3 == 0 { meta["scheduledFor"] = .string("2026-10-08T12:00:00.000Z") }
            if index % 5 == 0 { meta["scheduledFor"] = .string("invalid") }
            if index % 6 == 0 { meta["nextFollowUpAt"] = .string("2026-11-01T12:00:00.000Z") }
            let state = AppleFeedbackState(.object(["events": .array([
                event("prediction"), event("adjustment", stage: "adjustment", meta: ["followUpAt": .string("2026-10-08T12:00:00.000Z")]),
                event("verification", stage: "verification", date: date, meta: meta),
            ])]))
            let record = try XCTUnwrap(state.records.first)
            let original = originalCompletedVerification(record)
            XCTAssertEqual(record.completedVerificationEvent?.id, original?.id, "sample \(index)")
            XCTAssertEqual(record.verificationValue, original?.value ?? "")
            XCTAssertEqual(state.statistics.ongoing, record.hasCompletedFollowUp ? 0 : 1)
        }
    }

    // 改造前算法原样作为差分参照，日期边界与无效 scheduledFor 的回退不能改变。
    private func originalCompletedVerification(_ record: AppleFeedbackRecord) -> AppleFeedbackEvent? {
        guard let event = record.activeVerificationEvent, event.meta.bool("countsTowardRetention", default: true) else { return nil }
        let horizonDays = event.meta.int("verificationHorizonDays")
        guard horizonDays > 0 else { return event }
        let scheduledDate = event.meta["scheduledFor"]?.stringValue.flatMap(feedbackDate)
            ?? record.adjustmentEvent.flatMap { adjustment in feedbackDate(adjustment.createdAt)?.addingTimeInterval(Double(horizonDays) * 86_400) }
        guard let eventDate = feedbackDate(event.createdAt), let scheduledDate, eventDate >= scheduledDate.addingTimeInterval(-300) else { return nil }
        return event
    }

    func testOnlyPartialVerificationsDoNotIndexBeyondDecisiveScores() {
        let events = (0..<10).flatMap { index in [event("p\(index)", loop: "l\(index)"), event("v\(index)", loop: "l\(index)", stage: "verification", value: "partial")] }
        let state = AppleFeedbackState(.object(["events": .array(events)]))
        XCTAssertEqual(state.statistics.decisive, 0)
        XCTAssertTrue(state.statistics.evidenceDescription.contains("部分有效 10 次"))
    }

    func testFeedbackDeltaMergesDeduplicatesDeletesResetsAndAppliesRetention() {
        var cache = FeedbackStateAccumulator(maximumEvents: 5)
        let now = Date(timeIntervalSince1970: 1_793_491_200)
        let first = cache.apply(.object(["cursor": .number(1), "events": .array([event("one")])]), requestedCursor: 0, now: now)
        XCTAssertEqual(first.records.count, 1)
        let second = cache.apply(.object(["cursor": .number(2), "events": .array([event("two", loop: "second")])]), requestedCursor: 1, now: now)
        XCTAssertEqual(Set(second.records.map(\.id)), ["loop", "second"])
        let duplicate = cache.apply(.object(["cursor": .number(2), "events": .array([event("two", loop: "second")])]), requestedCursor: 2, now: now)
        XCTAssertEqual(duplicate, second)
        let removed = cache.apply(.object(["cursor": .number(3), "events": .array([event("deleted", meta: ["deleted": .bool(true)], value: "training-deleted")])]), requestedCursor: 2, now: now)
        XCTAssertEqual(removed.records.map(\.id), ["second"])
        let cleared = cache.apply(.object(["cursor": .number(4), "clearedAt": .string("2026-10-02T00:00:00Z"), "events": .array([])]), requestedCursor: 3, now: now)
        XCTAssertTrue(cleared.records.isEmpty)
        let reset = cache.apply(.object(["cursor": .number(5), "reset": .bool(true), "events": .array([event("new", loop: "new")])]), requestedCursor: 4, now: now)
        XCTAssertEqual(reset.records.map(\.id), ["new"])
        let expired = cache.apply(.object(["cursor": .number(5), "events": .array([]), "settings": .object(["retentionDays": .number(1)])]), requestedCursor: 5, now: now)
        XCTAssertTrue(expired.records.isEmpty)
    }

    func testDocumentPagesCoverEveryElementAndRevealDeepTargets() {
        for count in [0, 1, 99, 100, 101, 3000] {
            let ranges = (0..<max(1, (count + 99) / 100)).map { libraryNativePageRange(count: count, pageSize: 100, page: $0) }
            XCTAssertEqual(ranges.flatMap(Array.init), Array(0..<count))
            XCTAssertTrue(ranges.allSatisfy { $0.count <= 100 })
        }
        XCTAssertEqual(libraryNativeTargetIndex("node-0-250-2-1|line:752|2", container: "node-0"), 250)
        XCTAssertEqual(libraryNativeTargetIndex("node-0-250-2-1|line:752|2", container: "node-0-250"), 2)
        XCTAssertNil(libraryNativeTargetIndex("node-01-5", container: "node-0"))
    }

    @MainActor
    func testConcurrentMediaRequestsShareOneLoadAndOneCancelledWaiterDoesNotCancelPeers() async throws {
        var calls = 0
        let started = expectation(description: "shared request started")
        let media = GenerationPresentationMedia(loadAssets: { _ in [] }, loadResource: { _ in
            calls += 1
            if calls == 1 { started.fulfill() }
            try await Task.sleep(nanoseconds: 100_000_000)
            return Data([1, 2, 3])
        })
        let asset = MaterialAsset(.object(["id": .number(1), "url": .string("/same.png")]))
        let tasks = (0..<8).map { _ in Task { try await media.data(for: asset) } }
        await fulfillment(of: [started], timeout: 2)
        tasks[0].cancel()
        do { _ = try await tasks[0].value; XCTFail("cancelled waiter returned a value") } catch is CancellationError { }
        for task in tasks.dropFirst() { let bytes = try await task.value; XCTAssertEqual(bytes, Data([1, 2, 3])) }
        XCTAssertEqual(calls, 1)
        _ = try await media.data(for: asset)
        XCTAssertEqual(calls, 1)
    }

    @MainActor
    func testLastMediaWaiterCancelsUnderlyingRequestAndRetryStartsFresh() async throws {
        let started = expectation(description: "request started")
        let cancelled = expectation(description: "underlying request cancelled")
        var calls = 0
        let media = GenerationPresentationMedia(loadAssets: { _ in [] }, loadResource: { _ in
            calls += 1
            if calls == 1 {
                started.fulfill()
                do { try await Task.sleep(nanoseconds: 10_000_000_000) }
                catch { cancelled.fulfill(); throw error }
            }
            return Data([2])
        })
        let asset = MaterialAsset(.object(["id": .number(1), "url": .string("/same.png")]))
        let task = Task { try await media.data(for: asset) }
        await fulfillment(of: [started], timeout: 2)
        task.cancel()
        _ = try? await task.value
        await fulfillment(of: [cancelled], timeout: 2)
        let result = try await media.data(for: asset)
        XCTAssertEqual(result, Data([2]))
        XCTAssertEqual(calls, 2)
    }

    func testArchiveBudgetRejectsBeforeAccumulatingAnotherPageAndPreservesIntegrity() async throws {
        let budget = FeedbackArchiveBudget(maximumBytes: 4096, maximumEvents: 2)
        let buffer = FeedbackArchiveBuffer(budget: budget)
        let page: JSONValue = .object(["events": .array([event("one"), event("two")])])
        try await buffer.append(page)
        do { try await buffer.append(page); XCTFail("event budget not enforced") } catch ArchiveProtectionError.budgetExceeded { }
        let encoded = try await buffer.encode(exportedAt: "2026-11-01T00:00:00Z", settings: nil, password: nil)
        XCTAssertEqual(try FeedbackArchiveProtection.decode(encoded, password: nil, budget: budget)["events"]?.arrayValue?.count, 2)
        let tiny = FeedbackArchiveBudget(maximumBytes: 10, maximumEvents: 2)
        XCTAssertThrowsError(try FeedbackArchiveProtection.encode(page, password: nil, budget: tiny))
        XCTAssertThrowsError(try FeedbackArchiveProtection.decode(encoded, password: nil, budget: tiny))
    }

    #if canImport(CoreSpotlight)
    func testSpotlightOnlyWritesChangedRecordsAndRemovesDeletedRecords() async {
        let log = SpotlightWriteLog()
        let worker = FeedbackSpotlightWorker { removed, changed, reset in await log.append(removed, changed, reset) }
        let record = FeedbackSearchProjection(id: "one", title: "title", status: "进行中", context: "工作")
        await worker.synchronize([record.id: record])
        await worker.synchronize([record.id: record])
        let redacted = FeedbackSearchProjection(id: "one", title: "反馈训练", status: "进行中", context: "工作")
        await worker.synchronize([redacted.id: redacted])
        await worker.synchronize([:])
        let entries = await log.entries
        XCTAssertEqual(entries.count, 3)
        XCTAssertEqual(entries.map(\.reset), [true, false, false])
        XCTAssertEqual(entries[1].changed.map(\.title), ["反馈训练"])
        XCTAssertEqual(entries[2].removed, ["one"])
    }
    #endif

    func testHotFeedbackGettersAndNativeContainersKeepPerformanceContracts() throws {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let models = try String(contentsOf: root.appendingPathComponent("Sources/ShicaiAppleUI/AppleFeedbackModels.swift"), encoding: .utf8)
        let record = models.components(separatedBy: "public struct AppleFeedbackRecord")[1].components(separatedBy: "public struct AppleFeedbackState")[0]
        XCTAssertFalse(record.contains("feedbackDate("), "热点属性不得重复构造日期解析器")
        let view = try String(contentsOf: root.appendingPathComponent("Sources/ShicaiAppleUI/LibraryNativeDocumentView.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("LibraryNativePage(count: children.count"), "单个巨大列表不能绕过外层惰性容器一次布局全部子节点")
    }
}

#if canImport(CoreSpotlight)
private actor SpotlightWriteLog {
    struct Entry: Sendable { let removed: [String]; let changed: [FeedbackSearchProjection]; let reset: Bool }
    private(set) var entries: [Entry] = []
    func append(_ removed: [String], _ changed: [FeedbackSearchProjection], _ reset: Bool) { entries.append(Entry(removed: removed, changed: changed, reset: reset)) }
}
#endif