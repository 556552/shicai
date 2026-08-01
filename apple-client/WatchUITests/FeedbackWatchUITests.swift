import XCTest

final class FeedbackWatchUITests: XCTestCase {
    func testCaptureSignalIsReachableFromHome() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.buttons["捕捉反馈信号"].waitForExistence(timeout: 8))
        app.buttons["捕捉反馈信号"].tap()
        XCTAssertTrue(app.buttons["卡住了"].waitForExistence(timeout: 4))
    }
}
