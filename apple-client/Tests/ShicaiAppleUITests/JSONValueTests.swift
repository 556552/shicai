import XCTest
@testable import ShicaiAppleUI

final class JSONValueTests: XCTestCase {
    func testRoundTripsNestedPayload() throws {
        let original: JSONValue = .object([
            "name": .string("蓍蔡"),
            "count": .number(3),
            "enabled": .bool(true),
            "values": .array([.string("甲"), .null]),
        ])
        let data = try JSONEncoder().encode(original)
        XCTAssertEqual(try JSONDecoder().decode(JSONValue.self, from: data), original)
    }

    func testGeneratedContractContainsCoreCommands() {
        XCTAssertTrue(BackendCommand.allCases.contains(.load_app_data))
        XCTAssertTrue(BackendCommand.generate_random_selection.isRetryable)
        XCTAssertFalse(BackendCommand.save_app_settings.isRetryable)
    }

    func testMaterialVersionAndMetadataProjection() {
        let item = MaterialItem(.object([
            "id": .number(7), "groupId": .number(3), "value": .string("当前内容"),
            "note": .string("个人备注"), "favorite": .bool(true), "pinned": .bool(true),
        ]))
        XCTAssertEqual(item.note, "个人备注")
        XCTAssertTrue(item.favorite)
        XCTAssertTrue(item.pinned)

        let version = MaterialVersion(.object([
            "id": .number(11), "action": .string("update_item"), "actorLabel": .string("测试用户"),
            "createdAt": .string("2026-07-22 21:00:00"),
            "before": .object(["value": .string("旧内容")]),
            "after": .object(["value": .string("当前内容")]),
        ]))
        XCTAssertEqual(version.preview, "旧内容")
        XCTAssertTrue(version.canRestore)
    }

    func testCalendarMatchesFixedPillarGoldenVectors() throws {
        let url = try XCTUnwrap(Bundle.module.url(forResource: "fixed-pillars", withExtension: "json"))
        let fixture = try JSONDecoder().decode(FixedPillarFixture.self, from: Data(contentsOf: url))
        let engine = BaziCalendarEngine()
        XCTAssertEqual(fixture.vectorCount, fixture.vectors.count)
        for vector in fixture.vectors {
            let rule: BaziDayBoundary = vector.ruleId == "midnight_day_v1" ? .civilMidnight : .ziStartNextDay
            let values = try engine.calculate(
                date: vector.input.date,
                time: vector.input.time.time,
                timeZoneIdentifier: vector.input.zoneId,
                boundary: rule
            )
            XCTAssertEqual(values.map(\.id).sorted(), vector.expected.pillars.sorted(), vector.id)
        }
    }

    func testCalendarCalculationPerformance() throws {
        let engine = BaziCalendarEngine()
        measure {
            _ = try? engine.calculate(
                date: BaziCivilDate(year: 2000, month: 1, day: 7),
                time: nil,
                timeZoneIdentifier: "Asia/Shanghai"
            )
        }
    }

    func testLargeWorkspaceSnapshotPerformance() {
        let materials: [JSONValue] = (0..<10_000).map { index in
            .object([
                "id": .number(Double(index + 1)),
                "groupId": .number(1),
                "itemType": .string("text"),
                "title": .string("素材 \(index + 1)"),
                "value": .string("用于原生大数据模型性能验证的确定性内容 \(index + 1)"),
                "tags": .array([.string("performance")]),
                "enabled": .bool(true),
                "weight": .number(1),
            ])
        }
        let value = JSONValue.object([
            "items": .array(materials),
            "materialPage": .object(["total": .number(10_000), "hasMore": .bool(false)]),
        ])
        measure(metrics: [XCTClockMetric(), XCTMemoryMetric()]) {
            XCTAssertEqual(WorkspaceSnapshot(value).materials.count, 10_000)
        }
    }
}

private struct FixedPillarFixture: Decodable {
    let vectorCount: Int
    let vectors: [FixedPillarVector]
}

private struct FixedPillarVector: Decodable {
    struct Input: Decodable {
        struct TimeInput: Decodable { let time: BaziCivilTime }
        let date: BaziCivilDate
        let time: TimeInput
        let zoneId: String
    }
    struct Expected: Decodable { let pillars: [String] }
    let id: String
    let input: Input
    let ruleId: String
    let expected: Expected
}
