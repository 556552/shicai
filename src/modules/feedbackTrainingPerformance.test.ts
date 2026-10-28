import { describe, expect, it } from 'vitest'
import type { FeedbackEvent } from './feedbackSystem'
import { feedbackWilsonInterval } from './feedbackMeasurement'
import { feedbackCompletedVerificationEvents, feedbackTrainingRecords, feedbackVerificationCountsTowardRetention } from './feedbackTraining'
import { feedbackTrainingExperiments, feedbackTrainingStrategies, type FeedbackTrainingStrategy } from './feedbackTrainingIntelligence'

// 中文注释：保留改造前的完整派生函数，逐项验证索引化不会改变策略证据、迁移关系或排序。
function referenceTrainingStrategies(events: readonly FeedbackEvent[]): FeedbackTrainingStrategy[] {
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

function strategyEvents(count: number, seed = 1): FeedbackEvent[] {
  let value = seed
  const random = () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0
    return value / 2 ** 32
  }
  return Array.from({ length: count }, (_, index) => {
    const context = (['learning', 'life', 'work'] as const)[Math.floor(random() * 3)]
    const createdAt = new Date(Date.UTC(2026, 0, 1) + Math.floor(random() * 180) * 86400000).toISOString()
    const parentLoopId = index % 11 === 0 ? undefined : `loop-${Math.floor(random() * count)}`
    const event = (stage: string, value: string, meta: FeedbackEvent['meta'] = {}): FeedbackEvent => ({
      id: `${index}:${stage}`, loopId: `loop-${index}`, context, createdAt, label: stage,
      meta: { training: true, trainingStage: stage, ...meta }, note: `note-${index}-${stage}`,
      phase: 'reflection', source: 'explicit', value,
    })
    return [
      event('prediction', 'predicted', { ...(parentLoopId ? { parentLoopId } : {}), confidence: 60 }),
      ...(index % 7 === 0 ? [] : [event('adjustment', 'adjusted')]),
      ...(index % 5 === 0 ? [] : [event('verification', ['effective', 'ineffective', 'partial', 'skipped'][index % 4],
        index % 3 === 0 ? { verificationHorizonDays: 7 } : {})]),
      ...(index % 2 === 0 ? [event('strategy', 'strategy-saved', { strategyStatus: index % 6 === 0 ? 'archived' : 'active' })] : []),
      ...(index % 19 === 0 ? [event('deleted', 'deleted', { deleted: true })] : []),
    ]
  }).flat()
}

describe('feedback strategy performance', () => {
  it('preserves all strategy fields across varied lineage, evidence and stable-order samples', () => {
    for (let seed = 1; seed <= 24; seed += 1) {
      const events = strategyEvents(120, seed)
      expect(feedbackTrainingStrategies(events)).toEqual(referenceTrainingStrategies(events))
    }
    expect(feedbackTrainingStrategies([])).toEqual(referenceTrainingStrategies([]))
  })

  it('reads each parent link once instead of rescanning every record for each strategy', () => {
    const events = strategyEvents(400)
    const records = feedbackTrainingRecords(events)
    let parentReads = 0
    for (const record of records) {
      const parentLoopId = record.parentLoopId
      Object.defineProperty(record, 'parentLoopId', { configurable: true, get() { parentReads += 1; return parentLoopId } })
    }
    const strategies = feedbackTrainingStrategies(events)
    expect(strategies.length).toBeGreaterThan(200)
    expect(parentReads).toBeLessThanOrEqual(records.length * 2)
  })
})