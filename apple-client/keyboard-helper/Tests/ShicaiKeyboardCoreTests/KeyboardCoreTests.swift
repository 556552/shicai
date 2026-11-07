import XCTest
@testable import ShicaiKeyboardCore

final class KeyboardCoreTests: XCTestCase {
    func testServerAddressKeepsPrefixAndAllowsOnlyHTTPSOrLoopback() throws {
        let base = try ServiceAddress.parse(" https://example.com/studio/ ")
        XCTAssertEqual(ServiceAddress.endpoint(base, "command").absoluteString, "https://example.com/studio/api/preview-control/command")
        for text in ["http://localhost:3000", "http://127.0.0.1:3000/studio", "http://[::1]:3000"] {
            XCTAssertNoThrow(try ServiceAddress.parse(text))
        }
        for text in ["http://example.com", "file:///tmp/a", "https://user:password@example.com", "https://example.com?a=b",
                     "https://example.com#fragment", "https://example.com?", "https://example.com/../other", "https://example.com:99999"] {
            XCTAssertThrowsError(try ServiceAddress.parse(text), text)
        }
    }

    func testPairingRejectsExpiryAndUnsupportedProtocol() throws {
        let payload: [String: Any] = ["protocolVersion": 1, "serverURL": "https://example.com/studio", "sessionId": "session",
                                     "pairingCode": "single-use", "expiresAt": 2_000_000_000_000]
        let data = try JSONSerialization.data(withJSONObject: payload)
        let value = try PairingPackage.decode(data, now: Date(timeIntervalSince1970: 1_900_000_000))
        XCTAssertEqual(value.sessionId, "session")
        XCTAssertThrowsError(try PairingPackage.decode(data, now: Date(timeIntervalSince1970: 2_100_000_000)))
        var unsupported = payload
        unsupported["protocolVersion"] = 2
        XCTAssertThrowsError(try PairingPackage.decode(JSONSerialization.data(withJSONObject: unsupported)))
        XCTAssertThrowsError(try PairingPackage.decode(Data(repeating: 32, count: 16_385)))
    }

    func testDigitOnlyCapturedAfterExplicitActivation() {
        var routing = KeyRouting()
        XCTAssertEqual(routing.route(code: 18, down: true, repeated: false, modifiers: []), .pass)
        routing.captureDigit = true
        XCTAssertEqual(routing.route(code: 18, down: true, repeated: false, modifiers: []), .consume(.next))
        XCTAssertEqual(routing.route(code: 18, down: true, repeated: true, modifiers: []), .consume(nil))
        routing.captureDigit = false
        XCTAssertEqual(routing.route(code: 18, down: false, repeated: false, modifiers: []), .consume(nil))
        XCTAssertEqual(routing.route(code: 18, down: true, repeated: false, modifiers: []), .pass)
    }

    func testConfigurableDigitAndKeypadAndModifiers() {
        var routing = KeyRouting()
        routing.digit = 7
        routing.captureDigit = true
        XCTAssertEqual(routing.route(code: 18, down: true, repeated: false, modifiers: []), .pass)
        XCTAssertEqual(routing.route(code: 89, down: true, repeated: false, modifiers: [.option]), .pass)
        XCTAssertEqual(routing.route(code: 26, down: true, repeated: false, modifiers: [.shift]), .pass)
        XCTAssertEqual(routing.route(code: 26, down: true, repeated: true, modifiers: []), .pass)
        XCTAssertEqual(routing.route(code: 89, down: true, repeated: false, modifiers: []), .consume(.next))
        XCTAssertEqual(routing.route(code: 89, down: false, repeated: false, modifiers: []), .consume(nil))
        XCTAssertEqual(routing.route(code: 26, down: true, repeated: false, modifiers: []), .consume(.next))
    }

    func testPauseShortcutWorksWithoutCapturingDigit() {
        var routing = KeyRouting()
        routing.shortcutsEnabled = true
        XCTAssertEqual(routing.route(code: 29, down: true, repeated: false, modifiers: [.command, .shift]), .consume(.togglePause))
        XCTAssertEqual(routing.route(code: 29, down: false, repeated: false, modifiers: []), .consume(nil))
        XCTAssertEqual(routing.route(code: 19, down: true, repeated: false, modifiers: [.command, .shift]), .consume(.undo))
        XCTAssertEqual(routing.route(code: 18, down: true, repeated: false, modifiers: [.command, .shift, .control]), .pass)
        XCTAssertEqual(routing.route(code: 18, down: true, repeated: false, modifiers: []), .pass)
    }

    func testQueueIsBoundedAndExpiredPressesNeverReplay() {
        var buffer = CommandBuffer(capacity: 2, lifetime: 1)
        let now = Date()
        XCTAssertTrue(buffer.append(.next, now: now))
        XCTAssertTrue(buffer.append(.undo, now: now))
        XCTAssertFalse(buffer.append(.next, now: now))
        XCTAssertEqual(buffer.pop(now: now), .next)
        XCTAssertNil(buffer.pop(now: now.addingTimeInterval(2)))
        let generation = buffer.generation
        XCTAssertTrue(buffer.append(.next, now: now))
        buffer.invalidate()
        XCTAssertNotEqual(generation, buffer.generation)
        XCTAssertTrue(buffer.append(.pause, now: now))
        XCTAssertEqual(buffer.pop(now: now.addingTimeInterval(10)), .pause)
        XCTAssertNil(buffer.pop(now: now))
    }

    func testInvalidProgressRejected() {
        XCTAssertFalse(PreviewStatus(paused: false, markedCount: 11, totalCount: 10).isValid)
        XCTAssertFalse(PreviewStatus(paused: false, markedCount: -1, totalCount: 10).isValid)
        XCTAssertTrue(PreviewStatus(paused: true, markedCount: 0, totalCount: 0).isValid)
    }
}