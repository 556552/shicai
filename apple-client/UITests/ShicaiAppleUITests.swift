import XCTest

final class ShicaiAppleUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchEnvironment["SHICAI_UI_TEST_FIXTURE"] = "1"
        app.launchArguments += ["-ApplePersistenceIgnoreState", "YES", "-UIAnimationDragCoefficient", "100"]
        app.launch()
    }

    func testCoreWorkspaceScreensProduceNativeEvidence() throws {
        XCTAssertTrue(app.staticTexts["蓍蔡"].waitForExistence(timeout: 10))
        attachScreenshot(name: "01-generator")

        #if os(macOS)
        for (index, title) in ["素材", "语录", "历史", "记忆", "导入", "背景", "八字", "设置"].enumerated() {
            let destination = app.staticTexts[title].firstMatch
            XCTAssertTrue(destination.waitForExistence(timeout: 3), title)
            destination.click()
            attachScreenshot(name: String(format: "%02d-%@", index + 2, title))
        }
        #else
        XCTAssertTrue(app.navigationBars.firstMatch.waitForExistence(timeout: 5))
        attachScreenshot(name: "02-mobile-adaptive")
        #endif
    }

    func testPrimaryControlsExposeAccessibleNames() {
        #if os(macOS)
        XCTAssertTrue(app.buttons["刷新"].exists)
        XCTAssertTrue(app.staticTexts["生成"].exists)
        #else
        XCTAssertTrue(app.navigationBars.firstMatch.exists)
        #endif
    }

    func testSystemAccessibilityAudit() throws {
        if #available(macOS 14.0, iOS 17.0, *) {
            try app.performAccessibilityAudit()
        }
    }

    func testApplicationLaunchPerformance() throws {
        app.terminate()
        measure(metrics: [XCTApplicationLaunchMetric()]) {
            app.launch()
        }
    }

    private func attachScreenshot(name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
