import { activeFeedbackEvents, type FeedbackEvent } from './feedbackSystem'

export type FeedbackTrainingContext = 'learning' | 'life' | 'work'
export type FeedbackTrainingOutcome = 'achieved' | 'missed' | 'partial'
export type FeedbackTrainingVerification = 'effective' | 'ineffective' | 'partial' | 'skipped'
export type FeedbackTrainingExperimentCondition = 'baseline' | 'intervention'
export type FeedbackTrainingMetricDirection = 'higher' | 'lower'
export type FeedbackTrainingStatus = 'adjusting' | 'calibrating' | 'pending' | 'recording' | 'verified'
export type FeedbackTrainingStage = 'adjustment' | 'calibration' | 'prediction' | 'result' | 'result_marker' | 'signal' | 'strategy' | 'verification'
export type FeedbackTrainingRevisionStage = 'adjustment' | 'calibration' | 'prediction' | 'result'
export type FeedbackTrainingStrategyStatus = 'active' | 'archived'

export type BeginFeedbackTrainingInput = {
  confidence: number
  context: FeedbackTrainingContext
  experimentCondition?: FeedbackTrainingExperimentCondition
  experimentId?: string
  experimentTargetPerCondition?: number
  metricDirection?: FeedbackTrainingMetricDirection
  metricName?: string
  washoutHours?: number
  loopId?: string
  parentLoopId?: string
  prediction: string
  signal?: string
  title: string
}

export type FeedbackTrainingRecord = {
  adjustment?: string
  adjustmentEvent?: FeedbackEvent
  calibration?: string
  calibrationEvent?: FeedbackEvent
  confidence: number
  context: FeedbackTrainingContext
  createdAt: string
  durationMinutes?: number
  events: FeedbackEvent[]
  followUpAt?: string
  id: string
  experimentCondition?: FeedbackTrainingExperimentCondition
  experimentId?: string
  experimentTargetPerCondition?: number
  experimentAdhered?: boolean
  experimentConfounders?: string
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
  title: string
  verification?: string
  verificationEvent?: FeedbackEvent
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
  id: 'adjustment' | 'calibration' | 'result' | 'verification'
  label: string
  minimumSampleCount: number
  reliable: boolean
  sampleCount: number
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
    const verificationEvent = latestStageEvent(sorted, 'verification')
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
    const verificationValue = verificationEvent?.value as FeedbackTrainingVerification | undefined
    const experimentCondition: FeedbackTrainingExperimentCondition | undefined = initialPredictionEvent?.meta?.experimentCondition === 'baseline'
      ? 'baseline'
      : initialPredictionEvent?.meta?.experimentCondition === 'intervention' ? 'intervention' : undefined
    const metricDirection: FeedbackTrainingMetricDirection = initialPredictionEvent?.meta?.metricDirection === 'higher'
      ? 'higher'
      : 'lower'
    const status: FeedbackTrainingStatus = verificationEvent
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
      context,
      createdAt: anchorEvent.createdAt,
      durationMinutes: safeNumber(resultEvent?.meta?.durationMinutes) ?? safeNumber(resultOutcomeEvent?.meta?.durationMinutes),
      events: sorted,
      followUpAt: safeText(scheduledAdjustmentEvent?.meta?.followUpAt),
      id,
      experimentCondition,
      experimentId: safeText(initialPredictionEvent?.meta?.experimentId),
      experimentTargetPerCondition: safeNumber(initialPredictionEvent?.meta?.experimentTargetPerCondition),
      experimentAdhered: typeof resultEvent?.meta?.experimentAdhered === 'boolean'
        ? resultEvent.meta.experimentAdhered
        : undefined,
      experimentConfounders: safeText(resultEvent?.meta?.experimentConfounders),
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
      title: safeText(predictionEvent?.meta?.goal) ?? safeText(initialPredictionEvent?.meta?.goal) ?? safeText(signalEvent?.meta?.goal) ?? signalEvent?.label ?? anchorEvent.label,
      verification: verificationEvent?.note,
      verificationEvent,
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
  const effective = verified.filter((record) => record.verificationValue === 'effective')
  return {
    effectiveRate: verified.length ? effective.length / verified.length : 0,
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
  const withOutcome = records.filter((record) => record.outcome && record.resultEvent)
  const calibrationScores = withOutcome.map((record) => {
    const actual = record.outcome === 'achieved' ? 100 : record.outcome === 'partial' ? 50 : 0
    return Math.max(0, 100 - Math.abs(record.confidence - actual))
  })
  const averageCalibration = calibrationScores.length
    ? calibrationScores.reduce((total, value) => total + value, 0) / calibrationScores.length
    : 0
  const adjusted = records.filter((record) => record.adjustmentEvent)
  const verified = records.filter((record) => record.verificationEvent)
  const capabilities: Array<Omit<FeedbackTrainingCapability, 'minimumSampleCount' | 'reliable'>> = [
    {
      detail: withOutcome.length ? '预测信心与真实结果的接近程度' : '完成一次预测与结果对照后开始计算',
      id: 'calibration',
      label: '预测校准',
      sampleCount: withOutcome.length,
      value: averageCalibration / 100,
    },
    {
      detail: '开始训练后是否留下可观察的真实结果',
      id: 'result',
      label: '结果记录',
      sampleCount: records.length,
      value: records.length ? withOutcome.length / records.length : 0,
    },
    {
      detail: '记录结果后是否形成一个明确的小调整',
      id: 'adjustment',
      label: '行动转化',
      sampleCount: withOutcome.length,
      value: withOutcome.length ? adjusted.length / withOutcome.length : 0,
    },
    {
      detail: '已经安排的调整是否得到后续验证',
      id: 'verification',
      label: '延迟验证',
      sampleCount: adjusted.length,
      value: adjusted.length ? verified.length / adjusted.length : 0,
    },
  ]
  return capabilities.map((capability) => ({
    ...capability,
    minimumSampleCount: 10,
    reliable: capability.sampleCount >= 10,
  }))
}

export function feedbackTrainingNextStage(record: FeedbackTrainingRecord) {
  if (!record.predictionEvent) return 1
  if (record.status === 'recording') return 2
  if (record.status === 'calibrating') return 4
  if (record.status === 'adjusting') return 5
  return 0
}
