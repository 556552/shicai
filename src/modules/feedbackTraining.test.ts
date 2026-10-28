import { describe, expect, it } from 'vitest'
import { activeFeedbackEvents, type FeedbackEvent } from './feedbackSystem'
import {
  feedbackCompletedVerificationEvents,
  feedbackTrainingCapabilities,
  feedbackTrainingNextStage,
  feedbackTrainingRecords,
  feedbackTrainingSummary,
  isFeedbackTrainingDue,
  type FeedbackTrainingStage,
} from './feedbackTraining'

const NOW = new Date('2026-08-01T08:00:00.000Z')

function trainingEvent(
  id: string,
  stage: FeedbackTrainingStage,
  phase: FeedbackEvent['phase'],
  value: string,
  options: Partial<FeedbackEvent> = {},
): FeedbackEvent {
  return {
    context: 'work',
    createdAt: NOW.toISOString(),
    id,
    label: id,
    loopId: 'training:1',
    meta: { training: true, trainingStage: stage },
    phase,
    source: 'explicit',
    value,
    ...options,
  }
}

describe('feedback training records', () => {
  it('keeps an unresolved verification pending while a deliberate skip still ends it', () => {
    const start = [
      trainingEvent('prediction', 'prediction', 'intent', 'predicted'),
      trainingEvent('adjustment', 'adjustment', 'action', 'adjusted', {
        meta: { followUpAt: '2026-08-02T08:00:00.000Z', training: true, trainingStage: 'adjustment' },
      }),
    ]
    const verification = (value: string) => trainingEvent(`verification:${value}`, 'verification', 'reflection', value, {
      createdAt: '2026-08-03T08:00:00.000Z',
      meta: { countsTowardRetention: true, training: true, trainingStage: 'verification' },
    })
    const unresolved = feedbackTrainingRecords([...start, verification('unresolved')])[0]
    expect(unresolved.status).toBe('pending')
    expect(isFeedbackTrainingDue(unresolved, new Date('2026-08-03T09:00:00.000Z'))).toBe(true)
    expect(feedbackCompletedVerificationEvents(unresolved)).toHaveLength(0)
    const skipped = feedbackTrainingRecords([...start, verification('skipped')])[0]
    expect(skipped.status).toBe('verified')
    expect(feedbackCompletedVerificationEvents(skipped)).toHaveLength(1)
  })

  it('reuses the derived record list for the same immutable event snapshot', () => {
    const events = [trainingEvent('prediction', 'prediction', 'intent', 'predicted')]
    const first = feedbackTrainingRecords(events)
    expect(feedbackTrainingRecords(events)).toBe(first)
  })

  it('keeps an Apple Watch signal as a resumable cross-device draft', () => {
    const signal = trainingEvent('watch-signal-1', 'signal', 'intent', 'captured', {
      context: 'learning',
      loopId: 'watch-loop-1',
      meta: {
        goal: '手表捕捉 · 卡住了',
        signalType: 'blocked',
        training: true,
        trainingStage: 'signal',
        watch: true,
      },
      note: '概念看懂了但还无法复述',
    })

    const record = feedbackTrainingRecords([signal])[0]
    expect(record).toMatchObject({
      context: 'learning',
      id: 'watch-loop-1',
      prediction: '',
      signal: '概念看懂了但还无法复述',
      status: 'recording',
      title: '手表捕捉 · 卡住了',
    })
    expect(record.predictionEvent).toBeUndefined()
    expect(feedbackTrainingNextStage(record)).toBe(1)
  })

  it('rebuilds a complete, linked training record from immutable events', () => {
    const events = [
      trainingEvent('prediction', 'prediction', 'intent', 'predicted', {
        meta: {
          confidence: 70,
          goal: '完成报告提纲',
          parentLoopId: 'training:previous',
          training: true,
          trainingStage: 'prediction',
        },
        note: '30 分钟内完成并明确下一步',
      }),
      trainingEvent('result', 'result', 'outcome', 'partial', {
        createdAt: '2026-08-01T08:42:00.000Z',
        meta: { durationMinutes: 42, training: true, trainingStage: 'result' },
        note: '提纲完成，下一步仍不清晰',
      }),
      trainingEvent('calibration', 'calibration', 'assessment', 'calibrated', {
        createdAt: '2026-08-01T08:43:00.000Z',
        note: '低估了澄清下一步的时间',
      }),
      trainingEvent('adjustment', 'adjustment', 'action', 'adjusted', {
        createdAt: '2026-08-01T08:44:00.000Z',
        meta: {
          followUpAt: '2026-08-02T08:44:00.000Z',
          training: true,
          trainingStage: 'adjustment',
        },
        note: '开始前先写完成标准',
      }),
    ]

    const record = feedbackTrainingRecords(events)[0]
    expect(record).toMatchObject({
      adjustment: '开始前先写完成标准',
      calibration: '低估了澄清下一步的时间',
      confidence: 70,
      durationMinutes: 42,
      outcome: 'partial',
      parentLoopId: 'training:previous',
      status: 'pending',
      title: '完成报告提纲',
    })
    expect(isFeedbackTrainingDue(record, new Date('2026-08-02T08:43:00.000Z'))).toBe(false)
    expect(isFeedbackTrainingDue(record, new Date('2026-08-02T08:45:00.000Z'))).toBe(true)
  })

  it('repairs legacy empty duration values instead of presenting them as zero minutes', () => {
    const record = feedbackTrainingRecords([
      trainingEvent('prediction', 'prediction', 'intent', 'predicted'),
      trainingEvent('result', 'result', 'outcome', 'achieved', {
        meta: { durationMinutes: 0, training: true, trainingStage: 'result' },
      }),
    ])[0]

    expect(record.durationMinutes).toBeUndefined()
  })

  it('keeps a Watch outcome marker at the evidence step until a full result is recorded', () => {
    const events = [
      trainingEvent('prediction', 'prediction', 'intent', 'predicted', {
        meta: { confidence: 70, goal: '结果标记', training: true, trainingStage: 'prediction' },
        note: '预计部分完成',
      }),
      trainingEvent('marker', 'result_marker', 'outcome', 'partial', {
        createdAt: '2026-08-01T08:30:00.000Z',
        meta: { quickMarker: true, training: true, trainingStage: 'result_marker', watch: true },
      }),
    ]
    const record = feedbackTrainingRecords(events)[0]
    expect(record.outcome).toBe('partial')
    expect(record.outcomeMarkerEvent?.id).toBe('marker')
    expect(record.resultEvent).toBeUndefined()
    expect(record.status).toBe('recording')
    expect(feedbackTrainingNextStage(record)).toBe(2)
    expect(feedbackTrainingCapabilities(events).find((item) => item.id === 'calibration')?.sampleCount).toBe(0)
  })

  it('derives capability evidence and verified adjustment effectiveness without a total score', () => {
    const events = [
      trainingEvent('prediction', 'prediction', 'intent', 'predicted', {
        meta: { confidence: 80, goal: '复述原则', successCriterion: '闭卷复述五条原则', training: true, trainingStage: 'prediction' },
        note: '能够复述五条原则',
      }),
      trainingEvent('result', 'result', 'outcome', 'achieved', {
        meta: { completionDegree: 100, criterionResult: 'met', evidenceSource: 'observation', training: true, trainingStage: 'result' },
        note: '完整复述五条原则',
      }),
      trainingEvent('calibration', 'calibration', 'assessment', 'calibrated', { note: '判断基本准确' }),
      trainingEvent('adjustment', 'adjustment', 'action', 'adjusted', {
        meta: { followUpAt: '2026-08-02T08:00:00.000Z', training: true, trainingStage: 'adjustment' },
        note: '三天后再次闭卷复述',
      }),
      trainingEvent('verification', 'verification', 'reflection', 'effective', {
        createdAt: '2026-08-04T08:00:00.000Z',
        note: '三天后仍可完整复述',
      }),
    ]

    const summary = feedbackTrainingSummary(events, new Date('2026-08-04T09:00:00.000Z'))
    const capabilities = feedbackTrainingCapabilities(events)
    expect(summary).toMatchObject({ effectiveRate: 1, pendingCount: 0, verifiedCount: 1 })
    expect(capabilities.map((item) => item.id)).toEqual(['signal', 'prediction', 'experiment', 'evidence', 'calibration', 'transfer'])
    expect(capabilities.find((item) => item.id === 'calibration')?.sampleCount).toBe(1)
    expect(capabilities.find((item) => item.id === 'calibration')?.value).toBeCloseTo(0.8)
    expect(capabilities.every((item) => item.reliable === false)).toBe(true)
    expect(capabilities.find((item) => item.id === 'evidence')?.value).toBe(1)
  })

  it('reopens verification when a newer adjustment supersedes an earlier result', () => {
    const events = [
      trainingEvent('prediction', 'prediction', 'intent', 'predicted'),
      trainingEvent('first-adjustment', 'adjustment', 'action', 'adjusted', {
        createdAt: '2026-08-01T09:00:00.000Z',
        meta: { followUpAt: '2026-08-02T09:00:00.000Z', training: true, trainingStage: 'adjustment' },
      }),
      trainingEvent('first-verification', 'verification', 'reflection', 'effective', {
        createdAt: '2026-08-02T10:00:00.000Z',
      }),
      trainingEvent('new-adjustment', 'adjustment', 'action', 'adjusted', {
        createdAt: '2026-08-03T09:00:00.000Z',
        meta: { followUpAt: '2026-08-10T09:00:00.000Z', training: true, trainingStage: 'adjustment' },
      }),
    ]
    const record = feedbackTrainingRecords(events)[0]
    expect(record.status).toBe('pending')
    expect(record.verificationEvent).toBeUndefined()
    expect(record.verificationEvents).toHaveLength(1)
    expect(record.verificationValue).toBeUndefined()
  })

  it('hides all content in a deleted loop while retaining the content-free tombstone for sync', () => {
    const prediction = trainingEvent('prediction', 'prediction', 'intent', 'predicted', {
      note: '包含应当删除的内容',
    })
    const tombstone: FeedbackEvent = {
      context: 'system',
      createdAt: '2026-08-01T09:00:00.000Z',
      id: 'deletion',
      label: '删除反馈训练记录',
      loopId: 'training:1',
      meta: { deleted: true, training: true },
      phase: 'action',
      source: 'explicit',
      value: 'training-deleted',
    }

    expect(feedbackTrainingRecords([prediction, tombstone])).toEqual([])
    expect(activeFeedbackEvents([prediction, tombstone])).toEqual([])
  })
})
