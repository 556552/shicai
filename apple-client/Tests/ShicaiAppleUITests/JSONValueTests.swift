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
