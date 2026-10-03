import SwiftUI
#if os(macOS)
import AppKit
#elseif os(iOS)
import UIKit
#endif

/// 内容面使用系统动态色；有色文字与按钮底色分开，避免明亮系统绿/橙在浅色小字号上对比不足。
/// 与 Web semantic 角色一致，集中维护外观变体；不改变用户标签、照片或图表的内容色。
enum AppleSemanticColor {
    #if os(macOS)
    static let canvas = Color(nsColor: .underPageBackgroundColor)
    static let surface = Color(nsColor: .controlBackgroundColor)
    #else
    static let canvas = Color(uiColor: .systemGroupedBackground)
    static let surface = Color(uiColor: .secondarySystemGroupedBackground)
    #endif

    // tint 用于可读操作文字；实心按钮与开关另用 actionFill，避免暗色白字/旋钮失去对比。
    static let actionFill = adaptive(light: 0x1d5286, dark: 0x3573b0, increasedLight: 0x12395e, increasedDark: 0x2f659a)
    // 输入边界独立于文字，保持可辨识度且不把内容面描成沉重的外框。
    static let controlBorder = adaptive(light: 0x86868b, dark: 0x85858a, increasedLight: 0x606064, increasedDark: 0xaeaeb2)
    // 浅色灰为细笔画的实际抗锯齿留出余量；小字号仍清楚，动态外观统一在这里维护。
    static let secondaryText = adaptive(light: 0x515154, dark: 0xb3b3b8, increasedLight: 0x3a3a3c, increasedDark: 0xd1d1d6)
    static let neutralAction = adaptive(light: 0x515154, dark: 0xd1d1d6, increasedLight: 0x1d1d1f, increasedDark: 0xf5f5f7)
    static let actionText = adaptive(light: 0x1a4d7f, dark: 0x8cbdea, increasedLight: 0x12395e, increasedDark: 0xb8d8f5)
    static let success = adaptive(light: 0x2c6b40, dark: 0x8fce9f, increasedLight: 0x1f5630, increasedDark: 0xb4e4c0)
    static let warning = adaptive(light: 0x7a5210, dark: 0xf0c579, increasedLight: 0x5c3c08, increasedDark: 0xffdb99)
    static let danger = adaptive(light: 0x9c1c17, dark: 0xffb4ad, increasedLight: 0x7e1713, increasedDark: 0xffd1cc)

    private static func adaptive(light: UInt32, dark: UInt32, increasedLight: UInt32, increasedDark: UInt32) -> Color {
        if #available(macOS 14, iOS 17, *) {
            // 直接解析 SwiftUI 环境，应用内深浅色与提高对比度覆盖也能实时生效。
            return Color(AppearanceColor(light: light, dark: dark, increasedLight: increasedLight, increasedDark: increasedDark))
        }
        // 兼容旧系统和 swift run，不依赖只有 Xcode 才编译的颜色资产。
        #if os(macOS)
        let color = NSColor(name: nil) { appearance in
            let value: UInt32
            let increased = NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast
            switch appearance.bestMatch(from: [.accessibilityHighContrastDarkAqua, .accessibilityHighContrastAqua, .darkAqua, .aqua]) {
            case .accessibilityHighContrastDarkAqua: value = increasedDark
            case .accessibilityHighContrastAqua: value = increasedLight
            case .darkAqua: value = increased ? increasedDark : dark
            default: value = increased ? increasedLight : light
            }
            let rgb = components(value)
            return NSColor(srgbRed: rgb.red, green: rgb.green, blue: rgb.blue, alpha: 1)
        }
        return Color(nsColor: color)
        #else
        let color = UIColor { traits in
            let increased = traits.accessibilityContrast == .high
            let value = traits.userInterfaceStyle == .dark
                ? (increased ? increasedDark : dark)
                : (increased ? increasedLight : light)
            let rgb = components(value)
            return UIColor(red: rgb.red, green: rgb.green, blue: rgb.blue, alpha: 1)
        }
        return Color(uiColor: color)
        #endif
    }

    @available(macOS 14, iOS 17, *)
    private struct AppearanceColor: ShapeStyle, Hashable {
        let light: UInt32
        let dark: UInt32
        let increasedLight: UInt32
        let increasedDark: UInt32

        func resolve(in environment: EnvironmentValues) -> Color.Resolved {
            let increased = environment.colorSchemeContrast == .increased
            let value = environment.colorScheme == .dark
                ? (increased ? increasedDark : dark)
                : (increased ? increasedLight : light)
            let rgb = components(value)
            return Color(.sRGB, red: Double(rgb.red), green: Double(rgb.green), blue: Double(rgb.blue)).resolve(in: environment)
        }
    }

    private static func components(_ value: UInt32) -> (red: CGFloat, green: CGFloat, blue: CGFloat) {
        (CGFloat((value >> 16) & 0xff) / 255, CGFloat((value >> 8) & 0xff) / 255, CGFloat(value & 0xff) / 255)
    }
}

/// 保留系统按钮的点击、键盘、禁用与按压行为，只集中配置实心动作的颜色角色。
struct ApplePrimaryButtonStyle: PrimitiveButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    @ViewBuilder
    func makeBody(configuration: Configuration) -> some View {
        if isEnabled {
            Button(configuration)
                .buttonStyle(.borderedProminent)
                .tint(AppleSemanticColor.actionFill)
                .symbolRenderingMode(.monochrome)
                .foregroundStyle(.white)
        } else {
            // 原生按钮保留禁用语义，以实际中性颜色呈现，避免系统淡化白字后失去可读性。
            Button(configuration).buttonStyle(AppleInactivePrimaryButtonStyle())
        }
    }
}

private struct AppleInactivePrimaryButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .symbolRenderingMode(.monochrome)
            .foregroundStyle(AppleSemanticColor.neutralAction)
            .padding(.horizontal, 12).padding(.vertical, 8)
            .frame(minHeight: 44)
            .background(AppleSemanticColor.surface, in: Capsule())
            .overlay(Capsule().stroke(AppleSemanticColor.controlBorder, lineWidth: 1))
    }
}

/// 显式绑定平台原生开关/复选框，保留系统触控与辅助功能行为，旋钮与底色保持足够对比。
struct AppleToggleStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        Toggle(isOn: configuration.$isOn) { configuration.label }
            #if os(macOS)
            .toggleStyle(.checkbox)
            #else
            .toggleStyle(.switch)
            #endif
            .tint(AppleSemanticColor.actionFill)
    }
}

/// 原生标签值采用统一辅助文字色，排列、对齐和辅助功能名称仍由系统样式管理。
struct AppleLabeledContentStyle: LabeledContentStyle {
    func makeBody(configuration: Configuration) -> some View {
        LabeledContent {
            configuration.content.foregroundStyle(AppleSemanticColor.secondaryText)
        } label: {
            configuration.label
        }
        .labeledContentStyle(.automatic)
    }
}