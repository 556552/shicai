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
}
