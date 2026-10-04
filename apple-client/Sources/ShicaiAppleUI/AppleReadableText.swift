import SwiftUI
#if os(iOS)
import UIKit
#endif

/// 固定文案按视图 locale 解析，用户内容原样显示；输入字段与说明共用相同规则。
enum AppleTextContent {
    case localized(String.LocalizationValue)
    case verbatim(String)

    func resolved(in locale: Locale) -> String {
        switch self {
        case .localized(let text): return String(localized: LocalizedStringResource(text, locale: locale))
        case .verbatim(let text): return text
        }
    }
}

/// 说明与元数据保留系统字体，在滚动容器中按真实文本宽度计算多行高度。
struct AppleReadableText: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.locale) private var locale
    private let content: AppleTextContent
    private let style: Font.TextStyle
    private let color: Color
    private let lineLimit: Int?

    init(_ text: String.LocalizationValue, style: Font.TextStyle = .body, color: Color = .primary, lineLimit: Int? = nil) {
        self.content = .localized(text)
        self.style = style
        self.color = color
        self.lineLimit = lineLimit
    }

    init(verbatim text: String, style: Font.TextStyle = .body, color: Color = .primary, lineLimit: Int? = nil) {
        self.content = .verbatim(text)
        self.style = style
        self.color = color
        self.lineLimit = lineLimit
    }

    var body: some View {
        let text = content.resolved(in: locale)
        #if os(iOS)
        NativeReadableLabel(text: text, style: style, color: color, lineLimit: lineLimit)
        #else
        Text(verbatim: text).font(.system(style)).foregroundColor(color)
            .lineLimit(typeSize.isAccessibilitySize ? nil : lineLimit)
            .fixedSize(horizontal: false, vertical: true)
        #endif
    }
}

/// 原生按钮共用自然测量标题，布局切换时保留操作身份和真实系统点击行为。
struct AppleReadableButton: View {
    @Environment(\.locale) private var locale
    private let content: AppleTextContent
    private let color: Color
    private let action: () -> Void

    init(_ title: String.LocalizationValue, color: Color = AppleSemanticColor.actionText, action: @escaping () -> Void) {
        self.content = .localized(title)
        self.color = color
        self.action = action
    }

    init(verbatim title: String, color: Color = AppleSemanticColor.actionText, action: @escaping () -> Void) {
        self.content = .verbatim(title)
        self.color = color
        self.action = action
    }

    var body: some View {
        let title = content.resolved(in: locale)
        Button(action: action) {
            // UIKit 自然文本显式提供 SwiftUI 点击形状，原生按钮沿用原操作与禁用规则。
            AppleReadableText(verbatim: title, color: color)
                #if os(iOS)
                .frame(minHeight: 44)
                #endif
                .contentShape(Rectangle())
        }
        .accessibilityLabel(Text(verbatim: title))
    }
}

/// 说明较长的开关共用自然测量标签，状态和点击继续由原生 Toggle 管理。
struct AppleReadableToggle: View {
    @Environment(\.locale) private var locale
    @Binding private var isOn: Bool
    private let content: AppleTextContent

    init(_ title: String.LocalizationValue, isOn: Binding<Bool>) {
        self.content = .localized(title)
        self._isOn = isOn
    }

    init(verbatim title: String, isOn: Binding<Bool>) {
        self.content = .verbatim(title)
        self._isOn = isOn
    }

    var body: some View {
        let title = content.resolved(in: locale)
        Toggle(isOn: $isOn) { AppleReadableText(verbatim: title) }
            .accessibilityLabel(Text(verbatim: title))
    }
}

#if os(iOS)
private struct NativeReadableLabel: UIViewRepresentable {
    @Environment(\.dynamicTypeSize) private var typeSize
    let text: String
    let style: Font.TextStyle
    let color: Color
    let lineLimit: Int?

    func makeUIView(context: Context) -> UILabel {
        let label = UILabel()
        label.lineBreakMode = .byWordWrapping
        label.adjustsFontForContentSizeCategory = true
        label.isAccessibilityElement = true
        label.setContentCompressionResistancePriority(.required, for: .vertical)
        return label
    }

    func updateUIView(_ label: UILabel, context: Context) {
        let environment = context.environment
        // 合并原生 traits 与 SwiftUI 字号，应用内外观和预览覆盖也使用相同的字体度量。
        let traits = UITraitCollection(traitsFrom: [
            label.traitCollection,
            UITraitCollection(preferredContentSizeCategory: contentSizeCategory),
            UITraitCollection(userInterfaceStyle: environment.colorScheme == .dark ? .dark : .light),
            UITraitCollection(accessibilityContrast: environment.colorSchemeContrast == .increased ? .high : .normal),
        ])
        label.text = text
        label.font = UIFont.preferredFont(forTextStyle: nativeStyle, compatibleWith: traits)
        label.numberOfLines = typeSize.isAccessibilitySize ? 0 : (lineLimit ?? 0)
        // 普通摘要沿用尾部省略号，辅助功能字号允许完整换行。
        label.lineBreakMode = label.numberOfLines == 0 ? .byWordWrapping : .byTruncatingTail
        if #available(iOS 17, *) {
            label.textColor = UIColor(cgColor: color.resolve(in: environment).cgColor)
        } else {
            label.textColor = UIColor(color).resolvedColor(with: traits)
        }
    }

    // 短文字保留自然宽度；长文字按提案宽换行，不以固定高度裁切中文或辅助功能字号。
    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UILabel, context: Context) -> CGSize? {
        guard let width = proposal.width else { return nil }
        let size = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
        return CGSize(width: min(width, ceil(size.width)), height: ceil(size.height))
    }

    private var contentSizeCategory: UIContentSizeCategory {
        switch typeSize {
        case .xSmall: return .extraSmall
        case .small: return .small
        case .medium: return .medium
        case .large: return .large
        case .xLarge: return .extraLarge
        case .xxLarge: return .extraExtraLarge
        case .xxxLarge: return .extraExtraExtraLarge
        case .accessibility1: return .accessibilityMedium
        case .accessibility2: return .accessibilityLarge
        case .accessibility3: return .accessibilityExtraLarge
        case .accessibility4: return .accessibilityExtraExtraLarge
        case .accessibility5: return .accessibilityExtraExtraExtraLarge
        @unknown default: return .large
        }
    }

    private var nativeStyle: UIFont.TextStyle {
        switch style {
        case .largeTitle: return .largeTitle
        case .title: return .title1
        case .title2: return .title2
        case .title3: return .title3
        case .headline: return .headline
        case .subheadline: return .subheadline
        case .body: return .body
        case .callout: return .callout
        case .footnote: return .footnote
        case .caption: return .caption1
        case .caption2: return .caption2
        @unknown default: return .body
        }
    }
}
#endif