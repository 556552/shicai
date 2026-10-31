import Foundation

/// 状态构造发生在后台执行器；界面输入和布局变化只读取已计算的统计与说明。
struct AppleFeedbackStatistics: Equatable, Sendable {
    struct Experiment: Equatable, Sendable, Identifiable {
        let id: String
        let description: String
    }
    let total: Int
    let ongoing: Int
    let decisive: Int
    let effective: Int
    let evidenceDescription: String
    let baselineDescription: String
    let experiments: [Experiment]

    init(records: [AppleFeedbackRecord]) {
        let verified = records.filter { $0.activeVerificationEvent != nil }
        let decisive = verified.filter { ["effective", "ineffective"].contains($0.verificationValue) }
        let partialCount = verified.filter { $0.verificationValue == "partial" }.count
        let scores = decisive.map { $0.verificationValue == "effective" ? 1.0 : 0 }
        let interval = feedbackWilsonInterval(scores)
        let midpoint = min(verified.count / 2, scores.count)
        let baseline = feedbackWilsonInterval(Array(scores.prefix(midpoint)))
        let recent = feedbackWilsonInterval(Array(scores.suffix(from: midpoint)))
        let experiments = Dictionary(grouping: records.filter {
            $0.experimentID != nil && $0.resultEvent != nil
        }, by: { $0.experimentID ?? "" })
        total = records.count
        ongoing = records.filter { !$0.hasCompletedFollowUp }.count
        self.decisive = decisive.count
        effective = decisive.filter { $0.verificationValue == "effective" }.count
        evidenceDescription = interval.count > 0 && interval.high - interval.low <= 0.3
            ? "明确调整效果 \(Int((interval.value * 100).rounded()))%，95% 区间 \(Int((interval.low * 100).rounded()))%–\(Int((interval.high * 100).rounded()))%；部分有效 \(partialCount) 次未折算"
            : "明确有效/无效样本 \(interval.count)，部分有效 \(partialCount) 次；区间仍宽时不显示结论"
        baselineDescription = baseline.count >= 5 && recent.count >= 5
            ? "近期相对个人基线 \(Int(((recent.value - baseline.value) * 100).rounded())) 个百分点"
            : "个人基线需要前后阶段各 5 次验证"
        self.experiments = experiments.keys.sorted().map { experimentID in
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
            return Experiment(id: experimentID, description: baselineValues.count >= target && interventionValues.count >= target
                        ? "\(experimentID)：差值 \(String(format: "%+.2f", interval?.delta ?? 0))，95% 区间 \(String(format: "%.2f", interval?.low ?? 0))–\(String(format: "%.2f", interval?.high ?? 0))；\(conclusion)；随机覆盖 \(Int((randomizedRate * 100).rounded()))%，缺失 \(missing.count) 轮"
                        : "\(experimentID)：继续采样 A \(baselineValues.count)/\(target)，B \(interventionValues.count)/\(target)，缺失 \(missing.count) 轮")
        }
    }
}

func feedbackWilsonInterval(_ scores: [Double]) -> (count: Int, value: Double, low: Double, high: Double) {
    guard !scores.isEmpty else { return (0, 0, 0, 0) }
    let total = Double(scores.count)
    let value = scores.reduce(0, +) / total
    let z = 1.96
    let denominator = 1 + z * z / total
    let center = (value + z * z / (2 * total)) / denominator
    let margin = z * sqrt((value * (1 - value) + z * z / (4 * total)) / total) / denominator
    return (scores.count, value, max(0, center - margin), min(1, center + margin))
}

func feedbackMean(_ values: [Double]) -> Double {
    values.isEmpty ? 0 : values.reduce(0, +) / Double(values.count)
}

func feedbackExperimentInterval(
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

func feedbackRecommendedSampleSize(effect: Double, deviation: Double, power: Double, correlation: Double, missingRate: Double) -> Int {
    let powerZ = power >= 0.95 ? 1.645 : power >= 0.9 ? 1.282 : 0.842
    let independent = 2 * pow(1.96 + powerZ, 2) * pow(max(0.0001, deviation) / max(0.0001, effect), 2)
    let inflation = (1 + min(0.8, max(-0.5, correlation))) / max(0.2, 1 - min(0.8, max(-0.5, correlation)))
    return min(200, max(3, Int(ceil(independent * inflation / max(0.5, 1 - min(0.5, max(0, missingRate)))))))
}