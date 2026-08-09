import { activeFeedbackEvents, type FeedbackEvent } from './feedbackSystem'
import { feedbackWilsonInterval, type FeedbackEvidenceInterval } from './feedbackMeasurement'
import { feedbackCompletedVerificationEvents, feedbackTrainingRecords, feedbackVerificationCountsTowardRetention } from './feedbackTraining'
import { feedbackTrainingExperiments } from './feedbackTrainingIntelligence'

export type FeedbackValidationProtocol = {
  blockers?: readonly string[]
  evidenceRequired: string
  id: 'aa' | 'construct' | 'equivalence' | 'external-replication' | 'inter-rater' | 'longitudinal-rct' | 'micro-randomized' | 'nof1' | 'subgroup-harm'
  label: string
  sampleCount?: number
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

/** 中文注释：协议状态由真实样本和可审计就绪证明派生，不允许手工把规划冒充为结果。 */
export function feedbackValidationProtocols(events: readonly FeedbackEvent[]): readonly FeedbackValidationProtocol[] {
  const active = activeFeedbackEvents(events)
  const decisions = active.filter((event) => event.meta?.trainingStage === 'decision')
  const decisionArm = (event: FeedbackEvent) => event.envelope?.decision?.researchArm ?? event.meta?.researchArm
  const armCount = (arm: string) => decisions.filter((event) => decisionArm(event) === arm).length
  const nof1Records = feedbackTrainingRecords(active).filter((record) => Boolean(record.experimentId))
  const experiments = feedbackTrainingExperiments(active)
  const longitudinal = feedbackLongitudinalOutcomes(active)
  return FEEDBACK_VALIDATION_PROTOCOLS.map((protocol) => {
    const attestations = active.filter((event) => event.meta?.validationProtocol === protocol.id)
    if (attestations.some((event) => event.meta?.validationReady === true)) {
      return { ...protocol, blockers: [], sampleCount: attestations.length, status: 'ready-for-external-review' as const }
    }
    if (protocol.id === 'aa') {
      const left = armCount('aa-a')
      const right = armCount('aa-b')
      const ready = left >= 20 && right >= 20
      return {
        ...protocol,
        blockers: ready ? [] : [`双臂分别至少需要 20 个决策时刻，目前 ${left}/${right}`],
        sampleCount: left + right,
        status: ready ? 'ready-for-external-review' as const : left + right ? 'collecting' as const : 'planned' as const,
      }
    }
    if (protocol.id === 'micro-randomized') {
      const intervention = armCount('intervention')
      const holdout = armCount('holdout')
      const enrolled = decisions.filter((event) => ['holdout', 'intervention'].includes(`${decisionArm(event) ?? ''}`))
      const auditable = enrolled.every((event) => Boolean(event.envelope?.decision?.opportunityId)
        && event.envelope?.decision?.candidates.every((candidate) => Number.isFinite(candidate.probability)))
      const ready = intervention >= 30 && holdout >= 30 && auditable
      const blockers = [
        ...(intervention >= 30 && holdout >= 30 ? [] : [`介入/留出分别至少需要 30 个决策时刻，目前 ${intervention}/${holdout}`]),
        ...(auditable ? [] : ['部分决策缺少决策时刻或动作概率账本']),
      ]
      return { ...protocol, blockers, sampleCount: intervention + holdout, status: ready ? 'ready-for-external-review' as const : enrolled.length ? 'collecting' as const : 'planned' as const }
    }
    if (protocol.id === 'nof1') {
      const ready = experiments.some((experiment) => experiment.reliable)
      return {
        ...protocol,
        blockers: ready ? [] : ['尚无同时满足预注册、随机化、依从性和目标样本量的个人实验'],
        sampleCount: nof1Records.length,
        status: ready ? 'ready-for-external-review' as const : nof1Records.length ? 'collecting' as const : 'planned' as const,
      }
    }
    if (protocol.id === 'longitudinal-rct') {
      const sampleCount = longitudinal.reduce((total, point) => total + point.sampleCount, 0)
      return {
        ...protocol,
        blockers: ['长期观察样本不能替代随机对照分组；需要外部预注册与就绪证明'],
        sampleCount,
        status: sampleCount ? 'collecting' as const : 'planned' as const,
      }
    }
    return {
      ...protocol,
      blockers: ['需要独立研究团队提交带协议标识的就绪证明'],
      sampleCount: attestations.length,
    }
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
