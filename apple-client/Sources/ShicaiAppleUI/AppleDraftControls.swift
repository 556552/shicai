import SwiftUI

/// iOS 的 Form 在外层 ScrollView 中没有内容固有高度，会收缩；内嵌规则使用可自然测量的容器。
/// macOS 保留系统分组表单，调用处只维护一份控件内容。
struct AppleInlineForm<Content: View>: View {
    private let content: Content

    init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    var body: some View {
        #if os(iOS)
        VStack(alignment: .leading, spacing: 16) { content }
            .pickerStyle(.menu)
            .textFieldStyle(.roundedBorder)
        #else
        Form { content }
            .formStyle(.grouped)
        #endif
    }
}

/// iOS 的内嵌菜单同时显示字段名与当前值，避免离开 Form 后只剩选项文字。
struct AppleInlinePicker<SelectionValue: Hashable, Content: View>: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    private let title: LocalizedStringKey
    @Binding private var selection: SelectionValue
    private let content: Content

    init(_ title: LocalizedStringKey, selection: Binding<SelectionValue>, @ViewBuilder content: () -> Content) {
        self.title = title
        self._selection = selection
        self.content = content()
    }

    var body: some View {
        #if os(iOS)
        if typeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: 6) {
                Text(title).fixedSize(horizontal: false, vertical: true)
                menu
            }
        } else {
            LabeledContent(title) { menu }
                .fixedSize(horizontal: false, vertical: true)
        }
        #else
        Picker(title, selection: $selection) { content }
        #endif
    }

    private var menu: some View {
        Picker(title, selection: $selection) { content }
            .labelsHidden()
            .pickerStyle(.menu)
    }
}

/// 辅助功能字号改为纵排，为指标、说明和操作保留整行宽度；普通字号保持紧凑横排。
struct AppleAdaptiveRow<Content: View>: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    private let spacing: CGFloat?
    private let content: Content

    init(spacing: CGFloat? = nil, @ViewBuilder content: () -> Content) {
        self.spacing = spacing
        self.content = content()
    }

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: spacing))
            : AnyLayout(HStackLayout(spacing: spacing))
        layout { content }
    }
}

/// 普通字号保留原生标签和值；辅助功能字号让两者各占整行，避免长标题与正文争抢列宽。
struct AppleLabeledValue: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    private let title: String
    private let value: String

    init(_ title: String, value: String) {
        self.title = title
        self.value = value
    }

    @ViewBuilder
    var body: some View {
        if typeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: 6) {
                Text(LocalizedStringKey(title))
                Text(value).foregroundStyle(AppleSemanticColor.secondaryText)
            }
            .lineLimit(nil)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        } else {
            LabeledContent(LocalizedStringKey(title), value: value)
        }
    }
}

/// 纯 Binding 输入：字段名始终可见，不把业务提交时机与输入排版绑定在一起。
struct AppleLabeledTextField: View {
    @Environment(\.locale) private var locale
    private let content: AppleTextContent
    private var title: String { content.resolved(in: locale) }
    private var label: Text { Text(verbatim: title) }
    @Binding private var text: String
    let axis: Axis
    let isSecure: Bool
    let inputIdentifier: String

    init(_ title: String.LocalizationValue, text: Binding<String>, axis: Axis = .horizontal, isSecure: Bool = false, inputIdentifier: String = "") {
        self.content = .localized(title)
        self._text = text
        self.axis = axis
        self.isSecure = isSecure
        self.inputIdentifier = inputIdentifier
    }

    // 用户配置的字段名称按原文呈现；界面内的固定名称走系统本地化。
    init(verbatim title: String, text: Binding<String>, axis: Axis = .horizontal, isSecure: Bool = false, inputIdentifier: String = "") {
        self.content = .verbatim(title)
        self._text = text
        self.axis = axis
        self.isSecure = isSecure
        self.inputIdentifier = inputIdentifier
    }

    var body: some View {
        #if os(iOS)
        VStack(alignment: .leading, spacing: 6) {
            // 标签独立自然测量，不继承输入正文的行数范围；名称由原生输入统一朗读。
            AppleReadableText(verbatim: title)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 4)
                .accessibilityHidden(true)
            nativeInput
                .textFieldStyle(.plain)
                .font(.body)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .frame(minHeight: 44)
                .background(AppleSemanticColor.surface, in: RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(AppleSemanticColor.controlBorder, lineWidth: 1))
                .accessibilityLabel(label)
        }
        #else
        if isSecure {
            SecureField(text: $text, prompt: label.foregroundColor(AppleSemanticColor.secondaryText)) { label }
                .accessibilityIdentifier(inputIdentifier)
        } else {
            TextField(text: $text, prompt: label.foregroundColor(AppleSemanticColor.secondaryText), axis: axis) { label }
        }
        #endif
    }

    #if os(iOS)
    @ViewBuilder
    private var nativeInput: some View {
        // 保密输入沿用原生 SecureField 单行与遮蔽规则，名称由上方常驻标签提供。
        if isSecure {
            SecureField(text: $text, prompt: Text("")) { EmptyView() }
                // 标识直接挂到输入，常驻字段名不并入控件的点击范围。
                .accessibilityIdentifier(inputIdentifier)
        } else {
            TextField(text: $text, prompt: Text(""), axis: axis) { EmptyView() }
        }
    }
    #endif
}

/// 拖动手势先写本地 State，松手后再回写 store，避免 Slider 每帧触发 objectWillChange。
struct IsolatedSlider: View {
    @Binding var value: Double
    var range: ClosedRange<Double>
    var step: Double = 0.1

    @State private var draft: Double = 0
    @State private var dragging = false

    var body: some View {
        Slider(value: $draft, in: range, step: step) { editing in
            dragging = editing
            if !editing { value = draft }
        }
        .onAppear { draft = value }
        .onChange(of: value) { newValue in
            if !dragging { draft = newValue }
        }
    }
}

/// iOS 搜索名称常驻并自然换行，避免系统占位文字淡化及大字号省略；输入仍由原生控件管理。
private struct AppleSearchableModifier: ViewModifier {
    @Environment(\.locale) private var locale
    @Binding var text: String
    let prompt: String.LocalizationValue
    let placement: SearchFieldPlacement
    @FocusState private var isFocused: Bool

    func body(content: Content) -> some View {
        #if os(iOS)
        content
            .scrollDismissesKeyboard(.interactively)
            .safeAreaInset(edge: .top, spacing: 0) {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .top, spacing: 8) {
                        AppleReadableText(prompt, style: .subheadline, color: AppleSemanticColor.secondaryText)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityHidden(true)
                        if isFocused {
                            Button { text = ""; isFocused = false } label: {
                                // 原生文本标签显式定义按钮命中范围，留白也可以结束搜索。
                                AppleReadableText("取消", color: AppleSemanticColor.actionText)
                                    .frame(minWidth: 44, minHeight: 44)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("取消")
                            .accessibilityIdentifier("workspace.search-cancel")
                        }
                    }
                    HStack(spacing: 8) {
                        Image(systemName: "magnifyingglass")
                            .foregroundStyle(AppleSemanticColor.secondaryText)
                            .accessibilityHidden(true)
                        TextField(text: $text, prompt: Text("")) { EmptyView() }
                            .textFieldStyle(.plain)
                            .font(.body)
                            .foregroundStyle(.primary)
                            .fixedSize(horizontal: false, vertical: true)
                            .submitLabel(.search)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .focused($isFocused)
                            .accessibilityLabel(Text(verbatim: AppleTextContent.localized(prompt).resolved(in: locale)))
                            .accessibilityIdentifier("workspace.search-input")
                        if !text.isEmpty {
                            Button { text = "" } label: {
                                Image(systemName: "xmark.circle.fill").frame(minWidth: 44, minHeight: 44)
                            }
                            .buttonStyle(.plain)
                            .foregroundStyle(AppleSemanticColor.secondaryText)
                            .accessibilityLabel("清除搜索")
                        }
                    }
                    .padding(.horizontal, 12)
                    .frame(minHeight: 44)
                    .background(AppleSemanticColor.surface, in: RoundedRectangle(cornerRadius: 10))
                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(AppleSemanticColor.controlBorder, lineWidth: 1))
                }
                .padding(.horizontal, 16).padding(.vertical, 8)
                .background(AppleSemanticColor.canvas)
            }
            .onSubmit(of: [.text, .search]) { isFocused = false }
        #else
        content.searchable(text: $text, placement: placement, prompt: Text(verbatim: AppleTextContent.localized(prompt).resolved(in: locale)))
        #endif
    }
}

/// 搜索框跟手用本地草稿；停键后再写回 Binding，挡住逐字符全应用广播。
struct IsolatedSearchableModifier: ViewModifier {
    @Binding var text: String
    var prompt: String.LocalizationValue
    var onSearch: (() -> Void)?
    var onDebounced: ((String) -> Void)?

    @State private var draft = ""
    @State private var debounceTask: Task<Void, Never>?

    func body(content: Content) -> some View {
        content
            .appleSearchable(text: $draft, prompt: prompt)
            .onAppear { draft = text }
            .onChange(of: draft) { newValue in
                scheduleCommit(newValue)
            }
            .onChange(of: text) { newValue in
                if newValue != draft { draft = newValue }
            }
            .onSubmit(of: [.text, .search]) {
                debounceTask?.cancel()
                // 先回写最新输入再发业务请求，避免外层提交处理读到防抖前的旧查询。
                commit(draft)
                onSearch?()
            }
    }

    private func scheduleCommit(_ newValue: String) {
        debounceTask?.cancel()
        // 清空搜索立即恢复完整列表，普通输入仍保持防抖。
        if newValue.isEmpty { commit(newValue); return }
        debounceTask = Task {
            try? await Task.sleep(nanoseconds: 250_000_000)
            if Task.isCancelled { return }
            await MainActor.run { commit(newValue) }
        }
    }

    private func commit(_ newValue: String) {
        if text != newValue { text = newValue }
        onDebounced?(newValue)
    }
}

/// 普通字号保留摘要密度；辅助功能字号允许完整换行，避免列表预览与元数据被固定行数截断。
private struct AccessibleLineLimitModifier: ViewModifier {
    @Environment(\.dynamicTypeSize) private var typeSize
    let lines: Int

    func body(content: Content) -> some View {
        content
            .lineLimit(typeSize.isAccessibilitySize ? nil : lines)
            .fixedSize(horizontal: false, vertical: typeSize.isAccessibilitySize)
    }
}

extension View {
    func accessibleLineLimit(_ lines: Int) -> some View {
        modifier(AccessibleLineLimitModifier(lines: lines))
    }

    func appleSearchable(text: Binding<String>, placement: SearchFieldPlacement = .automatic, prompt: String.LocalizationValue) -> some View {
        modifier(AppleSearchableModifier(text: text, prompt: prompt, placement: placement))
    }

    func isolatedSearchable(text: Binding<String>, prompt: String.LocalizationValue, onSearch: (() -> Void)? = nil, onDebounced: ((String) -> Void)? = nil) -> some View {
        modifier(IsolatedSearchableModifier(text: text, prompt: prompt, onSearch: onSearch, onDebounced: onDebounced))
    }
}

/// 跟手输入写本地草稿，停键 250ms 后再回写 store，避免逐字符触发 objectWillChange。
struct IsolatedTextField: View {
    var title: String
    @Binding var text: String

    @State private var draft = ""
    @State private var debounceTask: Task<Void, Never>?

    var body: some View {
        AppleLabeledTextField(verbatim: title, text: $draft)
            .onAppear { draft = text }
            .onChange(of: draft) { newValue in
                scheduleCommit(newValue)
            }
            .onChange(of: text) { newValue in
                if newValue != draft { draft = newValue }
            }
            .onSubmit {
                debounceTask?.cancel()
                commit(draft)
            }
    }

    private func scheduleCommit(_ newValue: String) {
        debounceTask?.cancel()
        debounceTask = Task {
            try? await Task.sleep(nanoseconds: 250_000_000)
            if Task.isCancelled { return }
            await MainActor.run { commit(newValue) }
        }
    }

    private func commit(_ newValue: String) {
        if text != newValue { text = newValue }
    }
}

struct IndexedText: Identifiable {
    let index: Int
    let value: String

    var id: Int { index }
}

func indexedTexts(_ values: [String]) -> [IndexedText] {
    values.enumerated().map { IndexedText(index: $0.offset, value: $0.element) }
}