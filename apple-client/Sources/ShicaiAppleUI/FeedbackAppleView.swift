import ShicaiFeedbackWatchCore
import SwiftUI

struct FeedbackAppleView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @State private var reminders = false
    @State private var sensitiveMode = false

    private var orderedRecords: [AppleFeedbackRecord] {
        guard let selected = store.selectedFeedbackLoopID else { return store.feedbackState.records }
        return store.feedbackState.records.sorted {
            if ($0.id == selected) != ($1.id == selected) { return $0.id == selected }
            return (feedbackDate($0.createdAt) ?? .distantPast) > (feedbackDate($1.createdAt) ?? .distantPast)
        }
    }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 18) {
                    overview
                    NewFeedbackTrainingCard()
                    preferences
                    experienceFeedback
                    if orderedRecords.isEmpty {
                        EmptyState(
                            title: "还没有反馈训练",
                            systemImage: "scope",
                            detail: "先记录一次预测，或在 Apple Watch 上捕捉一个反馈信号。"
                        )
                    } else {
                        Text("训练历史").font(.title2.bold())
                        ForEach(orderedRecords) { record in
                            FeedbackRecordCard(record: record)
                                .id(record.id)
                        }
                    }
                }
                .padding()
                .frame(maxWidth: 900, alignment: .leading)
            }
            .onAppear {
                reminders = store.feedbackState.settings.trainingReminders
                sensitiveMode = store.feedbackState.settings.sensitiveMode
                if let selected = store.selectedFeedbackLoopID { proxy.scrollTo(selected, anchor: .top) }
            }
            .onChange(of: store.feedbackState.settings) { settings in
                reminders = settings.trainingReminders
                sensitiveMode = settings.sensitiveMode
            }
            .onChange(of: store.selectedFeedbackLoopID) { selected in
                if let selected { withAnimation { proxy.scrollTo(selected, anchor: .top) } }
            }
        }
    }

    private var overview: some View {
        let records = store.feedbackState.records
        let verified = records.filter { $0.verificationEvent != nil }
        let effective = verified.filter { $0.verificationValue == "effective" }
        return GroupBox {
            HStack(spacing: 24) {
                FeedbackMetric(value: "\(records.count)", label: "全部闭环")
                FeedbackMetric(value: "\(records.filter { $0.verificationEvent == nil }.count)", label: "进行中")
                FeedbackMetric(
                    value: verified.count < 10
                        ? "\(verified.count)/10"
                        : "\(Int((Double(effective.count) / Double(verified.count) * 100).rounded()))%",
                    label: verified.count < 10 ? "有效率样本" : "调整有效率"
                )
                Spacer()
                Image(systemName: "applewatch.radiowaves.left.and.right")
                    .font(.title2)
                    .foregroundStyle(.secondary)
                    .help("Apple Watch 与这里共享同一份反馈历史")
            }
        } label: {
            Label("反馈闭环", systemImage: "arrow.triangle.2.circlepath")
        }
        .accessibilityIdentifier("feedback.overview")
    }

    private var preferences: some View {
        GroupBox("提醒与隐私") {
            VStack(alignment: .leading, spacing: 12) {
                Toggle("到期时提醒验证", isOn: $reminders)
                Toggle("私密模式（通知、手表和新记录隐藏正文）", isOn: $sensitiveMode)
                HStack {
                    Text("提醒会遵守反馈设置中的免打扰时段。")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button("保存设置") {
                        Task { await store.saveFeedbackPreferences(trainingReminders: reminders, sensitiveMode: sensitiveMode) }
                    }
                    .disabled(store.isBusy)
                }
            }
            .padding(.top, 6)
        }
    }

    private var experienceFeedback: some View {
        GroupBox("训练系统也接受反馈") {
            VStack(alignment: .leading, spacing: 12) {
                Text("这些评价会进入同一份可追踪历史，用来改进提醒时机与教练复杂度。")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                VStack(alignment: .leading, spacing: 6) {
                    Text("最近的验证提醒")
                    HStack {
                        experienceButton("时机正好", target: "reminder", value: "helpful", reason: "on-time")
                        experienceButton("太早", target: "reminder", value: "unhelpful", reason: "too-early")
                        experienceButton("太晚", target: "reminder", value: "unhelpful", reason: "too-late")
                    }
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text("最近的教练建议")
                    HStack {
                        experienceButton("有帮助", target: "coach", value: "helpful", reason: "actionable")
                        experienceButton("太复杂", target: "coach", value: "partial", reason: "too-complex")
                        experienceButton("没帮助", target: "coach", value: "unhelpful", reason: "not-relevant")
                    }
                }
                if let latest = store.feedbackState.experiences.last {
                    Text("已记录最近评价：\(latest.label) · \(latest.value)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            .padding(.top, 6)
        }
    }

    private func experienceButton(
        _ label: String,
        target: String,
        value: String,
        reason: String
    ) -> some View {
        Button(label) {
            Task { await store.rateFeedbackExperience(target: target, value: value, reason: reason) }
        }
        .buttonStyle(.bordered)
        .disabled(store.isBusy)
    }
}

private struct FeedbackMetric: View {
    let value: String
    let label: String

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(value).font(.title2.bold()).monospacedDigit()
            Text(label).font(.caption).foregroundStyle(.secondary)
        }
    }
}

private struct NewFeedbackTrainingCard: View {
    @EnvironmentObject private var store: WorkspaceStore
    @State private var context = FeedbackWatchContext.work
    @State private var title = ""
    @State private var prediction = ""
    @State private var confidence = 60

    var body: some View {
        GroupBox("开始一次完整训练") {
            VStack(alignment: .leading, spacing: 12) {
                Picker("场景", selection: $context) {
                    ForEach(FeedbackWatchContext.allCases, id: \.self) { Text($0.label).tag($0) }
                }
                .pickerStyle(.segmented)
                TextField("我要观察什么？", text: $title)
                TextField("行动前，我预测会发生什么？", text: $prediction, axis: .vertical)
                    .lineLimit(2...4)
                HStack {
                    Slider(value: Binding(
                        get: { Double(confidence) },
                        set: { confidence = Int($0.rounded()) }
                    ), in: 0...100, step: 5)
                    Text("信心 \(confidence)%").font(.caption).monospacedDigit().frame(width: 74)
                    Button("开始训练") {
                        Task {
                            await store.recordFeedbackPrediction(
                                context: context,
                                title: title,
                                prediction: prediction,
                                confidence: confidence
                            )
                            if store.errorMessage.isEmpty { title = ""; prediction = "" }
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(store.isBusy || title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || prediction.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
            .padding(.top, 6)
        }
        .accessibilityIdentifier("feedback.new-training")
    }
}

private struct FeedbackRecordCard: View {
    @EnvironmentObject private var store: WorkspaceStore
    let record: AppleFeedbackRecord
    @State private var title: String
    @State private var prediction = ""
    @State private var confidence = 60
    @State private var result = ""
    @State private var outcome = "partial"
    @State private var calibration = ""
    @State private var adjustment = ""
    @State private var delayDays = 3
    @State private var verificationNote = ""

    init(record: AppleFeedbackRecord) {
        self.record = record
        _title = State(initialValue: record.title)
        _outcome = State(initialValue: record.outcome.isEmpty ? "partial" : record.outcome)
    }

    var body: some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Label(record.context.label, systemImage: "circle.fill").font(.caption)
                    Text(record.status).font(.caption.bold()).foregroundStyle(statusColor)
                    Spacer()
                    Text(feedbackDate(record.createdAt)?.formatted(date: .abbreviated, time: .shortened) ?? record.createdAt)
                        .font(.caption).foregroundStyle(.secondary)
                }
                if !record.signal.isEmpty {
                    LabeledContent("捕捉信号", value: record.signal)
                }
                if let predictionEvent = record.predictionEvent {
                    LabeledContent("行动前预测", value: predictionEvent.note ?? "私密内容")
                    LabeledContent("预测信心", value: "\(record.confidence)%")
                }
                if record.hasQuickOutcomeMarker {
                    LabeledContent("手表结果标记", value: quickOutcomeLabel)
                }
                if !record.result.isEmpty { LabeledContent("真实结果", value: record.result) }
                if !record.calibration.isEmpty { LabeledContent("校准发现", value: record.calibration) }
                if !record.adjustment.isEmpty { LabeledContent("下一次调整", value: record.adjustment) }
                Divider()
                nextStep
            }
            .padding(.top, 6)
        } label: {
            Text(record.title.isEmpty ? "反馈训练" : record.title).font(.headline)
        }
    }

    @ViewBuilder
    private var nextStep: some View {
        if record.predictionEvent == nil {
            Text("在 iPhone 上补充复杂内容").font(.headline)
            TextField("训练主题", text: $title)
            TextField("接下来会发生什么？", text: $prediction, axis: .vertical).lineLimit(2...4)
            Slider(value: Binding(get: { Double(confidence) }, set: { confidence = Int($0.rounded()) }), in: 0...100, step: 5)
            Button("保存预测 · 信心 \(confidence)%") {
                Task { await store.recordFeedbackPrediction(for: record, context: record.context, title: title, prediction: prediction, confidence: confidence) }
            }
            .buttonStyle(.borderedProminent)
            .disabled(store.isBusy || prediction.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        } else if record.resultEvent == nil {
            Text("记录真实结果").font(.headline)
            if record.hasQuickOutcomeMarker {
                Label("手表已标记“\(quickOutcomeLabel)”，请补充可观察事实后再进入校准。", systemImage: "applewatch")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Picker("结果", selection: $outcome) {
                Text("已达成").tag("achieved")
                Text("部分达成").tag("partial")
                Text("未达成").tag("missed")
            }.pickerStyle(.segmented)
            TextField("实际发生了什么？", text: $result, axis: .vertical).lineLimit(2...4)
            Button("保存结果") { Task { await store.recordFeedbackOutcome(record, value: outcome, note: result) } }
                .buttonStyle(.borderedProminent)
                .disabled(store.isBusy || (!store.feedbackState.settings.sensitiveMode && result.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty))
        } else if record.calibrationEvent == nil {
            Text("校准预测").font(.headline)
            TextField("预测与现实之间，最重要的偏差是什么？", text: $calibration, axis: .vertical).lineLimit(2...4)
            Button("保存校准") { Task { await store.recordFeedbackCalibration(record, note: calibration) } }
                .buttonStyle(.borderedProminent).disabled(store.isBusy || calibration.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        } else if record.adjustmentEvent == nil {
            Text("迁移到下一次").font(.headline)
            TextField("下一次只改变哪一件事？", text: $adjustment, axis: .vertical).lineLimit(2...4)
            Stepper("\(delayDays) 天后验证", value: $delayDays, in: 1...30)
            Button("保存调整") { Task { await store.recordFeedbackAdjustment(record, note: adjustment, delayDays: delayDays) } }
                .buttonStyle(.borderedProminent).disabled(store.isBusy || adjustment.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        } else if record.verificationEvent == nil {
            Text(record.isDue() ? "这个调整有效吗？" : "等待延迟验证").font(.headline)
            if let followUpAt = record.followUpAt, let date = feedbackDate(followUpAt) {
                Text("计划验证：\(date.formatted(date: .abbreviated, time: .shortened))").font(.caption).foregroundStyle(.secondary)
            }
            TextField("补充一句（可选）", text: $verificationNote)
            HStack {
                verificationButton("有效", value: "effective")
                verificationButton("部分有效", value: "partial")
                verificationButton("无效", value: "ineffective")
            }
        } else {
            Label(verificationLabel, systemImage: "checkmark.seal.fill").foregroundStyle(.green)
            if !record.verification.isEmpty { Text(record.verification).foregroundStyle(.secondary) }
        }
    }

    private func verificationButton(_ label: String, value: String) -> some View {
        Button(label) {
            Task { await store.recordFeedbackVerification(record, value: value, note: verificationNote) }
        }
        .buttonStyle(.bordered)
        .tint(value == "effective" ? .accentColor : .gray)
        .disabled(store.isBusy)
    }

    private var verificationLabel: String {
        switch record.verificationValue {
        case "effective": return "验证完成：有效"
        case "partial": return "验证完成：部分有效"
        default: return "验证完成：无效"
        }
    }

    private var quickOutcomeLabel: String {
        switch record.outcome {
        case "achieved": return "已经达成"
        case "missed": return "没有达成"
        default: return "部分达成"
        }
    }

    private var statusColor: Color {
        record.verificationEvent != nil ? .green : record.isDue() ? .orange : .secondary
    }
}
