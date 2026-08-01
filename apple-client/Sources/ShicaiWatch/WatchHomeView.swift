import ShicaiFeedbackWatchCore
import SwiftUI

struct WatchHomeView: View {
    @EnvironmentObject private var store: FeedbackWatchStore

    var body: some View {
        NavigationStack {
            List {
                if let prompt = store.projection.primaryPrompt {
                    PromptCard(prompt: prompt)
                }
                NavigationLink {
                    CaptureSignalView()
                } label: {
                    Label("捕捉反馈信号", systemImage: "waveform.path.ecg")
                }
                if store.pendingCount > 0 {
                    Label("\(store.pendingCount) 条等待同步", systemImage: "icloud.and.arrow.up")
                        .foregroundStyle(.orange)
                }
                Text(store.status).font(.caption2).foregroundStyle(.secondary)
            }
            .navigationTitle("反馈")
        }
    }
}

private struct PromptCard: View {
    @EnvironmentObject private var store: FeedbackWatchStore
    let prompt: FeedbackWatchPrompt

    private var answers: [(String, String)] {
        if prompt.kind == .verification {
            return [("有效", "effective"), ("部分有效", "partial"), ("无效", "ineffective")]
        }
        return [("达成", "achieved"), ("部分", "partial"), ("未达成", "missed")]
    }

    var body: some View {
        Section {
            Text(prompt.title).font(.headline).lineLimit(2)
            if !prompt.detail.isEmpty { Text(prompt.detail).font(.caption).foregroundStyle(.secondary).lineLimit(3) }
            ForEach(answers, id: \.1) { answer in
                Button(answer.0) { store.answer(prompt, value: answer.1) }
                    .tint(answer.1 == "effective" || answer.1 == "achieved" ? .green : .accentColor)
            }
        } header: {
            Text(prompt.kind == .verification ? "这个调整有效吗？" : "结果如何？")
        }
    }
}

private struct CaptureSignalView: View {
    @EnvironmentObject private var store: FeedbackWatchStore
    @Environment(\.dismiss) private var dismiss
    @State private var recentSignal: FeedbackWatchSignalType?

    var body: some View {
        List {
            Picker("场景", selection: $store.context) {
                ForEach(FeedbackWatchContext.allCases, id: \.self) { Text($0.label).tag($0) }
            }
            ForEach(FeedbackWatchSignalType.allCases, id: \.self) { signal in
                Button {
                    store.capture(signal)
                    recentSignal = signal
                } label: {
                    Label(signal.label, systemImage: signal.systemImage)
                }
                .disabled(recentSignal != nil)
            }
            if let recentSignal {
                Section {
                    Label("已捕捉：\(recentSignal.label)", systemImage: "checkmark.circle.fill")
                        .foregroundStyle(.green)
                    Button("撤销") { store.undoLastAction(); self.recentSignal = nil }
                    Button("完成") { dismiss() }.buttonStyle(.borderedProminent)
                }
            }
        }
        .navigationTitle("捕捉")
    }
}
