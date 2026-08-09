import { describe, expect, it } from 'vitest'
import {
  FEEDBACK_SURFACE_MANIFESTS,
  feedbackInbox,
  feedbackNotificationDecision,
  feedbackPlatformMetrics,
  feedbackTrajectories,
} from './feedbackPlatform'
import { FEEDBACK_DEFAULT_SETTINGS, type FeedbackEvent } from './feedbackSystem'

const NOW = new Date(2026, 7, 9, 10, 0, 0)

function event(id: string, loopId: string, stage: string, phase: FeedbackEvent['phase'], value: string, createdAt: string): FeedbackEvent {
  return {
    context: 'work',
    createdAt,
    id,
    label: stage,
    loopId,
    meta: { goal: '完成报告', training: true, trainingStage: stage },
    phase,
    source: 'explicit',
    value,
  }
}

describe('feedback platform', () => {
  it('declares reusable feedback moments for every product surface', () => {
    expect(FEEDBACK_SURFACE_MANIFESTS.map((manifest) => manifest.id)).toEqual([
      'generation', 'learning', 'reading', 'memory', 'work', 'life', 'ai', 'system',
    ])
    expect(FEEDBACK_SURFACE_MANIFESTS.every((manifest) => manifest.moments.length > 0)).toBe(true)
  })

  it('derives one inbox and trajectory from immutable training events', () => {
    const events = [
      event('signal', 'loop-1', 'signal', 'intent', 'captured', '2026-08-01T08:00:00.000Z'),
      event('prediction', 'loop-1', 'prediction', 'intent', 'predicted', '2026-08-01T08:01:00.000Z'),
      event('result', 'loop-1', 'result', 'outcome', 'partial', '2026-08-01T09:00:00.000Z'),
      event('calibration', 'loop-1', 'calibration', 'assessment', 'calibrated', '2026-08-01T09:05:00.000Z'),
    ]
    expect(feedbackInbox(events, NOW)).toMatchObject([{ loopId: 'loop-1', stage: 'adjustment' }])
    expect(feedbackTrajectories(events)[0]).toMatchObject({ id: 'loop-1', status: 'open' })
    expect(feedbackTrajectories(events)[0].points).toHaveLength(4)
  })

  it('computes outcome metrics and only notifies for an actionable due item', () => {
    const events = [
      event('prediction', 'loop-1', 'prediction', 'intent', 'predicted', '2026-08-01T08:00:00.000Z'),
      event('result', 'loop-1', 'result', 'outcome', 'achieved', '2026-08-01T09:00:00.000Z'),
      { ...event('adjustment', 'loop-1', 'adjustment', 'action', 'adjusted', '2026-08-01T09:05:00.000Z'), meta: { followUpAt: '2026-08-02T09:05:00.000Z', goal: '完成报告', training: true, trainingStage: 'adjustment' } },
      event('verification', 'loop-1', 'verification', 'reflection', 'effective', '2026-08-03T09:00:00.000Z'),
    ]
    const metrics = feedbackPlatformMetrics(events)
    expect(metrics).toMatchObject({ actionableRate: 1, closedLoopRate: 1, verifiedImprovementRate: 1 })
    expect(feedbackNotificationDecision(events, { ...FEEDBACK_DEFAULT_SETTINGS, trainingReminders: true }, NOW).reason).toBe('empty')

    const pending = events.slice(0, 3)
    expect(feedbackNotificationDecision(pending, { ...FEEDBACK_DEFAULT_SETTINGS, trainingReminders: true }, NOW)).toMatchObject({
      allowed: true,
      budget: 2,
      next: { loopId: 'loop-1', stage: 'verification' },
    })
    expect(feedbackNotificationDecision(
      pending,
      { ...FEEDBACK_DEFAULT_SETTINGS, quietHoursEnd: 11, quietHoursStart: 9, trainingReminders: true },
      NOW,
    ).reason).toBe('quiet-hours')
  })

  it('brings a generated result into the same inbox until its real outcome is known', () => {
    const events: FeedbackEvent[] = [{
      context: 'generation',
      createdAt: '2026-08-08T08:00:00.000Z',
      id: 'intent',
      label: '开始一次生成',
      loopId: 'generation-1',
      meta: { goal: '形成一份方案' },
      phase: 'intent',
      source: 'explicit',
      value: 'create',
    }, {
      context: 'generation',
      createdAt: '2026-08-08T08:01:00.000Z',
      id: 'outcome',
      label: '生成完成',
      loopId: 'generation-1',
      phase: 'outcome',
      source: 'system',
      value: 'generated',
    }]
    expect(feedbackInbox(events, NOW)).toMatchObject([{
      loopId: 'generation-1',
      source: 'generation',
      stage: 'assessment',
      title: '形成一份方案',
    }])
  })

  it('counts the first completed verification while labeling later follow-up separately', () => {
    const events = [
      event('prediction-follow-up', 'loop-follow-up', 'prediction', 'intent', 'predicted', '2026-08-01T08:00:00.000Z'),
      event('result-follow-up', 'loop-follow-up', 'result', 'outcome', 'achieved', '2026-08-01T09:00:00.000Z'),
      { ...event('adjustment-follow-up', 'loop-follow-up', 'adjustment', 'action', 'adjusted', '2026-08-01T09:05:00.000Z'), meta: { followUpAt: '2026-08-02T09:05:00.000Z', training: true, trainingStage: 'adjustment' } },
      { ...event('verification-follow-up', 'loop-follow-up', 'verification', 'reflection', 'effective', '2026-08-02T09:05:00.000Z'), meta: { nextFollowUpAt: '2026-08-08T09:05:00.000Z', training: true, trainingStage: 'verification', verificationHorizonDays: 1 } },
    ]
    expect(feedbackPlatformMetrics(events)).toMatchObject({ closedLoopRate: 1, verifiedCount: 1 })
    expect(feedbackTrajectories(events)[0].status).toBe('follow-up')
  })

  it('keeps an early verification record open until its scheduled horizon', () => {
    const events = [
      event('prediction-early', 'loop-early', 'prediction', 'intent', 'predicted', '2026-08-01T08:00:00.000Z'),
      { ...event('adjustment-early', 'loop-early', 'adjustment', 'action', 'adjusted', '2026-08-01T09:00:00.000Z'), meta: { followUpAt: '2026-08-08T09:00:00.000Z', training: true, trainingStage: 'adjustment' } },
      { ...event('verification-early', 'loop-early', 'verification', 'reflection', 'effective', '2026-08-02T09:00:00.000Z'), meta: { nextFollowUpAt: '2026-08-08T09:00:00.000Z', training: true, trainingStage: 'verification', verificationHorizonDays: 7 } },
    ]

    expect(feedbackTrajectories(events)[0].status).toBe('open')
    expect(feedbackPlatformMetrics(events)).toMatchObject({ closedLoopRate: 0, verifiedCount: 0 })
  })
})
