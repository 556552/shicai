import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { normalizeDatabaseMetrics, summarizeDatabaseMetrics } from './database-metrics-report.mjs'

function metrics(overrides = {}) {
  return {
    requestId: 'request-001', sampleRate: 0.1,
    acquireCount: 1, acquireMs: 4, acquireErrorCount: 0, acquireTimeoutCount: 0,
    queryCount: 2, queryMs: 12, queryErrorCount: 0, queryTimeoutCount: 0,
    ...overrides,
  }
}

function command(database, overrides = {}) {
  return { event: 'command', command: 'load_app_data', database, durationMs: 30,
    time: '2026-11-01T08:00:00.000Z', outcome: 'ok', ...overrides }
}

test('keeps only finite, consistent numeric metrics and request correlation', () => {
  assert.deepEqual(normalizeDatabaseMetrics({ ...metrics(), sql: 'secret SQL', values: ['private'], password: 'secret' }), metrics())
  for (const value of [undefined, {}, metrics({ queryMs: NaN }), metrics({ queryCount: 1.5 }),
    metrics({ sampleRate: 0 }), metrics({ queryErrorCount: 3 }), metrics({ acquireTimeoutCount: 1 }),
    metrics({ requestId: '<script>alert(1)</script>' })]) assert.equal(normalizeDatabaseMetrics(value), null)
})

test('excludes old and unsampled commands while retaining actual zero-cost samples', () => {
  const empty = summarizeDatabaseMetrics([command(undefined), command({}), { database: metrics() }])
  assert.equal(empty.sampleCount, 0)
  assert.equal(empty.queryP95Ms, null)
  assert.deepEqual(empty.byCommand, [])
  const report = summarizeDatabaseMetrics([command(undefined), command(metrics({ queryCount: 0, queryMs: 0 }))])
  assert.equal(report.sampleCount, 1)
  assert.equal(report.queryCountP95, 0)
  assert.equal(report.queryP95Ms, 0)
})

test('groups errors, ranks command hotspots and bounds correlated slow samples', () => {
  const entries = Array.from({ length: 20 }, (_, index) => command(metrics({
    requestId: `request-${index}`, queryCount: index + 1, queryMs: index * 10,
    queryErrorCount: index === 19 ? 1 : 0, queryTimeoutCount: index === 19 ? 1 : 0,
    acquireErrorCount: index === 18 ? 1 : 0, acquireTimeoutCount: index === 18 ? 1 : 0,
  }), { command: `command_${index}`, durationMs: index * 5, outcome: index > 17 ? 'error' : 'ok' }))
  // 客户端允许复用 requestId；它用于关联日志，不是可用于去重的唯一主键。
  entries[0].database.requestId = entries[1].database.requestId
  const report = summarizeDatabaseMetrics(entries)
  assert.equal(report.sampleCount, 20)
  assert.equal(report.queryCountP95, 19)
  assert.equal(report.queryP95Ms, 180)
  assert.equal(report.queryTimeoutCount, 1)
  assert.equal(report.acquireTimeoutCount, 1)
  assert.equal(report.byCommand.length, 12)
  assert.equal(report.byCommand[0].command, 'command_19')
  assert.equal(report.slowRequests.length, 10)
  assert.equal(report.slowRequests[0].requestId, 'request-19')
  assert.equal(report.slowRequests[0].queryMs, 190)
  assert.equal(report.slowRequests[0].durationMs, 95)
})

test('records database metrics only for opted-in HTTP command analytics', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-database-report-'))
  try {
    const moduleUrl = new URL('./product-analytics.mjs', import.meta.url).href
    for (const mode of ['disabled', 'local']) {
      const dataDir = path.join(directory, mode)
      const script = `
        const { recordProductAnalyticsCommand } = await import(${JSON.stringify(moduleUrl)});
        const data = ${JSON.stringify({ ...metrics(), sql: 'PRIVATE_SQL', values: ['PRIVATE_VALUE'] })};
        await recordProductAnalyticsCommand({command:'load_app_data', durationMs:30, outcome:'ok', database:data, req:{headers:{}}, payload:{}, result:{}});
        await recordProductAnalyticsCommand({command:'background_work', durationMs:10, outcome:'ok', database:data, payload:{}, result:{}});
      `
      const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
        env: { ...process.env, APP_DATA_DIR: dataDir, PRODUCT_ANALYTICS_MODE: mode }, encoding: 'utf8',
      })
      assert.equal(child.status, 0, child.stderr)
      const text = await readFile(path.join(dataDir, 'logs', 'product-analytics.log'), 'utf8').catch(() => '')
      if (mode === 'disabled') assert.equal(text, '')
      else {
        const entries = text.trim().split('\n').map((line) => JSON.parse(line))
        assert.equal(entries.length, 2)
        assert.deepEqual(entries[0].database, metrics())
        assert.equal(entries[1].database, undefined)
        assert.equal(text.includes('PRIVATE_'), false)
      }
    }
  } finally { await rm(directory, { recursive: true, force: true }) }
})