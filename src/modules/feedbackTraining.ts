import { activeFeedbackEvents, type FeedbackEvent } from './feedbackSystem'
import {
  feedbackCalibrationInterval,
  feedbackEvidenceStatus,
  feedbackWeightedEvidenceInterval,
  feedbackWilsonInterval,
  type FeedbackEvidenceStatus,
} from './feedbackMeasurement'

export type FeedbackTrainingContext = 'learning' | 'life' | 'work'
export type FeedbackTrainingOutcome = 'achieved' | 'missed' | 'partial'
export type FeedbackTrainingVerification = 'effective' | 'ineffective' | 'partial' | 'skipped' | 'unresolved'
export type FeedbackTrainingExperimentCondition = 'baseline' | 'intervention'
export type FeedbackTrainingCriterionResult = 'met' | 'not-met' | 'unresolved'
export type FeedbackTrainingEvidenceSource = 'artifact' | 'external' | 'measurement' | 'observation' | 'self-report'
export type FeedbackTrainingMetricDirection = 'higher' | 'lower'
export type FeedbackTrainingStatus = 'adjusting' | 'calibrating' | 'pending' | 'recording' | 'verified'
export type FeedbackTrainingStage = 'adjustment' | 'calibration' | 'decision' | 'prediction' | 'result' | 'result_marker' | 'signal' | 'stage_control' | 'strategy' | 'verification'
export type FeedbackTrainingRevisionStage = 'adjustment' | 'calibration' | 'prediction' | 'result'
export type FeedbackTrainingStrategyStatus = 'active' | 'archived'
export type FeedbackTrainingOptionalStage = 'action' | 'adjustment' | 'calibration' | 'criterion' | 'evidence' | 'prediction' | 'signal' | 'transfer'

export type BeginFeedbackTrainingInput = {
  autocorrelation?: number
  confidence: number
  context: FeedbackTrainingContext
  experimentCondition?: FeedbackTrainingExperimentCondition
  experimentRandomized?: boolean
  experimentId?: string
  experimentTargetPerCondition?: number
  expectedMissingRate?: number
  expectedStandardDeviation?: number
  desiredPower?: number
  minimumMeaningfulDifference?: number
  observationWindowHours?: number
  stopCondition?: string
  metricDirection?: FeedbackTrainingMetricDirection
  metricName?: string
  mechanismId?: string
  mechanismVersion?: string
  washoutHours?: number
  loopId?: string
  parentLoopId?: string
  prediction: string
  signal?: string
  skippedStages?: FeedbackTrainingOptionalStage[]
  successCriterion?: string
  title: string
}

export type FeedbackTrainingRecord = {
  adjustment?: string
  adjustmentEvent?: FeedbackEvent
  calibration?: string
  calibrationEvent?: FeedbackEvent
  autocorrelation?: number
  confidence: number
  completionDegree?: number
  context: FeedbackTrainingContext
  createdAt: string
  durationMinutes?: number
  events: FeedbackEvent[]
  followUpAt?: string
  id: string
  experimentCondition?: FeedbackTrainingExperimentCondition
  experimentAssignmentProbability?: number
  experimentId?: string
  experimentRandomized?: boolean
  experimentTargetPerCondition?: number
  expectedMissingRate?: number
  expectedStandardDeviation?: number
  desiredPower?: number
  minimumMeaningfulDifference?: number
  observationWindowHours?: number
  stopCondition?: string
  experimentMissingReason?: string
  experimentViewedEarly?: boolean
  experimentStoppedReason?: string
  experimentAdhered?: boolean
  experimentConfounders?: string
  criterionResult?: FeedbackTrainingCriterionResult
  evidenceSource?: FeedbackTrainingEvidenceSource
  metricDirection?: FeedbackTrainingMetricDirection
  metricName?: string
  mechanismId?: string
  mechanismVersion?: string
  metricValue?: number
  outcome?: FeedbackTrainingOutcome
  outcomeMarkerEvent?: FeedbackEvent
  parentLoopId?: string
  prediction: string
  predictionEvent?: FeedbackEvent
  result?: string
  resultEvent?: FeedbackEvent
  revisions: Partial<Record<FeedbackTrainingRevisionStage, FeedbackEvent[]>>
  signal?: string
  signalEvent?: FeedbackEvent
  skippedStages: FeedbackTrainingOptionalStage[]
  status: FeedbackTrainingStatus
  strategyEvent?: FeedbackEvent
  strategyStatus?: FeedbackTrainingStrategyStatus
  successCriterion?: string
  successCriterionRecorded: boolean
  title: string
  verification?: string
  verificationEvent?: FeedbackEvent
  verificationEvents: FeedbackEvent[]
  verificationHorizonDays?: number
  verificationValue?: FeedbackTrainingVerification
  washoutHours?: number
}

export type FeedbackTrainingSummary = {
  effectiveRate: number
  pendingCount: number
  sevenDayCount: number
  todayCount: number
  verifiedCount: number
}

export type FeedbackTrainingCapability = {
  detail: string
  evidenceQuality: number
  high: number
  id: 'calibration' | 'evidence' | 'experiment' | 'prediction' | 'signal' | 'transfer'
  label: string
  low: number
  minimumSampleCount: number
  nextTraining: string
  recentDelta?: number
  reliable: boolean
  sampleCount: number
  status: FeedbackEvidenceStatus
  value: number
}

export const FEEDBACK_TRAINING_CONTEXT_LABELS: Readonly<Record<FeedbackTrainingContext, string>> = Object.freeze({
  learning: '学习',
  life: '生活',
  work: '工作',
})

export const FEEDBACK_TRAINING_OUTCOME_LABELS: Readonly<Record<FeedbackTrainingOutcome, string>> = Object.freeze({
  achieved: '已经达成',
  missed: '没有达成',
  partial: '部分达成',
})

export const FEEDBACK_TRAINING_VERIFICATION_LABELS: Readonly<Record<FeedbackTrainingVerification, string>> = Object.freeze({
  effective: '有效',
  ineffective: '没有明显效果',
  partial: '部分有效',
  skipped: '跳过验证',
  unresolved: '无法判定',
})

export const FEEDBACK_TRAINING_REVISION_LABELS: Readonly<Record<FeedbackTrainingRevisionStage, string>> = Object.freeze({
  adjustment: '下一次调整',
  calibration: '校准发现',
  prediction: '行动前预测',
  result: '真实结果',
})

/** 中文注释：研究模式采用等概率随机分配并把概率写入事件，后续分析才能校正选择偏差。 */
export function randomFeedbackExperimentCondition(
  existing: readonly FeedbackTrainingExperimentCondition[] = [],
): {
  condition: FeedbackTrainingExperimentCondition
  probability: number
} {
  const value = globalThis.crypto?.getRandomValues
    ? globalThis.crypto.getRandomValues(new Uint32Array(1))[0]
    : Math.floor(Math.random() * 2 ** 32)
  const baselineCount = existing.filter((condition) => condition === 'baseline').length
  const interventionCount = existing.length - baselineCount
  const baselineProbability = baselineCount === interventionCount
    ? 0.5
    : baselineCount < interventionCount ? 2 / 3 : 1 / 3
  const unit = value / 2 ** 32
  const condition = unit < baselineProbability ? 'baseline' : 'intervention'
  return { condition, probability: condition === 'baseline' ? baselineProbability : 1 - baselineProbability }
}

/** 中文注释：样本量同时考虑效应、方差、自相关、缺失率和把握度，输出每个条件的预注册建议值。 */
export function feedbackExperimentRecommendedSampleSize(input: {
  autocorrelation?: number
  desiredPower?: number
  expectedMissingRate?: number
  expectedStandardDeviation?: number
  minimumMeaningfulDifference?: number
}) {
  const effect = Math.max(0.0001, Number(input.minimumMeaningfulDifference) || 1)
  const deviation = Math.max(0.0001, Number(input.expectedStandardDeviation) || effect)
  const power = Math.max(0.7, Math.min(0.95, Number(input.desiredPower) || 0.8))
  const powerZ = power >= 0.95 ? 1.645 : power >= 0.9 ? 1.282 : power >= 0.85 ? 1.036 : 0.842
  const correlation = Math.max(-0.5, Math.min(0.8, Number(input.autocorrelation) || 0))
  const missingRate = Math.max(0, Math.min(0.5, Number(input.expectedMissingRate) || 0))
  const independent = 2 * (1.96 + powerZ) ** 2 * (deviation / effect) ** 2
  const correlationInflation = (1 + correlation) / Math.max(0.2, 1 - correlation)
  return Math.max(3, Math.min(200, Math.ceil(independent * correlationInflation / Math.max(0.5, 1 - missingRate))))
}

const DAY_MS = 24 * 60 * 60 * 1000
const OPTIONAL_TRAINING_STAGES = new Set<FeedbackTrainingOptionalStage>([
  'action',
  'adjustment',
  'calibration',
  'criterion',
  'evidence',
  'prediction',
  'signal',
  'transfer',
])

function safeNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function safeText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function trainingStage(event: FeedbackEvent) {
  return safeText(event.meta?.trainingStage) as FeedbackTrainingStage | undefined
}

function latestStageEvent(events: FeedbackEvent[], stage: FeedbackTrainingStage) {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (trainingStage(events[index]) === stage) return events[index]
  }
  return undefined
}

function stageEvents(events: FeedbackEvent[], stage: FeedbackTrainingStage) {
  return events.filter((event) => trainingStage(event) === stage)
}

function localDayKey(value: string | Date) {
  const date = typeof value === 'string' ? new Date(value) : value
  if (!Number.isFinite(date.getTime())) return ''
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
}

/** 中文注释：训练记录从不可变反馈事件派生，跨设备合并时不会覆盖另一端已经完成的步骤。 */
const feedbackTrainingRecordsCache = new WeakMap<readonly FeedbackEvent[], FeedbackTrainingRecord[]>()

export function feedbackTrainingRecords(events: readonly FeedbackEvent[]): FeedbackTrainingRecord[] {
  const cached = feedbackTrainingRecordsCache.get(events)
  if (cached) return cached
  const grouped = new Map<string, FeedbackEvent[]>()
  activeFeedbackEvents(events).forEach((event) => {
    if (!event.loopId || event.meta?.training !== true) return
    const current = grouped.get(event.loopId) ?? []
    current.push(event)
    grouped.set(event.loopId, current)
  })

  const records = [...grouped.entries()].flatMap(([id, rawEvents]) => {
    const sorted = [...rawEvents].sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt))
    const signalEvent = latestStageEvent(sorted, 'signal')
    const predictionEvents = stageEvents(sorted, 'prediction')
    const predictionEvent = latestStageEvent(sorted, 'prediction')
    if (!signalEvent && !predictionEvent) return []
    const initialPredictionEvent = predictionEvents[0]
    const anchorEvent = initialPredictionEvent ?? signalEvent ?? sorted[0]
    const resultEvents = stageEvents(sorted, 'result')
    const resultEvent = resultEvents.at(-1)
    const outcomeMarkerEvent = latestStageEvent(sorted, 'result_marker')
    const markerOutcome = outcomeMarkerEvent?.value
    const resultOutcomeEvent = resultEvents.findLast((event) => event.value in FEEDBACK_TRAINING_OUTCOME_LABELS)
      ?? (markerOutcome && markerOutcome in FEEDBACK_TRAINING_OUTCOME_LABELS ? outcomeMarkerEvent : undefined)
    const calibrationEvent = latestStageEvent(sorted, 'calibration')
    const adjustmentEvents = stageEvents(sorted, 'adjustment')
    const adjustmentEvent = adjustmentEvents.at(-1)
    const scheduledAdjustmentEvent = adjustmentEvents.findLast((event) => safeText(event.meta?.followUpAt))
    const verificationEvents = stageEvents(sorted, 'verification')
    const latestVerificationEvent = verificationEvents.at(-1)
    const activeVerificationEvent = latestVerificationEvent
      && (!adjustmentEvent || Date.parse(latestVerificationEvent.createdAt) >= Date.parse(adjustmentEvent.createdAt))
      ? latestVerificationEvent : undefined
    const nextVerificationAt = safeText(activeVerificationEvent?.meta?.nextFollowUpAt)
    const strategyEvent = latestStageEvent(sorted, 'strategy')
    const strategyStatus: FeedbackTrainingStrategyStatus | undefined = strategyEvent
      ? strategyEvent.meta?.strategyStatus === 'archived' ? 'archived' : 'active'
      : undefined
    const context: FeedbackTrainingContext = anchorEvent.context === 'learning' || anchorEvent.context === 'life'
      ? anchorEvent.context
      : 'work'
    const confidence = Math.max(0, Math.min(100, Math.round(
      safeNumber(predictionEvent?.meta?.confidence) ?? safeNumber(initialPredictionEvent?.meta?.confidence) ?? 50,
    )))
    const outcome = resultOutcomeEvent?.value as FeedbackTrainingOutcome | undefined
    const rawCriterionResult = safeText(resultEvent?.meta?.criterionResult) ?? safeText(outcomeMarkerEvent?.meta?.criterionResult)
    const criterionResult: FeedbackTrainingCriterionResult | undefined = rawCriterionResult === 'met' || rawCriterionResult === 'not-met'
      ? rawCriterionResult
      : rawCriterionResult === 'unresolved'
        ? 'unresolved'
        : outcome === 'achieved'
          ? 'met'
          : outcome === 'missed' ? 'not-met' : undefined
    const verificationValue = activeVerificationEvent?.value as FeedbackTrainingVerification | undefined
    const experimentCondition: FeedbackTrainingExperimentCondition | undefined = initialPredictionEvent?.meta?.experimentCondition === 'baseline'
      ? 'baseline'
      : initialPredictionEvent?.meta?.experimentCondition === 'intervention' ? 'intervention' : undefined
    const metricDirection: FeedbackTrainingMetricDirection = initialPredictionEvent?.meta?.metricDirection === 'higher'
      ? 'higher'
      : 'lower'
    const rawDurationMinutes = safeNumber(resultEvent?.meta?.durationMinutes)
      ?? safeNumber(resultOutcomeEvent?.meta?.durationMinutes)
    const skippedStages = [
      ...(safeText(initialPredictionEvent?.meta?.skippedStages) ?? '').split(',').filter(Boolean),
      ...sorted.filter((event) => event.meta?.trainingStage === 'stage_control'
        && (event.value === 'skipped' || event.value === 'not-applicable'))
        .map((event) => safeText(event.meta?.controlledStage)),
    ].filter((stage): stage is FeedbackTrainingOptionalStage => OPTIONAL_TRAINING_STAGES.has(stage as FeedbackTrainingOptionalStage))
    const record: FeedbackTrainingRecord = {
      adjustment: adjustmentEvent?.note,
      adjustmentEvent,
      autocorrelation: safeNumber(initialPredictionEvent?.meta?.autocorrelation),
      calibration: calibrationEvent?.note,
      calibrationEvent,
      confidence,
      completionDegree: safeNumber(resultEvent?.meta?.completionDegree),
      context,
      createdAt: anchorEvent.createdAt,
      // 历史版本曾把空输入保存成 0；非正数不应伪装成真实用时。
      durationMinutes: rawDurationMinutes !== undefined && rawDurationMinutes > 0 ? rawDurationMinutes : undefined,
      events: sorted,
      followUpAt: nextVerificationAt ?? safeText(scheduledAdjustmentEvent?.meta?.followUpAt),
      id,
      experimentCondition,
      experimentAssignmentProbability: safeNumber(initialPredictionEvent?.meta?.experimentAssignmentProbability),
      experimentId: safeText(initialPredictionEvent?.meta?.experimentId),
      experimentRandomized: initialPredictionEvent?.meta?.experimentRandomized === true,
      experimentTargetPerCondition: safeNumber(initialPredictionEvent?.meta?.experimentTargetPerCondition),
      expectedMissingRate: safeNumber(initialPredictionEvent?.meta?.expectedMissingRate),
      expectedStandardDeviation: safeNumber(initialPredictionEvent?.meta?.expectedStandardDeviation),
      desiredPower: safeNumber(initialPredictionEvent?.meta?.desiredPower),
      minimumMeaningfulDifference: safeNumber(initialPredictionEvent?.meta?.minimumMeaningfulDifference),
      observationWindowHours: safeNumber(initialPredictionEvent?.meta?.observationWindowHours),
      stopCondition: safeText(initialPredictionEvent?.meta?.stopCondition),
      experimentAdhered: typeof resultEvent?.meta?.experimentAdhered === 'boolean'
        ? resultEvent.meta.experimentAdhered
        : undefined,
      experimentConfounders: safeText(resultEvent?.meta?.experimentConfounders),
      experimentMissingReason: safeText(resultEvent?.meta?.experimentMissingReason),
      experimentViewedEarly: resultEvent?.meta?.experimentViewedEarly === true,
      experimentStoppedReason: safeText(resultEvent?.meta?.experimentStoppedReason),
      criterionResult,
      evidenceSource: safeText(resultEvent?.meta?.evidenceSource) as FeedbackTrainingEvidenceSource | undefined,
      metricDirection,
      metricName: safeText(initialPredictionEvent?.meta?.metricName),
      mechanismId: safeText(initialPredictionEvent?.meta?.mechanismId),
      mechanismVersion: safeText(initialPredictionEvent?.meta?.mechanismVersion),
      metricValue: safeNumber(resultEvent?.meta?.metricValue),
      washoutHours: safeNumber(initialPredictionEvent?.meta?.washoutHours),
      outcome: outcome && outcome in FEEDBACK_TRAINING_OUTCOME_LABELS ? outcome : undefined,
      outcomeMarkerEvent,
      parentLoopId: safeText(initialPredictionEvent?.meta?.parentLoopId),
      prediction: predictionEvent?.note ?? '',
      predictionEvent,
      result: resultEvent?.note,
      resultEvent,
      revisions: {
        adjustment: adjustmentEvents,
        calibration: stageEvents(sorted, 'calibration'),
        prediction: predictionEvents,
        result: resultEvents,
      },
      signal: signalEvent?.note ?? safeText(initialPredictionEvent?.meta?.signal),
      signalEvent,
      skippedStages: [...new Set(skippedStages)],
      status: adjustmentEvent
        ? 'pending'
        : calibrationEvent
          ? 'adjusting'
          : resultEvent
            ? 'calibrating'
            : 'recording',
      strategyEvent,
      strategyStatus,
      successCriterion: safeText(predictionEvent?.meta?.successCriterion) ?? safeText(initialPredictionEvent?.meta?.successCriterion),
      successCriterionRecorded: Boolean(
        safeText(predictionEvent?.meta?.successCriterion)
        ?? safeText(initialPredictionEvent?.meta?.successCriterion),
      ) || predictionEvent?.meta?.successCriterionPresent === true || initialPredictionEvent?.meta?.successCriterionPresent === true,
      title: safeText(predictionEvent?.meta?.goal) ?? safeText(initialPredictionEvent?.meta?.goal) ?? safeText(signalEvent?.meta?.goal) ?? signalEvent?.label ?? anchorEvent.label,
      verification: activeVerificationEvent?.note,
      verificationEvent: activeVerificationEvent,
      verificationEvents,
      verificationHorizonDays: safeNumber(activeVerificationEvent?.meta?.verificationHorizonDays),
      verificationValue: verificationValue && verificationValue in FEEDBACK_TRAINING_VERIFICATION_LABELS
        ? verificationValue
        : undefined,
    }
    const activeVerificationCompleted = activeVerificationEvent
      && feedbackCompletedVerificationEvents(record).some((event) => event.id === activeVerificationEvent.id)
    record.status = activeVerificationCompleted && !nextVerificationAt ? 'verified' : record.status
    return [record]
  }).sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))
  feedbackTrainingRecordsCache.set(events, records)
  return records
}

export function isFeedbackTrainingDue(record: FeedbackTrainingRecord, now = new Date()) {
  if (record.status !== 'pending') return false
  const followUpTime = Date.parse(record.followUpAt ?? '')
  return !Number.isFinite(followUpTime) || followUpTime <= now.getTime()
}

/** 中文注释：长期效果只接受到达预定观察窗口后的验证；旧事件按其实际时间回推，避免提前点击污染保持率。 */
export function feedbackVerificationCountsTowardRetention(record: FeedbackTrainingRecord, event: FeedbackEvent) {
  if (event.meta?.countsTowardRetention === false) return false
  const horizonDays = Number(event.meta?.verificationHorizonDays)
  if (!Number.isFinite(horizonDays) || horizonDays <= 0) return false
  const eventTime = Date.parse(event.createdAt)
  const schedulingEvent = [...record.events].reverse().find((candidate) => {
    if (candidate.id === event.id || Date.parse(candidate.createdAt) > eventTime) return false
    return candidate.meta?.trainingStage === 'adjustment'
      ? Boolean(safeText(candidate.meta?.followUpAt))
      : candidate.meta?.trainingStage === 'verification' && Boolean(safeText(candidate.meta?.nextFollowUpAt))
  })
  const scheduledFor = safeText(event.meta?.scheduledFor)
    ?? (schedulingEvent?.meta?.trainingStage === 'verification'
      ? safeText(schedulingEvent.meta?.nextFollowUpAt)
      : safeText(schedulingEvent?.meta?.followUpAt))
  const scheduledForTime = Date.parse(scheduledFor ?? '')
  if (Number.isFinite(scheduledForTime)) {
    return Number.isFinite(eventTime) && eventTime >= scheduledForTime - 5 * 60 * 1000
  }
  if (event.meta?.countsTowardRetention === true) return true
  const adjustment = [...record.events].reverse().find((candidate) =>
    candidate.meta?.trainingStage === 'adjustment'
    && Date.parse(candidate.createdAt) <= eventTime)
  if (!adjustment) return true
  const scheduledTime = Date.parse(adjustment.createdAt) + horizonDays * DAY_MS
  return Number.isFinite(eventTime) && eventTime >= scheduledTime - 5 * 60 * 1000
}

export function feedbackCompletedVerificationEvents(record: FeedbackTrainingRecord) {
  return record.verificationEvents.filter((event) => {
    // 缺少可判断的事实仍是待验证，不能当成跳过或完成一次长期保持检查。
    if (event.value === 'unresolved') return false
    if (event.meta?.countsTowardRetention === false) return false
    const horizonDays = Number(event.meta?.verificationHorizonDays)
    return !Number.isFinite(horizonDays) || horizonDays <= 0
      ? true
      : feedbackVerificationCountsTowardRetention(record, event)
  })
}

export function feedbackTrainingSummary(
  events: readonly FeedbackEvent[],
  now = new Date(),
): FeedbackTrainingSummary {
  const records = feedbackTrainingRecords(events)
  const sevenDayStart = now.getTime() - 7 * DAY_MS
  const sevenDayRecords = records.filter((record) => Date.parse(record.createdAt) >= sevenDayStart)
  const verified = records.map((record) => ({ record, verification: feedbackCompletedVerificationEvents(record).at(-1) }))
    .filter((item) => Boolean(item.verification))
  const decisive = verified.filter((item) => item.verification?.value === 'effective' || item.verification?.value === 'ineffective')
  const effective = decisive.filter((item) => item.verification?.value === 'effective')
  return {
    effectiveRate: decisive.length ? effective.length / decisive.length : 0,
    pendingCount: records.filter((record) => record.status === 'pending').length,
    sevenDayCount: sevenDayRecords.length,
    todayCount: records.filter((record) => localDayKey(record.createdAt) === localDayKey(now)).length,
    verifiedCount: verified.length,
  }
}

export function feedbackTrainingDailyCounts(events: readonly FeedbackEvent[], now = new Date()) {
  const records = feedbackTrainingRecords(events)
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - index))
    const key = localDayKey(date)
    return {
      count: records.filter((record) => localDayKey(record.createdAt) === key).length,
      key,
      label: new Intl.DateTimeFormat('zh-CN', { weekday: 'short' }).format(date).replace('周', ''),
    }
  })
}

export function feedbackTrainingCapabilities(events: readonly FeedbackEvent[]): FeedbackTrainingCapability[] {
  const records = feedbackTrainingRecords(events)
  const withBinaryOutcome = records.filter((record) => record.resultEvent
    && (record.criterionResult === 'met' || record.criterionResult === 'not-met'))
  const calibration = feedbackCalibrationInterval(withBinaryOutcome.map((record) => ({
    achieved: record.criterionResult === 'met',
    confidencePercent: record.confidence,
  })))
  const ratio = (successes: number, total: number) => feedbackWilsonInterval(successes, total)
  const sourceWeight: Readonly<Record<FeedbackTrainingEvidenceSource, number>> = {
    artifact: 1,
    external: 1,
    measurement: 0.95,
    observation: 0.75,
    'self-report': 0.55,
  }
  const recencyWeight = (record: FeedbackTrainingRecord) => {
    const ageDays = Math.max(0, (Date.now() - Date.parse(record.createdAt)) / DAY_MS)
    return Math.max(0.35, 2 ** (-ageDays / 180))
  }
  const recentRecords = records.filter((record) => Date.parse(record.createdAt) >= Date.now() - 30 * DAY_MS)
  const recentRecordSet = new Set(recentRecords)
  const weightedRatio = (predicate: (record: FeedbackTrainingRecord) => boolean, excludedStage?: FeedbackTrainingOptionalStage, source = records, quality = (record: FeedbackTrainingRecord) =>
    record.evidenceSource ? sourceWeight[record.evidenceSource] : 0.7) => feedbackWeightedEvidenceInterval(source.filter((record) =>
      !excludedStage || !record.skippedStages.includes(excludedStage)).map((record) => ({
      achieved: predicate(record),
      weight: quality(record) * recencyWeight(record),
    })))
  const transferred = records.filter((record) => record.parentLoopId)
  const verifiedTransfers = transferred.filter((record) => feedbackCompletedVerificationEvents(record).at(-1)?.value === 'effective')
  const definitions = [
    {
      detail: '能否在行动前留下值得观察的信号；这里只衡量证据覆盖，不评价人格。',
      id: 'signal' as const,
      interval: weightedRatio((record) => Boolean(record.signalEvent), 'signal'),
      label: '信号发现',
      nextTraining: '在结果发生前，用三秒捕捉一个信号。',
      recentInterval: weightedRatio((record) => Boolean(record.signalEvent), 'signal', recentRecords),
    },
    {
      detail: '是否同时写下可验证成功标准、结果预测与事前置信度。',
      id: 'prediction' as const,
      interval: weightedRatio((record) => Boolean(record.predictionEvent && record.successCriterionRecorded), 'prediction'),
      label: '标准与预测',
      nextTraining: '下一次行动前写一个可验证标准和概率。',
      recentInterval: weightedRatio((record) => Boolean(record.predictionEvent && record.successCriterionRecorded), 'prediction', recentRecords),
    },
    {
      detail: '是否使用预注册条件、执行依从性和量化指标开展可复查的小实验。',
      id: 'experiment' as const,
      interval: weightedRatio((record) => Boolean(record.experimentId && record.metricValue !== undefined
        && record.experimentAdhered !== undefined), 'action'),
      label: '行动实验',
      nextTraining: '只改变一个变量，并记录是否按方案执行。',
      recentInterval: weightedRatio((record) => Boolean(record.experimentId && record.metricValue !== undefined
        && record.experimentAdhered !== undefined), 'action', recentRecords),
    },
    {
      detail: '是否留下可观察事实及其来源，而不是只保存事后解释。',
      id: 'evidence' as const,
      interval: weightedRatio((record) => Boolean(record.resultEvent && record.evidenceSource), 'evidence'),
      label: '证据判断',
      nextTraining: '补一条可观察事实并选择它的证据来源。',
      recentInterval: weightedRatio((record) => Boolean(record.resultEvent && record.evidenceSource), 'evidence', recentRecords),
    },
    {
      detail: withBinaryOutcome.length ? '比较事前概率分箱与真实发生频率，并用 Wilson 区间表达小样本不确定性；无法判定的结果不参与。' : '需要明确达到或未达到标准后才能计算。',
      id: 'calibration' as const,
      label: '预测校准',
      interval: calibration,
      nextTraining: '用明确达到或未达到的结果校准一次预测。',
      recentInterval: feedbackCalibrationInterval(withBinaryOutcome.filter((record) => recentRecordSet.has(record)).map((record) => ({
        achieved: record.criterionResult === 'met',
        confidencePercent: record.confidence,
      }))),
    },
    {
      detail: '已验证策略能否在新的时间、任务或场景再次产生明确效果。部分有效保持为独立类别。',
      id: 'transfer' as const,
      interval: ratio(verifiedTransfers.length, transferred.length),
      label: '调整与迁移',
      nextTraining: '把一个已验证调整带到新的时间、任务或场景。',
      recentInterval: ratio(
        verifiedTransfers.filter((record) => recentRecordSet.has(record)).length,
        transferred.filter((record) => recentRecordSet.has(record)).length,
      ),
    },
  ]
  return definitions.map(({ interval, recentInterval, ...capability }) => {
    const status = feedbackEvidenceStatus(interval)
    const variance = Math.max(0.1, interval.value * (1 - interval.value))
    const estimatedSamplesForNarrowInterval = Math.min(200, Math.ceil(1.96 ** 2 * variance / 0.15 ** 2))
    return {
      ...capability,
      ...interval,
      evidenceQuality: interval.sampleCount && records.length
        ? records.reduce((total, record) => total + (record.evidenceSource ? sourceWeight[record.evidenceSource] : 0.7), 0) / records.length
        : 0,
      minimumSampleCount: status === 'supported' ? interval.sampleCount : Math.max(interval.sampleCount, estimatedSamplesForNarrowInterval),
      recentDelta: recentInterval.sampleCount ? recentInterval.value - interval.value : undefined,
      reliable: status === 'supported',
      status,
    }
  })
}

export function feedbackTrainingNextStage(record: FeedbackTrainingRecord) {
  if (!record.predictionEvent) return 1
  if (record.status === 'recording') return 2
  if (record.status === 'calibrating') return 4
  if (record.status === 'adjusting') return 5
  return 0
}
