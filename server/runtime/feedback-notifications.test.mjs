import assert from 'node:assert/strict'
import test from 'node:test'
import {
  feedbackNotificationOpportunityId,
  feedbackNotificationPolicyConfig,
  feedbackReminderCandidates,
  feedbackReminderDispatchState,
  feedbackReminderProfile,
  feedbackResearchAssignment,
} from './feedback-notifications.mjs'

function event(loop, stage, createdAt, value = 'saved', meta = {}) {
  return {
    context: 'work',
    created_at: createdAt,
    loop_uid: loop,
    meta_json: JSON.stringify({ training: true, trainingStage: stage, ...meta }),
    value,
  }
}

test('feedback reminder projection returns only due, open and non-deleted training loops', () => {
  const events = [
    event('due', 'prediction', '2026-08-01T08:00:00.000Z', 'predicted', { goal: '完成发布复核' }),
    event('due', 'adjustment', '2026-08-01T09:00:00.000Z', 'adjusted', { followUpAt: '2026-08-08T09:00:00.000Z' }),
    event('verified', 'adjustment', '2026-08-01T09:00:00.000Z', 'adjusted', { followUpAt: '2026-08-08T09:00:00.000Z' }),
    event('verified', 'verification', '2026-08-08T10:00:00.000Z', 'effective'),
    event('future', 'adjustment', '2026-08-08T09:00:00.000Z', 'adjusted', { followUpAt: '2026-08-12T09:00:00.000Z' }),
    event('deleted', 'adjustment', '2026-08-01T09:00:00.000Z', 'adjusted', { followUpAt: '2026-08-08T09:00:00.000Z' }),
    event('deleted', 'signal', '2026-08-08T10:00:00.000Z', 'training-deleted', { deleted: true }),
  ]
  assert.deepEqual(feedbackReminderCandidates(events, new Date('2026-08-09T09:00:00.000Z')), [{
    context: 'work',
    dueAt: '2026-08-08T09:00:00.000Z',
    loopId: 'due',
    title: '完成发布复核',
  }])
})

test('feedback reminder policy respects quiet hours, explicit friction and rolling budget', () => {
  const settings = {
    coachingMode: 'balanced',
    enabled: true,
    quietHoursEnd: 8,
    quietHoursStart: 22,
    trainingReminders: true,
  }
  assert.equal(feedbackReminderDispatchState(settings, {
    date: new Date('2026-08-09T23:00:00.000Z'),
    dueCount: 1,
    timeZone: 'UTC',
  }).reason, 'quiet_hours')
  const profile = feedbackReminderProfile([
    { meta: { experienceTarget: 'reminder', reason: 'too-early', trainingExperience: true }, value: 'unhelpful' },
    { meta: { experienceTarget: 'reminder', reason: 'too-early', trainingExperience: true }, value: 'partial' },
  ])
  assert.equal(profile.budgetPenalty, 1)
  assert.equal(profile.frictionCount, 2)
  assert.equal(profile.preferredStartHour, 10)
  assert.equal(feedbackReminderDispatchState(settings, {
    date: new Date('2026-08-09T11:00:00.000Z'),
    deliveredToday: 1,
    dueCount: 2,
    profile,
    timeZone: 'UTC',
  }).reason, 'friction')
})

test('fade-out evidence counts independent loops instead of repeated horizons from one loop', () => {
  const oneLoop = [event('same', 'adjustment', '2026-08-01T08:00:00.000Z'), ...Array.from({ length: 6 }, (_, index) =>
    event('same', 'verification', `2026-08-0${index + 2}T08:00:00.000Z`, 'effective'))]
  assert.equal(feedbackReminderProfile(oneLoop).fadeOutEligible, false)
  const independent = Array.from({ length: 6 }, (_, index) => [
    event(`loop-${index}`, 'adjustment', '2026-08-01T08:00:00.000Z'),
    event(`loop-${index}`, 'verification', `2026-08-0${index + 2}T08:00:00.000Z`, 'effective'),
  ]).flat()
  assert.equal(feedbackReminderProfile(independent).fadeOutEligible, true)
})

test('a newer adjustment reopens a loop after an earlier verification', () => {
  const events = [
    event('reopened', 'verification', '2026-08-01T09:00:00.000Z', 'ineffective'),
    event('reopened', 'adjustment', '2026-08-02T09:00:00.000Z', 'adjusted', {
      followUpAt: '2026-08-08T09:00:00.000Z',
    }),
  ]
  assert.equal(feedbackReminderCandidates(events, new Date('2026-08-09T09:00:00.000Z')).length, 1)
})

test('research assignment is reproducible per opportunity and policy thresholds are configurable', () => {
  const candidate = { dueAt: '2026-08-08T09:00:00.000Z', loopId: 'research-loop' }
  const date = new Date('2026-08-09T09:00:00.000Z')
  const opportunityId = feedbackNotificationOpportunityId(candidate, date, feedbackNotificationPolicyConfig({
    FEEDBACK_OPPORTUNITY_WINDOW_MINUTES: '60',
  }))
  const first = feedbackResearchAssignment(candidate, date, { opportunityId })
  const repeated = feedbackResearchAssignment(candidate, date, { opportunityId })
  assert.equal(first, repeated)
  assert.ok(['none', 'verify'].includes(first))
  assert.equal(feedbackResearchAssignment(candidate, date, {
    policy: feedbackNotificationPolicyConfig({ FEEDBACK_RESEARCH_INTERVENTION_PROBABILITY: '0' }),
  }), 'none')
  assert.equal(feedbackResearchAssignment(candidate, date, {
    policy: feedbackNotificationPolicyConfig({ FEEDBACK_RESEARCH_INTERVENTION_PROBABILITY: '1' }),
  }), 'verify')
  const arms = new Set(Array.from({ length: 40 }, (_, index) => feedbackResearchAssignment(candidate, date, {
    opportunityId: `opportunity-${index}`,
  })))
  assert.deepEqual(arms, new Set(['none', 'verify']))
})

test('feedback reminder projection remains bounded at the 20,000-event product limit', () => {
  const events = Array.from({ length: 10_000 }, (_, index) => [
    event(`scale-${index}`, 'prediction', '2026-08-01T08:00:00.000Z', 'predicted', { goal: `训练 ${index}` }),
    event(`scale-${index}`, 'adjustment', '2026-08-01T09:00:00.000Z', 'adjusted', { followUpAt: '2026-08-08T09:00:00.000Z' }),
  ]).flat()
  const startedAt = performance.now()
  const candidates = feedbackReminderCandidates(events, new Date('2026-08-09T09:00:00.000Z'))
  assert.equal(candidates.length, 10_000)
  assert.equal(performance.now() - startedAt < 1_500, true)
})

test('one long training loop does not repeatedly materialize all earlier events', () => {
  const events = Array.from({ length: 20000 }, (_, index) => event('long-loop', index % 2 ? 'verification' : 'adjustment', '2026-08-01T09:00:00Z', 'effective'))
  const originalSet = Map.prototype.set
  let materializedSlots = 0
  try {
    Map.prototype.set = function (key, value) {
      if (key === 'long-loop' && Array.isArray(value)) materializedSlots += value.length
      return originalSet.call(this, key, value)
    }
    assert.equal(feedbackReminderProfile(events).fadeOutEligible, false)
  } finally {
    Map.prototype.set = originalSet
  }
  assert.ok(materializedSlots <= events.length * 2, `group construction materialized ${materializedSlots} slots for ${events.length} events`)
})
