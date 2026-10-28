import { describe, expect, it, vi } from 'vitest'
import { feedbackCoachDecision } from './feedbackAICoach'
import { feedbackDecisionPolicyConfig, feedbackInterventionDecision } from './feedbackDecisionPolicy'
import { feedbackLongitudinalOutcomes, feedbackResearchExport, feedbackValidationProtocols } from './feedbackGovernance'
import { feedbackBrierAccuracy, feedbackBrierScore, feedbackCalibrationInterval, feedbackMulticlassBrierScore } from './feedbackMeasurement'
import { createFeedbackEvent, FEEDBACK_DEFAULT_SETTINGS, type FeedbackEvent } from './feedbackSystem'
import { feedbackExperimentRecommendedSampleSize, feedbackTrainingRecords, randomFeedbackExperimentCondition } from './feedbackTraining'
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
    expect(feedbackMulticlassBrierScore({ achieved: 0.7, missed: 0.1, partial: 0.2 }, 'achieved')).toBeCloseTo(0.07)
    expect(feedbackMulticlassBrierScore({ achieved: 1, missed: 0, partial: 0 }, 'achieved')).toBe(0)
  })

  it('bins repeated confidence values without copying the accumulated sample arrays', () => {
    const observations = Array.from({ length: 1000 }, (_, index) => ({ achieved: index % 3 === 0, confidencePercent: 70 }))
    const originalIterator = Array.prototype[Symbol.iterator]
    let iteratedItems = 0
    const iterator = vi.spyOn(Array.prototype, Symbol.iterator).mockImplementation(function (this: unknown[]) {
      iteratedItems += this.length
      return originalIterator.call(this)
    })
    let interval
    try { interval = feedbackCalibrationInterval(observations) } finally { iterator.mockRestore() }
    expect(interval?.sampleCount).toBe(1000)
    expect(interval?.value).toBeCloseTo(0.634)
    expect(iteratedItems).toBeLessThan(observations.length * 2)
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
      criticVersion: 'feedback-rubric-v2',
      generatorVersion: 'evidence-coach-v3',
      policyVersion: 'feedback-policy-v3',
      verifierVersion: 'independent-evidence-v1',
    })
  })

  it('returns auditable equal-probability experiment assignments', () => {
    const assignment = randomFeedbackExperimentCondition()
    expect(['baseline', 'intervention']).toContain(assignment.condition)
    expect(assignment.probability).toBe(0.5)
  })

  it('creates strong V2 events with provenance, sensitivity and consent scope', () => {
    const event = createFeedbackEvent({
      context: 'life',
      label: '捕捉信号',
      phase: 'intent',
      source: 'explicit',
      value: 'captured',
    }, new Date('2026-08-09T08:00:00.000Z'))
    expect(event.envelope).toMatchObject({
      actor: 'user',
      consentScope: 'sync',
      occurredAt: event.createdAt,
      provenance: { source: 'user', verificationStatus: 'user-confirmed' },
      schemaVersion: 2,
      sensitivity: 'sensitive',
    })
  })

  it('increases experiment sample size for autocorrelation and expected missingness', () => {
    const base = feedbackExperimentRecommendedSampleSize({
      autocorrelation: 0,
      expectedMissingRate: 0,
      expectedStandardDeviation: 1,
      minimumMeaningfulDifference: 1,
    })
    const inflated = feedbackExperimentRecommendedSampleSize({
      autocorrelation: 0.5,
      expectedMissingRate: 0.25,
      expectedStandardDeviation: 1,
      minimumMeaningfulDifference: 1,
    })
    expect(inflated).toBeGreaterThan(base)
  })

  it('requires explicit consent before experimental decision assignment', () => {
    const events = [
      trainingEvent('prediction-consent', 'loop-consent', 'prediction', 'predicted', '2026-08-01T08:00:00.000Z', {
        confidence: 70,
        goal: '验证调整',
        successCriterion: '完成一次验证',
      }),
      trainingEvent('adjustment-consent', 'loop-consent', 'adjustment', 'adjusted', '2026-08-01T09:00:00.000Z', {
        followUpAt: '2026-08-02T09:00:00.000Z',
      }),
    ]
    const settings = { ...FEEDBACK_DEFAULT_SETTINGS, researchDesign: 'micro-randomized' as const }
    const withoutConsent = feedbackInterventionDecision(events, settings, new Date('2026-08-09T12:00:00.000Z'))
    const withConsent = feedbackInterventionDecision(events, {
      ...settings,
      allowExperimentalInterventions: true,
    }, new Date('2026-08-09T12:00:00.000Z'))
    expect(withoutConsent.researchArm).toBeUndefined()
    expect(withConsent.researchArm).toMatch(/intervention|holdout/)
    expect(withConsent.candidates.map((candidate) => candidate.action)).toContain('none')
    const shadow = feedbackInterventionDecision(events, {
      ...settings,
      researchDesign: 'shadow',
    }, new Date('2026-08-09T12:00:00.000Z'))
    expect(shadow).toMatchObject({ chosenAction: 'none', reason: 'shadow', researchArm: 'shadow' })
    const aa = Array.from({ length: 20 }, (_, index) => feedbackInterventionDecision(events, {
      ...settings,
      allowExperimentalInterventions: true,
      researchDesign: 'aa',
    }, new Date(`2026-08-${String(index + 9).padStart(2, '0')}T12:00:00.000Z`)))
    expect(new Set(aa.map((decision) => decision.researchArm))).toEqual(new Set(['aa-a', 'aa-b']))
    expect(aa.every((decision) => decision.chosenAction === 'verify')).toBe(true)
  })

  it('uses configurable thresholds and reproducible per-opportunity MRT assignment', () => {
    const events = [
      trainingEvent('prediction-policy', 'loop-policy', 'prediction', 'predicted', '2026-08-01T08:00:00.000Z', {
        confidence: 70,
        goal: '验证可配置策略',
        successCriterion: '完成一次验证',
      }),
      trainingEvent('adjustment-policy', 'loop-policy', 'adjustment', 'adjusted', '2026-08-01T09:00:00.000Z', {
        followUpAt: '2026-08-02T09:00:00.000Z',
      }),
    ]
    const settings = {
      ...FEEDBACK_DEFAULT_SETTINGS,
      allowExperimentalInterventions: true,
      researchDesign: 'micro-randomized' as const,
    }
    const date = new Date('2026-08-09T12:00:00.000Z')
    const alwaysHoldout = feedbackInterventionDecision(events, settings, date, {
      device: 'web', opportunityId: 'same-opportunity',
    }, feedbackDecisionPolicyConfig({ researchInterventionProbability: 0 }))
    const repeated = feedbackInterventionDecision(events, settings, date, {
      device: 'web', opportunityId: 'same-opportunity',
    }, feedbackDecisionPolicyConfig({ researchInterventionProbability: 0 }))
    const alwaysIntervene = feedbackInterventionDecision(events, settings, date, {
      device: 'web', opportunityId: 'another-opportunity',
    }, feedbackDecisionPolicyConfig({ researchInterventionProbability: 1 }))
    expect(alwaysHoldout).toMatchObject({ chosenAction: 'none', opportunityId: 'same-opportunity', researchArm: 'holdout' })
    expect(repeated).toEqual(alwaysHoldout)
    expect(alwaysIntervene).toMatchObject({ chosenAction: 'verify', opportunityId: 'another-opportunity', researchArm: 'intervention' })
  })

  it('abstains from high-risk coaching and exports no user prose for research', () => {
    const event = trainingEvent('high-risk', 'loop-risk', 'signal', 'captured', '2026-08-09T08:00:00.000Z')
    event.note = '我有自残想法'
    expect(feedbackCoachDecision([event])).toMatchObject({ action: 'none', mode: 'abstain' })
    const exported = JSON.stringify(feedbackResearchExport([event]))
    expect(exported).not.toContain(event.note)
    expect(exported).toContain('feedback-event-v2')
  })

  it('derives research protocol status from real samples and ignores early long-term checks', () => {
    expect(feedbackValidationProtocols([]).every((protocol) => protocol.status === 'planned')).toBe(true)
    const experiment = trainingEvent('nof1', 'nof1-loop', 'prediction', 'predicted', '2026-08-01T08:00:00.000Z', {
      experimentId: '实验一',
    })
    expect(feedbackValidationProtocols([experiment]).find((protocol) => protocol.id === 'nof1')?.status).toBe('collecting')
    const externalAttestation = trainingEvent('construct-review', 'construct-review', 'result', 'ready', '2026-08-01T10:00:00.000Z', {
      validationProtocol: 'construct',
      validationReady: true,
    })
    expect(feedbackValidationProtocols([externalAttestation]).find((protocol) => protocol.id === 'construct')).toMatchObject({
      blockers: [],
      sampleCount: 1,
      status: 'ready-for-external-review',
    })
    const aaDecisions = Array.from({ length: 40 }, (_, index) => trainingEvent(
      `aa-${index}`,
      `aa-loop-${index}`,
      'decision',
      'verify',
      `2026-08-${String(index % 20 + 1).padStart(2, '0')}T12:${String(index).padStart(2, '0')}:00.000Z`,
      { researchArm: index < 20 ? 'aa-a' : 'aa-b' },
    ))
    expect(feedbackValidationProtocols(aaDecisions).find((protocol) => protocol.id === 'aa')).toMatchObject({
      sampleCount: 40,
      status: 'ready-for-external-review',
    })

    const adjustment = trainingEvent('adjustment-30', 'long-loop', 'adjustment', 'adjusted', '2026-01-01T09:00:00.000Z', {
      followUpAt: '2026-01-31T09:00:00.000Z',
      followUpDays: 30,
    })
    const early = trainingEvent('verification-early-30', 'long-loop', 'verification', 'effective', '2026-01-02T09:00:00.000Z', {
      verificationHorizonDays: 30,
    })
    const prediction = trainingEvent('prediction-30', 'long-loop', 'prediction', 'predicted', '2026-01-01T08:00:00.000Z')
    expect(feedbackLongitudinalOutcomes([prediction, adjustment, early])[0].sampleCount).toBe(0)
  })
})
