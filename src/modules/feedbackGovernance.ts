import { activeFeedbackEvents, type FeedbackEvent } from './feedbackSystem'
import { feedbackWilsonInterval, type FeedbackEvidenceInterval } from './feedbackMeasurement'
import { feedbackCompletedVerificationEvents, feedbackTrainingRecords, feedbackVerificationCountsTowardRetention } from './feedbackTraining'

export type FeedbackValidationProtocol = {
  evidenceRequired: string
  id: 'aa' | 'construct' | 'equivalence' | 'external-replication' | 'inter-rater' | 'longitudinal-rct' | 'micro-randomized' | 'nof1' | 'subgroup-harm'
  label: string
  status: 'collecting' | 'planned' | 'ready-for-external-review'
}

export const FEEDBACK_ALGORITHM_CARD = Object.freeze({
  intendedUse: '帮助用户建立可验证的预测—结果—调整—迁移能力；不用于诊断、人格评价或高风险自动决策。',
  metrics: ['长期保持', '跨场景迁移', '预测校准', '自主性', '打扰净成本'],
  prohibitedUse: ['医疗诊断', '心理诊断', '自动法律或财务结论', '未经同意的策略探索', '广告画像'],
  rollback: '所有策略和模型均记录版本；关闭自适应反馈后立即回到仅记录模式，历史事件保持可导出。',
  versions: {
    coach: 'evidence-coach-v3',
    event: 'feedback-event-v2',
    measurement: 'feedback-measurement-v2',
    policy: 'feedback-policy-v3',
  },
})

export const FEEDBACK_DATA_STATEMENT = Object.freeze({
  collected: ['用户主动反馈', '结构化闭环阶段', '用户选择的证据来源', '算法决策账本', '设备同步健康状态'],
  excluded: ['广告标识', '未经选择的人口属性', '素材正文副本', '访问凭据', '未授权公共模型训练数据'],
  inferencePolicy: '系统推断必须标记为 system-inference，不能覆盖用户事实；用户可通过评价、修订或删除纠正。',
  retention: '默认遵循账户保留设置；本地敏感内容和会话级数据可使用更短范围。',
})

export const FEEDBACK_VALIDATION_PROTOCOLS: readonly FeedbackValidationProtocol[] = Object.freeze([
  { id: 'construct', label: '构念效度', evidenceRequired: '与外部校准、迁移和自主性量表的预注册关联分析', status: 'planned' },
  { id: 'inter-rater', label: '评分者一致性', evidenceRequired: '盲法双人标注与一致性区间', status: 'planned' },
  { id: 'equivalence', label: '跨语言与跨设备测量等价', evidenceRequired: '多组等价检验和差异项审计', status: 'planned' },
  { id: 'aa', label: 'A/A 测试', evidenceRequired: '同策略双臂不应出现系统性结果差异', status: 'planned' },
  { id: 'micro-randomized', label: '微随机试验', evidenceRequired: '逐决策时刻记录概率并估计近端净效果', status: 'planned' },
  { id: 'nof1', label: '随机化 N-of-1', evidenceRequired: '预注册效应、方差、缺失、洗脱、停止和顺序效应', status: 'planned' },
  { id: 'longitudinal-rct', label: '30/90/180 天随机对照', evidenceRequired: '保持、复发、迁移和独立性结果', status: 'planned' },
  { id: 'subgroup-harm', label: '子群体伤害检查', evidenceRequired: '只使用明确同意的分组变量并报告差异区间', status: 'planned' },
  { id: 'external-replication', label: '外部团队复现', evidenceRequired: '冻结协议、匿名数据字典、分析代码与版本报告', status: 'planned' },
])

/** 中文注释：协议状态由真实入组事件派生；只有出现样本后才能显示“采集中”。 */
export function feedbackValidationProtocols(events: readonly FeedbackEvent[]): readonly FeedbackValidationProtocol[] {
  const active = activeFeedbackEvents(events)
  const decisionArms = new Set(active.filter((event) => event.meta?.trainingStage === 'decision')
    .map((event) => event.envelope?.decision?.researchArm ?? event.meta?.researchArm)
    .filter((arm): arm is string => typeof arm === 'string' && Boolean(arm)))
  const hasNof1Sample = feedbackTrainingRecords(active).some((record) => Boolean(record.experimentId))
  return FEEDBACK_VALIDATION_PROTOCOLS.map((protocol) => {
    const collecting = protocol.id === 'aa'
      ? decisionArms.has('aa-a') || decisionArms.has('aa-b')
      : protocol.id === 'micro-randomized'
        ? decisionArms.has('intervention') || decisionArms.has('holdout')
        : protocol.id === 'nof1' && hasNof1Sample
    return collecting ? { ...protocol, status: 'collecting' as const } : protocol
  })
}

export type FeedbackLongitudinalPoint = FeedbackEvidenceInterval & {
  horizonDays: 30 | 90 | 180
  independenceRate: number
  relapseRate: number
  transferRate: number
}

/** 中文注释：长期结果按预定时点分别报告，不把即时效果或重复验证混成长期迁移。 */
export function feedbackLongitudinalOutcomes(events: readonly FeedbackEvent[]): FeedbackLongitudinalPoint[] {
  const records = feedbackTrainingRecords(events).map((record) => ({
    record,
    verifications: feedbackCompletedVerificationEvents(record)
      .filter((event) => feedbackVerificationCountsTowardRetention(record, event)),
  }))
  return ([30, 90, 180] as const).map((horizonDays) => {
    const eligible = records.filter((item) => item.verifications.some((event) =>
      Number(event.meta?.verificationHorizonDays) === horizonDays))
    const verification = eligible.flatMap((item) => item.verifications.filter((event) =>
      Number(event.meta?.verificationHorizonDays) === horizonDays))
    const decisive = verification.filter((event) => event.value === 'effective' || event.value === 'ineffective')
    const interval = feedbackWilsonInterval(decisive.filter((event) => event.value === 'effective').length, decisive.length)
    const transferred = eligible.filter((item) => item.record.parentLoopId)
    const independent = eligible.filter((item) => item.verifications.some((event) => event.meta?.prompted !== true))
    const previouslyEffective = eligible.filter((item) => item.verifications.some((event) =>
      Number(event.meta?.verificationHorizonDays) < horizonDays && event.value === 'effective'))
    const relapsed = previouslyEffective.filter((item) => item.verifications.some((event) =>
      Number(event.meta?.verificationHorizonDays) === horizonDays && event.value === 'ineffective'))
    return {
      ...interval,
      horizonDays,
      independenceRate: eligible.length ? independent.length / eligible.length : 0,
      relapseRate: previouslyEffective.length ? relapsed.length / previouslyEffective.length : 0,
      transferRate: eligible.length ? transferred.filter((item) => item.verifications.some((event) =>
        Number(event.meta?.verificationHorizonDays) === horizonDays && event.value === 'effective')).length / eligible.length : 0,
    }
  })
}

export function feedbackDecisionStudyReport(events: readonly FeedbackEvent[]) {
  const decisions = activeFeedbackEvents(events).filter((event) => event.meta?.trainingStage === 'decision')
  const arms = new Map<string, FeedbackEvent[]>()
  decisions.forEach((event) => {
    const arm = typeof event.meta?.researchArm === 'string' && event.meta.researchArm ? event.meta.researchArm : 'not-enrolled'
    arms.set(arm, [...(arms.get(arm) ?? []), event])
  })
  return [...arms.entries()].map(([arm, values]) => ({
    arm,
    interventionRate: values.length ? values.filter((event) => event.value !== 'none').length / values.length : 0,
    sampleCount: values.length,
  })).sort((left, right) => left.arm.localeCompare(right.arm))
}

/** 中文注释：研究导出只包含结构和聚合，不包含 note、标题或用户填写的正文。 */
export function feedbackResearchExport(events: readonly FeedbackEvent[]) {
  const active = activeFeedbackEvents(events)
  return {
    algorithmCard: FEEDBACK_ALGORITHM_CARD,
    dataStatement: FEEDBACK_DATA_STATEMENT,
    decisionStudy: feedbackDecisionStudyReport(active),
    exportedAt: new Date().toISOString(),
    longitudinal: feedbackLongitudinalOutcomes(active),
    protocols: feedbackValidationProtocols(active),
    records: feedbackTrainingRecords(active).map((record) => ({
      context: record.context,
      criterionResult: record.criterionResult,
      evidenceSource: record.evidenceSource,
      experimentCondition: record.experimentCondition,
      experimentRandomized: record.experimentRandomized,
      hasTransferParent: Boolean(record.parentLoopId),
      verificationHorizonDays: record.verificationHorizonDays,
      verificationValue: record.verificationValue,
    })),
    schemaVersion: 1,
  }
}
