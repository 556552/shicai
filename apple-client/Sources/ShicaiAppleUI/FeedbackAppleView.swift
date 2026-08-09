import ShicaiFeedbackWatchCore
import SwiftUI
import UniformTypeIdentifiers

private struct FeedbackArchiveDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    let data: Data

    init(data: Data = Data()) { self.data = data }

    init(configuration: ReadConfiguration) throws {
        data = configuration.file.regularFileContents ?? Data()
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: data)
    }
}

struct FeedbackAppleView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @State private var reminders = false
    @State private var sensitiveMode = false
    @State private var adaptiveInterventions = true
    @State private var fadeOut = true
    @State private var researchMode = false
    @State private var archiveDocument: FeedbackArchiveDocument?
    @State private var exportingArchive = false
    @State private var importingArchive = false
    @State private var replaceOnImport = false
    @State private var archivePassword = ""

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
                    scientificEvidence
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
                adaptiveInterventions = store.feedbackState.settings.adaptiveInterventionsEnabled
                fadeOut = store.feedbackState.settings.fadeOutEnabled
                researchMode = store.feedbackState.settings.researchModeEnabled
                if let selected = store.selectedFeedbackLoopID { proxy.scrollTo(selected, anchor: .top) }
            }
            .onChange(of: store.feedbackState.settings) { settings in
                reminders = settings.trainingReminders
                sensitiveMode = settings.sensitiveMode
                adaptiveInterventions = settings.adaptiveInterventionsEnabled
                fadeOut = settings.fadeOutEnabled
                researchMode = settings.researchModeEnabled
            }
            .onChange(of: store.selectedFeedbackLoopID) { selected in
                if let selected { withAnimation { proxy.scrollTo(selected, anchor: .top) } }
            }
        }
        .fileExporter(
            isPresented: $exportingArchive,
            document: archiveDocument,
            contentType: .json,
            defaultFilename: "蓍蔡反馈-\(ISO8601DateFormatter().string(from: Date()).prefix(10))"
        ) { _ in archiveDocument = nil }
        .fileImporter(isPresented: $importingArchive, allowedContentTypes: [.json]) { result in
            guard case .success(let url) = result else { return }
            Task {
                let access = url.startAccessingSecurityScopedResource()
                defer { if access { url.stopAccessingSecurityScopedResource() } }
                guard let data = try? Data(contentsOf: url) else { return }
                await store.importFeedbackArchive(data, replace: replaceOnImport, password: archivePassword.isEmpty ? nil : archivePassword)
            }
        }
    }

    private var overview: some View {
        let records = store.feedbackState.records
        let verified = records.filter { $0.activeVerificationEvent != nil }
        let decisive = verified.filter { ["effective", "ineffective"].contains($0.verificationValue) }
        let effective = decisive.filter { $0.verificationValue == "effective" }
        return GroupBox {
            HStack(spacing: 24) {
                FeedbackMetric(value: "\(records.count)", label: "全部闭环")
                FeedbackMetric(value: "\(records.filter { !$0.hasCompletedFollowUp }.count)", label: "进行中")
                FeedbackMetric(
                    value: decisive.count < 10
                        ? "\(decisive.count)/10"
                        : "\(Int((Double(effective.count) / Double(decisive.count) * 100).rounded()))%",
                    label: decisive.count < 10 ? "明确效果样本" : "调整有效率"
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
                Toggle("最小必要自适应反馈", isOn: $adaptiveInterventions)
                Toggle("能力稳定后主动减少反馈", isOn: $fadeOut)
                    .disabled(!adaptiveInterventions)
                Toggle("研究模式（个人实验随机分配）", isOn: $researchMode)
                Toggle("导入时替换现有反馈（默认安全合并）", isOn: $replaceOnImport)
                SecureField("归档密码（可选，至少 8 位）", text: $archivePassword)
                HStack {
                    Text("提醒会遵守反馈设置中的免打扰时段。")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button("导入归档") { importingArchive = true }
                    Button("导出归档") {
                        Task {
                            guard let data = await store.exportFeedbackArchive(password: archivePassword.isEmpty ? nil : archivePassword) else { return }
                            archiveDocument = FeedbackArchiveDocument(data: data)
                            exportingArchive = true
                        }
                    }
                    .disabled(store.feedbackState.records.isEmpty || store.isBusy || (!archivePassword.isEmpty && archivePassword.count < 8))
                    Button("保存设置") {
                        Task { await store.saveFeedbackPreferences(trainingReminders: reminders, sensitiveMode: sensitiveMode, adaptiveInterventions: adaptiveInterventions, fadeOut: fadeOut, researchMode: researchMode) }
                    }
                    .disabled(store.isBusy)
                }
            }
            .padding(.top, 6)
        }
    }

    private var scientificEvidence: some View {
        let verified = store.feedbackState.records.filter { $0.activeVerificationEvent != nil }
        let decisive = verified.filter { ["effective", "ineffective"].contains($0.verificationValue) }
        let partialCount = verified.filter { $0.verificationValue == "partial" }.count
        let scores = decisive.map { $0.verificationValue == "effective" ? 1.0 : 0 }
        let interval = feedbackWilsonInterval(scores)
        let midpoint = verified.count / 2
        let baseline = feedbackWilsonInterval(Array(scores.prefix(midpoint)))
        let recent = feedbackWilsonInterval(Array(scores.suffix(from: midpoint)))
        let experiments = Dictionary(grouping: store.feedbackState.records.filter {
            $0.experimentID != nil && $0.metricValue != nil
        }, by: { $0.experimentID ?? "" })
        return GroupBox("个人基线与对照实验") {
            VStack(alignment: .leading, spacing: 8) {
                Text(interval.count >= 10
                    ? "明确调整效果 \(Int((interval.value * 100).rounded()))%，95% 区间 \(Int((interval.low * 100).rounded()))%–\(Int((interval.high * 100).rounded()))%；部分有效 \(partialCount) 次未折算"
                    : "明确有效/无效样本 \(interval.count)/10，部分有效 \(partialCount) 次；样本不足时不显示结论")
                Text(baseline.count >= 5 && recent.count >= 5
                    ? "近期相对个人基线 \(Int(((recent.value - baseline.value) * 100).rounded())) 个百分点"
                    : "个人基线需要前后阶段各 5 次验证")
                ForEach(experiments.keys.sorted(), id: \.self) { experimentID in
                    let records = experiments[experimentID] ?? []
                    let baselineValues = records.filter { $0.experimentCondition == "baseline" }.compactMap(\.metricValue)
                    let interventionValues = records.filter { $0.experimentCondition == "intervention" }.compactMap(\.metricValue)
                    let interval = feedbackExperimentInterval(baseline: baselineValues, intervention: interventionValues)
                    let randomizedRate = records.isEmpty ? 0 : Double(records.filter(\.experimentRandomized).count) / Double(records.count)
                    let adherenceRate = records.isEmpty ? 0 : Double(records.filter { $0.experimentAdhered != false }.count) / Double(records.count)
                    let ordered = records.sorted { (feedbackDate($0.createdAt) ?? .distantPast) < (feedbackDate($1.createdAt) ?? .distantPast) }
                    let washoutHours = records.first?.washoutHours ?? 0
                    let washoutSatisfied = washoutHours == 0 || zip(ordered.dropFirst(), ordered).allSatisfy {
                        (feedbackDate($0.0.createdAt) ?? .distantPast).timeIntervalSince(feedbackDate($0.1.createdAt) ?? .distantPast) >= Double(washoutHours) * 3_600
                    }
                    let protocolValid = randomizedRate == 1 && adherenceRate >= 0.8 && washoutSatisfied
                    let favorableLow = interval.map { records.first?.metricDirection == "higher" ? $0.low : -$0.high }
                    let conclusion = !protocolValid
                        ? "仅作描述性对照，不宣称因果"
                        : (favorableLow ?? 0) > 0 ? "95% 区间支持新调整" : "95% 区间仍跨过无差异"
                    Text(baselineValues.count >= 3 && interventionValues.count >= 3
                        ? "\(experimentID)：差值 \(String(format: "%+.2f", interval?.delta ?? 0))，95% 区间 \(String(format: "%.2f", interval?.low ?? 0))–\(String(format: "%.2f", interval?.high ?? 0))；\(conclusion)；随机覆盖 \(Int((randomizedRate * 100).rounded()))%"
                        : "\(experimentID)：继续采样 A \(baselineValues.count)/3，B \(interventionValues.count)/3")
                }
            }
            .font(.caption)
            .foregroundStyle(.secondary)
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

private func feedbackWilsonInterval(_ scores: [Double]) -> (count: Int, value: Double, low: Double, high: Double) {
    guard !scores.isEmpty else { return (0, 0, 0, 0) }
    let total = Double(scores.count)
    let value = scores.reduce(0, +) / total
    let z = 1.96
    let denominator = 1 + z * z / total
    let center = (value + z * z / (2 * total)) / denominator
    let margin = z * sqrt((value * (1 - value) + z * z / (4 * total)) / total) / denominator
    return (scores.count, value, max(0, center - margin), min(1, center + margin))
}

private func feedbackMean(_ values: [Double]) -> Double {
    values.isEmpty ? 0 : values.reduce(0, +) / Double(values.count)
}

private func feedbackExperimentInterval(
    baseline: [Double],
    intervention: [Double]
) -> (delta: Double, low: Double, high: Double)? {
    guard baseline.count >= 3, intervention.count >= 3 else { return nil }
    let baselineMean = feedbackMean(baseline)
    let interventionMean = feedbackMean(intervention)
    let variance: ([Double], Double) -> Double = { values, mean in
        values.reduce(0) { $0 + pow($1 - mean, 2) } / Double(values.count - 1)
    }
    let baselineError = variance(baseline, baselineMean) / Double(baseline.count)
    let interventionError = variance(intervention, interventionMean) / Double(intervention.count)
    let standardError = sqrt(baselineError + interventionError)
    let denominator = pow(baselineError, 2) / Double(baseline.count - 1)
        + pow(interventionError, 2) / Double(intervention.count - 1)
    let degrees = denominator > 0 ? pow(baselineError + interventionError, 2) / denominator : 60
    let critical = degrees <= 4 ? 2.776 : degrees <= 8 ? 2.306 : degrees <= 20 ? 2.086 : 1.96
    let delta = interventionMean - baselineMean
    return (delta, delta - critical * standardError, delta + critical * standardError)
}

private struct NewFeedbackTrainingCard: View {
    @EnvironmentObject private var store: WorkspaceStore
    @State private var context = FeedbackWatchContext.work
    @State private var title = ""
    @State private var successCriterion = ""
    @State private var prediction = ""
    @State private var confidence = 60
    @State private var experimentID = ""
    @State private var experimentCondition = "baseline"
    @State private var experimentRandomized = true
    @State private var metricName = ""
    @State private var metricDirection = "lower"
    @State private var experimentTargetPerCondition = 3
    @State private var washoutHours = 0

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
                TextField("怎样才算达到标准？", text: $successCriterion, axis: .vertical)
                    .lineLimit(2...3)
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
                                confidence: confidence,
                                successCriterion: successCriterion,
                                experimentID: experimentID,
                                experimentCondition: experimentCondition,
                                experimentRandomized: experimentRandomized,
                                experimentTargetPerCondition: experimentTargetPerCondition,
                                metricDirection: metricDirection,
                                metricName: metricName,
                                washoutHours: washoutHours
                            )
                            if store.errorMessage.isEmpty {
                                title = ""; prediction = ""; successCriterion = ""; experimentID = ""; metricName = ""
                            }
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(store.isBusy || title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || prediction.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || successCriterion.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                DisclosureGroup("个人 N-of-1 对照实验（可选）") {
                    TextField("实验名称", text: $experimentID)
                    Toggle("由系统等概率随机分配", isOn: $experimentRandomized)
                        .disabled(!store.feedbackState.settings.researchModeEnabled)
                    Picker("本轮条件", selection: $experimentCondition) {
                        Text("A · 原方法").tag("baseline")
                        Text("B · 新调整").tag("intervention")
                    }.pickerStyle(.segmented).disabled(experimentRandomized && store.feedbackState.settings.researchModeEnabled)
                    TextField("量化指标，例如用时分钟", text: $metricName)
                    Picker("更好方向", selection: $metricDirection) {
                        Text("越低越好").tag("lower")
                        Text("越高越好").tag("higher")
                    }.pickerStyle(.segmented)
                    Stepper("每组预注册样本：\(experimentTargetPerCondition)", value: $experimentTargetPerCondition, in: 3...50)
                    Stepper("洗脱间隔：\(washoutHours) 小时", value: $washoutHours, in: 0...720)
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
    @State private var successCriterion = ""
    @State private var confidence = 60
    @State private var result = ""
    @State private var criterionResult = "unresolved"
    @State private var completionDegree = 50
    @State private var evidenceSource = "observation"
    @State private var calibration = ""
    @State private var adjustment = ""
    @State private var delayDays = 3
    @State private var verificationNote = ""
    @State private var metricValue = ""
    @State private var experimentAdhered = true
    @State private var experimentConfounders = ""

    init(record: AppleFeedbackRecord) {
        self.record = record
        _title = State(initialValue: record.title)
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
                    if record.hasSuccessCriterion { LabeledContent("成功标准", value: record.successCriterion ?? "私密内容未保存") }
                    LabeledContent("预测信心", value: "\(record.confidence)%")
                    if let experimentID = record.experimentID {
                        LabeledContent("个人对照实验", value: "\(experimentID) · \(record.experimentCondition == "intervention" ? "B 新调整" : "A 原方法")")
                    }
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
            TextField("怎样才算达到标准？", text: $successCriterion, axis: .vertical).lineLimit(2...3)
            TextField("接下来会发生什么？", text: $prediction, axis: .vertical).lineLimit(2...4)
            Slider(value: Binding(get: { Double(confidence) }, set: { confidence = Int($0.rounded()) }), in: 0...100, step: 5)
            Button("保存预测 · 信心 \(confidence)%") {
                Task { await store.recordFeedbackPrediction(for: record, context: record.context, title: title, prediction: prediction, confidence: confidence, successCriterion: successCriterion) }
            }
            .buttonStyle(.borderedProminent)
            .disabled(store.isBusy || prediction.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || successCriterion.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        } else if record.resultEvent == nil {
            Text("记录真实结果").font(.headline)
            if record.hasQuickOutcomeMarker {
                Label("手表已标记“\(quickOutcomeLabel)”，请补充可观察事实后再进入校准。", systemImage: "applewatch")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Picker("是否达到标准", selection: $criterionResult) {
                Text("达到").tag("met")
                Text("未达到").tag("not-met")
                Text("无法判定").tag("unresolved")
            }.pickerStyle(.segmented)
            Stepper("完成程度：\(completionDegree)%", value: $completionDegree, in: 0...100, step: 5)
            Picker("证据来源", selection: $evidenceSource) {
                Text("可观察事实").tag("observation")
                Text("量化测量").tag("measurement")
                Text("交付物").tag("artifact")
                Text("外部确认").tag("external")
                Text("主观自述").tag("self-report")
            }
            TextField("实际发生了什么？", text: $result, axis: .vertical).lineLimit(2...4)
            if record.experimentID != nil {
                TextField(record.metricName ?? "实验指标实测值", text: $metricValue)
                Toggle("本轮按预先设定的方法执行", isOn: $experimentAdhered)
                TextField("混杂因素（可选）", text: $experimentConfounders)
            }
            Button("保存结果") {
                Task {
                    await store.recordFeedbackOutcome(
                        record,
                        value: criterionResult == "met" ? "achieved" : criterionResult == "not-met" ? "missed" : "partial",
                        note: result,
                        criterionResult: criterionResult,
                        completionDegree: completionDegree,
                        evidenceSource: evidenceSource,
                        metricValue: Double(metricValue),
                        experimentAdhered: record.experimentID == nil ? nil : experimentAdhered,
                        experimentConfounders: experimentConfounders
                    )
                }
            }
                .buttonStyle(.borderedProminent)
                .disabled(store.isBusy
                    || (!store.feedbackState.settings.sensitiveMode && result.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    || (record.experimentID != nil && Double(metricValue) == nil))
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
        } else if !record.hasCompletedFollowUp {
            Text(record.isDue() ? "这个调整仍然有效吗？" : "等待长期验证").font(.headline)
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
        record.hasCompletedFollowUp ? .green : record.isDue() ? .orange : .secondary
    }
}
