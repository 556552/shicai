import SwiftUI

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

/// 搜索框跟手用本地草稿；停键后再写回 Binding，挡住逐字符全应用广播。
struct IsolatedSearchableModifier: ViewModifier {
    @Binding var text: String
    var prompt: String
    var onDebounced: ((String) -> Void)?

    @State private var draft = ""
    @State private var debounceTask: Task<Void, Never>?

    func body(content: Content) -> some View {
        content
            .searchable(text: $draft, prompt: prompt)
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
        onDebounced?(newValue)
    }
}

extension View {
    func isolatedSearchable(text: Binding<String>, prompt: String, onDebounced: ((String) -> Void)? = nil) -> some View {
        modifier(IsolatedSearchableModifier(text: text, prompt: prompt, onDebounced: onDebounced))
    }
}

/// 跟手输入写本地草稿，停键 250ms 后再回写 store，避免逐字符触发 objectWillChange。
struct IsolatedTextField: View {
    var title: String
    @Binding var text: String

    @State private var draft = ""
    @State private var debounceTask: Task<Void, Never>?

    var body: some View {
        TextField(title, text: $draft)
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
    let id: String
    let index: Int
    let value: String
}

func indexedTexts(_ values: [String]) -> [IndexedText] {
    values.enumerated().map { IndexedText(id: "\($0.offset)\u{1e}\($0.element)", index: $0.offset, value: $0.element) }
}