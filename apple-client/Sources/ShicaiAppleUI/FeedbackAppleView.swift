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
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var reminders = false
    @State private var sensitiveMode = false
    @State private var adaptiveInterventions = true
    @State private var fadeOut = true
    @State private var researchMode = false
    @State private var researchDesign = "off"
    @State private var allowExperimentalInterventions = false
    @State private var archiveDocument: FeedbackArchiveDocument?
    @State private var exportingArchive = false
    @State private var importingArchive = false
    @State private var replaceOnImport = false
    @State private var archivePassword = ""

    private var orderedRecords: [AppleFeedbackRecord] {
        // 状态已按解析后的时间排序，只把选中项稳定移到首位。
        feedbackRecordsPrioritizing(store.feedbackState.records, selectedID: store.selectedFeedbackLoopID)
    }

    var body: some View {
        let records = orderedRecords
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 18) {
                    overview
                    scientificEvidence
                    NewFeedbackTrainingCard()
                    preferences
                    experienceFeedback
                    if records.isEmpty {
                        EmptyState(
                            title: "还没有反馈训练",
                            systemImage: "scope",
                            detail: "先记录一次预测，或在 Apple Watch 上捕捉一个反馈信号。"
                        )
                    } else {
                        Text("训练历史").font(.title2.bold()).accessibilityIdentifier("feedback.history")
                        ForEach(records) { record in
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
                researchDesign = store.feedbackState.settings.researchDesign
                allowExperimentalInterventions = store.feedbackState.settings.allowExperimentalInterventions
                if let selected = store.selectedFeedbackLoopID { proxy.scrollTo(selected, anchor: .top) }
            }
            .onChange(of: store.feedbackState.settings) { settings in
                reminders = settings.trainingReminders
                sensitiveMode = settings.sensitiveMode
                adaptiveInterventions = settings.adaptiveInterventionsEnabled
                fadeOut = settings.fadeOutEnabled
                researchMode = settings.researchModeEnabled
                researchDesign = settings.researchDesign
                allowExperimentalInterventions = settings.allowExperimentalInterventions
            }
            .onChange(of: store.selectedFeedbackLoopID) { selected in
                // 系统减少动态效果开启时直接定位，避免长列表强制滚动动画。
                if let selected { withAnimation(reduceMotion ? nil : .default) { proxy.scrollTo(selected, anchor: .top) } }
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
                guard let data = await readScopedFileData(url, maximumBytes: 64 * 1_024 * 1_024) else { return }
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
            AppleAdaptiveRow(spacing: 24) {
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
            Label("反馈闭环", systemImage: "arrow.triangle.2.circlepath").accessibleLineLimit(2)
        }
        .accessibilityIdentifier("feedback.overview")
    }

    private var preferences: some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 12) {
                AppleReadableToggle("到期时提醒验证", isOn: $reminders)
                AppleReadableToggle("私密模式（通知、手表和新记录隐藏正文）", isOn: $sensitiveMode)
                AppleReadableToggle("最小必要自适应反馈", isOn: $adaptiveInterventions)
                AppleReadableToggle("能力稳定后主动减少反馈", isOn: $fadeOut)
                    .disabled(!adaptiveInterventions)
                AppleReadableToggle("研究模式（个人实验随机分配）", isOn: $researchMode)
                Picker("自适应决策研究", selection: $researchDesign) {
                    Text("关闭").tag("off")
                    Text("Shadow（只记录）").tag("shadow")
                    Text("A/A（同策略双臂）").tag("aa")
                    Text("MRT（逐时刻随机）").tag("micro-randomized")
                }
                AppleReadableToggle("明确同意实验性反馈介入", isOn: $allowExperimentalInterventions)
                    .disabled(!["aa", "micro-randomized"].contains(researchDesign))
                AppleReadableToggle("导入时替换现有反馈（默认安全合并）", isOn: $replaceOnImport)
                AppleLabeledTextField("归档密码（可选，至少 8 位）", text: $archivePassword, isSecure: true,
                                      inputIdentifier: "feedback.archive-password")
                AppleAdaptiveRow {
                    AppleReadableText("提醒会遵守反馈设置中的免打扰时段。",
                                      style: .caption, color: AppleSemanticColor.secondaryText)
                    Spacer()
                    AppleReadableButton("导入归档") { importingArchive = true }
                    AppleReadableButton("导出归档") {
                        Task {
                            guard let data = await store.exportFeedbackArchive(password: archivePassword.isEmpty ? nil : archivePassword) else { return }
                            archiveDocument = FeedbackArchiveDocument(data: data)
                            exportingArchive = true
                        }
                    }
                    .disabled(store.feedbackState.records.isEmpty || store.isBusy || (!archivePassword.isEmpty && archivePassword.count < 8))
                    AppleReadableButton("保存设置") {
                        Task { await store.saveFeedbackPreferences(trainingReminders: reminders, sensitiveMode: sensitiveMode, adaptiveInterventions: adaptiveInterventions, fadeOut: fadeOut, researchMode: researchMode, researchDesign: researchDesign, allowExperimentalInterventions: allowExperimentalInterventions) }
                    }
                    .disabled(store.isBusy)
                }
            }
            .padding(.top, 6)
        } label: {
            AppleReadableText("提醒与隐私", style: .headline, lineLimit: 2)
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
            $0.experimentID != nil && $0.resultEvent != nil
        }, by: { $0.experimentID ?? "" })
        return GroupBox {
            VStack(alignment: .leading, spacing: 8) {
                Text(interval.count > 0 && interval.high - interval.low <= 0.3
                    ? "明确调整效果 \(Int((interval.value * 100).rounded()))%，95% 区间 \(Int((interval.low * 100).rounded()))%–\(Int((interval.high * 100).rounded()))%；部分有效 \(partialCount) 次未折算"
                    : "明确有效/无效样本 \(interval.count)，部分有效 \(partialCount) 次；区间仍宽时不显示结论")
                Text(baseline.count >= 5 && recent.count >= 5
                    ? "近期相对个人基线 \(Int(((recent.value - baseline.value) * 100).rounded())) 个百分点"
                    : "个人基线需要前后阶段各 5 次验证")
                ForEach(experiments.keys.sorted(), id: \.self) { experimentID in
                    let records = experiments[experimentID] ?? []
                    let baselineValues = records.filter { $0.experimentCondition == "baseline" }.compactMap(\.metricValue)
                    let interventionValues = records.filter { $0.experimentCondition == "intervention" }.compactMap(\.metricValue)
                    let interval = feedbackExperimentInterval(baseline: baselineValues, intervention: interventionValues)
                    let randomizedRate = records.isEmpty ? 0 : Double(records.filter(\.experimentRandomized).count) / Double(records.count)
                    let adherenceRate = records.isEmpty ? 0 : Double(records.filter { $0.experimentAdhered == true }.count) / Double(records.count)
                    let ordered = records.sorted { ($0.createdAtTimestamp ?? Date.distantPast.timeIntervalSince1970) < ($1.createdAtTimestamp ?? Date.distantPast.timeIntervalSince1970) }
                    let washoutHours = records.first?.washoutHours ?? 0
                    let washoutSatisfied = washoutHours == 0 || zip(ordered.dropFirst(), ordered).allSatisfy {
                        ($0.0.createdAtTimestamp ?? Date.distantPast.timeIntervalSince1970) - ($0.1.createdAtTimestamp ?? Date.distantPast.timeIntervalSince1970) >= Double(washoutHours) * 3_600
                    }
                    let protocolRecord = records.first
                    let recommendedTarget = feedbackRecommendedSampleSize(
                        effect: protocolRecord?.minimumMeaningfulDifference ?? 1,
                        deviation: protocolRecord?.expectedStandardDeviation ?? 1,
                        power: protocolRecord?.desiredPower ?? 0.8,
                        correlation: protocolRecord?.autocorrelation ?? 0,
                        missingRate: protocolRecord?.expectedMissingRate ?? 0.1
                    )
                    let target = max(protocolRecord?.experimentTargetPerCondition ?? 3, recommendedTarget)
                    let missing = records.filter { $0.metricValue == nil }
                    let protocolValid = randomizedRate == 1 && adherenceRate >= 0.8 && washoutSatisfied
                        && missing.allSatisfy { $0.experimentMissingReason?.isEmpty == false }
                        && protocolRecord?.minimumMeaningfulDifference != nil && protocolRecord?.observationWindowHours != nil
                        && protocolRecord?.stopCondition?.isEmpty == false
                    let favorableLow = interval.map { records.first?.metricDirection == "higher" ? $0.low : -$0.high }
                    let conclusion = !protocolValid || baselineValues.count < target || interventionValues.count < target
                        ? "仅作描述性对照，不宣称因果"
                        : (favorableLow ?? 0) >= (protocolRecord?.minimumMeaningfulDifference ?? 0) ? "95% 区间越过最小有意义变化" : "95% 区间尚未越过预注册阈值"
                    Text(baselineValues.count >= target && interventionValues.count >= target
                        ? "\(experimentID)：差值 \(String(format: "%+.2f", interval?.delta ?? 0))，95% 区间 \(String(format: "%.2f", interval?.low ?? 0))–\(String(format: "%.2f", interval?.high ?? 0))；\(conclusion)；随机覆盖 \(Int((randomizedRate * 100).rounded()))%，缺失 \(missing.count) 轮"
                        : "\(experimentID)：继续采样 A \(baselineValues.count)/\(target)，B \(interventionValues.count)/\(target)，缺失 \(missing.count) 轮")
                }
            }
            .font(.caption)
            .foregroundStyle(AppleSemanticColor.secondaryText)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 6)
        } label: {
            Text("个人基线与对照实验").font(.headline).accessibleLineLimit(2)
        }
    }

    private var experienceFeedback: some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 12) {
                Text("这些评价会进入同一份可追踪历史，用来改进提醒时机与教练复杂度。")
                    .font(.caption)
                    .foregroundStyle(AppleSemanticColor.secondaryText)
                VStack(alignment: .leading, spacing: 6) {
                    Text("最近的验证提醒")
                    AppleAdaptiveRow {
                        experienceButton("有帮助", target: "reminder", value: "helpful", reason: "on-time")
                        experienceButton("内容对，时机不对", target: "reminder", value: "partial", reason: "right-content-wrong-time")
                    }
                    AppleAdaptiveRow {
                        experienceButton("太频繁", target: "reminder", value: "unhelpful", reason: "too-frequent")
                        experienceButton("不相关", target: "reminder", value: "unhelpful", reason: "not-relevant")
                    }
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text("最近的教练建议")
                    AppleAdaptiveRow {
                        experienceButton("有帮助", target: "coach", value: "helpful", reason: "actionable")
                        experienceButton("太复杂", target: "coach", value: "partial", reason: "too-complex")
                        experienceButton("没帮助", target: "coach", value: "unhelpful", reason: "not-relevant")
                    }
                }
                if let latest = store.feedbackState.experiences.last {
                    Text("已记录最近评价：\(latest.label) · \(latest.value)")
                        .font(.caption)
                        .foregroundStyle(AppleSemanticColor.secondaryText)
                }
            }
            .padding(.top, 6)
        } label: {
            Text("训练系统也接受反馈").font(.headline).accessibleLineLimit(2)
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
            Text(label).font(.caption).foregroundStyle(AppleSemanticColor.secondaryText).accessibleLineLimit(2)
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

private func feedbackRecommendedSampleSize(effect: Double, deviation: Double, power: Double, correlation: Double, missingRate: Double) -> Int {
    let powerZ = power >= 0.95 ? 1.645 : power >= 0.9 ? 1.282 : 0.842
    let independent = 2 * pow(1.96 + powerZ, 2) * pow(max(0.0001, deviation) / max(0.0001, effect), 2)
    let inflation = (1 + min(0.8, max(-0.5, correlation))) / max(0.2, 1 - min(0.8, max(-0.5, correlation)))
    return min(200, max(3, Int(ceil(independent * inflation / max(0.5, 1 - min(0.5, max(0, missingRate)))))))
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
    @State private var minimumMeaningfulDifference = 1.0
    @State private var expectedStandardDeviation = 1.0
    @State private var desiredPower = 0.8
    @State private var autocorrelation = 0.0
    @State private var expectedMissingRate = 0.1
    @State private var observationWindowHours = 24
    @State private var stopCondition = "出现明确不利效果、负担不可接受或安全风险时停止"

    // 共用原有校验条件，让自然标题与原生禁用状态使用同一颜色语义。
    private var canStartTraining: Bool {
        !store.isBusy
            && !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !prediction.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !successCriterion.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var recommendedTarget: Int {
        feedbackRecommendedSampleSize(effect: minimumMeaningfulDifference, deviation: expectedStandardDeviation, power: desiredPower, correlation: autocorrelation, missingRate: expectedMissingRate)
    }

    var body: some View {
        GroupBox("开始一次完整训练") {
            VStack(alignment: .leading, spacing: 12) {
                Picker("场景", selection: $context) {
                    ForEach(FeedbackWatchContext.allCases, id: \.self) { Text($0.label).tag($0) }
                }
                .pickerStyle(.segmented)
                AppleLabeledTextField("我要观察什么？", text: $title)
                AppleLabeledTextField("行动前，我预测会发生什么？", text: $prediction, axis: .vertical)
                    .lineLimit(2...4)
                AppleLabeledTextField("怎样才算达到标准？", text: $successCriterion, axis: .vertical)
                    .lineLimit(2...3)
                AppleAdaptiveRow {
                    Slider(value: Binding(
                        get: { Double(confidence) },
                        set: { confidence = Int($0.rounded()) }
                    ), in: 0...100, step: 5)
                    .accessibilityLabel("预测信心")
                    .accessibilityValue("\(confidence)%")
                    Text("信心 \(confidence)%").font(.caption).monospacedDigit().accessibleLineLimit(1).frame(minWidth: 74, alignment: .leading)
                    AppleReadableButton("开始训练", color: canStartTraining ? .white : AppleSemanticColor.neutralAction) {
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
                                experimentTargetPerCondition: max(experimentTargetPerCondition, recommendedTarget),
                                metricDirection: metricDirection,
                                metricName: metricName,
                                washoutHours: washoutHours,
                                minimumMeaningfulDifference: minimumMeaningfulDifference,
                                expectedStandardDeviation: expectedStandardDeviation,
                                desiredPower: desiredPower,
                                autocorrelation: autocorrelation,
                                expectedMissingRate: expectedMissingRate,
                                observationWindowHours: observationWindowHours,
                                stopCondition: stopCondition
                            )
                            if store.errorMessage.isEmpty {
                                title = ""; prediction = ""; successCriterion = ""; experimentID = ""; metricName = ""
                            }
                        }
                    }
                    .buttonStyle(ApplePrimaryButtonStyle())
                    .disabled(!canStartTraining)
                }
                DisclosureGroup {
                    AppleLabeledTextField("实验名称", text: $experimentID)
                    Toggle("由系统等概率随机分配", isOn: $experimentRandomized)
                        .disabled(!store.feedbackState.settings.researchModeEnabled)
                    Picker("本轮条件", selection: $experimentCondition) {
                        Text("A · 原方法").tag("baseline")
                        Text("B · 新调整").tag("intervention")
                    }.pickerStyle(.segmented).disabled(experimentRandomized && store.feedbackState.settings.researchModeEnabled)
                    AppleLabeledTextField("量化指标，例如用时分钟", text: $metricName)
                    Picker("更好方向", selection: $metricDirection) {
                        Text("越低越好").tag("lower")
                        Text("越高越好").tag("higher")
                    }.pickerStyle(.segmented)
                    Stepper("每组预注册样本：\(experimentTargetPerCondition)（动态建议 \(recommendedTarget)）", value: $experimentTargetPerCondition, in: 3...200)
                    TextField("最小有意义变化", value: $minimumMeaningfulDifference, format: .number)
                    TextField("预计标准差", value: $expectedStandardDeviation, format: .number)
                    Picker("统计把握度", selection: $desiredPower) {
                        Text("80%").tag(0.8)
                        Text("90%").tag(0.9)
                        Text("95%").tag(0.95)
                    }.pickerStyle(.segmented)
                    Stepper("预计自相关：\(autocorrelation, specifier: "%.2f")", value: $autocorrelation, in: -0.5...0.8, step: 0.05)
                    Stepper("预计缺失率：\(expectedMissingRate, specifier: "%.0f")%", value: Binding(get: { expectedMissingRate * 100 }, set: { expectedMissingRate = $0 / 100 }), in: 0...50, step: 5)
                    Stepper("观察窗口：\(observationWindowHours) 小时", value: $observationWindowHours, in: 1...8_760)
                    Stepper("洗脱间隔：\(washoutHours) 小时", value: $washoutHours, in: 0...720)
                    AppleLabeledTextField("中止条件", text: $stopCondition, axis: .vertical).lineLimit(2...3)
                } label: {
                    // 展开标题使用操作文字色，避免系统分组样式再次淡化；大字号可以完整换行。
                    AppleReadableText("个人 N-of-1 对照实验（可选）", color: AppleSemanticColor.actionText, lineLimit: 2)
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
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
    @State private var experimentMetricMissing = false
    @State private var experimentMissingReason = ""
    @State private var experimentViewedEarly = false
    @State private var experimentStoppedReason = ""

    init(record: AppleFeedbackRecord) {
        self.record = record
        _title = State(initialValue: record.title)
    }

    var body: some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 14) {
                AppleAdaptiveRow {
                    Label(record.context.label, systemImage: "circle.fill").font(.caption)
                    Text(record.status).font(.caption.bold()).foregroundStyle(statusColor)
                    Spacer()
                    Text(feedbackDate(record.createdAt)?.formatted(date: .abbreviated, time: .shortened) ?? record.createdAt)
                        .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                }
                if !record.signal.isEmpty {
                    AppleLabeledValue("捕捉信号", value: record.signal)
                }
                if let predictionEvent = record.predictionEvent {
                    AppleLabeledValue("行动前预测", value: predictionEvent.note ?? "私密内容")
                    if record.hasSuccessCriterion { AppleLabeledValue("成功标准", value: record.successCriterion ?? "私密内容未保存") }
                    AppleLabeledValue("预测信心", value: "\(record.confidence)%")
                    if let experimentID = record.experimentID {
                        AppleLabeledValue("个人对照实验", value: "\(experimentID) · \(record.experimentCondition == "intervention" ? "B 新调整" : "A 原方法")")
                    }
                }
                if record.hasQuickOutcomeMarker {
                    AppleLabeledValue("手表结果标记", value: quickOutcomeLabel)
                }
                if !record.result.isEmpty { AppleLabeledValue("真实结果", value: record.result) }
                if !record.calibration.isEmpty { AppleLabeledValue("校准发现", value: record.calibration) }
                if !record.adjustment.isEmpty { AppleLabeledValue("下一次调整", value: record.adjustment) }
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
            AppleLabeledTextField("训练主题", text: $title)
            AppleLabeledTextField("怎样才算达到标准？", text: $successCriterion, axis: .vertical).lineLimit(2...3)
            AppleLabeledTextField("接下来会发生什么？", text: $prediction, axis: .vertical).lineLimit(2...4)
            Slider(value: Binding(get: { Double(confidence) }, set: { confidence = Int($0.rounded()) }), in: 0...100, step: 5)
                .accessibilityLabel("预测信心")
                .accessibilityValue("\(confidence)%")
            Button("保存预测 · 信心 \(confidence)%") {
                Task { await store.recordFeedbackPrediction(for: record, context: record.context, title: title, prediction: prediction, confidence: confidence, successCriterion: successCriterion) }
            }
            .buttonStyle(ApplePrimaryButtonStyle())
            .disabled(store.isBusy || prediction.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || successCriterion.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        } else if record.resultEvent == nil {
            Text("记录真实结果").font(.headline)
            if record.hasQuickOutcomeMarker {
                Label("手表已标记“\(quickOutcomeLabel)”，请补充可观察事实后再进入校准。", systemImage: "applewatch")
                    .font(.caption)
                    .foregroundStyle(AppleSemanticColor.secondaryText)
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
            AppleLabeledTextField("实际发生了什么？", text: $result, axis: .vertical).lineLimit(2...4)
            if record.experimentID != nil {
                Toggle("本轮指标缺失", isOn: $experimentMetricMissing)
                if experimentMetricMissing {
                    AppleLabeledTextField("缺失原因", text: $experimentMissingReason)
                } else {
                    AppleLabeledTextField(verbatim: record.metricName ?? "实验指标实测值", text: $metricValue)
                }
                Toggle("本轮按预先设定的方法执行", isOn: $experimentAdhered)
                Toggle("曾提前查看累计结果", isOn: $experimentViewedEarly)
                AppleLabeledTextField("混杂因素（可选）", text: $experimentConfounders)
                AppleLabeledTextField("提前停止原因（可选）", text: $experimentStoppedReason)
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
                        metricValue: experimentMetricMissing ? nil : Double(metricValue),
                        experimentAdhered: record.experimentID == nil ? nil : experimentAdhered,
                        experimentConfounders: experimentConfounders,
                        experimentMissingReason: experimentMetricMissing ? experimentMissingReason : nil,
                        experimentViewedEarly: experimentViewedEarly,
                        experimentStoppedReason: experimentStoppedReason
                    )
                }
            }
                .buttonStyle(ApplePrimaryButtonStyle())
                .disabled(store.isBusy
                    || (!store.feedbackState.settings.sensitiveMode && result.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    || (record.experimentID != nil && ((!experimentMetricMissing && Double(metricValue) == nil) || (experimentMetricMissing && experimentMissingReason.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty))))
        } else if record.calibrationEvent == nil {
            Text("校准预测").font(.headline)
            AppleLabeledTextField("预测与现实之间，最重要的偏差是什么？", text: $calibration, axis: .vertical).lineLimit(2...4)
            Button("保存校准") { Task { await store.recordFeedbackCalibration(record, note: calibration) } }
                .buttonStyle(ApplePrimaryButtonStyle()).disabled(store.isBusy || calibration.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        } else if record.adjustmentEvent == nil {
            Text("迁移到下一次").font(.headline)
            AppleLabeledTextField("下一次只改变哪一件事？", text: $adjustment, axis: .vertical).lineLimit(2...4)
            Stepper("\(delayDays) 天后验证", value: $delayDays, in: 1...30)
            Button("保存调整") { Task { await store.recordFeedbackAdjustment(record, note: adjustment, delayDays: delayDays) } }
                .buttonStyle(ApplePrimaryButtonStyle()).disabled(store.isBusy || adjustment.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        } else if !record.hasCompletedFollowUp {
            Text(record.isDue() ? "这个调整仍然有效吗？" : "等待长期验证").font(.headline)
            if let followUpAt = record.followUpAt, let date = feedbackDate(followUpAt) {
                Text("计划验证：\(date.formatted(date: .abbreviated, time: .shortened))").font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
            }
            AppleLabeledTextField("补充一句（可选）", text: $verificationNote)
            AppleAdaptiveRow {
                verificationButton("有效", value: "effective")
                verificationButton("部分有效", value: "partial")
                verificationButton("无效", value: "ineffective")
            }
        } else {
            Label(verificationLabel, systemImage: verificationSymbol).foregroundStyle(verificationColor)
            if !record.verification.isEmpty { Text(record.verification).foregroundStyle(AppleSemanticColor.secondaryText) }
        }
    }

    private func verificationButton(_ label: String, value: String) -> some View {
        Button(label) {
            Task { await store.recordFeedbackVerification(record, value: value, note: verificationNote) }
        }
        .buttonStyle(.bordered)
        .tint(verificationColor(for: value))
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

    private var verificationSymbol: String {
        switch record.verificationValue {
        case "effective": return "checkmark.seal.fill"
        case "partial": return "minus.circle.fill"
        default: return "xmark.circle.fill"
        }
    }

    private var verificationColor: Color { verificationColor(for: record.verificationValue) }

    private func verificationColor(for value: String) -> Color {
        // 完成验证不代表有效；结果同时由文字和符号表达，不只依赖颜色。
        switch value {
        case "effective": return AppleSemanticColor.success
        case "partial": return AppleSemanticColor.warning
        default: return AppleSemanticColor.neutralAction
        }
    }

    private var statusColor: Color {
        record.hasCompletedFollowUp ? verificationColor : record.isDue() ? AppleSemanticColor.warning : AppleSemanticColor.secondaryText
    }
}
