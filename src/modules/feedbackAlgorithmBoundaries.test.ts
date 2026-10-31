import { describe, expect, it } from 'vitest'
import { feedbackDecisionAudit, feedbackDecisionMeta, feedbackDecisionPolicyConfig, feedbackInterventionDecision } from './feedbackDecisionPolicy'
import { feedbackBrierScore, feedbackCalibrationInterval, feedbackWeightedEvidenceInterval, feedbackWilsonInterval } from './feedbackMeasurement'
import { FEEDBACK_DEFAULT_SETTINGS, type FeedbackEvent } from './feedbackSystem'
import { feedbackTrainingExperiments } from './feedbackTrainingIntelligence'

function event(id: string, loopId: string, stage: string, meta: Record<string, string | number | boolean> = {}): FeedbackEvent {
  return { id, loopId, context: 'work', createdAt: '2026-08-01T08:00:00Z', label: stage, phase: 'reflection',
    source: 'explicit', value: stage, meta: { training: true, trainingStage: stage, ...meta } }
}

function experiment(baseline: number[], intervention: number[]) {
  return [baseline, intervention].flatMap((values, condition) => values.flatMap((metricValue, index) => {
    const id = `${condition}-${index}`
    return [event(`prediction-${id}`, id, 'prediction', { experimentId: 'sample', experimentCondition: condition ? 'intervention' : 'baseline' }),
      event(`result-${id}`, id, 'result', { metricValue })]
  }))
}

describe('feedback algorithm boundaries', () => {
  it('does not fabricate a confidence interval when either experiment group has only one observation', () => {
    const result = feedbackTrainingExperiments(experiment([1], [3]))[0]
    expect(result.delta).toBe(2)
    expect(result.confidenceLow).toBeUndefined()
    expect(result.confidenceHigh).toBeUndefined()
    expect(result.reliable).toBe(false)
  })

  it('uses the one-degree-of-freedom t critical value for unequal small-sample variances', () => {
    const result = feedbackTrainingExperiments(experiment([0, 2], [3, 3]))[0]
    // 两组均值差 2，标准误 1，Welch 自由度 1，95% t 临界值约 12.706。
    expect(result.delta).toBe(2)
    expect(result.confidenceLow).toBeLessThanOrEqual(2 - 12.706)
    expect(result.confidenceHigh).toBeGreaterThanOrEqual(2 + 12.706)
  })

  it('keeps intervention audit probabilities normalized in shadow mode', () => {
    const events = [event('prediction', 'verify', 'prediction'), event('adjustment', 'verify', 'adjustment', { followUpAt: '2026-08-02T08:00:00Z' })]
    const decision = feedbackInterventionDecision(events, { ...FEEDBACK_DEFAULT_SETTINGS, researchDesign: 'shadow' }, new Date('2026-08-09T12:00:00Z'))
    expect(decision.chosenAction).toBe('none')
    expect(decision.candidates.reduce((sum, candidate) => sum + candidate.probability, 0)).toBe(1)
    expect(decision.candidates.find((candidate) => candidate.action === 'verify')?.probability).toBe(0)
    expect(JSON.parse(feedbackDecisionMeta(decision).actionProbabilitiesJson)).toEqual({ verify: 0, none: 1 })
    expect(feedbackDecisionAudit(decision).candidates.reduce((sum, candidate) => sum + candidate.probability, 0)).toBe(1)
  })

  it('routes the reminder to the selected candidate after configurable utility ranking', () => {
    const events = [event('p-verify', 'verify', 'prediction'), event('a-verify', 'verify', 'adjustment', { followUpAt: '2026-08-02T08:00:00Z' }),
      event('p-record', 'record', 'prediction')]
    const decision = feedbackInterventionDecision(events, FEEDBACK_DEFAULT_SETTINGS, new Date('2026-08-09T12:00:00Z'), {},
      feedbackDecisionPolicyConfig({ baseBenefit: { verify: 0.1, evidence: 1 } }))
    expect(decision.chosenAction).toBe('evidence')
    expect(decision.next?.stage).toBe('outcome')
    expect(decision.next?.id).toBe(decision.candidates.find((candidate) => candidate.action === 'evidence')?.id)
  })

  it('keeps the highest-utility item when several due items share one action', () => {
    const events = ['life', 'work'].flatMap((context) => [
      { ...event(`p-${context}`, context, 'prediction'), context: context as 'life' | 'work' },
      { ...event(`a-${context}`, context, 'adjustment', { followUpAt: '2026-08-02T08:00:00Z' }), context: context as 'life' | 'work' },
    ])
    const decision = feedbackInterventionDecision(events, FEEDBACK_DEFAULT_SETTINGS, new Date('2026-08-09T12:00:00Z'))
    expect(decision.next?.loopId).toBe('work')
  })

  it('does not fade out reminders after premature verifications that remain pending', () => {
    const events = Array.from({ length: 6 }, (_, index) => {
      const id = `early-${index}`
      return [event(`p-${id}`, id, 'prediction'),
        event(`a-${id}`, id, 'adjustment', { followUpAt: '2026-08-15T08:00:00Z' }),
        { ...event(`v-${id}`, id, 'verification', { verificationHorizonDays: 7, countsTowardRetention: false }),
          createdAt: '2026-08-08T08:00:00Z', value: 'effective' }]
    }).flat()
    const dueEvents = [...events, event('p-due', 'due', 'prediction')]
    const decision = feedbackInterventionDecision(dueEvents, { ...FEEDBACK_DEFAULT_SETTINGS, fadeOutEnabled: true }, new Date('2026-08-09T12:00:00Z'))
    expect(decision.chosenAction).toBe('evidence')
    expect(decision.reason).toBe('allowed')
    const completed = dueEvents.map((item) => item.meta?.trainingStage === 'verification'
      ? { ...item, createdAt: '2026-08-16T08:00:00Z', meta: { ...item.meta, countsTowardRetention: true } } : item)
    expect(feedbackInterventionDecision(completed, { ...FEEDBACK_DEFAULT_SETTINGS, fadeOutEnabled: true }, new Date('2026-08-20T12:00:00Z')).reason).toBe('fade-out')
  })

  it('retains bounded probability scoring, Wilson uncertainty and weight-scale invariance', () => {
    expect(feedbackBrierScore(80, true)).toBeCloseTo(0.04)
    expect(feedbackWilsonInterval(0, 4).high).toBeGreaterThan(0)
    expect(feedbackWilsonInterval(4, 4).low).toBeLessThan(1)
    const values = [{ achieved: true, weight: 1 }, { achieved: false, weight: 0.5 }]
    expect(feedbackWeightedEvidenceInterval(values)).toEqual(feedbackWeightedEvidenceInterval(values.map((value) => ({ ...value, weight: value.weight * 2 }))))
    const calibration = feedbackCalibrationInterval(Array.from({ length: 10 }, (_, index) => ({ confidencePercent: 80, achieved: index < 8 })))
    expect(calibration.value).toBeCloseTo(1)
    expect(calibration.low).toBeLessThan(calibration.high)
  })
})