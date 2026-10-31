import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PRODUCT_ANALYTICS_EVENTS,
  PRODUCT_ANALYTICS_IMPORT_STEPS,
  PRODUCT_ANALYTICS_OUTCOMES,
} from '../../shared/productAnalyticsCommandSchemas.mjs'
import {
  normalizeExplicitEvent,
  productAnalyticsLogOptions,
  summarizeProductAnalyticsEvents,
} from './product-analytics.mjs'

function event(time, actorId, sessionId, values) {
  return { actorId, sessionId, time, version: 1, ...values }
}

test('keeps automatic command analytics inside the bounded best-effort log queue', () => {
  const settings = { retentionDays: 90 }

  assert.deepEqual(productAnalyticsLogOptions(settings), {
    required: false,
    retentionDays: 90,
  })
  assert.deepEqual(productAnalyticsLogOptions(settings, { required: true }), {
    required: true,
    retentionDays: 90,
  })
})

test('runtime accepts every product analytics event allowed by the shared command contract', () => {
  for (const eventName of PRODUCT_ANALYTICS_EVENTS) {
    assert.equal(normalizeExplicitEvent({ event: eventName }).event, eventName)
  }
  for (const step of PRODUCT_ANALYTICS_IMPORT_STEPS) {
    assert.equal(normalizeExplicitEvent({ event: 'import_stage', context: { step } }).context.step, step)
  }
  for (const outcome of PRODUCT_ANALYTICS_OUTCOMES) {
    assert.equal(normalizeExplicitEvent({ event: 'import_closed', context: { outcome } }).context.outcome, outcome)
  }
})

test('summarizes onboarding, retention, import drop-off and post-generation conversion', () => {
  const events = [
    event('2026-03-01T08:00:00.000Z', 'actor-a', 'session-a1', {
      command: 'access_status', context: {}, durationMs: 40, event: 'command', outcome: 'ok',
    }),
    event('2026-03-01T08:00:00.000Z', 'actor-b', 'session-b1', {
      command: 'access_status', context: {}, durationMs: 90, event: 'command', outcome: 'ok',
    }),
    event('2026-03-01T08:05:00.000Z', 'actor-a', 'session-a1', {
      command: 'save_generation_history',
      context: { correlationId: '101' },
      durationMs: 220,
      event: 'command',
      outcome: 'ok',
    }),
    event('2026-03-08T08:00:00.000Z', 'actor-a', 'session-a2', {
      command: 'access_status', context: {}, durationMs: 35, event: 'command', outcome: 'ok',
    }),
    event('2026-03-31T08:00:00.000Z', 'actor-a', 'session-a3', {
      command: 'access_status', context: {}, durationMs: 45, event: 'command', outcome: 'ok',
    }),
    event('2026-03-02T08:00:00.000Z', 'actor-a', 'session-a1', {
      context: { correlationId: '101' }, event: 'generation_copied',
    }),
    event('2026-03-02T08:01:00.000Z', 'actor-a', 'session-a1', {
      context: { correlationId: '101' }, event: 'generation_reviewed',
    }),
    event('2026-03-03T08:00:00.000Z', 'actor-a', 'session-import-1', {
      context: { correlationId: 'flow-1', step: 'opened' }, event: 'import_opened',
    }),
    event('2026-03-03T08:01:00.000Z', 'actor-a', 'session-import-1', {
      context: { correlationId: 'flow-1', step: 'preview' }, event: 'import_stage',
    }),
    event('2026-03-03T08:02:00.000Z', 'actor-a', 'session-import-1', {
      context: { correlationId: 'flow-1', step: 'completed' }, event: 'import_stage',
    }),
    event('2026-03-04T08:00:00.000Z', 'actor-b', 'session-import-2', {
      context: { correlationId: 'flow-2', step: 'opened' }, event: 'import_opened',
    }),
    event('2026-03-04T08:01:00.000Z', 'actor-b', 'session-import-2', {
      context: { correlationId: 'flow-2', outcome: 'abandoned' }, event: 'import_closed',
    }),
    event('2026-03-05T08:00:00.000Z', 'actor-a', 'session-a1', {
      command: 'preview_smart_view',
      context: { featureKey: 'smart_views' },
      durationMs: 1200,
      event: 'command',
      outcome: 'error',
    }),
  ]

  const report = summarizeProductAnalyticsEvents(events, {
    now: new Date('2026-03-31T12:00:00.000Z'),
    rangeDays: 90,
    settings: {
      anonymous: true,
      enabled: true,
      environmentLocked: false,
      retentionDays: 365,
      storage: 'local',
      uploadEnabled: false,
    },
  })

  assert.deepEqual(report.onboarding, {
    completed: 1,
    completionRate: 50,
    launched: 2,
    medianMinutesToGenerate: 5,
  })
  assert.deepEqual(report.retention, [
    { cohortSize: 2, day: 7, rate: 50, retained: 1 },
    { cohortSize: 2, day: 30, rate: 50, retained: 1 },
  ])
  assert.equal(report.importFunnel.flows, 2)
  assert.equal(report.importFunnel.completed, 1)
  assert.equal(report.importFunnel.stages[0].abandoned, 1)
  assert.equal(report.postGeneration.actions.find((row) => row.action === 'copy').conversionRate, 100)
  assert.equal(report.postGeneration.actions.find((row) => row.action === 'share').conversionRate, 0)
  assert.equal(report.reliability.errorRate, 16.67)
  assert.equal(report.reliability.p95Ms, 1200)
  assert.equal(report.advancedFeatures.find((row) => row.key === 'smart_views').eventCount, 0)
  assert.equal(report.advancedFeatures.find((row) => row.key === 'automation').unused, true)
})

test('summarizes only sampled database operations without treating old commands as zero-cost samples', () => {
  const database = {
    requestId: 'request-001', sampleRate: 0.1,
    acquireCount: 1, acquireMs: 30, acquireErrorCount: 0, acquireTimeoutCount: 0,
    queryCount: 5, queryMs: 120, queryErrorCount: 1, queryTimeoutCount: 1,
  }
  const events = [
    event('2026-11-01T08:00:00.000Z', 'actor-a', 'session-a', {
      command: 'load_app_data', durationMs: 100, event: 'command', outcome: 'ok',
    }),
    event('2026-11-01T08:01:00.000Z', 'actor-a', 'session-a', {
      command: 'load_app_data', durationMs: 140, event: 'command', outcome: 'error', database,
    }),
  ]
  const report = summarizeProductAnalyticsEvents(events, { now: new Date('2026-11-01T09:00:00.000Z') })
  assert.equal(report.reliability.requestCount, 2)
  assert.equal(report.reliability.database.sampleCount, 1)
  assert.equal(report.reliability.database.acquireP95Ms, 30)
  assert.equal(report.reliability.database.queryCountP95, 5)
  assert.equal(report.reliability.database.queryP95Ms, 120)
  assert.equal(report.reliability.database.queryTimeoutCount, 1)
  assert.equal(report.reliability.database.byCommand[0].command, 'load_app_data')
  assert.equal(report.reliability.database.slowRequests[0].requestId, 'request-001')
})
