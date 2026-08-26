import assert from 'node:assert/strict'
import test from 'node:test'
import { buildOpsAlerts, buildPublicHealthAlerts } from './ops.mjs'

function status(overrides = {}) {
  return {
    database: { ok: true },
    disk: { ok: true },
    backup: { successfulAt: new Date().toISOString() },
    migration: { ok: true },
    importQueue: { queued: 0, failed: 0, stale: 0, retrying: 0, maxRetryCount: 0 },
    importStorage: { stagingBytes: 0 },
    performance: { alerts: [] },
    ...overrides,
  }
}

test('buildOpsAlerts reports queue and disk failures', () => {
  const alerts = buildOpsAlerts(status({
    disk: { ok: false, message: '磁盘低水位' },
    importQueue: { queued: 101, failed: 2, stale: 1 },
  }))
  assert.deepEqual(alerts.map((alert) => alert.code), [
    'disk_low',
    'import_queue_stale',
    'import_queue_failed',
    'import_queue_backlog',
  ])
})

test('buildOpsAlerts reports staging backlog at the configured threshold', () => {
  const alerts = buildOpsAlerts(status({ importStorage: { stagingBytes: 2 * 1024 * 1024 * 1024 } }))
  assert.equal(alerts.some((alert) => alert.code === 'import_staging_backlog'), true)
})

test('buildOpsAlerts reports active sessions with repeated retries', () => {
  const alerts = buildOpsAlerts(status({ importQueue: { queued: 1, failed: 0, stale: 0, retrying: 1, maxRetryCount: 4 } }))
  assert.equal(alerts.some((alert) => alert.code === 'import_queue_retrying'), true)
})

test('buildPublicHealthAlerts reports disk without failing liveness inputs', () => {
  const alerts = buildPublicHealthAlerts(status({
    disk: { ok: false, usedPercent: 91, message: '磁盘已用 91%，达到 90% 告警阈值' },
  }))
  assert.deepEqual(alerts.map((alert) => alert.code), ['disk_low'])
  assert.equal(buildPublicHealthAlerts(status()).length, 0)
})
