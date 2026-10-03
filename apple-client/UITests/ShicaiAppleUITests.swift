import XCTest
#if os(iOS)
import UIKit
#endif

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
        ("feedback", "训练"),
    ]

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    func testCoreWorkspaceScreensProduceNativeEvidence() throws {
        for (index, section) in sections.enumerated() {
            launch(section: section.0)
            let screen = app.descendants(matching: .any)["workspace.screen.\(section.0)"].firstMatch
            XCTAssertTrue(screen.waitForExistence(timeout: 10), section.1)
            let name = String(format: "%02d-%@", index + 1, section.0)
            PixelBaseline.verify(screen.screenshot(), named: name, in: self)
            if ["materials", "quotes", "history"].contains(section.0) {
                // 系统搜索位于内容区域之外，另存整屏以核对提示和导航的真实颜色。
                let attachment = XCTAttachment(screenshot: app.screenshot())
                attachment.name = "native-full-screen__\(name)"
                attachment.lifetime = .keepAlways
                add(attachment)
            }
        }
    }

    func testPrimaryControlsExposeAccessibleNames() {
        launch(section: "generator")
        XCTAssertTrue(app.buttons["刷新"].exists)
        XCTAssertTrue(app.buttons["生成"].exists)
        XCTAssertTrue(app.buttons["全局搜索"].exists)
    }

    func testNativeActionStylesPreserveSystemControls() {
        launch(section: "generator")
        #if os(iOS)
        let allowRepeat = app.switches["允许重复"]
        #else
        let allowRepeat = app.checkBoxes["允许重复"]
        #endif
        XCTAssertTrue(allowRepeat.waitForExistence(timeout: 10))
        let previousValue = allowRepeat.value as? String
        #if os(iOS)
        // SwiftUI 同时暴露标签行与原生开关，让系统计算真实控件的可点击位置。
        let rowFrame = allowRepeat.frame
        let nativeControl = app.switches.allElementsBoundByIndex.first { candidate in
            let frame = candidate.frame
            return frame.width < rowFrame.width && rowFrame.contains(CGPoint(x: frame.midX, y: frame.midY))
        }
        (nativeControl ?? allowRepeat).tap()
        #else
        allowRepeat.tap()
        #endif
        let changed = NSPredicate { _, _ in (allowRepeat.value as? String) != previousValue }
        expectation(for: changed, evaluatedWith: allowRepeat)
        waitForExpectations(timeout: 3)
        XCTAssertTrue(app.buttons["生成"].isEnabled)
        let seed = app.textFields["随机种子（可选）"]
        XCTAssertTrue(seed.exists)
        seed.tap()
        seed.typeText("2026")
        XCTAssertEqual(seed.value as? String, "2026")
    }

    func testNativeSearchPreservesFiltering() {
        launch(section: "materials")
        let search = app.searchFields.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 10))
        search.tap()
        search.typeText("1")
        XCTAssertEqual(search.value as? String, "1")
        // 真实输入经过既有防抖与筛选，颜色配置不接管搜索状态或业务调用。
        let filtered = NSPredicate { _, _ in
            self.app.staticTexts["验收素材 1"].exists && !self.app.staticTexts["验收素材 2"].exists && !self.app.staticTexts["验收素材 3"].exists
        }
        expectation(for: filtered, evaluatedWith: app)
        waitForExpectations(timeout: 3)
    }

    func testNativeSecureInputPreservesPrivacy() {
        launch(section: "feedback")
        let password = app.secureTextFields["feedback.archive-password"].firstMatch
        XCTAssertTrue(reveal(password))
        XCTAssertFalse(password.label.isEmpty)
        attachSecureEntryEvidence()
        password.tap()
        password.typeText("Test2026")
        let value = password.value as? String ?? ""
        XCTAssertEqual(value.count, 8)
        XCTAssertNotEqual(value, "Test2026", "原生密码输入不得暴露明文")
    }

    func testSecureInputAccessibilityAudit() throws {
        launch(section: "feedback")
        let password = app.secureTextFields["feedback.archive-password"].firstMatch
        XCTAssertTrue(reveal(password))
        attachSecureEntryEvidence()
        if #available(macOS 14.0, iOS 17.0, *) {
            // 实际滚动至空密码输入后审计，不用首屏结果替代离屏字段验证。
            try app.performAccessibilityAudit()
        }
    }

    private func attachSecureEntryEvidence() {
        let screen = app.descendants(matching: .any)["workspace.screen.feedback"].firstMatch
        let attachment = XCTAttachment(screenshot: screen.screenshot())
        attachment.name = "native-secure-entry"
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func testMaterialManagementIsNativeAndReachable() {
        launch(section: "materials")
        let management = app.buttons["素材库与选择"].firstMatch
        XCTAssertTrue(management.waitForExistence(timeout: 10))
        management.tap()
        XCTAssertTrue(app.descendants(matching: .any)["选择素材"].waitForExistence(timeout: 3))
        XCTAssertTrue(app.descendants(matching: .any)["素材库分类"].exists)
        XCTAssertTrue(app.descendants(matching: .any)["标签与自动规则"].exists)
    }

    func testQuoteAndMemoryManagementAreReachable() {
        launch(section: "quotes")
        #if os(iOS)
        let more = app.buttons["更多语录操作"].firstMatch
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
        XCTAssertTrue(reveal(app.staticTexts["feedback.history"].firstMatch))
    }

    func testImportMediaWorkflowIsReachable() {
        launch(section: "imports")
        XCTAssertTrue(app.descendants(matching: .any)["导入"].waitForExistence(timeout: 10))
    }

    func testNativeResultPresentationIsReachable() {
        launch(section: "generator", presentationFixture: true)
        let presentation = app.buttons["展示"].firstMatch
        XCTAssertTrue(presentation.waitForExistence(timeout: 10))
        presentation.tap()
        XCTAssertTrue(app.descendants(matching: .any)["result.presentation"].waitForExistence(timeout: 3))
    }

    func testHistoryAndDataGovernanceAreReachable() {
        launch(section: "history")
        XCTAssertTrue(app.descendants(matching: .any)["历史筛选"].waitForExistence(timeout: 10))
        launch(section: "settings")
        XCTAssertTrue(reveal(app.buttons["分析与公平性"].firstMatch))
        XCTAssertTrue(reveal(app.buttons["配置模板"].firstMatch))
        XCTAssertTrue(reveal(app.buttons["数据库连接"].firstMatch))
        XCTAssertTrue(reveal(app.buttons["开放能力"].firstMatch))
        XCTAssertTrue(reveal(app.buttons["恢复 ZIP 备份"].firstMatch))
        XCTAssertTrue(reveal(app.buttons["诊断与回收站"].firstMatch))
    }

    func testSystemAccessibilityAudit() throws {
        // 一次收集所有页面的问题，仍按原始审计规则失败，减少逐页重跑的定位开销。
        continueAfterFailure = true
        defer { continueAfterFailure = false }
        if #available(macOS 14.0, iOS 17.0, *) {
            for section in sections {
                try XCTContext.runActivity(named: "Accessibility · \(section.0)") { _ in
                    launch(section: section.0)
                    let screen = app.descendants(matching: .any)["workspace.screen.\(section.0)"].firstMatch
                    XCTAssertTrue(screen.waitForExistence(timeout: 10), section.1)
                    try app.performAccessibilityAudit()
                }
            }
        }
    }

    func testAccessibilityContentAfterScrollingProducesEvidence() throws {
        let variant = ProcessInfo.processInfo.environment["SHICAI_PIXEL_BASELINE_VARIANT"] ?? "standard"
        guard ["large-text", "largest-text"].contains(variant) else {
            throw XCTSkip("辅助功能字号下检查滚动后的内容")
        }
        for section in ["generator", "quotes", "history", "memory", "imports", "backgrounds", "bazi", "feedback", "settings"] {
            launch(section: section)
            let screen = app.descendants(matching: .any)["workspace.screen.\(section)"].firstMatch
            XCTAssertTrue(screen.waitForExistence(timeout: 10))
            var historyStep: Int?
            let scrollCount = section == "feedback" ? 24 : section == "bazi" ? 6 : 2
            for step in 1...scrollCount {
                // 从详情内容内部滑动，iPad 不触碰侧边栏；保存中部与后续内容供实际字号复核。
                screen.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8))
                    .press(forDuration: 0.05, thenDragTo: screen.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)))
                let history = app.staticTexts["feedback.history"].firstMatch
                let reachedHistory = section == "feedback" && history.exists && history.isHittable
                if step <= 2 || step.isMultiple(of: 4) || reachedHistory || section == "bazi" || (section == "feedback" && historyStep != nil) {
                    let attachment = XCTAttachment(screenshot: screen.screenshot())
                    attachment.name = "accessibility-scroll__\(section)__\(variant)__\(step)"
                    attachment.lifetime = .keepAlways
                    add(attachment)
                }
                if reachedHistory && historyStep == nil { historyStep = step }
                if let historyStep, step >= historyStep + 4 { break }
            }
            if section == "feedback" { XCTAssertNotNil(historyStep, "滚动后应能到达训练历史") }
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

    private func reveal(_ element: XCUIElement) -> Bool {
        // List/LazyVStack 的离屏内容尚未进入辅助功能树，实际滚动后再验证入口。
        for _ in 0..<18 {
            if element.exists && element.isHittable { return true }
            app.swipeUp()
        }
        return element.exists && element.isHittable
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
            "-apple.serviceURL", "https://native.example.com",
        ]
        if variant.hasPrefix("dark") {
            app.launchArguments += ["-AppleInterfaceStyle", "Dark"]
        }
        if variant.hasSuffix("high-contrast") {
            app.launchArguments += ["-UIAccessibilityDarkerSystemColorsEnabled", "YES", "-AppleIncreaseContrast", "YES"]
        }
        if variant == "reduced-transparency" {
            app.launchArguments += ["-UIAccessibilityReduceTransparencyEnabled", "YES", "-AppleReduceTransparency", "YES"]
        }
        if variant == "reduced-motion" {
            app.launchArguments += ["-UIAccessibilityReduceMotionEnabled", "YES", "-AppleReduceMotion", "YES"]
        }
        #if os(macOS)
        if variant == "large-text" {
            app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"]
        }
        #endif
        // iOS 的字号由模拟器系统设置提供，避免启动参数把审计需要切换的字号固定。
        app.launch()
    }
}
