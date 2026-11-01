import { readFileSync } from 'node:fs'
import { memoryReviewCsv } from '../runtime/memory-review-csv.mjs'
import { runDocumentTask } from '../runtime/document-task-client.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createMemoryRepository } from './memory.repository.mjs'

function fixture({ totalBytes = 100_000, total = 1 } = {}) {
  let leased = false
  let bodyReads = 0
  const conn = { driver: 'mysql', beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, async query(sql) {
    if (/^SET TRANSACTION/.test(sql)) return [[]]
    if (/COUNT\(\*\) AS total/.test(sql)) return [[{ total, total_bytes: totalBytes }]]
    bodyReads++
    return [[{ cursor_id: 1, cursor_reviewed_at: '2026-11-01 00:00:00.000000', reviewed_at: '2026-11-01 00:00:00', answer: 'answer' }]]
  } }
  const lease = async (handler) => { leased = true; try { return await handler(conn) } finally { leased = false } }
  return { get bodyReads() { return bodyReads }, repository: createMemoryRepository({ withConfiguredReadConn: lease, withConfiguredConn: lease,
    memoryReviewExportLimits: { maxItems: 50_000, maxBytes: 1024 * 1024 }, memoryRatingLabel: (rating) => rating,
    runDocumentTask: async (payload) => { assert.equal(leased, false, 'CSV encoding must run after releasing the snapshot connection'); assert.equal(payload.operation, 'memory-review-csv'); return 'encoded csv' },
  }) }
}

test('memory exports reject excessive source bytes before hydrating answer bodies', async () => {
  const f = fixture({ totalBytes: 2 * 1024 * 1024 })
  await assert.rejects(f.repository.export_memory_reviews(), /容量|上限/)
  assert.equal(f.bodyReads, 0)
})

test('memory exports reject excessive review counts before hydrating rows', async () => {
  const f = fixture({ total: 50_001 })
  await assert.rejects(f.repository.export_memory_reviews(), /容量|上限/)
  assert.equal(f.bodyReads, 0)
})

test('large memory export encoding runs outside the database snapshot lease', async () => {
  const f = fixture()
  assert.equal((await f.repository.export_memory_reviews()).content, 'encoded csv')
})

test('CSV byte accounting includes UTF-8, BOM, separators and quote expansion exactly', async () => {
  const rows = [{ reviewed_at: '2026-11-01 00:00:00', group_name: '中文😀', front: '=formula', answer: '"'.repeat(1000), hint: 'line\r\nnext', explanation: 'end' }]
  const csv = memoryReviewCsv(rows)
  const bytes = Buffer.byteLength(csv)
  assert.ok(csv.startsWith('\uFEFF'))
  assert.ok(csv.includes("'=formula"))
  assert.ok(csv.includes('line next'))
  assert.equal(memoryReviewCsv(rows, bytes), csv)
  assert.throws(() => memoryReviewCsv(rows, bytes - 1), /容量/)
  assert.throws(() => memoryReviewCsv(rows, 1600), /容量/, 'source text can fit while doubled CSV quotes exceed the output budget')
  assert.equal(await runDocumentTask({ operation: 'memory-review-csv', rows, maxBytes: bytes }), csv)
  await assert.rejects(runDocumentTask({ operation: 'memory-review-csv', rows, maxBytes: bytes - 1 }), /容量/)
  assert.equal(await runDocumentTask({ operation: 'memory-review-csv', rows: [], maxBytes: 1024 }), memoryReviewCsv([]), 'a rejected export does not poison the Worker')
})

test('cancelled memory exports stop before another page or Worker and roll back the snapshot', async () => {
  const controller = new AbortController()
  let pages = 0
  let rolledBack = false
  let committed = false
  let workerCalls = 0
  const conn = { beginTransaction: async () => {}, commit: async () => { committed = true }, rollback: async () => { rolledBack = true }, async query(sql) {
    if (/^SET TRANSACTION/.test(sql)) return [[]]
    if (/COUNT\(\*\) AS total/.test(sql)) return [[{ total: 401, total_bytes: 100_000 }]]
    pages++
    if (pages === 1) controller.abort(new Error('export cancelled'))
    return [Array.from({ length: Math.min(200, 401 - (pages - 1) * 200) }, (_, index) => ({ cursor_id: 401 - (pages - 1) * 200 - index, cursor_reviewed_at: '2026-11-01 00:00:00' }))]
  } }
  const repository = createMemoryRepository({ withConfiguredConn: (handler) => handler(conn), memoryRatingLabel: (value) => value,
    runDocumentTask: async () => { workerCalls++; return 'unexpected CSV' }, memoryReviewExportLimits: { maxItems: 1000, maxBytes: 1024 * 1024 } })
  await assert.rejects(repository.export_memory_reviews({}, { operationSignal: controller.signal }), /export cancelled/)
  assert.equal(pages, 1)
  assert.equal(rolledBack, true)
  assert.equal(committed, false)
  assert.equal(workerCalls, 0)
})

test('memory export forwards cancellation to the encoding Worker', async () => {
  const controller = new AbortController()
  const conn = { beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, async query(sql) {
    if (/^SET TRANSACTION/.test(sql)) return [[]]
    if (/COUNT\(\*\) AS total/.test(sql)) return [[{ total: 1, total_bytes: 100_000 }]]
    return [[{ cursor_id: 1, cursor_reviewed_at: '2026-11-01 00:00:00', answer: 'body' }]]
  } }
  const repository = createMemoryRepository({ withConfiguredConn: (handler) => handler(conn), memoryRatingLabel: (value) => value,
    runDocumentTask: async (_payload, options) => { assert.equal(options.signal, controller.signal); controller.abort(new Error('encoding cancelled')); options.signal.throwIfAborted() } })
  await assert.rejects(repository.export_memory_reviews({}, { operationSignal: controller.signal }), /encoding cancelled/)
  let leased = false
  const alreadyCancelled = createMemoryRepository({ withConfiguredConn: async () => { leased = true } })
  await assert.rejects(alreadyCancelled.export_memory_reviews({}, { operationSignal: controller.signal }), /encoding cancelled/)
  assert.equal(leased, false)
})

test('deferred HTTP execution notices a response closed before cancellation listeners attach', () => {
  const source = readFileSync(new URL('../lan-server.mjs', import.meta.url), 'utf8')
  assert.match(source, /res\.once\('close', cancelSearch\)\s+if \(res\.destroyed && !res\.writableEnded\) cancelSearch\(\)/)
})