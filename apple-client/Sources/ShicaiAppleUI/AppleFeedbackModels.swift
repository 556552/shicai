import Foundation
import ShicaiFeedbackWatchCore

public struct AppleFeedbackSettings: Equatable, Sendable {
    public var adaptiveInterventionsEnabled: Bool
    public var allowExperimentalInterventions: Bool
    public var captureSystemNotices: Bool
    public var coachEnabled: Bool
    public var coachingMode: String
    public var enabled: Bool
    public var fadeOutEnabled: Bool
    public var promptAfterGeneration: Bool
    public var quietHoursEnd: Int
    public var quietHoursStart: Int
    public var retentionDays: Int
    public var researchModeEnabled: Bool
    public var researchDesign: String
    public var sensitiveMode: Bool
    public var trainingReminders: Bool

    init(_ value: JSONValue?) {
        let source = value?.objectValue ?? [:]
        adaptiveInterventionsEnabled = source.bool("adaptiveInterventionsEnabled", default: true)
        allowExperimentalInterventions = source.bool("allowExperimentalInterventions")
        captureSystemNotices = source.bool("captureSystemNotices", default: true)
        coachEnabled = source.bool("coachEnabled", default: true)
        coachingMode = source.string("coachingMode", default: "balanced")
        enabled = source.bool("enabled", default: true)
        fadeOutEnabled = source.bool("fadeOutEnabled", default: true)
        promptAfterGeneration = source.bool("promptAfterGeneration", default: true)
        quietHoursEnd = source.int("quietHoursEnd", default: 8)
        quietHoursStart = source.int("quietHoursStart", default: 22)
        retentionDays = source.int("retentionDays")
        researchModeEnabled = source.bool("researchModeEnabled")
        researchDesign = ["aa", "micro-randomized", "off", "shadow"].contains(source.string("researchDesign"))
            ? source.string("researchDesign") : "off"
        sensitiveMode = source.bool("sensitiveMode")
        trainingReminders = source.bool("trainingReminders")
    }

    var payload: JSONValue {
        .object([
            "adaptiveInterventionsEnabled": .bool(adaptiveInterventionsEnabled),
            "allowExperimentalInterventions": .bool(allowExperimentalInterventions),
            "captureSystemNotices": .bool(captureSystemNotices),
            "coachEnabled": .bool(coachEnabled),
            "coachingMode": .string(coachingMode),
            "enabled": .bool(enabled),
            "fadeOutEnabled": .bool(fadeOutEnabled),
            "promptAfterGeneration": .bool(promptAfterGeneration),
            "quietHoursEnd": .number(Double(quietHoursEnd)),
            "quietHoursStart": .number(Double(quietHoursStart)),
            "retentionDays": .number(Double(retentionDays)),
            "researchModeEnabled": .bool(researchModeEnabled),
            "researchDesign": .string(researchDesign),
            "sensitiveMode": .bool(sensitiveMode),
            "trainingReminders": .bool(trainingReminders),
        ])
    }
}

public struct AppleFeedbackEvent: Identifiable, Equatable, Sendable {
    public let id: String
    public let context: FeedbackWatchContext
    public let createdAt: String
    public let createdAtTimestamp: TimeInterval
    let scheduledTimestamp: TimeInterval?
    let followUpTimestamp: TimeInterval?
    let nextFollowUpTimestamp: TimeInterval?
    public let label: String
    public let loopID: String?
    public let meta: [String: JSONValue]
    public let note: String?
    public let phase: String
    public let value: String

    init?(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        let id = source.string("id")
        let createdAt = source.string("createdAt")
        guard !id.isEmpty, let parsedDate = feedbackDate(createdAt) else { return nil }
        self.id = id
        context = FeedbackWatchContext(rawValue: source.string("context")) ?? .work
        self.createdAt = createdAt
        createdAtTimestamp = parsedDate.timeIntervalSince1970
        label = source.string("label")
        loopID = source["loopId"]?.stringValue
        meta = source.object("meta")
        // 事件不可变，日期只在后台构造状态时解析；视图、通知与 Spotlight 共用结果。
        scheduledTimestamp = meta["scheduledFor"]?.stringValue.flatMap(feedbackDate)?.timeIntervalSince1970
        followUpTimestamp = meta["followUpAt"]?.stringValue.flatMap(feedbackDate)?.timeIntervalSince1970
        nextFollowUpTimestamp = meta["nextFollowUpAt"]?.stringValue.flatMap(feedbackDate)?.timeIntervalSince1970
        note = source["note"]?.stringValue
        phase = source.string("phase", default: "reflection")
        self.value = source.string("value")
    }

    var stage: String { meta.string("trainingStage") }
}

public struct AppleFeedbackRecord: Identifiable, Equatable, Sendable {
    public let id: String
    public let context: FeedbackWatchContext
    public let createdAt: String
    public let createdAtTimestamp: TimeInterval?
    public let title: String
    public let events: [AppleFeedbackEvent]
    public let signalEvent: AppleFeedbackEvent?
    public let predictionEvent: AppleFeedbackEvent?
    public let outcomeMarkerEvent: AppleFeedbackEvent?
    public let resultEvent: AppleFeedbackEvent?
    public let calibrationEvent: AppleFeedbackEvent?
    public let adjustmentEvent: AppleFeedbackEvent?
    public let verificationEvent: AppleFeedbackEvent?

    public var signal: String { signalEvent?.note ?? "" }
    public var prediction: String { predictionEvent?.note ?? "" }
    public var result: String { resultEvent?.note ?? "" }
    public var calibration: String { calibrationEvent?.note ?? "" }
    public var adjustment: String { adjustmentEvent?.note ?? "" }
    public var verification: String { completedVerificationEvent?.note ?? "" }
    public var outcome: String { resultEvent?.value ?? outcomeMarkerEvent?.value ?? "" }
    public var hasQuickOutcomeMarker: Bool { outcomeMarkerEvent != nil && resultEvent == nil }
    public var verificationValue: String { completedVerificationEvent?.value ?? "" }
    public var activeVerificationEvent: AppleFeedbackEvent? {
        guard let verificationEvent else { return nil }
        guard let adjustmentEvent else { return verificationEvent }
        guard verificationEvent.createdAtTimestamp >= adjustmentEvent.createdAtTimestamp else { return nil }
        return verificationEvent
    }
    public var completedVerificationEvent: AppleFeedbackEvent? {
        guard let event = activeVerificationEvent,
              event.meta.bool("countsTowardRetention", default: true) else { return nil }
        let horizonDays = event.meta.int("verificationHorizonDays")
        guard horizonDays > 0 else { return event }
        let scheduledTimestamp = event.scheduledTimestamp
            ?? adjustmentEvent.map { $0.createdAtTimestamp + Double(horizonDays) * 86_400 }
        guard let scheduledTimestamp, event.createdAtTimestamp >= scheduledTimestamp - 300 else { return nil }
        return event
    }
    public var followUpAt: String? { activeVerificationEvent?.meta["nextFollowUpAt"]?.stringValue ?? adjustmentEvent?.meta.string("followUpAt") }
    var followUpTimestamp: TimeInterval? {
        if let event = activeVerificationEvent, event.meta["nextFollowUpAt"]?.stringValue != nil { return event.nextFollowUpTimestamp }
        return adjustmentEvent?.followUpTimestamp
    }
    public var hasCompletedFollowUp: Bool { completedVerificationEvent != nil && completedVerificationEvent?.meta["nextFollowUpAt"]?.stringValue == nil }
    public var confidence: Int { predictionEvent?.meta.int("confidence", default: 50) ?? 50 }
    public var successCriterion: String? { predictionEvent?.meta["successCriterion"]?.stringValue }
    public var hasSuccessCriterion: Bool { successCriterion != nil || predictionEvent?.meta.bool("successCriterionPresent") == true }
    public var criterionResult: String? { resultEvent?.meta["criterionResult"]?.stringValue ?? outcomeMarkerEvent?.meta["criterionResult"]?.stringValue }
    public var completionDegree: Int? { resultEvent?.meta["completionDegree"]?.doubleValue.map { Int($0.rounded()) } }
    public var evidenceSource: String? { resultEvent?.meta["evidenceSource"]?.stringValue }
    public var experimentCondition: String? { predictionEvent?.meta["experimentCondition"]?.stringValue }
    public var experimentRandomized: Bool { predictionEvent?.meta.bool("experimentRandomized") ?? false }
    public var experimentAdhered: Bool? { resultEvent?.meta["experimentAdhered"]?.boolValue }
    public var experimentConfounders: String? { resultEvent?.meta["experimentConfounders"]?.stringValue }
    public var experimentMissingReason: String? { resultEvent?.meta["experimentMissingReason"]?.stringValue }
    public var experimentViewedEarly: Bool { resultEvent?.meta.bool("experimentViewedEarly") ?? false }
    public var experimentStoppedReason: String? { resultEvent?.meta["experimentStoppedReason"]?.stringValue }
    public var experimentID: String? { predictionEvent?.meta["experimentId"]?.stringValue }
    public var experimentTargetPerCondition: Int { predictionEvent?.meta.int("experimentTargetPerCondition", default: 3) ?? 3 }
    public var metricDirection: String { predictionEvent?.meta.string("metricDirection", default: "lower") ?? "lower" }
    public var metricName: String? { predictionEvent?.meta["metricName"]?.stringValue }
    public var metricValue: Double? { resultEvent?.meta["metricValue"]?.doubleValue }
    public var minimumMeaningfulDifference: Double? { predictionEvent?.meta["minimumMeaningfulDifference"]?.doubleValue }
    public var expectedStandardDeviation: Double? { predictionEvent?.meta["expectedStandardDeviation"]?.doubleValue }
    public var desiredPower: Double? { predictionEvent?.meta["desiredPower"]?.doubleValue }
    public var autocorrelation: Double? { predictionEvent?.meta["autocorrelation"]?.doubleValue }
    public var expectedMissingRate: Double? { predictionEvent?.meta["expectedMissingRate"]?.doubleValue }
    public var observationWindowHours: Int? { predictionEvent?.meta["observationWindowHours"]?.intValue }
    public var stopCondition: String? { predictionEvent?.meta["stopCondition"]?.stringValue }
    public var washoutHours: Int { predictionEvent?.meta.int("washoutHours") ?? 0 }

    public var status: String {
        if completedVerificationEvent != nil {
            return completedVerificationEvent?.meta["nextFollowUpAt"]?.stringValue == nil ? "已验证" : "长期验证"
        }
        if adjustmentEvent != nil { return "待验证" }
        if calibrationEvent != nil { return "待迁移" }
        if resultEvent != nil { return "待校准" }
        if outcomeMarkerEvent != nil { return "待补充结果证据" }
        if predictionEvent != nil { return "进行中" }
        return "待补充预测"
    }

    public func isDue(now: Date = Date()) -> Bool {
        guard adjustmentEvent != nil, !hasCompletedFollowUp,
              let followUpTimestamp else { return false }
        return followUpTimestamp <= now.timeIntervalSince1970
    }
}

public struct AppleFeedbackState: Equatable, Sendable {
    public let experiences: [AppleFeedbackEvent]
    public let records: [AppleFeedbackRecord]
    public var settings: AppleFeedbackSettings
    let statistics: AppleFeedbackStatistics

    public static let empty = AppleFeedbackState(experiences: [], records: [], settings: AppleFeedbackSettings(nil))

    public init(_ value: JSONValue) {
        let source = value.objectValue ?? [:]
        self.init(events: source.array("events").compactMap(AppleFeedbackEvent.init), settings: AppleFeedbackSettings(source["settings"]))
    }

    init(events: [AppleFeedbackEvent], settings: AppleFeedbackSettings) {
        self.settings = settings
        experiences = events.filter { $0.meta.bool("trainingExperience") }
        let grouped = Dictionary(grouping: events.filter {
            $0.meta.bool("training") && !$0.meta.bool("deleted") && $0.value != "training-deleted" && $0.loopID?.isEmpty == false
        }, by: { $0.loopID ?? "" })
        records = grouped.compactMap { loopID, rawEvents in
            let sorted = rawEvents.sorted { $0.createdAtTimestamp < $1.createdAtTimestamp }
            let signal = sorted.last(where: { $0.stage == "signal" })
            let predictions = sorted.filter { $0.stage == "prediction" }
            guard signal != nil || !predictions.isEmpty else { return nil }
            let prediction = predictions.last
            let firstPrediction = predictions.first
            let context = firstPrediction?.context ?? signal?.context ?? .work
            let title = [
                prediction?.meta.string("goal"),
                firstPrediction?.meta.string("goal"),
                signal?.meta.string("goal"),
            ].compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
                .first(where: { !$0.isEmpty }) ?? "待续接的反馈信号"
            let createdAt = signal?.createdAt ?? firstPrediction?.createdAt ?? sorted[0].createdAt
            return AppleFeedbackRecord(
                id: loopID,
                context: context,
                createdAt: createdAt,
                createdAtTimestamp: signal?.createdAtTimestamp ?? firstPrediction?.createdAtTimestamp ?? sorted[0].createdAtTimestamp,
                title: title,
                events: sorted,
                signalEvent: signal,
                predictionEvent: prediction,
                outcomeMarkerEvent: sorted.last(where: { $0.stage == "result_marker" }),
                resultEvent: sorted.last(where: { $0.stage == "result" }),
                calibrationEvent: sorted.last(where: { $0.stage == "calibration" }),
                adjustmentEvent: sorted.last(where: { $0.stage == "adjustment" }),
                verificationEvent: sorted.last(where: { $0.stage == "verification" })
            )
        }.sorted(by: sortByPrecomputedTimestampDesc)
        statistics = AppleFeedbackStatistics(records: records)
    }

    private init(
        experiences: [AppleFeedbackEvent],
        records: [AppleFeedbackRecord],
        settings: AppleFeedbackSettings
    ) {
        self.experiences = experiences
        self.records = records
        statistics = AppleFeedbackStatistics(records: records)
        self.settings = settings
    }

    public func watchProjection(now: Date = Date(), phoneReminderLeaseUntil: Date? = nil) -> FeedbackWatchProjection {
        let pendingVerification = records.compactMap { record -> (AppleFeedbackRecord, TimeInterval?)? in
            guard record.adjustmentEvent != nil, !record.hasCompletedFollowUp else { return nil }
            return (record, record.followUpTimestamp)
        }.sorted { sortByOptionalTimestamp($0.1, $1.1) }.map(\.0)
        let verificationPrompts = pendingVerification.filter { $0.isDue(now: now) }.map { record in
            FeedbackWatchPrompt(
                id: record.id,
                kind: .verification,
                context: record.context,
                title: settings.sensitiveMode ? "私密训练" : record.title,
                detail: settings.sensitiveMode ? "一个调整等待验证" : record.adjustment,
                dueAt: record.followUpAt
            )
        }
        let outcomePrompts = records.filter {
            $0.predictionEvent != nil && $0.resultEvent == nil && $0.outcomeMarkerEvent == nil
        }.sorted { lhs, rhs in
            sortByOptionalTimestamp(lhs.createdAtTimestamp, rhs.createdAtTimestamp)
        }.map { record in
            FeedbackWatchPrompt(
                id: record.id,
                kind: .outcome,
                context: record.context,
                title: settings.sensitiveMode ? "私密训练" : record.title,
                detail: settings.sensitiveMode ? "记录真实结果" : record.prediction
            )
        }
        let reminderRecord = pendingVerification.first { record in
            record.followUpTimestamp != nil
        }
        return FeedbackWatchProjection(
            prompts: verificationPrompts + outcomePrompts,
            dueCount: verificationPrompts.count,
            pendingCount: verificationPrompts.count + outcomePrompts.count,
            phoneReminderLeaseUntil: phoneReminderLeaseUntil,
            quietHoursEnd: settings.quietHoursEnd,
            quietHoursStart: settings.quietHoursStart,
            reminderPrompt: reminderRecord.map { record in
                FeedbackWatchPrompt(
                    id: record.id,
                    kind: .verification,
                    context: record.context,
                    title: settings.sensitiveMode ? "私密训练" : record.title,
                    detail: settings.sensitiveMode ? "一个调整等待验证" : record.adjustment,
                    dueAt: record.followUpAt
                )
            },
            sensitiveMode: settings.sensitiveMode,
            upcomingCount: pendingVerification.count - verificationPrompts.count,
            updatedAt: now
        )
    }
}

enum AppleFeedbackEventFactory {
    static func watchEvent(_ action: FeedbackWatchAction, state: AppleFeedbackState) throws -> JSONValue {
        let privateMode = state.settings.sensitiveMode
        switch action.kind {
        case .signal:
            guard let signal = FeedbackWatchSignalType(rawValue: action.value) else {
                throw AppleFeedbackError("手表反馈信号无效")
            }
            return event(
                id: action.id,
                loopID: action.loopID,
                context: action.context,
                phase: "intent",
                label: "反馈训练 · 捕捉信号",
                value: "captured",
                note: privateMode ? nil : action.note ?? signal.label,
                createdAt: action.occurredAt,
                meta: [
                    "goal": .string(privateMode ? "私密训练" : "手表捕捉 · \(signal.label)"),
                    "signalType": .string(signal.rawValue),
                    "training": .bool(true),
                    "trainingStage": .string("signal"),
                    "watch": .bool(true),
                ],
                sensitiveMode: privateMode
            )
        case .outcome:
            guard ["achieved", "missed", "partial"].contains(action.value),
                  let record = state.records.first(where: { $0.id == action.loopID }),
                  record.predictionEvent != nil,
                  record.resultEvent == nil,
                  record.outcomeMarkerEvent == nil else { throw AppleFeedbackError("这条训练已经无法记录结果") }
            let criterionResult = action.value == "achieved" ? "met" : action.value == "missed" ? "not-met" : "unresolved"
            return event(
                id: action.id,
                loopID: action.loopID,
                context: record.context,
                phase: "outcome",
                label: "反馈训练 · 手表结果标记",
                value: action.value,
                note: privateMode ? nil : action.note,
                createdAt: action.occurredAt,
                meta: [
                    "criterionResult": .string(criterionResult),
                    "quickMarker": .bool(true),
                    "training": .bool(true),
                    "trainingStage": .string("result_marker"),
                    "watch": .bool(true),
                ],
                sensitiveMode: privateMode
            )
        case .verification:
            guard ["effective", "ineffective", "partial"].contains(action.value),
                  let record = state.records.first(where: { $0.id == action.loopID }),
                  record.adjustmentEvent != nil,
                  !record.hasCompletedFollowUp else { throw AppleFeedbackError("这条训练已经无法验证") }
            guard record.isDue(now: feedbackDate(action.occurredAt) ?? Date()) else {
                throw AppleFeedbackError("还没有到验证时间")
            }
            let horizons = [7, 30, 90, 180]
            let currentHorizon = record.activeVerificationEvent?.meta["nextVerificationHorizonDays"]?.intValue
                ?? record.activeVerificationEvent?.meta["verificationHorizonDays"]?.intValue
                ?? record.adjustmentEvent?.meta["followUpDays"]?.intValue
                ?? 7
            let nextHorizon = action.value == "ineffective"
                ? nil
                : horizons.first(where: { $0 > currentHorizon })
            var meta: [String: JSONValue] = [
                "countsTowardRetention": .bool(true),
                "prompted": .bool(true),
                "schemaVersion": .number(2),
                "scheduledFor": record.followUpAt.map(JSONValue.string) ?? .null,
                "training": .bool(true),
                "trainingStage": .string("verification"),
                "verificationHorizonDays": .number(Double(currentHorizon)),
                "watch": .bool(true),
            ]
            if let nextHorizon,
               let actionDate = feedbackDate(action.occurredAt),
               let adjustmentDate = record.adjustmentEvent.flatMap({ feedbackDate($0.createdAt) }) {
                let nextDate = max(
                    actionDate.addingTimeInterval(86_400),
                    adjustmentDate.addingTimeInterval(Double(nextHorizon) * 86_400)
                )
                meta["nextFollowUpAt"] = .string(isoDate(nextDate))
                meta["nextVerificationHorizonDays"] = .number(Double(nextHorizon))
            }
            return event(
                id: action.id,
                loopID: action.loopID,
                context: record.context,
                phase: "reflection",
                label: "反馈训练 · 延迟验证",
                value: action.value,
                note: privateMode ? nil : action.note,
                createdAt: action.occurredAt,
                meta: meta,
                sensitiveMode: privateMode
            )
        }
    }

    static func prediction(
        loopID: String,
        context: FeedbackWatchContext,
        title: String,
        prediction: String,
        confidence: Int,
        successCriterion: String? = nil,
        experimentID: String? = nil,
        experimentCondition: String? = nil,
        experimentRandomized: Bool = false,
        experimentTargetPerCondition: Int = 3,
        metricDirection: String = "lower",
        metricName: String? = nil,
        washoutHours: Int = 0,
        minimumMeaningfulDifference: Double = 1,
        expectedStandardDeviation: Double = 1,
        desiredPower: Double = 0.8,
        autocorrelation: Double = 0,
        expectedMissingRate: Double = 0.1,
        observationWindowHours: Int = 24,
        stopCondition: String? = nil,
        experimentAssignmentProbability: Double? = nil,
        sensitiveMode: Bool = false
    ) -> JSONValue {
        var meta: [String: JSONValue] = [
            "confidence": .number(Double(min(100, max(0, confidence)))),
            "goal": .string(sensitiveMode ? "私密训练" : String(title.prefix(160))),
            "schemaVersion": .number(2),
            "successCriterionPresent": .bool(successCriterion?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false),
            "training": .bool(true),
            "trainingStage": .string("prediction"),
        ]
        if !sensitiveMode, let successCriterion, !successCriterion.isEmpty {
            meta["successCriterion"] = .string(String(successCriterion.prefix(300)))
        }
        if !sensitiveMode, let experimentID, !experimentID.isEmpty {
            meta["experimentId"] = .string(String(experimentID.prefix(120)))
            meta["experimentCondition"] = .string(experimentCondition == "intervention" ? "intervention" : "baseline")
            meta["experimentRandomized"] = .bool(experimentRandomized)
            if experimentRandomized { meta["experimentAssignmentProbability"] = .number(min(1, max(0, experimentAssignmentProbability ?? 0.5))) }
            meta["experimentTargetPerCondition"] = .number(Double(min(200, max(3, experimentTargetPerCondition))))
            meta["minimumMeaningfulDifference"] = .number(max(0.0001, minimumMeaningfulDifference))
            meta["expectedStandardDeviation"] = .number(max(0.0001, expectedStandardDeviation))
            meta["desiredPower"] = .number(min(0.95, max(0.7, desiredPower)))
            meta["autocorrelation"] = .number(min(0.8, max(-0.5, autocorrelation)))
            meta["expectedMissingRate"] = .number(min(0.5, max(0, expectedMissingRate)))
            meta["observationWindowHours"] = .number(Double(min(8_760, max(1, observationWindowHours))))
            meta["metricDirection"] = .string(metricDirection == "higher" ? "higher" : "lower")
            meta["washoutHours"] = .number(Double(min(720, max(0, washoutHours))))
            if let metricName, !metricName.isEmpty { meta["metricName"] = .string(String(metricName.prefix(80))) }
            if let stopCondition, !stopCondition.isEmpty { meta["stopCondition"] = .string(String(stopCondition.prefix(300))) }
        }
        return event(
            loopID: loopID,
            context: context,
            phase: "intent",
            label: "反馈训练 · 行动前预测",
            value: "predicted",
            note: sensitiveMode ? nil : prediction,
            meta: meta,
            sensitiveMode: sensitiveMode
        )
    }

    static func outcome(_ record: AppleFeedbackRecord, value: String, note: String, criterionResult: String = "unresolved", completionDegree: Int = 50, evidenceSource: String = "observation", metricValue: Double? = nil, experimentAdhered: Bool? = nil, experimentConfounders: String? = nil, experimentMissingReason: String? = nil, experimentViewedEarly: Bool = false, experimentStoppedReason: String? = nil, sensitiveMode: Bool = false) -> JSONValue {
        var meta = trainingMeta("result")
        meta["criterionResult"] = .string(["met", "not-met", "unresolved"].contains(criterionResult) ? criterionResult : "unresolved")
        meta["completionDegree"] = .number(Double(min(100, max(0, completionDegree))))
        meta["evidenceSource"] = .string(["artifact", "external", "measurement", "observation", "self-report"].contains(evidenceSource) ? evidenceSource : "observation")
        if let metricValue, metricValue.isFinite { meta["metricValue"] = .number(metricValue) }
        if let experimentAdhered { meta["experimentAdhered"] = .bool(experimentAdhered) }
        meta["experimentViewedEarly"] = .bool(experimentViewedEarly)
        if !sensitiveMode, let experimentConfounders, !experimentConfounders.isEmpty {
            meta["experimentConfounders"] = .string(String(experimentConfounders.prefix(300)))
        }
        if !sensitiveMode, let experimentMissingReason, !experimentMissingReason.isEmpty {
            meta["experimentMissingReason"] = .string(String(experimentMissingReason.prefix(240)))
        }
        if !sensitiveMode, let experimentStoppedReason, !experimentStoppedReason.isEmpty {
            meta["experimentStoppedReason"] = .string(String(experimentStoppedReason.prefix(240)))
        }
        return event(loopID: record.id, context: record.context, phase: "outcome", label: "反馈训练 · 真实结果", value: value, note: sensitiveMode ? nil : note, meta: meta, sensitiveMode: sensitiveMode)
    }

    static func calibration(_ record: AppleFeedbackRecord, note: String, sensitiveMode: Bool = false) -> JSONValue {
        event(loopID: record.id, context: record.context, phase: "assessment", label: "反馈训练 · 校准发现", value: "calibrated", note: sensitiveMode ? nil : note, meta: trainingMeta("calibration"), sensitiveMode: sensitiveMode)
    }

    static func adjustment(_ record: AppleFeedbackRecord, note: String, delayDays: Int, sensitiveMode: Bool = false) -> JSONValue {
        var meta = trainingMeta("adjustment")
        let normalizedDelay = min(30, max(1, delayDays))
        meta["followUpDays"] = .number(Double(normalizedDelay))
        meta["followUpAt"] = .string(isoDate(Date().addingTimeInterval(Double(normalizedDelay) * 86_400)))
        return event(loopID: record.id, context: record.context, phase: "action", label: "反馈训练 · 下一次调整", value: "adjusted", note: sensitiveMode ? nil : note, meta: meta, sensitiveMode: sensitiveMode)
    }

    static func experience(target: String, value: String, reason: String?) -> JSONValue {
        let createdAt = isoDate(Date())
        var meta: [String: JSONValue] = [
            "experienceTarget": .string(String(target.prefix(40))),
            "trainingExperience": .bool(true),
        ]
        if let reason, !reason.isEmpty { meta["reason"] = .string(String(reason.prefix(120))) }
        return .object([
            "context": .string("system"),
            "createdAt": .string(createdAt),
            "envelope": eventEnvelope(createdAt: createdAt, sensitivity: "personal"),
            "id": .string("apple-feedback-experience-\(UUID().uuidString.lowercased())"),
            "label": .string(target == "reminder" ? "评价反馈提醒" : "评价证据型教练"),
            "meta": .object(meta),
            "phase": .string("assessment"),
            "source": .string("explicit"),
            "value": .string(value),
        ])
    }

    private static func event(
        id: String = "apple-feedback-\(UUID().uuidString.lowercased())",
        loopID: String,
        context: FeedbackWatchContext,
        phase: String,
        label: String,
        value: String,
        note: String? = nil,
        createdAt: String = isoDate(Date()),
        meta: [String: JSONValue],
        sensitiveMode: Bool = false
    ) -> JSONValue {
        var normalizedMeta = meta
        if sensitiveMode { normalizedMeta["contentWithheld"] = .bool(true) }
        var payload: [String: JSONValue] = [
            "context": .string(context.rawValue),
            "createdAt": .string(createdAt),
            "envelope": eventEnvelope(createdAt: createdAt, sensitivity: sensitiveMode ? "sensitive" : "personal"),
            "id": .string(String(id.prefix(120))),
            "label": .string(label),
            "loopId": .string(String(loopID.prefix(120))),
            "meta": .object(normalizedMeta),
            "phase": .string(phase),
            "source": .string("explicit"),
            "value": .string(value),
        ]
        if let note, !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            payload["note"] = .string(String(note.trimmingCharacters(in: .whitespacesAndNewlines).prefix(500)))
        }
        return .object(payload)
    }

    private static func eventEnvelope(createdAt: String, sensitivity: String) -> JSONValue {
        .object([
            "actor": .string("user"),
            "consentScope": .string("sync"),
            "deviceId": .string("apple-client"),
            "evidenceReferences": .array([]),
            "occurredAt": .string(createdAt),
            "provenance": .object([
                "source": .string("user"),
                "verificationStatus": .string("user-confirmed"),
            ]),
            "recordedAt": .string(isoDate(Date())),
            "retentionPolicy": .string("account-setting"),
            "schemaVersion": .number(2),
            "sensitivity": .string(sensitivity),
            "storageScope": .string("account"),
        ])
    }

    private static func trainingMeta(_ stage: String) -> [String: JSONValue] {
        ["schemaVersion": .number(2), "training": .bool(true), "trainingStage": .string(stage)]
    }
}

struct AppleFeedbackError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

func feedbackDate(_ value: String) -> Date? {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter.date(from: value) ?? ISO8601DateFormatter().date(from: value)
}

private func sortByPrecomputedTimestampDesc(_ lhs: AppleFeedbackRecord, _ rhs: AppleFeedbackRecord) -> Bool {
    switch (lhs.createdAtTimestamp, rhs.createdAtTimestamp) {
    case let (left?, right?): return left > right
    case (.some, nil): return true
    case (nil, .some): return false
    case (nil, nil): return false
    }
}

private func sortByOptionalTimestamp(_ lhs: TimeInterval?, _ rhs: TimeInterval?) -> Bool {
    switch (lhs, rhs) {
    case let (left?, right?): return left < right
    case (.some, nil): return true
    case (nil, .some): return false
    case (nil, nil): return false
    }
}

private func isoDate(_ date: Date) -> String {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter.string(from: date)
}


/// 输入沿用状态的时间顺序，保留同时间记录的稳定顺序。
func feedbackRecordsPrioritizing(_ records: [AppleFeedbackRecord], selectedID: String?) -> [AppleFeedbackRecord] {
    guard let selectedID, let index = records.firstIndex(where: { $0.id == selectedID }), index != 0 else { return records }
    var result = records
    result.insert(result.remove(at: index), at: 0)
    return result
}
