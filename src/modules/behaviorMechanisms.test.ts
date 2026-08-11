import { describe, expect, it } from 'vitest'
import {
  BEHAVIOR_MECHANISMS,
  buildBehaviorMechanismTrainingDraft,
  recommendBehaviorMechanisms,
} from './behaviorMechanisms'

describe('behavior mechanisms', () => {
  it('keeps the configurable catalog unique, explicit and ethically bounded', () => {
    expect(new Set(BEHAVIOR_MECHANISMS.map((mechanism) => mechanism.id)).size).toBe(BEHAVIOR_MECHANISMS.length)
    expect(BEHAVIOR_MECHANISMS.length).toBeGreaterThanOrEqual(12)
    expect(BEHAVIOR_MECHANISMS.every((mechanism) => mechanism.actionTemplate && mechanism.ethicalBoundary && mechanism.cautions.length)).toBe(true)
  })

  it('ranks mechanisms by goal, stage and context while respecting domain filters', () => {
    const matches = recommendBehaviorMechanisms({
      context: 'learning',
      domain: 'self-regulation',
      goal: 'learn',
      stage: 'outcome',
    })
    expect(matches[0].mechanism.id).toBe('metacognition')
    expect(matches.every((match) => match.mechanism.domain === 'self-regulation')).toBe(true)
    expect(matches[0].reasons).toContain('匹配“促进学习”')
  })

  it('supports searchable aliases without returning unsupported contexts', () => {
    const matches = recommendBehaviorMechanisms({
      context: 'life',
      goal: 'decide',
      query: '默认选项',
      stage: 'action',
    })
    expect(matches.map((match) => match.mechanism.id)).toEqual(['choice-architecture'])
  })

  it('builds an auditable training draft with the selected mechanism and stop rule', () => {
    const mechanism = BEHAVIOR_MECHANISMS.find((item) => item.id === 'implementation-intention')
    expect(mechanism).toBeDefined()
    const draft = buildBehaviorMechanismTrainingDraft(mechanism!, {
      context: 'work',
      obstacle: '下午容易拖延',
      successCriterion: '连续三天在两点前开始十分钟',
      target: '下午两点开始写报告',
    })
    expect(draft).toMatchObject({ context: 'work', mechanismId: 'implementation-intention', signal: '下午容易拖延' })
    expect(draft.prediction).toContain('如果出现可观察情境X')
    expect(draft.stopCondition).toContain('立即停止并复盘')
  })
})
