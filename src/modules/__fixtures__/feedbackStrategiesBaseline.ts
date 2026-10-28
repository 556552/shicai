// 修改前的策略推导，仅供差分回归与 A/B 测量。
import type { FeedbackEvent } from '../feedbackSystem'
import { feedbackWilsonInterval } from '../feedbackMeasurement'
import { feedbackTrainingRecords, feedbackCompletedVerificationEvents, feedbackVerificationCountsTowardRetention } from '../feedbackTraining'
import { feedbackTrainingExperiments, type FeedbackTrainingStrategy } from '../feedbackTrainingIntelligence'

export function baselineFeedbackTrainingStrategies(events: readonly FeedbackEvent[]): FeedbackTrainingStrategy[] {
  const records = feedbackTrainingRecords(events)
  const supportedExperiments = new Set(feedbackTrainingExperiments(events)
    .filter((experiment) => experiment.conclusion === 'beneficial').map((experiment) => experiment.id))
  return records.flatMap((record) => {
    const completedVerifications = feedbackCompletedVerificationEvents(record)
    const historicalVerification = completedVerifications.at(-1)
    const wasEffective = completedVerifications.some((event) => event.value === 'effective')
    const wasTested = completedVerifications.length > 0
    const experimentSupported = Boolean(record.experimentId && supportedExperiments.has(record.experimentId))
    if (!record.adjustment || (!wasTested && !experimentSupported && !record.strategyEvent)) return []
    const children = records.filter((candidate) => candidate.parentLoopId === record.id)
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
}