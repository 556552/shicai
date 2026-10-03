import ShicaiFeedbackWatchCore
import SwiftUI

struct WatchHomeView: View {
    @EnvironmentObject private var store: FeedbackWatchStore

    var body: some View {
        NavigationStack {
            List {
                if let prompt = store.primaryPrompt {
                    PromptCard(prompt: prompt)
                } else {
                    Label("现在无需处理", systemImage: "checkmark.circle")
                        .foregroundStyle(.secondary)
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
                if store.projection.dueCount > 0 {
                    Label("\(store.projection.dueCount) 条现在可验证", systemImage: "checkmark.circle.badge.questionmark")
                        .foregroundStyle(.orange)
                }
                if store.projection.upcomingCount > 0 {
                    Label("\(store.projection.upcomingCount) 条稍后验证", systemImage: "clock")
                        .foregroundStyle(.secondary)
                }
                Label(store.status, systemImage: syncImage)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                // watchOS 用原生导航承载诊断列表，避免依赖不可用的 DisclosureGroup。
                NavigationLink("同步诊断") {
                    List {
                        LabeledContent("待同步", value: store.diagnostics.pendingCount.formatted())
                        LabeledContent("重试次数", value: store.diagnostics.retryCount.formatted())
                        if store.diagnostics.recoveryCount > 0 {
                            LabeledContent("队列恢复", value: store.diagnostics.recoveryCount.formatted())
                        }
                        if store.diagnostics.decodeFailureCount > 0 {
                            LabeledContent("队列读失败", value: store.diagnostics.decodeFailureCount.formatted())
                        }
                        if store.diagnostics.backgroundScheduleFailureCount > 0 {
                            LabeledContent("后台登记失败", value: store.diagnostics.backgroundScheduleFailureCount.formatted())
                        }
                        if let value = store.diagnostics.oldestPendingAt {
                            Text("最早记录 \(value)").font(.caption2).foregroundStyle(.secondary)
                        }
                        if let value = store.diagnostics.lastSuccessfulSyncAt {
                            Text("最近成功 \(value)").font(.caption2).foregroundStyle(.secondary)
                        }
                        Button("立即重试") { store.retryNow() }
                            .disabled(store.pendingCount == 0)
                        Button("撤销独立连接", role: .destructive) { store.clearDirectConnection() }
                    }
                    .navigationTitle("同步诊断")
                }
            }
            .navigationTitle("反馈")
            .userActivity(
                FeedbackWatchHandoff.activityType,
                isActive: store.primaryPrompt != nil
            ) { activity in
                activity.title = "继续反馈训练"
                if let prompt = store.primaryPrompt {
                    activity.userInfo = [FeedbackWatchHandoff.loopIDKey: prompt.id]
                }
            }
        }
    }

    private var syncImage: String {
        switch store.syncPhase {
        case .savedOnWatch: return "applewatch"
        case .sendingToPhone: return "iphone.radiowaves.left.and.right"
        case .waitingForServer: return "icloud.and.arrow.up"
        case .synced: return "checkmark.icloud"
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
            Button {
                store.continueOnIPhone(prompt)
            } label: {
                Label("在 iPhone 继续", systemImage: "iphone")
            }
            .accessibilityHint("打开这条训练的完整记录与证据输入")
        } header: {
            Text(prompt.kind == .verification ? "这个调整有效吗？" : "先标记结果")
        } footer: {
            if prompt.kind == .outcome {
                Text("手表只保存结果标记，事实证据回到 iPhone 补充。")
            }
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
