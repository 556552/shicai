import XCTest

final class ShicaiAppleUITests: XCTestCase {
    private var app: XCUIApplication!
    private let sections = [
        ("generator", "生成"),
        ("materials", "素材"),
        ("quotes", "语录"),
        ("history", "历史"),
        ("memory", "记忆"),
        ("imports", "导入"),
        ("backgrounds", "背景"),
        ("bazi", "八字"),
        ("settings", "设置"),
    ]

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    func testCoreWorkspaceScreensProduceNativeEvidence() throws {
        for (index, section) in sections.enumerated() {
            launch(section: section.0)
            let screen = app.descendants(matching: .any)["workspace.screen.\(section.0)"]
            XCTAssertTrue(screen.waitForExistence(timeout: 10), section.1)
            let name = String(format: "%02d-%@", index + 1, section.0)
            PixelBaseline.verify(screen.screenshot(), named: name, in: self)
        }
    }

    func testPrimaryControlsExposeAccessibleNames() {
        launch(section: "generator")
        XCTAssertTrue(app.buttons["刷新"].exists)
        XCTAssertTrue(app.buttons["生成"].exists)
        XCTAssertTrue(app.buttons["全局搜索"].exists)
    }

    func testMaterialManagementIsNativeAndReachable() {
        launch(section: "materials")
        let management = app.descendants(matching: .any)["素材库与选择"]
        XCTAssertTrue(management.waitForExistence(timeout: 10))
        management.tap()
        XCTAssertTrue(app.descendants(matching: .any)["选择素材"].waitForExistence(timeout: 3))
        XCTAssertTrue(app.descendants(matching: .any)["素材库分类"].exists)
        XCTAssertTrue(app.descendants(matching: .any)["标签与自动规则"].exists)
    }

    func testQuoteAndMemoryManagementAreReachable() {
        launch(section: "quotes")
        #if os(iOS)
        let more = app.descendants(matching: .any)["更多语录操作"]
        XCTAssertTrue(more.waitForExistence(timeout: 10))
        more.tap()
        #endif
        XCTAssertTrue(app.descendants(matching: .any)["管理语录库"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.descendants(matching: .any)["语录聚焦"].exists)
        XCTAssertTrue(app.descendants(matching: .any)["quotes.spotlight"].exists)
        launch(section: "memory")
        XCTAssertTrue(app.descendants(matching: .any)["记忆工具"].waitForExistence(timeout: 10))
    }

    func testFeedbackTrainingHistoryAndContinuationAreReachable() {
        launch(section: "feedback")
        XCTAssertTrue(app.descendants(matching: .any)["feedback.overview"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.descendants(matching: .any)["feedback.new-training"].exists)
        XCTAssertTrue(app.staticTexts["训练历史"].exists)
    }

    func testImportMediaWorkflowIsReachable() {
        launch(section: "imports")
        XCTAssertTrue(app.descendants(matching: .any)["导入"].waitForExistence(timeout: 10))
    }

    func testNativeResultPresentationIsReachable() {
        launch(section: "generator", presentationFixture: true)
        let presentation = app.descendants(matching: .any)["展示"]
        XCTAssertTrue(presentation.waitForExistence(timeout: 10))
        presentation.tap()
        XCTAssertTrue(app.descendants(matching: .any)["result.presentation"].waitForExistence(timeout: 3))
    }

    func testHistoryAndDataGovernanceAreReachable() {
        launch(section: "history")
        XCTAssertTrue(app.descendants(matching: .any)["历史筛选"].waitForExistence(timeout: 10))
        launch(section: "settings")
        XCTAssertTrue(app.descendants(matching: .any)["分析与公平性"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.descendants(matching: .any)["配置模板"].exists)
        XCTAssertTrue(app.descendants(matching: .any)["数据库连接"].exists)
        XCTAssertTrue(app.descendants(matching: .any)["开放能力"].exists)
        XCTAssertTrue(app.descendants(matching: .any)["恢复 ZIP 备份"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.descendants(matching: .any)["诊断与回收站"].exists)
    }

    func testSystemAccessibilityAudit() throws {
        if #available(macOS 14.0, iOS 17.0, *) {
            for section in sections {
                launch(section: section.0)
                try app.performAccessibilityAudit()
            }
        }
    }

    func testApplicationLaunchPerformance() throws {
        measure(metrics: [XCTApplicationLaunchMetric()]) {
            launch(section: "generator")
        }
    }

    func testApplicationBecomesInteractiveWithinBudget() {
        let startedAt = ProcessInfo.processInfo.systemUptime
        launch(section: "generator")
        let root = app.descendants(matching: .any)["workspace.root"]
        XCTAssertTrue(root.waitForExistence(timeout: 8))
        let elapsed = ProcessInfo.processInfo.systemUptime - startedAt
        let budget = Double(ProcessInfo.processInfo.environment["SHICAI_UI_INTERACTIVE_MAX_SECONDS"] ?? "8") ?? 8
        XCTAssertLessThan(elapsed, budget, "原生工作区达到可交互状态耗时 \(elapsed) 秒，预算为 \(budget) 秒")
    }

    func testMacKeyboardShortcutOpensGlobalSearch() throws {
        #if os(macOS)
        launch(section: "generator")
        app.typeKey("k", modifierFlags: .command)
        XCTAssertTrue(app.searchFields["搜索内容或输入筛选语法"].waitForExistence(timeout: 3))
        app.typeKey(XCUIKeyboardKey.escape.rawValue, modifierFlags: [])
        #else
        throw XCTSkip("⌘K 由 macOS 原生菜单与键盘环境验收")
        #endif
    }

    private func launch(section: String, presentationFixture: Bool = false) {
        if app.state != .notRunning { app.terminate() }
        let layout = ProcessInfo.processInfo.environment["SHICAI_PIXEL_BASELINE_LAYOUT"] ?? "default"
        #if os(iOS)
        let usesLandscape = ["iphone-landscape", "ipad-regular-landscape", "ipad-compact-landscape"].contains(layout)
        XCUIDevice.shared.orientation = usesLandscape ? .landscapeLeft : .portrait
        #endif
        app = XCUIApplication()
        app.launchEnvironment["SHICAI_UI_TEST_FIXTURE"] = "1"
        app.launchEnvironment["SHICAI_UI_TEST_SECTION"] = section
        app.launchEnvironment["SHICAI_UI_TEST_LAYOUT"] = layout
        if presentationFixture { app.launchEnvironment["SHICAI_UI_TEST_PRESENTATION"] = "1" }
        let variant = ProcessInfo.processInfo.environment["SHICAI_PIXEL_BASELINE_VARIANT"] ?? "standard"
        app.launchEnvironment["SHICAI_UI_TEST_VARIANT"] = variant
        app.launchArguments = [
            "-ApplePersistenceIgnoreState", "YES",
            "-UIAnimationDragCoefficient", "100",
            "-apple.serviceURL", "https://native.example.com",
        ]
        if variant == "dark" {
            app.launchArguments += ["-AppleInterfaceStyle", "Dark"]
        }
        if variant == "high-contrast" {
            app.launchArguments += ["-UIAccessibilityDarkerSystemColorsEnabled", "YES", "-AppleIncreaseContrast", "YES"]
        }
        if variant == "reduced-transparency" {
            app.launchArguments += ["-UIAccessibilityReduceTransparencyEnabled", "YES", "-AppleReduceTransparency", "YES"]
        }
        if variant == "reduced-motion" {
            app.launchArguments += ["-UIAccessibilityReduceMotionEnabled", "YES", "-AppleReduceMotion", "YES"]
        }
        if variant == "large-text" {
            app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXL"]
        }
        app.launch()
    }
}
