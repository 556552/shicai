import type { FeedbackEvent } from './feedbackSystem'
import { feedbackBrierScore, feedbackCalibrationInterval, feedbackWilsonInterval, type FeedbackEvidenceInterval } from './feedbackMeasurement'
import {
  feedbackTrainingCapabilities,
  feedbackCompletedVerificationEvents,
  feedbackExperimentRecommendedSampleSize,
  feedbackTrainingRecords,
  feedbackVerificationCountsTowardRetention,
  isFeedbackTrainingDue,
  type FeedbackTrainingContext,
  type FeedbackTrainingRecord,
  type FeedbackTrainingRevisionStage,
  type FeedbackTrainingVerification,
} from './feedbackTraining'

export type FeedbackTrainingStrategy = {
  applicableContexts: FeedbackTrainingContext[]
  archived: boolean
  confidence: FeedbackEvidenceInterval
  context: FeedbackTrainingContext
  createdAt: string
  evidence: string
  failureCount: number
  id: string
  retentionStatus: 'failed' | 'initial' | 'mixed' | 'pending' | 'supported'
  sourceRecord: FeedbackTrainingRecord
  text: string
  usageCount: number
  verificationCount: number
  verifiedTransferCount: number
}

export type FeedbackTrainingCoachAction = 'continue' | 'settings' | 'start' | 'transfer' | 'verify'

export type FeedbackTrainingCoachInsight = {
  action: FeedbackTrainingCoachAction
  confidence: number
  evidence: Array<{ id: string; label: string; value: string }>
  id: string
  observation: string
  prompt: string
  title: string
}

export type FeedbackTrainingCurriculumUnit = {
  description: string
  id: 'calibrate' | 'capture' | 'evidence' | 'transfer'
  label: string
  practice: string
  status: 'completed' | 'current' | 'next'
  week: number
}

export type FeedbackTrainingGrowth = {
  adjustmentRate: number
  calibration: number
  feedbackLatencyHours?: number
  northStarRate: number
  resultRate: number
  sampleCount: number
  transferRate: number
  verificationRate: number
  weeklyCalibration: Array<{ key: string; label: string; sampleCount: number; value?: number }>
}

export type FeedbackTrainingStageVersion = {
  contentWithheld: boolean
  createdAt: string
  eventId: string
  note?: string
  version: number
}

export type FeedbackTrainingInterval = {
  high: number
  low: number
  partialCount: number
  sampleCount: number
  value: number
}

export type FeedbackTrainingPersonalBaseline = {
  baseline: FeedbackTrainingInterval
  delta: number
  recent: FeedbackTrainingInterval
  reliable: boolean
}

export type FeedbackTrainingRetentionPoint = FeedbackTrainingInterval & {
  horizonDays: number
}

export type FeedbackTrainingExperiment = {
  adherenceRate: number
  alternationRate: number
  baselineCount: number
  baselineMean?: number
  confidenceHigh?: number
  confidenceLow?: number
  conclusion: 'beneficial' | 'harmful' | 'inconclusive' | 'insufficient'
  delta?: number
  favorableConfidenceHigh?: number
  favorableConfidenceLow?: number
  favorableDelta?: number
  id: string
  interventionCount: number
  interventionMean?: number
  metricName: string
  metricDirection: 'higher' | 'lower'
  minimumMeaningfulDifference?: number
  missingCount: number
  missingRate: number
  observationWindowHours?: number
  limitations: string[]
  protocolValid: boolean
  randomizedRate: number
  recommendedTargetPerCondition: number
  reliable: boolean
  sequenceEffect?: number
  shouldStop: boolean
  stopReason?: string
  targetPerCondition: number
}

const DAY_MS = 24 * 60 * 60 * 1000

function clampRate(value: number) {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
}

function median(values: number[]) {
  if (!values.length) return undefined
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function outcomeCalibration(record: FeedbackTrainingRecord) {
  if (!record.resultEvent || (record.criterionResult !== 'met' && record.criterionResult !== 'not-met')) return undefined
  return { achieved: record.criterionResult === 'met', confidencePercent: record.confidence }
}

function outcomeBrierScore(record: FeedbackTrainingRecord) {
  if (!record.resultEvent || (record.criterionResult !== 'met' && record.criterionResult !== 'not-met')) return undefined
  return feedbackBrierScore(record.confidence, record.criterionResult === 'met')
}

function evidenceValue(record: FeedbackTrainingRecord, preferred: 'adjustment' | 'calibration' | 'prediction' | 'result') {
  return record[preferred] || record.adjustment || record.calibration || record.result || record.prediction || '敏感内容未保存'
}

function coachEvidence(records: FeedbackTrainingRecord[], preferred: 'adjustment' | 'calibration' | 'prediction' | 'result') {
  return records.slice(0, 3).map((record) => ({
    id: record.id,
    label: record.title,
    value: evidenceValue(record, preferred),
  }))
}

function insightConfidence(sampleCount: number) {
  return clampRate(0.42 + Math.min(0.5, sampleCount * 0.07))
}

/** 中文注释：部分有效保持独立类别，不再折算成半次成功；二元效果率只使用明确有效/无效结果。 */
export function feedbackTrainingEffectInterval(events: readonly FeedbackEvent[]): FeedbackTrainingInterval {
  const verified = feedbackTrainingRecords(events).flatMap(feedbackCompletedVerificationEvents)
  const decisive = verified.filter((event) => event.value === 'effective' || event.value === 'ineffective')
  return {
    ...feedbackWilsonInterval(decisive.filter((event) => event.value === 'effective').length, decisive.length),
    partialCount: verified.filter((event) => event.value === 'partial').length,
  }
}

export function feedbackTrainingPersonalBaseline(events: readonly FeedbackEvent[]): FeedbackTrainingPersonalBaseline {
  const verified = feedbackTrainingRecords(events)
    .map((record) => ({ record, verification: feedbackCompletedVerificationEvents(record).at(-1) }))
    .filter((item) => item.verification?.value === 'effective' || item.verification?.value === 'ineffective')
    .sort((left, right) => Date.parse(left.verification?.createdAt ?? left.record.createdAt)
      - Date.parse(right.verification?.createdAt ?? right.record.createdAt))
  const split = Math.floor(verified.length / 2)
  const score = (records: typeof verified) => records.filter((item) => item.verification?.value === 'effective').length
  const baselineRecords = verified.slice(0, split)
  const recentRecords = verified.slice(split)
  const baseline = { ...feedbackWilsonInterval(score(baselineRecords), baselineRecords.length), partialCount: 0 }
  const recent = { ...feedbackWilsonInterval(score(recentRecords), recentRecords.length), partialCount: 0 }
  return {
    baseline,
    delta: recent.value - baseline.value,
    recent,
    reliable: baseline.sampleCount >= 5 && recent.sampleCount >= 5,
  }
}

export function feedbackTrainingRetention(events: readonly FeedbackEvent[]): FeedbackTrainingRetentionPoint[] {
  const grouped = new Map<number, FeedbackEvent[]>()
  feedbackTrainingRecords(events).forEach((record) => {
    feedbackCompletedVerificationEvents(record)
      .filter((event) => feedbackVerificationCountsTowardRetention(record, event))
      .forEach((event) => {
        const value = Number(event.meta?.verificationHorizonDays)
        const horizon = Number.isFinite(value) && value > 0 ? Math.round(value) : 0
        grouped.set(horizon, [...(grouped.get(horizon) ?? []), event])
      })
  })
  return [...grouped.entries()].sort(([left], [right]) => left - right).map(([horizonDays, values]) => {
    const decisive = values.filter((event) => event.value === 'effective' || event.value === 'ineffective')
    return {
      ...feedbackWilsonInterval(decisive.filter((event) => event.value === 'effective').length, decisive.length),
      horizonDays,
      partialCount: values.filter((event) => event.value === 'partial').length,
    }
  })
}

export function feedbackTrainingExperiments(events: readonly FeedbackEvent[]): FeedbackTrainingExperiment[] {
  const grouped = new Map<string, FeedbackTrainingRecord[]>()
  feedbackTrainingRecords(events).forEach((record) => {
    if (!record.experimentId || !record.experimentCondition || !record.resultEvent) return
    grouped.set(record.experimentId, [...(grouped.get(record.experimentId) ?? []), record])
  })
  const mean = (values: number[]) => values.length
    ? values.reduce((total, value) => total + value, 0) / values.length
    : undefined
  const variance = (values: number[], average: number) => values.length > 1
    ? values.reduce((total, value) => total + (value - average) ** 2, 0) / (values.length - 1)
    : 0
  const critical95 = (degreesOfFreedom: number) => {
    // Welch 自由度可能非整数；取较低自由度的临界值，避免把小样本区间缩窄。
    if (degreesOfFreedom < 2) return 12.707
    if (degreesOfFreedom < 3) return 4.303
    if (degreesOfFreedom < 4) return 3.183
    if (degreesOfFreedom < 5) return 2.777
    if (degreesOfFreedom < 6) return 2.571
    if (degreesOfFreedom < 8) return 2.447
    if (degreesOfFreedom < 12) return 2.307
    if (degreesOfFreedom < 20) return 2.179
    if (degreesOfFreedom < 30) return 2.087
    if (degreesOfFreedom < 60) return 2.043
    return 2.001
  }
  return [...grouped.entries()].map(([id, records]) => {
    const ordered = [...records].sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt))
    const complete = records.filter((record) => record.metricValue !== undefined)
    const baseline = complete.filter((record) => record.experimentCondition === 'baseline').map((record) => record.metricValue as number)
    const intervention = complete.filter((record) => record.experimentCondition === 'intervention').map((record) => record.metricValue as number)
    const baselineMean = mean(baseline)
    const interventionMean = mean(intervention)
    const delta = baselineMean === undefined || interventionMean === undefined ? undefined : interventionMean - baselineMean
    const baselineError = baselineMean === undefined ? 0 : variance(baseline, baselineMean) / Math.max(1, baseline.length)
    const interventionError = interventionMean === undefined ? 0 : variance(intervention, interventionMean) / Math.max(1, intervention.length)
    const standardError = baseline.length < 2 || intervention.length < 2
      ? undefined
      : Math.sqrt(baselineError + interventionError)
    const degreesOfFreedom = baseline.length < 2 || intervention.length < 2
      ? 1
      : (baselineError + interventionError) ** 2
        / (baselineError ** 2 / (baseline.length - 1) + interventionError ** 2 / (intervention.length - 1) || 1)
    const margin = standardError === undefined ? undefined : critical95(degreesOfFreedom) * standardError
    const confidenceHigh = delta === undefined || margin === undefined ? undefined : delta + margin
    const confidenceLow = delta === undefined || margin === undefined ? undefined : delta - margin
    const protocol = records.find((record) => record.minimumMeaningfulDifference !== undefined) ?? records[0]
    const recommendedTargetPerCondition = feedbackExperimentRecommendedSampleSize({
      autocorrelation: protocol.autocorrelation,
      desiredPower: protocol.desiredPower,
      expectedMissingRate: protocol.expectedMissingRate,
      expectedStandardDeviation: protocol.expectedStandardDeviation,
      minimumMeaningfulDifference: protocol.minimumMeaningfulDifference,
    })
    const targetPerCondition = Math.max(3, Math.min(200, Math.round(
      records.find((record) => record.experimentTargetPerCondition)?.experimentTargetPerCondition
        ?? recommendedTargetPerCondition,
    )))
    const metricDirection = records.find((record) => record.metricDirection)?.metricDirection ?? 'lower'
    const adherenceRate = complete.length
      ? complete.filter((record) => record.experimentAdhered === true).length / complete.length
      : 0
    const alternations = ordered.slice(1).filter((record, index) =>
      record.experimentCondition !== ordered[index].experimentCondition).length
    const alternationRate = ordered.length > 1 ? alternations / (ordered.length - 1) : 0
    const randomizedRate = records.length
      ? records.filter((record) => record.experimentRandomized
        && record.experimentAssignmentProbability !== undefined).length / records.length
      : 0
    const washoutHours = Math.max(0, records.find((record) => record.washoutHours)?.washoutHours ?? 0)
    const washoutSatisfied = washoutHours === 0 || ordered.slice(1).every((record, index) =>
      Date.parse(record.createdAt) - Date.parse(ordered[index].createdAt) >= washoutHours * 60 * 60 * 1_000)
    const missing = records.filter((record) => record.metricValue === undefined)
    const missingRate = records.length ? missing.length / records.length : 0
    const minimumMeaningfulDifference = protocol.minimumMeaningfulDifference
    const observationWindowHours = protocol.observationWindowHours
    const orderedValues = ordered.filter((record) => record.metricValue !== undefined)
    const midpoint = Math.floor(orderedValues.length / 2)
    const earlyMean = mean(orderedValues.slice(0, midpoint).map((record) => record.metricValue as number))
    const lateMean = mean(orderedValues.slice(midpoint).map((record) => record.metricValue as number))
    const sequenceEffect = earlyMean === undefined || lateMean === undefined ? undefined : lateMean - earlyMean
    const limitations = [
      ...(randomizedRate < 1 ? ['部分或全部条件不是由系统随机分配'] : []),
      ...(alternationRate < 0.35 ? ['条件顺序可能存在明显时序聚集'] : []),
      ...(adherenceRate < 0.8 ? ['按方案执行比例低于 80%'] : []),
      ...(!washoutSatisfied ? ['部分轮次未满足预注册洗脱期'] : []),
      ...(records.some((record) => record.experimentConfounders) ? ['存在已记录的混杂因素'] : []),
      ...(missing.some((record) => !record.experimentMissingReason) ? ['存在没有说明原因的缺失轮次'] : []),
      ...(missingRate > Math.max(0.1, protocol.expectedMissingRate ?? 0.1) ? ['实际缺失率高于预注册预期'] : []),
      ...(records.some((record) => record.experimentViewedEarly) ? ['部分轮次在停止前提前查看了结果'] : []),
      ...(minimumMeaningfulDifference === undefined ? ['未预注册最小有意义变化'] : []),
      ...(observationWindowHours === undefined ? ['未预注册观察窗口'] : []),
      ...(!protocol.stopCondition ? ['未预注册中止条件'] : []),
      ...(sequenceEffect !== undefined && standardError !== undefined && Math.abs(sequenceEffect) > standardError * 2
        ? ['可能存在明显时间或顺序效应'] : []),
    ]
    const protocolValid = adherenceRate >= 0.8
      && randomizedRate === 1
      && washoutSatisfied
      && missing.every((record) => Boolean(record.experimentMissingReason))
      && minimumMeaningfulDifference !== undefined
      && observationWindowHours !== undefined
      && Boolean(protocol.stopCondition)
    const reliable = baseline.length >= targetPerCondition && intervention.length >= targetPerCondition && protocolValid
    const favorableConfidenceLow = confidenceLow === undefined || confidenceHigh === undefined
      ? undefined
      : metricDirection === 'higher' ? confidenceLow : -confidenceHigh
    const favorableConfidenceHigh = confidenceLow === undefined || confidenceHigh === undefined
      ? undefined
      : metricDirection === 'higher' ? confidenceHigh : -confidenceLow
    const conclusion: FeedbackTrainingExperiment['conclusion'] = !reliable
      ? 'insufficient'
      : (favorableConfidenceLow ?? 0) >= (minimumMeaningfulDifference ?? 0)
        ? 'beneficial'
        : (favorableConfidenceHigh ?? 0) <= -(minimumMeaningfulDifference ?? 0) ? 'harmful' : 'inconclusive'
    const stoppedReason = records.find((record) => record.experimentStoppedReason)?.experimentStoppedReason
    const shouldStop = conclusion === 'harmful' || Boolean(stoppedReason)
    return {
      adherenceRate,
      alternationRate,
      baselineCount: baseline.length,
      baselineMean,
      confidenceHigh,
      confidenceLow,
      conclusion,
      delta,
      favorableConfidenceHigh,
      favorableConfidenceLow,
      favorableDelta: delta === undefined ? undefined : metricDirection === 'higher' ? delta : -delta,
      id,
      interventionCount: intervention.length,
      interventionMean,
      metricName: records.find((record) => record.metricName)?.metricName ?? '量化指标',
      metricDirection,
      minimumMeaningfulDifference,
      missingCount: missing.length,
      missingRate,
      observationWindowHours,
      limitations,
      protocolValid,
      randomizedRate,
      recommendedTargetPerCondition,
      reliable,
      sequenceEffect,
      shouldStop,
      stopReason: stoppedReason ?? (conclusion === 'harmful' ? '可信区间显示干预达到预注册的不利停止阈值' : undefined),
      targetPerCondition,
    }
  }).sort((left, right) => left.id.localeCompare(right.id, 'zh-CN'))
}

const feedbackStrategiesCache = new WeakMap<readonly FeedbackEvent[], FeedbackTrainingStrategy[]>()

/** 中文注释：策略库只沉淀经过验证或用户主动收藏的调整，并用后续训练链计算真实迁移。 */
export function feedbackTrainingStrategies(events: readonly FeedbackEvent[]): FeedbackTrainingStrategy[] {
  const cached = feedbackStrategiesCache.get(events)
  if (cached) return cached
  const records = feedbackTrainingRecords(events)
  // 父子关系按快照只建一次，避免每条策略重新扫描完整训练历史。
  const childrenByParent = new Map<string, FeedbackTrainingRecord[]>()
  for (const record of records) {
    const parentId = record.parentLoopId
    if (!parentId) continue
    const children = childrenByParent.get(parentId) ?? []
    children.push(record)
    childrenByParent.set(parentId, children)
  }
  const supportedExperiments = new Set(feedbackTrainingExperiments(events)
    .filter((experiment) => experiment.conclusion === 'beneficial').map((experiment) => experiment.id))
  const strategies = records.flatMap((record) => {
    const completedVerifications = feedbackCompletedVerificationEvents(record)
    const historicalVerification = completedVerifications.at(-1)
    const wasEffective = completedVerifications.some((event) => event.value === 'effective')
    const wasTested = completedVerifications.length > 0
    const experimentSupported = Boolean(record.experimentId && supportedExperiments.has(record.experimentId))
    if (!record.adjustment || (!wasTested && !experimentSupported && !record.strategyEvent)) return []
    const children = childrenByParent.get(record.id) ?? []
    const evidenceRecords = [record, ...children].map((candidate) => ({
      record: candidate,
      verification: feedbackCompletedVerificationEvents(candidate).at(-1),
    })).filter((item) => item.verification?.value === 'effective' || item.verification?.value === 'ineffective')
    const effectiveCount = evidenceRecords.filter((item) => item.verification?.value === 'effective').length
    const longTermVerification = completedVerifications.filter((event) =>
      feedbackVerificationCountsTowardRetention(record, event)
      && Number(event.meta?.verificationHorizonDays) >= 7).at(-1)
    const retentionStatus: FeedbackTrainingStrategy['retentionStatus'] = longTermVerification?.value === 'effective'
      ? 'supported'
      : longTermVerification?.value === 'partial'
        ? 'mixed'
        : longTermVerification?.value === 'ineffective' ? 'failed' : wasEffective ? 'initial' : 'pending'
    return [{
      applicableContexts: [...new Set([record.context, ...children.filter((child) =>
        feedbackCompletedVerificationEvents(child).at(-1)?.value === 'effective').map((child) => child.context)])],
      archived: record.strategyStatus === 'archived',
      confidence: feedbackWilsonInterval(effectiveCount, evidenceRecords.length),
      context: record.context,
      createdAt: record.strategyEvent?.createdAt ?? historicalVerification?.createdAt ?? record.createdAt,
      evidence: record.verification || historicalVerification?.note
        || (experimentSupported ? '个人随机实验达到预注册支持阈值' : wasEffective ? '历史验证有效，当前调整等待再验证' : record.verificationValue ? '已完成延迟验证' : '由用户主动保存'),
      failureCount: evidenceRecords.filter((item) => item.verification?.value === 'ineffective').length,
      id: record.id,
      retentionStatus,
      sourceRecord: record,
      text: record.adjustment,
      usageCount: children.length,
      verificationCount: completedVerifications.length + children.reduce((total, child) => total + feedbackCompletedVerificationEvents(child).length, 0),
      verifiedTransferCount: children.filter((child) =>
        child.context !== record.context
          && feedbackCompletedVerificationEvents(child).at(-1)?.value === 'effective').length,
    }]
  }).sort((left, right) => {
    if (left.archived !== right.archived) return Number(left.archived) - Number(right.archived)
    return Date.parse(right.createdAt) - Date.parse(left.createdAt)
  })
  feedbackStrategiesCache.set(events, strategies)
  return strategies
}

export function feedbackTrainingGrowth(
  events: readonly FeedbackEvent[],
  now = new Date(),
): FeedbackTrainingGrowth {
  const records = feedbackTrainingRecords(events)
  const capabilities = feedbackTrainingCapabilities(events)
  const withResult = records.filter((record) => record.resultEvent)
  const withAdjustment = records.filter((record) => record.adjustmentEvent)
  const verified = records.filter((record) => feedbackCompletedVerificationEvents(record).length)
  const strategies = feedbackTrainingStrategies(events).filter((strategy) => !strategy.archived)
  const recentStrategies = strategies.filter((strategy) => Date.parse(strategy.createdAt) >= now.getTime() - 30 * DAY_MS)
  const latency = withResult.map((record) =>
    Math.max(0, Date.parse(record.resultEvent?.createdAt ?? record.createdAt) - Date.parse(record.createdAt)) / (60 * 60 * 1000))
  const transferredStrategies = strategies.filter((strategy) => strategy.usageCount > 0)
  const verifiedTransfers = recentStrategies.filter((strategy) => strategy.verifiedTransferCount > 0)
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7 * 11)
  const weeklyCalibration = Array.from({ length: 12 }, (_, index) => {
    const weekStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index * 7)
    const weekEnd = new Date(weekStart.getTime() + 7 * DAY_MS)
    const values = records
      .filter((record) => {
        const time = Date.parse(record.createdAt)
        return time >= weekStart.getTime() && time < weekEnd.getTime()
      })
      .map(outcomeCalibration)
      .filter((value): value is NonNullable<ReturnType<typeof outcomeCalibration>> => value !== undefined)
    const calibration = feedbackCalibrationInterval(values)
    return {
      key: weekStart.toISOString().slice(0, 10),
      label: `${weekStart.getMonth() + 1}/${weekStart.getDate()}`,
      sampleCount: values.length,
      // 中文注释：单周少于三个预测—结果对照时隐藏比例，避免把偶然波动包装成趋势。
      value: values.length >= 3 ? calibration.value : undefined,
    }
  })
  return {
    adjustmentRate: withResult.length ? withAdjustment.length / withResult.length : 0,
    calibration: capabilities.find((item) => item.id === 'calibration')?.value ?? 0,
    feedbackLatencyHours: median(latency),
    northStarRate: recentStrategies.length ? verifiedTransfers.length / recentStrategies.length : 0,
    resultRate: records.length ? withResult.length / records.length : 0,
    sampleCount: records.length,
    transferRate: strategies.length ? transferredStrategies.length / strategies.length : 0,
    verificationRate: withAdjustment.length ? verified.length / withAdjustment.length : 0,
    weeklyCalibration,
  }
}

/** 中文注释：教练只引用可追溯事件生成观察与问题，不推断人格，也不把小样本包装成确定结论。 */
export function feedbackTrainingCoach(
  events: readonly FeedbackEvent[],
  now = new Date(),
): FeedbackTrainingCoachInsight[] {
  const records = feedbackTrainingRecords(events)
  const growth = feedbackTrainingGrowth(events, now)
  const strategies = feedbackTrainingStrategies(events).filter((strategy) => !strategy.archived)
  // 中文注释：主动保存但尚未验证的调整仍可进入策略库，但不能被教练称为“已验证策略”。
  const verifiedStrategies = strategies.filter((strategy) =>
    strategy.retentionStatus === 'initial' || strategy.retentionStatus === 'supported')
  const due = records.filter((record) => isFeedbackTrainingDue(record, now))
  const incomplete = records.filter((record) => ['recording', 'calibrating', 'adjusting'].includes(record.status))
  const insights: FeedbackTrainingCoachInsight[] = []

  if (due.length) insights.push({
    action: 'verify',
    confidence: insightConfidence(due.length),
    evidence: coachEvidence(due, 'adjustment'),
    id: 'due-verification',
    observation: `${due.length} 个调整已经到达验证时间；先回到真实行动，才能判断改变是否有效。`,
    prompt: '哪一个调整已经产生了可观察的变化？',
    title: '现在最有价值的是验证，而不是继续记录',
  })

  const recentExperience = events.filter((event) => event.meta?.trainingExperience === true).slice(-6)
  const reminderFriction = recentExperience.filter((event) =>
    event.meta?.experienceTarget === 'reminder' && event.value !== 'helpful')
  const coachFriction = recentExperience.filter((event) =>
    event.meta?.experienceTarget === 'coach' && event.value !== 'helpful')
  if (reminderFriction.length >= 2) insights.push({
    action: 'settings',
    confidence: insightConfidence(reminderFriction.length),
    evidence: [],
    id: 'reminder-meta-feedback',
    observation: `最近 ${reminderFriction.length} 次提醒评价显示时机不合适；系统将这类反馈视为降低打扰的依据。`,
    prompt: '是否调整安静时段，或暂时降低验证提醒频率？',
    title: '先修正提醒时机，再增加训练频率',
  })
  if (coachFriction.length >= 2) insights.push({
    action: 'settings',
    confidence: insightConfidence(coachFriction.length),
    evidence: [],
    id: 'coach-meta-feedback',
    observation: `最近 ${coachFriction.length} 次教练评价认为建议过重或不够相关。`,
    prompt: '是否将教练强度改为“轻柔”，只保留关键节点？',
    title: '让教练退后一步',
  })

  if (incomplete.length) insights.push({
    action: 'continue',
    confidence: insightConfidence(incomplete.length),
    evidence: coachEvidence(incomplete, 'prediction'),
    id: 'close-open-loops',
    observation: `${incomplete.length} 条训练停在结果、校准或调整之前。完成旧闭环比开启更多训练更能形成反馈。`,
    prompt: '哪一条训练现在最容易补上一个真实结果？',
    title: '先完成一条已经开始的证据链',
  })

  if (records.length < 3) insights.push({
    action: 'start',
    confidence: insightConfidence(records.length),
    evidence: coachEvidence(records, 'prediction'),
    id: 'build-baseline',
    observation: records.length
      ? '目前样本很少，还不足以判断稳定模式。'
      : '目前还没有主动训练证据。',
    prompt: '接下来 24 小时内，哪件事最适合先写预测、再看结果？',
    title: '先建立三次行动前预测基线',
  })

  if (records.length >= 3 && growth.resultRate < 0.7) {
    const missing = records.filter((record) => !record.resultEvent)
    insights.push({
      action: 'continue',
      confidence: insightConfidence(records.length),
      evidence: coachEvidence(missing, 'prediction'),
      id: 'result-capture',
      observation: `已有 ${Math.round(growth.resultRate * 100)}% 的训练留下真实结果；缺少结果时，预测无法被校准。`,
      prompt: '今天结束前，能为哪条预测补上一句可观察事实？',
      title: '把反馈从“想过”推进到“有证据”',
    })
  }

  if (growth.feedbackLatencyHours !== undefined && growth.feedbackLatencyHours > 24) {
    const slow = records.filter((record) => record.resultEvent).sort((left, right) => {
      const leftLatency = Date.parse(left.resultEvent?.createdAt ?? left.createdAt) - Date.parse(left.createdAt)
      const rightLatency = Date.parse(right.resultEvent?.createdAt ?? right.createdAt) - Date.parse(right.createdAt)
      return rightLatency - leftLatency
    })
    insights.push({
      action: 'start',
      confidence: insightConfidence(slow.length),
      evidence: coachEvidence(slow, 'result'),
      id: 'feedback-latency',
      observation: `预测到结果记录的中位延迟约为 ${growth.feedbackLatencyHours.toFixed(1)} 小时，较长延迟会增加回忆偏差。`,
      prompt: '能否把下一次结果记录放在行动结束后的十分钟内？',
      title: '缩短反馈延迟，比写得更多更重要',
    })
  }

  if (records.length >= 10 && growth.calibration < 0.65) {
    const lowest = records.filter((record) => record.outcome).sort((left, right) =>
      (outcomeBrierScore(right) ?? 0) - (outcomeBrierScore(left) ?? 0))
    insights.push({
      action: 'start',
      confidence: insightConfidence(lowest.length),
      evidence: coachEvidence(lowest, 'calibration'),
      id: 'confidence-calibration',
      observation: `当前预测校准度约为 ${Math.round(growth.calibration * 100)}%；高低置信度与实际结果仍有明显差距。`,
      prompt: '下一次给出置信度前，你能列出一个支持证据和一个反证吗？',
      title: '训练置信度，而不是追求每次猜对',
    })
  }

  if (verifiedStrategies.length && growth.transferRate < 0.5) {
    insights.push({
      action: 'transfer',
      confidence: insightConfidence(verifiedStrategies.length),
      evidence: verifiedStrategies.slice(0, 3).map((strategy) => ({
        id: strategy.id,
        label: strategy.sourceRecord.title,
        value: strategy.text,
      })),
      id: 'strategy-transfer',
      observation: `${verifiedStrategies.length} 条已验证策略中，${verifiedStrategies.filter((strategy) => strategy.usageCount > 0).length} 条已进入新场景。`,
      prompt: '哪条已验证策略可以在本周另一个场景复用？',
      title: '把一次有效调整变成可迁移能力',
    })
  }

  if (!insights.length) insights.push({
    action: 'start',
    confidence: insightConfidence(records.length),
    evidence: coachEvidence(records, 'adjustment'),
    id: 'maintain-loop',
    observation: '近期训练链较完整，目前没有比继续一次小而真实的闭环更重要的异常。',
    prompt: '今天哪一个判断值得在行动前留下预测？',
    title: '保持一次只改变一个变量',
  })

  return insights.slice(0, 3)
}

export function feedbackTrainingCurriculum(events: readonly FeedbackEvent[]): FeedbackTrainingCurriculumUnit[] {
  const records = feedbackTrainingRecords(events)
  const strategies = feedbackTrainingStrategies(events)
  const completed = [
    records.length >= 3,
    records.filter((record) => record.resultEvent).length >= 5,
    records.filter((record) => record.calibrationEvent && record.adjustmentEvent).length >= 6,
    strategies.some((strategy) => strategy.verifiedTransferCount > 0),
  ]
  const currentIndex = Math.min(3, Math.max(0, completed.findIndex((value) => !value)))
  const definitions: Array<Omit<FeedbackTrainingCurriculumUnit, 'status'>> = [
    { week: 1, id: 'capture', label: '更早捕捉', description: '建立行动前预测习惯，缩短反馈延迟。', practice: '每天选择一个即将发生的场景，写下可验证预测。' },
    { week: 2, id: 'evidence', label: '看见事实', description: '区分真实结果与主观解释。', practice: '行动结束十分钟内，只写一句可观察事实。' },
    { week: 3, id: 'calibrate', label: '校准判断', description: '比较置信度与结果，把差距变成小调整。', practice: '为预测补充一个支持证据和一个反证。' },
    { week: 4, id: 'transfer', label: '迁移策略', description: '把有效调整带到新场景并再次验证。', practice: '从策略库选择一条，在不同场景开启新一轮。' },
  ]
  return definitions.map((unit, index) => ({
    ...unit,
    status: completed[index] ? 'completed' : index === currentIndex ? 'current' : 'next',
  }))
}

export function feedbackTrainingStageVersions(
  record: FeedbackTrainingRecord,
  stage: FeedbackTrainingRevisionStage,
): FeedbackTrainingStageVersion[] {
  return (record.revisions[stage] ?? []).map((event, index) => ({
    contentWithheld: event.meta?.contentWithheld === true,
    createdAt: event.createdAt,
    eventId: event.id,
    note: event.note,
    version: index + 1,
  })).reverse()
}

export function feedbackTrainingVerificationLabel(value?: FeedbackTrainingVerification) {
  if (value === 'effective') return '有效'
  if (value === 'partial') return '部分有效'
  if (value === 'ineffective') return '没有明显效果'
  return value === 'skipped' ? '跳过验证' : '尚未验证'
}
