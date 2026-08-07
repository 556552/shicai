import XCTest

final class FeedbackWatchUITests: XCTestCase {
    func testCaptureSignalIsReachableFromHome() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.buttons["捕捉反馈信号"].waitForExistence(timeout: 8))
        app.buttons["捕捉反馈信号"].tap()
        XCTAssertTrue(app.buttons["卡住了"].waitForExistence(timeout: 4))
        app.buttons["卡住了"].tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "已捕捉")).firstMatch.waitForExistence(timeout: 4))
    }

    func testSyncDiagnosticsAreReachableFromHome() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.buttons["同步诊断"].waitForExistence(timeout: 8))
        app.buttons["同步诊断"].tap()
        XCTAssertTrue(app.staticTexts["待同步"].waitForExistence(timeout: 4))
        XCTAssertTrue(app.buttons["立即重试"].exists)
    }
}
