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