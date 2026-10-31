import assert from 'node:assert/strict'
import test from 'node:test'
import { buildOpsAlerts, buildPublicHealthAlerts, evaluateMemoryHealth, memoryHealth } from './ops.mjs'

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

test('buildPublicHealthAlerts reports memory pressure without treating it as liveness', () => {
  const alerts = buildPublicHealthAlerts(status({
    memory: { ok: false, usedPercent: 93, message: '内存已用 93%，达到 90% 告警阈值' },
  }))
  assert.deepEqual(alerts.map((alert) => alert.code), ['memory_low'])
})

test('buildOpsAlerts reports memory pressure', () => {
  const alerts = buildOpsAlerts(status({
    memory: { ok: false, message: '内存剩余低于阈值' },
  }))
  assert.equal(alerts.some((alert) => alert.code === 'memory_low'), true)
})

test('evaluateMemoryHealth keeps a configurable free-byte floor', () => {
  const healthy = evaluateMemoryHealth(
    { freeBytes: 512 * 1024 * 1024, totalBytes: 2 * 1024 * 1024 * 1024 },
    { minimumFreeBytes: 256 * 1024 * 1024, maximumUsedPercent: 90 },
  )
  assert.equal(healthy.ok, true)
  const low = evaluateMemoryHealth(
    { freeBytes: 128 * 1024 * 1024, totalBytes: 2 * 1024 * 1024 * 1024 },
    { minimumFreeBytes: 256 * 1024 * 1024, maximumUsedPercent: 90 },
  )
  assert.equal(low.ok, false)
  assert.match(low.message ?? '', /内存剩余低于/)
})

const MiB = 1024 * 1024
const fallbackMemory = { freemem: () => 125 * MiB, totalmem: () => 1608 * MiB }
const linuxMemoryInfo = (availableMiB) => `MemTotal:       ${1608 * 1024} kB
MemFree:        ${125 * 1024} kB
MemAvailable:   ${availableMiB * 1024} kB
Cached:         ${650 * 1024} kB
`

test('memoryHealth counts reclaimable Linux caches as available without mixing memory scopes', async () => {
  let reads = 0
  const memory = await memoryHealth({
    platform: 'linux',
    readMemoryInfo: async (file, encoding) => {
      reads += 1
      assert.equal(file, '/proc/meminfo')
      assert.equal(encoding, 'utf8')
      return linuxMemoryInfo(830)
    },
    // 故意提供另一范围的总量，确保不会只替换可用量而混算使用率。
    systemMemory: { freemem: () => 125 * MiB, totalmem: () => 512 * MiB },
  })
  assert.equal(reads, 1)
  assert.deepEqual(memory, { ok: true, freeBytes: 830 * MiB, totalBytes: 1608 * MiB, usedPercent: 48 })
  assert.equal(buildOpsAlerts(status({ memory })).some((alert) => alert.code === 'memory_low'), false)
  assert.equal(buildPublicHealthAlerts(status({ memory })).some((alert) => alert.code === 'memory_low'), false)
  assert.equal(evaluateMemoryHealth({ freeBytes: fallbackMemory.freemem(), totalBytes: fallbackMemory.totalmem() }).ok, false)
})

test('memoryHealth still reports real Linux memory pressure, including zero available bytes', async () => {
  for (const available of [100, 0]) {
    const memory = await memoryHealth({ platform: 'linux', readMemoryInfo: async () => linuxMemoryInfo(available), systemMemory: fallbackMemory })
    assert.equal(memory.ok, false)
    assert.equal(memory.freeBytes, available * MiB)
    assert.equal(memory.totalBytes, 1608 * MiB)
    assert.equal(buildOpsAlerts(status({ memory })).some((alert) => alert.code === 'memory_low'), true)
  }
})

test('memoryHealth falls back as a pair when Linux memory data is missing or invalid', async () => {
  const expected = evaluateMemoryHealth({ freeBytes: fallbackMemory.freemem(), totalBytes: fallbackMemory.totalmem() })
  for (const info of [
    '', 'MemTotal: 1646592 kB\n', 'MemAvailable: 849920 kB\n',
    'MemTotal: 0 kB\nMemAvailable: 0 kB\n',
    'MemTotal: 1024 kB\nMemAvailable: 2048 kB\n',
    'MemTotal: 1646592 kB\nMemAvailable: -1 kB\n',
    'MemTotal: 1646592 kB\nMemAvailable: 830 MB\n',
    'MemTotal: 99999999999999999 kB\nMemAvailable: 849920 kB\n',
  ]) {
    assert.deepEqual(await memoryHealth({ platform: 'linux', readMemoryInfo: async () => info, systemMemory: fallbackMemory }), expected)
  }
  assert.deepEqual(await memoryHealth({
    platform: 'linux', readMemoryInfo: async () => { throw new Error('procfs unavailable') }, systemMemory: fallbackMemory,
  }), expected)
})

test('memoryHealth uses the existing OS metrics outside Linux without reading procfs', async () => {
  let reads = 0
  const memory = await memoryHealth({
    platform: 'darwin', readMemoryInfo: async () => { reads += 1; return linuxMemoryInfo(830) }, systemMemory: fallbackMemory,
  })
  assert.equal(reads, 0)
  assert.deepEqual(memory, evaluateMemoryHealth({ freeBytes: fallbackMemory.freemem(), totalBytes: fallbackMemory.totalmem() }))
})
