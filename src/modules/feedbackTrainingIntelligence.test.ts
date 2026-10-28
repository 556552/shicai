import { describe, expect, it, vi } from 'vitest'
import { baselineFeedbackTrainingStrategies } from './__fixtures__/feedbackStrategiesBaseline'
import type { FeedbackEvent } from './feedbackSystem'
import { feedbackTrainingRecords } from './feedbackTraining'
import {
  feedbackTrainingCoach,
  feedbackTrainingEffectInterval,
  feedbackTrainingExperiments,
  feedbackTrainingGrowth,
  feedbackTrainingPersonalBaseline,
  feedbackTrainingRetention,
  feedbackTrainingStageVersions,
  feedbackTrainingStrategies,
} from './feedbackTrainingIntelligence'

function trainingEvent(
  id: string,
  loopId: string,
  stage: string,
  createdAt: string,
  options: Partial<FeedbackEvent> = {},
): FeedbackEvent {
  return {
    context: options.context ?? 'work',
    createdAt,
    id,
    label: `训练 ${stage}`,
    loopId,
    meta: { training: true, trainingStage: stage, ...options.meta },
    note: options.note,
    phase: options.phase ?? 'reflection',
    source: 'explicit',
    value: options.value ?? stage,
  }
}

describe('feedback training intelligence', () => {
  it('preserves strategy evidence, parent lineage and order across varied histories', () => {
    for (let seed = 0; seed < 80; seed += 1) {
      const events: FeedbackEvent[] = []
      for (let index = 0; index < 24; index += 1) {
        const loopId = `loop-${index}`
        const context = index % 3 === 0 ? 'learning' : 'work'
        const parentLoopId = index % 4 ? `loop-${(index + seed) % 24}` : undefined
        events.push(trainingEvent(`${loopId}-prediction`, loopId, 'prediction', '2026-09-01T08:00:00Z', {
          context, meta: { parentLoopId: parentLoopId ?? null, confidence: 70, goal: loopId }, phase: 'intent', note: 'prediction',
        }))
        if ((index + seed) % 5 === 0) continue
        events.push(trainingEvent(`${loopId}-adjustment`, loopId, 'adjustment', '2026-09-02T08:00:00Z', {
          context, phase: 'action', note: `adjustment-${index}`,
        }))
        if ((index + seed) % 3) events.push(trainingEvent(`${loopId}-verification`, loopId, 'verification', '2026-09-10T08:00:00Z', {
          context, value: ['effective', 'partial', 'ineffective'][(index + seed) % 3], meta: { verificationHorizonDays: 7 },
        }))
        if (index % 4 === 0) events.push(trainingEvent(`${loopId}-strategy`, loopId, 'strategy', '2026-09-11T08:00:00Z', {
          context, meta: { strategyStatus: seed % 2 ? 'archived' : 'active' },
        }))
      }
      expect(feedbackTrainingStrategies(events)).toEqual(baselineFeedbackTrainingStrategies(events))
    }
  })

  it('builds parent links linearly and shares strategies for an immutable snapshot', () => {
    const events = Array.from({ length: 300 }, (_, index) => [
      trainingEvent(`${index}-prediction`, `${index}`, 'prediction', '2026-09-01T08:00:00Z'),
      trainingEvent(`${index}-adjustment`, `${index}`, 'adjustment', '2026-09-02T08:00:00Z', { note: 'strategy' }),
      trainingEvent(`${index}-strategy`, `${index}`, 'strategy', '2026-09-03T08:00:00Z'),
    ]).flat()
    const records = feedbackTrainingRecords(events)
    const parents = records.map((record) => {
      const parent = record.parentLoopId
      Object.defineProperty(record, 'parentLoopId', { configurable: true, get: () => parent })
      return vi.spyOn(record, 'parentLoopId', 'get')
    })
    const first = feedbackTrainingStrategies(events)
    expect(parents.reduce((sum, spy) => sum + spy.mock.calls.length, 0)).toBeLessThanOrEqual(1200)
    expect(feedbackTrainingStrategies(events)).toBe(first)
    parents.forEach((spy) => spy.mockRestore())
  })

  it('derives reusable strategies and counts verified transfer from parent lineage', () => {
    const events = [
      trainingEvent('source-prediction', 'source', 'prediction', '2026-07-01T08:00:00.000Z', {
        meta: { confidence: 70, goal: '先确认完成标准' }, note: '我预计可以按时完成', phase: 'intent', value: 'predicted',
      }),
      trainingEvent('source-result', 'source', 'result', '2026-07-01T09:00:00.000Z', { note: '按时完成', phase: 'outcome', value: 'achieved' }),
      trainingEvent('source-calibration', 'source', 'calibration', '2026-07-01T09:05:00.000Z', { note: '标准清晰降低了返工', phase: 'assessment' }),
      trainingEvent('source-adjustment', 'source', 'adjustment', '2026-07-01T09:10:00.000Z', {
        meta: { followUpAt: '2026-07-02T09:10:00.000Z' }, note: '开始前先写一句完成标准', phase: 'action',
      }),
      trainingEvent('source-verification', 'source', 'verification', '2026-07-02T09:10:00.000Z', { note: '返工减少', value: 'effective' }),
      trainingEvent('child-prediction', 'child', 'prediction', '2026-07-08T08:00:00.000Z', {
        context: 'learning', meta: { confidence: 80, goal: '迁移到会议准备', parentLoopId: 'source' }, note: '会议会更聚焦', phase: 'intent', value: 'predicted',
      }),
      trainingEvent('child-result', 'child', 'result', '2026-07-08T10:00:00.000Z', { note: '讨论时间缩短', phase: 'outcome', value: 'achieved' }),
      trainingEvent('child-calibration', 'child', 'calibration', '2026-07-08T10:05:00.000Z', { note: '策略可迁移', phase: 'assessment' }),
      trainingEvent('child-adjustment', 'child', 'adjustment', '2026-07-08T10:10:00.000Z', {
        meta: { followUpAt: '2026-07-09T10:10:00.000Z' }, note: '继续使用', phase: 'action',
      }),
      trainingEvent('child-verification', 'child', 'verification', '2026-07-09T10:10:00.000Z', { note: '仍然有效', value: 'partial' }),
    ]

    const source = feedbackTrainingStrategies(events).find((strategy) => strategy.id === 'source')
    expect(source).toMatchObject({ usageCount: 1, verifiedTransferCount: 0, archived: false })
    expect(feedbackTrainingGrowth(events, new Date('2026-07-10T00:00:00.000Z')).northStarRate).toBe(0)
  })

  it('keeps revision versions and uses the latest value without overwriting history', () => {
    const events = [
      trainingEvent('prediction-v1', 'revision', 'prediction', '2026-08-01T08:00:00.000Z', {
        meta: { confidence: 60, goal: '版本测试' }, note: '第一版预测', phase: 'intent', value: 'predicted',
      }),
      trainingEvent('prediction-v2', 'revision', 'prediction', '2026-08-01T09:00:00.000Z', {
        meta: { revision: true }, note: '第二版预测', phase: 'intent', value: 'revised',
      }),
    ]
    const record = feedbackTrainingRecords(events)[0]
    expect(record.prediction).toBe('第二版预测')
    expect(record.confidence).toBe(60)
    expect(feedbackTrainingStageVersions(record, 'prediction')).toEqual([
      expect.objectContaining({ version: 2, note: '第二版预测' }),
      expect.objectContaining({ version: 1, note: '第一版预测' }),
    ])
  })

  it('prioritizes due verification and cites the records supporting the coaching prompt', () => {
    const events = [
      trainingEvent('prediction', 'due', 'prediction', '2026-08-01T08:00:00.000Z', {
        meta: { confidence: 70, goal: '到期验证' }, note: '预计调整有效', phase: 'intent', value: 'predicted',
      }),
      trainingEvent('result', 'due', 'result', '2026-08-01T09:00:00.000Z', { note: '获得结果', phase: 'outcome', value: 'partial' }),
      trainingEvent('calibration', 'due', 'calibration', '2026-08-01T09:05:00.000Z', { note: '需要改变', phase: 'assessment' }),
      trainingEvent('adjustment', 'due', 'adjustment', '2026-08-01T09:10:00.000Z', {
        meta: { followUpAt: '2026-08-02T09:10:00.000Z' }, note: '先做最小步骤', phase: 'action',
      }),
    ]
    const insight = feedbackTrainingCoach(events, new Date('2026-08-03T09:00:00.000Z'))[0]
    expect(insight.action).toBe('verify')
    expect(insight.evidence[0]).toMatchObject({ id: 'due', value: '先做最小步骤' })
    expect(insight.confidence).toBeGreaterThan(0)
  })

  it('does not describe a manually saved pending adjustment as a verified strategy', () => {
    const events = [
      trainingEvent('prediction', 'pending-strategy', 'prediction', '2026-08-01T08:00:00.000Z', {
        meta: { confidence: 70, goal: '验证策略措辞' }, phase: 'intent', value: 'predicted',
      }),
      trainingEvent('adjustment', 'pending-strategy', 'adjustment', '2026-08-01T09:00:00.000Z', {
        meta: { followUpAt: '2026-08-08T09:00:00.000Z' }, note: '先写一句完成标准', phase: 'action', value: 'adjusted',
      }),
      trainingEvent('strategy', 'pending-strategy', 'strategy', '2026-08-01T09:05:00.000Z', {
        meta: { strategyStatus: 'active' }, phase: 'action', value: 'strategy-saved',
      }),
    ]

    expect(feedbackTrainingStrategies(events)[0]).toMatchObject({ retentionStatus: 'pending' })
    expect(feedbackTrainingCoach(events, new Date('2026-08-02T00:00:00.000Z')))
      .not.toContainEqual(expect.objectContaining({ id: 'strategy-transfer' }))
  })

  it('uses feedback about the system to reduce reminder friction', () => {
    const experiences: FeedbackEvent[] = ['too-early', 'too-late'].map((reason, index) => ({
      context: 'system',
      createdAt: `2026-08-0${index + 1}T08:00:00.000Z`,
      id: `experience-${index}`,
      label: '评价反馈提醒',
      meta: { experienceTarget: 'reminder', reason, trainingExperience: true },
      phase: 'assessment',
      source: 'explicit',
      value: 'unhelpful',
    }))
    const insight = feedbackTrainingCoach(experiences)[0]
    expect(insight).toMatchObject({ action: 'settings', id: 'reminder-meta-feedback' })
    expect(insight.observation).toContain('2 次提醒评价')
  })

  it('reports uncertainty, personal baseline and N-of-1 evidence without small-sample overclaiming', () => {
    const verified = Array.from({ length: 10 }, (_, index) => {
      const loopId = `baseline-${index}`
      return [
        trainingEvent(`prediction-${index}`, loopId, 'prediction', `2026-07-${String(index + 1).padStart(2, '0')}T08:00:00.000Z`, {
          meta: { confidence: 60, goal: `基线 ${index}` }, phase: 'intent', value: 'predicted',
        }),
        trainingEvent(`verification-${index}`, loopId, 'verification', `2026-07-${String(index + 1).padStart(2, '0')}T09:00:00.000Z`, {
          value: index < 5 ? 'ineffective' : 'effective',
        }),
      ]
    }).flat()
    const experiment = [10, 11, 12, 7, 8, 9].flatMap((metricValue, index) => {
      const loopId = `experiment-${index}`
      const condition = index < 3 ? 'baseline' : 'intervention'
      return [
        trainingEvent(`experiment-prediction-${index}`, loopId, 'prediction', `2026-08-0${index + 1}T08:00:00.000Z`, {
          meta: { confidence: 60, experimentCondition: condition, experimentId: '先写完成标准', goal: '个人实验', metricName: '用时分钟' },
          phase: 'intent', value: 'predicted',
        }),
        trainingEvent(`experiment-result-${index}`, loopId, 'result', `2026-08-0${index + 1}T09:00:00.000Z`, {
          meta: { metricValue }, note: '完成', phase: 'outcome', value: 'achieved',
        }),
      ]
    })

    const interval = feedbackTrainingEffectInterval(verified)
    expect(interval).toMatchObject({ sampleCount: 10, value: 0.5 })
    expect(interval.low).toBeLessThan(interval.value)
    expect(interval.high).toBeGreaterThan(interval.value)
    expect(feedbackTrainingPersonalBaseline(verified)).toMatchObject({ reliable: true, delta: 1 })
    expect(feedbackTrainingExperiments(experiment)[0]).toMatchObject({
      baselineCount: 3,
      delta: -3,
      interventionCount: 3,
      reliable: false,
    })
    expect(feedbackTrainingExperiments(experiment)[0].limitations).toContain('部分或全部条件不是由系统随机分配')
  })

  it('keeps verification horizons separate for long-term retention', () => {
    const events = [
      trainingEvent('prediction', 'retention', 'prediction', '2026-01-01T08:00:00.000Z', {
        meta: { confidence: 70, goal: '长期保持' }, phase: 'intent', value: 'predicted',
      }),
      trainingEvent('verification-7', 'retention', 'verification', '2026-01-08T08:00:00.000Z', {
        meta: { verificationHorizonDays: 7 }, value: 'effective',
      }),
      trainingEvent('verification-30', 'retention', 'verification', '2026-01-31T08:00:00.000Z', {
        meta: { verificationHorizonDays: 30 }, value: 'partial',
      }),
    ]
    expect(feedbackTrainingRetention(events)).toEqual([
      expect.objectContaining({ horizonDays: 7, partialCount: 0, sampleCount: 1, value: 1 }),
      expect.objectContaining({ horizonDays: 30, partialCount: 1, sampleCount: 0, value: 0 }),
    ])
  })

  it('excludes verification recorded before its scheduled retention window', () => {
    const events = [
      trainingEvent('prediction', 'early-retention', 'prediction', '2026-01-01T08:00:00.000Z', {
        meta: { confidence: 70, goal: '避免提前验证' }, phase: 'intent', value: 'predicted',
      }),
      trainingEvent('adjustment', 'early-retention', 'adjustment', '2026-01-01T09:00:00.000Z', {
        meta: { followUpAt: '2026-01-08T09:00:00.000Z', followUpDays: 7 }, phase: 'action', value: 'adjusted',
      }),
      trainingEvent('verification-early', 'early-retention', 'verification', '2026-01-02T09:00:00.000Z', {
        meta: { countsTowardRetention: true, scheduledFor: '2026-01-08T09:00:00.000Z', verificationHorizonDays: 7 }, value: 'effective',
      }),
      trainingEvent('verification-due', 'early-retention', 'verification', '2026-01-08T09:00:00.000Z', {
        meta: { verificationHorizonDays: 7 }, value: 'ineffective',
      }),
    ]
    expect(feedbackTrainingRetention(events)).toEqual([
      expect.objectContaining({ horizonDays: 7, sampleCount: 1, value: 0 }),
    ])
  })
})
