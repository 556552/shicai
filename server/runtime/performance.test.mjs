import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizePerformancePayload, summarizePerformanceEntries } from './performance.mjs'

const receivedAt = new Date('2026-07-17T12:00:00.000Z')

function payload(overrides = {}) {
  return {
    context: {
      devicePixelRatio: 2,
      effectiveConnectionType: '4g',
      height: 900,
      navigationType: 'navigate',
      release: 'release-1',
      width: 1440,
      path: '/private/material/42',
    },
    capturedAt: '2026-07-17T11:59:00.000Z',
    metrics: [{ name: 'LCP', rating: 'good', unit: 'score', value: 4800 }],
    reason: 'settled',
    sessionId: 'private-session-123',
    userAgent: 'private user agent',
    version: 1,
    ...overrides,
  }
}

test('normalizes and strips non-contract performance fields', () => {
  const normalized = normalizePerformancePayload(payload(), receivedAt)
  assert.equal(normalized.metrics[0].rating, 'poor')
  assert.equal(normalized.metrics[0].unit, 'millisecond')
  assert.equal(normalized.context.release, 'release-1')
  assert.equal(normalized.context.width, 1400)
  assert.equal(normalized.context.height, 900)
  assert.equal(normalized.sessionHash.length, 16)
  assert.equal(JSON.stringify(normalized).includes('private-session-123'), false)
  assert.equal(JSON.stringify(normalized).includes('/private/material/42'), false)
  assert.equal(JSON.stringify(normalized).includes('private user agent'), false)
})

test('rejects malformed, duplicate and stale measurements', () => {
  assert.throws(() => normalizePerformancePayload(payload({ metrics: [{ name: 'UNKNOWN', value: 1 }] }), receivedAt))
  assert.throws(() => normalizePerformancePayload(payload({ metrics: [{ name: 'CLS', value: 0.1 }, { name: 'CLS', value: 0.2 }] }), receivedAt))
  assert.throws(() => normalizePerformancePayload(payload({ capturedAt: '2026-06-01T00:00:00.000Z' }), receivedAt))
})

test('accepts refresh-rate-independent frame drop telemetry', () => {
  const normalized = normalizePerformancePayload(payload({
    metrics: [{ name: 'FRAME_DROP', value: 0.08 }],
  }), receivedAt)
  assert.deepEqual(normalized.metrics[0], {
    name: 'FRAME_DROP',
    rating: 'needs-improvement',
    unit: 'score',
    value: 0.08,
  })
})

test('accepts long animation frame telemetry without arbitrary attribution fields', () => {
  const normalized = normalizePerformancePayload(payload({
    metrics: [{ name: 'LOAF', value: 88, scripts: ['private.js'] }],
  }), receivedAt)
  assert.deepEqual(normalized.metrics[0], {
    name: 'LOAF',
    rating: 'needs-improvement',
    unit: 'millisecond',
    value: 88,
  })
})

test('accepts display pipeline timing telemetry emitted by the browser client', () => {
  for (const name of ['CODE_HIGHLIGHT', 'MARKDOWN_RENDER', 'MERMAID_RENDER']) {
    const normalized = normalizePerformancePayload(payload({
      metrics: [{ name, value: 420 }],
    }), receivedAt)
    assert.equal(normalized.metrics[0].name, name)
    assert.equal(normalized.metrics[0].unit, 'millisecond')
  }
})

test('summarizes p75, release and daily trends and creates threshold alerts', () => {
  const entries = Array.from({ length: 20 }, (_, index) => normalizePerformancePayload(payload({
    capturedAt: index < 10 ? '2026-07-16T12:00:00.000Z' : '2026-07-17T11:59:00.000Z',
    context: { ...payload().context, release: index < 10 ? 'release-1' : 'release-2' },
    metrics: [{ name: 'LCP', value: index < 5 ? 2000 : 5000 }],
    sessionId: `performance-session-${index}`,
  }), receivedAt))
  const summary = summarizePerformanceEntries(entries, { minimumSamples: 20, poorRateThreshold: 0.2 })

  assert.equal(summary.sampleCount, 20)
  assert.equal(summary.sessionCount, 20)
  assert.equal(summary.metrics.LCP.p75, 5000)
  assert.equal(summary.metrics.LCP.poorRate, 0.75)
  assert.deepEqual(summary.releases.map((item) => item.release), ['release-2', 'release-1'])
  assert.deepEqual(summary.days.map((item) => item.day), ['2026-07-16', '2026-07-17'])
  assert.equal(summary.alerts[0].code, 'web_vital_lcp')
})

test('repeated beacons from one session do not create independent alert samples', () => {
  const entries = Array.from({ length: 40 }, (_, index) => normalizePerformancePayload(payload({
    capturedAt: `2026-07-17T11:59:${String(index).padStart(2, '0')}.000Z`,
    metrics: [{ name: 'FRAME_DROP', value: 0.35 }],
  }), receivedAt))
  const summary = summarizePerformanceEntries(entries, { minimumSamples: 20 })
  assert.equal(summary.sampleCount, 40)
  assert.equal(summary.sessionCount, 1)
  assert.equal(summary.metrics.FRAME_DROP.count, 1)
  assert.equal(summary.metrics.FRAME_DROP.p75, 0.35)
  assert.deepEqual(summary.alerts, [])
})

test('session metrics use the latest capture even when beacons arrive out of order', () => {
  const entries = [
    normalizePerformancePayload(payload({ capturedAt: '2026-07-17T11:59:30Z', metrics: [{ name: 'INP', value: 90 }] }), receivedAt),
    normalizePerformancePayload(payload({ capturedAt: '2026-07-17T11:59:00Z', metrics: [{ name: 'INP', value: 600 }] }), receivedAt),
  ]
  const summary = summarizePerformanceEntries(entries)
  assert.equal(summary.metrics.INP.count, 1)
  assert.equal(summary.metrics.INP.p75, 90)
})

test('current release alerts retain historical trends without attributing old stalls to new code', () => {
  const entries = Array.from({ length: 20 }, (_, index) => normalizePerformancePayload(payload({
    sessionId: `old-browser-session-${index}`, metrics: [{ name: 'FRAME_DROP', value: 0.35 }],
  }), receivedAt))
  const summary = summarizePerformanceEntries(entries, { release: 'release-2', minimumSamples: 20 })
  assert.equal(summary.release, 'release-2')
  assert.equal(summary.sampleCount, 0)
  assert.equal(summary.historicalSampleCount, 20)
  assert.deepEqual(summary.alerts, [])
  assert.match(summary.message, /当前版本.*尚未/)
  assert.equal(summary.releases[0].metrics.FRAME_DROP.p75, 0.35)
  assert.equal(summarizePerformanceEntries(entries, { release: 'release-1', minimumSamples: 20 }).alerts[0].code, 'web_vital_frame_drop')
})
