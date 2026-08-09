import { describe, expect, it } from 'vitest'
import { feedbackCoachDecision } from './feedbackAICoach'
import { feedbackInterventionDecision } from './feedbackDecisionPolicy'
import { feedbackBrierAccuracy, feedbackBrierScore, feedbackCalibrationInterval } from './feedbackMeasurement'
import { FEEDBACK_DEFAULT_SETTINGS, type FeedbackEvent } from './feedbackSystem'
import { feedbackTrainingRecords, randomFeedbackExperimentCondition } from './feedbackTraining'
import { feedbackTrainingEffectInterval } from './feedbackTrainingIntelligence'

function trainingEvent(id: string, loopId: string, stage: string, value: string, createdAt: string, meta: Record<string, boolean | number | string | null> = {}): FeedbackEvent {
  return {
    context: 'work',
    createdAt,
    id,
    label: stage,
    loopId,
    meta: { schemaVersion: 2, training: true, trainingStage: stage, ...meta },
    phase: stage === 'result' ? 'outcome' : stage === 'adjustment' ? 'action' : 'reflection',
    source: 'explicit',
    value,
  }
}

describe('feedback scientific core', () => {
  it('uses Brier scoring only for explicit binary outcomes and keeps completion degree separate', () => {
    expect(feedbackBrierScore(80, true)).toBeCloseTo(0.04)
    expect(feedbackBrierAccuracy(80, true)).toBeCloseTo(0.96)
    const records = feedbackTrainingRecords([
      trainingEvent('prediction', 'loop', 'prediction', 'predicted', '2026-08-01T08:00:00.000Z', {
        confidence: 80,
        goal: '完成提纲',
        successCriterion: '30 分钟内完成五段提纲',
      }),
      trainingEvent('result', 'loop', 'result', 'partial', '2026-08-01T09:00:00.000Z', {
        completionDegree: 70,
        criterionResult: 'unresolved',
        evidenceSource: 'artifact',
      }),
    ])
    expect(records[0]).toMatchObject({ completionDegree: 70, criterionResult: 'unresolved', evidenceSource: 'artifact' })
  })

  it('measures probability calibration separately from prediction accuracy', () => {
    const calibrated = feedbackCalibrationInterval(Array.from({ length: 10 }, (_, index) => ({
      achieved: index < 8,
      confidencePercent: 80,
    })))
    const overconfident = feedbackCalibrationInterval(Array.from({ length: 10 }, (_, index) => ({
      achieved: index < 5,
      confidencePercent: 100,
    })))
    expect(calibrated.value).toBeCloseTo(1)
    expect(overconfident.value).toBe(0.5)
    expect(calibrated.low).toBeLessThan(calibrated.high)
  })

  it('does not convert partial verification into half a success', () => {
    const events = [
      ['effective', 'effective'],
      ['partial', 'partial'],
      ['ineffective', 'ineffective'],
    ].map(([id, value], index) => trainingEvent(id, `loop-${index}`, 'verification', value, `2026-08-0${index + 1}T08:00:00.000Z`))
    const predictions = events.map((event, index) => trainingEvent(`prediction-${index}`, event.loopId as string, 'prediction', 'predicted', `2026-07-0${index + 1}T08:00:00.000Z`))
    expect(feedbackTrainingEffectInterval([...predictions, ...events])).toMatchObject({ partialCount: 1, sampleCount: 2, value: 0.5 })
  })

  it('always includes no intervention and respects quiet hours', () => {
    const decision = feedbackInterventionDecision([], {
      ...FEEDBACK_DEFAULT_SETTINGS,
      adaptiveInterventionsEnabled: true,
      quietHoursEnd: 11,
      quietHoursStart: 9,
    }, new Date(2026, 7, 9, 10, 0, 0))
    expect(decision).toMatchObject({ chosenAction: 'none', reason: 'quiet-hours' })
    expect(decision.candidates.map((candidate) => candidate.action)).toContain('none')
  })

  it('separates coach generation, criticism, verification and policy selection', () => {
    const decision = feedbackCoachDecision([])
    expect(decision.audit).toMatchObject({
      criticVersion: 'feedback-rubric-v1',
      generatorVersion: 'evidence-coach-v2',
      policyVersion: 'feedback-policy-v2',
      verifierVersion: 'event-ledger-v1',
    })
  })

  it('returns auditable equal-probability experiment assignments', () => {
    const assignment = randomFeedbackExperimentCondition()
    expect(['baseline', 'intervention']).toContain(assignment.condition)
    expect(assignment.probability).toBe(0.5)
  })
})
