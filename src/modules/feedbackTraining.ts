import { activeFeedbackEvents, type FeedbackEvent } from './feedbackSystem'
import {
  feedbackCalibrationInterval,
  feedbackEvidenceStatus,
  feedbackWilsonInterval,
  type FeedbackEvidenceStatus,
} from './feedbackMeasurement'

export type FeedbackTrainingContext = 'learning' | 'life' | 'work'
export type FeedbackTrainingOutcome = 'achieved' | 'missed' | 'partial'
export type FeedbackTrainingVerification = 'effective' | 'ineffective' | 'partial' | 'skipped'
export type FeedbackTrainingExperimentCondition = 'baseline' | 'intervention'
export type FeedbackTrainingCriterionResult = 'met' | 'not-met' | 'unresolved'
export type FeedbackTrainingEvidenceSource = 'artifact' | 'external' | 'measurement' | 'observation' | 'self-report'
export type FeedbackTrainingMetricDirection = 'higher' | 'lower'
export type FeedbackTrainingStatus = 'adjusting' | 'calibrating' | 'pending' | 'recording' | 'verified'
export type FeedbackTrainingStage = 'adjustment' | 'calibration' | 'decision' | 'prediction' | 'result' | 'result_marker' | 'signal' | 'strategy' | 'verification'
export type FeedbackTrainingRevisionStage = 'adjustment' | 'calibration' | 'prediction' | 'result'
export type FeedbackTrainingStrategyStatus = 'active' | 'archived'

export type BeginFeedbackTrainingInput = {
  confidence: number
  context: FeedbackTrainingContext
  experimentCondition?: FeedbackTrainingExperimentCondition
  experimentRandomized?: boolean
  experimentId?: string
  experimentTargetPerCondition?: number
  metricDirection?: FeedbackTrainingMetricDirection
  metricName?: string
  washoutHours?: number
  loopId?: string
  parentLoopId?: string
  prediction: string
  signal?: string
  successCriterion?: string
  title: string
}

export type FeedbackTrainingRecord = {
  adjustment?: string
  adjustmentEvent?: FeedbackEvent
  calibration?: string
  calibrationEvent?: FeedbackEvent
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
  experimentAdhered?: boolean
  experimentConfounders?: string
  criterionResult?: FeedbackTrainingCriterionResult
  evidenceSource?: FeedbackTrainingEvidenceSource
  metricDirection?: FeedbackTrainingMetricDirection
  metricName?: string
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
  high: number
  id: 'calibration' | 'evidence' | 'experiment' | 'prediction' | 'signal' | 'transfer'
  label: string
  low: number
  minimumSampleCount: number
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
})

export const FEEDBACK_TRAINING_REVISION_LABELS: Readonly<Record<FeedbackTrainingRevisionStage, string>> = Object.freeze({
  adjustment: '下一次调整',
  calibration: '校准发现',
  prediction: '行动前预测',
  result: '真实结果',
})

/** 中文注释：研究模式采用等概率随机分配并把概率写入事件，后续分析才能校正选择偏差。 */
export function randomFeedbackExperimentCondition(): {
  condition: FeedbackTrainingExperimentCondition
  probability: 0.5
} {
  const value = globalThis.crypto?.getRandomValues
    ? globalThis.crypto.getRandomValues(new Uint32Array(1))[0]
    : Math.floor(Math.random() * 2 ** 32)
  return { condition: value % 2 === 0 ? 'baseline' : 'intervention', probability: 0.5 }
}

const DAY_MS = 24 * 60 * 60 * 1000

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
  return [...events].reverse().find((event) => trainingStage(event) === stage)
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
export function feedbackTrainingRecords(events: readonly FeedbackEvent[]): FeedbackTrainingRecord[] {
  const grouped = new Map<string, FeedbackEvent[]>()
  activeFeedbackEvents(events).forEach((event) => {
    if (!event.loopId || event.meta?.training !== true) return
    const current = grouped.get(event.loopId) ?? []
    current.push(event)
    grouped.set(event.loopId, current)
  })

  return [...grouped.entries()].flatMap(([id, rawEvents]) => {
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
    const resultOutcomeEvent = [...resultEvents].reverse().find((event) => event.value in FEEDBACK_TRAINING_OUTCOME_LABELS)
      ?? (markerOutcome && markerOutcome in FEEDBACK_TRAINING_OUTCOME_LABELS ? outcomeMarkerEvent : undefined)
    const calibrationEvent = latestStageEvent(sorted, 'calibration')
    const adjustmentEvents = stageEvents(sorted, 'adjustment')
    const adjustmentEvent = adjustmentEvents.at(-1)
    const scheduledAdjustmentEvent = [...adjustmentEvents].reverse().find((event) => safeText(event.meta?.followUpAt))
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
    const status: FeedbackTrainingStatus = activeVerificationEvent && !nextVerificationAt
      ? 'verified'
      : adjustmentEvent
        ? 'pending'
        : calibrationEvent
          ? 'adjusting'
          : resultEvent
            ? 'calibrating'
            : 'recording'
    return [{
      adjustment: adjustmentEvent?.note,
      adjustmentEvent,
      calibration: calibrationEvent?.note,
      calibrationEvent,
      confidence,
      completionDegree: safeNumber(resultEvent?.meta?.completionDegree),
      context,
      createdAt: anchorEvent.createdAt,
      durationMinutes: safeNumber(resultEvent?.meta?.durationMinutes) ?? safeNumber(resultOutcomeEvent?.meta?.durationMinutes),
      events: sorted,
      followUpAt: nextVerificationAt ?? safeText(scheduledAdjustmentEvent?.meta?.followUpAt),
      id,
      experimentCondition,
      experimentAssignmentProbability: safeNumber(initialPredictionEvent?.meta?.experimentAssignmentProbability),
      experimentId: safeText(initialPredictionEvent?.meta?.experimentId),
      experimentRandomized: initialPredictionEvent?.meta?.experimentRandomized === true,
      experimentTargetPerCondition: safeNumber(initialPredictionEvent?.meta?.experimentTargetPerCondition),
      experimentAdhered: typeof resultEvent?.meta?.experimentAdhered === 'boolean'
        ? resultEvent.meta.experimentAdhered
        : undefined,
      experimentConfounders: safeText(resultEvent?.meta?.experimentConfounders),
      criterionResult,
      evidenceSource: safeText(resultEvent?.meta?.evidenceSource) as FeedbackTrainingEvidenceSource | undefined,
      metricDirection,
      metricName: safeText(initialPredictionEvent?.meta?.metricName),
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
      status,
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
    }]
  }).sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))
}

export function isFeedbackTrainingDue(record: FeedbackTrainingRecord, now = new Date()) {
  if (record.status !== 'pending') return false
  const followUpTime = Date.parse(record.followUpAt ?? '')
  return !Number.isFinite(followUpTime) || followUpTime <= now.getTime()
}

export function feedbackTrainingSummary(
  events: readonly FeedbackEvent[],
  now = new Date(),
): FeedbackTrainingSummary {
  const records = feedbackTrainingRecords(events)
  const sevenDayStart = now.getTime() - 7 * DAY_MS
  const sevenDayRecords = records.filter((record) => Date.parse(record.createdAt) >= sevenDayStart)
  const verified = records.filter((record) => record.status === 'verified')
  const decisive = verified.filter((record) => record.verificationValue === 'effective' || record.verificationValue === 'ineffective')
  const effective = decisive.filter((record) => record.verificationValue === 'effective')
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
  const transferred = records.filter((record) => record.parentLoopId)
  const verifiedTransfers = transferred.filter((record) => record.verificationValue === 'effective')
  const definitions = [
    {
      detail: '能否在行动前留下值得观察的信号；这里只衡量证据覆盖，不评价人格。',
      id: 'signal' as const,
      interval: ratio(records.filter((record) => record.signalEvent).length, records.length),
      label: '信号发现',
    },
    {
      detail: '是否同时写下可验证成功标准、结果预测与事前置信度。',
      id: 'prediction' as const,
      interval: ratio(records.filter((record) => record.predictionEvent && record.successCriterionRecorded).length, records.length),
      label: '标准与预测',
    },
    {
      detail: '是否使用预注册条件、执行依从性和量化指标开展可复查的小实验。',
      id: 'experiment' as const,
      interval: ratio(records.filter((record) => record.experimentId && record.metricValue !== undefined
        && record.experimentAdhered !== undefined).length, records.length),
      label: '行动实验',
    },
    {
      detail: '是否留下可观察事实及其来源，而不是只保存事后解释。',
      id: 'evidence' as const,
      interval: ratio(records.filter((record) => record.resultEvent && record.evidenceSource).length, records.length),
      label: '证据判断',
    },
    {
      detail: withBinaryOutcome.length ? '比较事前概率分箱与真实发生频率，并用 Wilson 区间表达小样本不确定性；无法判定的结果不参与。' : '需要明确达到或未达到标准后才能计算。',
      id: 'calibration' as const,
      label: '预测校准',
      interval: calibration,
    },
    {
      detail: '已验证策略能否在新的时间、任务或场景再次产生明确效果。部分有效保持为独立类别。',
      id: 'transfer' as const,
      interval: ratio(verifiedTransfers.length, transferred.length),
      label: '调整与迁移',
    },
  ]
  return definitions.map(({ interval, ...capability }) => {
    const status = feedbackEvidenceStatus(interval)
    return {
      ...capability,
      ...interval,
      minimumSampleCount: status === 'supported' ? interval.sampleCount : Math.max(3, interval.sampleCount + 1),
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
