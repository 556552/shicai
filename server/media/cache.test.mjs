import assert from 'node:assert/strict'
import test from 'node:test'
import { cachedMediaAssetRow, clearMediaRuntimeCaches, hasCachedMissingMedia, mediaMissingCacheKey, rememberMissingMedia } from './cache.mjs'
import { backgroundAssetSummary } from './backgrounds.mjs'

function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function database(execute) {
  const counts = { leases: 0, queries: 0 }
  const withConnection = (handler) => {
    counts.leases += 1
    return handler({ execute: (...args) => { counts.queries += 1; return execute(...args) } })
  }
  return { withConnection, counts }
}

test('media cold reads share one query and warm reads never acquire a connection', async () => {
  clearMediaRuntimeCaches()
  const gate = deferred()
  const db = database(() => gate.promise)
  const row = { id: 1, file_path: 'image.png', mime_type: 'image/png', file_size: 30 }
  const requests = Array.from({ length: 32 }, () => cachedMediaAssetRow(db.withConnection, 'material', 1))
  await Promise.resolve()
  gate.resolve([[row]])
  assert.deepEqual(await Promise.all(requests), Array(32).fill(row))
  assert.deepEqual(db.counts, { leases: 1, queries: 1 })
  assert.equal(await cachedMediaAssetRow(db.withConnection, 'material', '01'), row)
  assert.deepEqual(db.counts, { leases: 1, queries: 1 })
})

test('media rows preserve all scopes and missing results while query failures can retry', async () => {
  clearMediaRuntimeCaches()
  const tables = []
  const db = database(async (sql, ids) => {
    tables.push(sql.match(/FROM (\w+)/)[1])
    return [ids[0] === 4 ? [] : [{ id: ids[0], file_path: `${ids[0]}.png` }]]
  })
  for (const [index, scope] of ['material', 'history', 'background'].entries()) {
    assert.deepEqual(await cachedMediaAssetRow(db.withConnection, scope, index + 1), { id: index + 1, file_path: `${index + 1}.png` })
  }
  assert.deepEqual(tables, ['material_assets', 'generation_history_assets', 'background_assets'])
  assert.equal(await cachedMediaAssetRow(db.withConnection, 'material', 4), null)
  assert.equal(await cachedMediaAssetRow(db.withConnection, 'material', 4), null)
  assert.equal(db.counts.queries, 4)
  await assert.rejects(cachedMediaAssetRow(() => { throw new Error('connection unavailable') }, 'material', 5), /connection unavailable/)
  assert.deepEqual(await cachedMediaAssetRow(db.withConnection, 'material', 5), { id: 5, file_path: '5.png' })
})

test('media invalidation cannot be undone by an older successful or failed query', async () => {
  for (const failed of [false, true]) {
    clearMediaRuntimeCaches()
    const gate = deferred()
    const old = cachedMediaAssetRow(database(() => gate.promise).withConnection, 'material', 1)
    const settled = failed ? assert.rejects(old, /old query failed/) : old
    await Promise.resolve()
    clearMediaRuntimeCaches('material')
    const fresh = { id: 1, file_path: 'new.png' }
    const db = database(async () => [[fresh]])
    assert.equal(await cachedMediaAssetRow(db.withConnection, 'material', 1), fresh)
    if (failed) gate.reject(new Error('old query failed'))
    else gate.resolve([[{ id: 1, file_path: 'old.png' }]])
    await settled
    assert.equal(await cachedMediaAssetRow(db.withConnection, 'material', 1), fresh)
    assert.equal(db.counts.queries, 1)
  }
})

test('pending media entries obey LRU capacity and evicted completions cannot replace newer entries', async () => {
  clearMediaRuntimeCaches()
  const gate = deferred()
  const old = cachedMediaAssetRow(database(() => gate.promise).withConnection, 'material', 1)
  const db = database(async (_sql, [id]) => [[{ id, file_path: 'fresh.png' }]])
  await Promise.all(Array.from({ length: 1000 }, (_, index) => cachedMediaAssetRow(db.withConnection, 'material', index + 2)))
  const fresh = await cachedMediaAssetRow(db.withConnection, 'material', 1)
  gate.resolve([[{ id: 1, file_path: 'old.png' }]])
  await old
  assert.equal(await cachedMediaAssetRow(db.withConnection, 'material', 1), fresh)
  assert.equal(db.counts.queries, 1001)
})

test('media TTL starts when a query completes and scoped clearing preserves other scopes', async (t) => {
  clearMediaRuntimeCaches()
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  const gate = deferred()
  const old = cachedMediaAssetRow(database(() => gate.promise).withConnection, 'material', 1)
  await Promise.resolve()
  now += 40_000
  gate.resolve([[{ id: 1 }]])
  await old
  const db = database(async (_sql, [id]) => [[{ id }]])
  now += 29_999
  await cachedMediaAssetRow(db.withConnection, 'material', 1)
  assert.equal(db.counts.leases, 0)
  now += 1
  await cachedMediaAssetRow(db.withConnection, 'material', 1)
  await cachedMediaAssetRow(db.withConnection, 'history', 1)
  rememberMissingMedia('material:2:original')
  rememberMissingMedia('history:2:original')
  clearMediaRuntimeCaches('material')
  await cachedMediaAssetRow(db.withConnection, 'history', 1)
  await cachedMediaAssetRow(db.withConnection, 'material', 1)
  assert.equal(db.counts.queries, 3)
  assert.equal(hasCachedMissingMedia('material:2:original'), false)
  assert.equal(hasCachedMissingMedia('history:2:original'), true)
  clearMediaRuntimeCaches()
  assert.equal(hasCachedMissingMedia('history:2:original'), false)
})

test('background summaries coalesce reads and preserve numeric projection', async () => {
  clearMediaRuntimeCaches()
  let queries = 0
  const conn = { query: async () => { queries += 1; return [[{ total: '12', enabled_count: '7', disabled_count: '5', total_weight: '9.5' }]] } }
  const expected = { total: 12, enabledCount: 7, disabledCount: 5, totalWeight: 9.5 }
  assert.deepEqual(await Promise.all(Array.from({ length: 32 }, () => backgroundAssetSummary(conn))), Array(32).fill(expected))
  clearMediaRuntimeCaches('material')
  assert.deepEqual(await backgroundAssetSummary(conn), expected)
  assert.equal(queries, 1)
  clearMediaRuntimeCaches('background')
  assert.deepEqual(await backgroundAssetSummary({ query: async () => [[]] }), { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 })
})

test('background invalidation blocks stale completion and failure from poisoning a newer summary', async () => {
  for (const failed of [false, true]) {
    clearMediaRuntimeCaches()
    const gate = deferred()
    const old = backgroundAssetSummary({ query: () => gate.promise })
    const settled = failed ? assert.rejects(old, /old query failed/) : old
    await Promise.resolve()
    clearMediaRuntimeCaches('background')
    let queries = 0
    const conn = { query: async () => { queries += 1; return [[{ total: 2 }]] } }
    const fresh = await backgroundAssetSummary(conn)
    if (failed) gate.reject(new Error('old query failed'))
    else gate.resolve([[{ total: 1 }]])
    await settled
    assert.equal(await backgroundAssetSummary(conn), fresh)
    assert.equal(queries, 1)
  }
  clearMediaRuntimeCaches()
  await assert.rejects(backgroundAssetSummary({ query: async () => { throw new Error('query failed') } }), /query failed/)
  assert.equal((await backgroundAssetSummary({ query: async () => [[{ total: 3 }]] })).total, 3)
})

test('late missing responses cannot hide newly restored media after scoped invalidation', () => {
  clearMediaRuntimeCaches()
  const oldKey = mediaMissingCacheKey('material', 1, 'original')
  const historyKey = mediaMissingCacheKey('history', 1, 'original')
  rememberMissingMedia(historyKey)
  clearMediaRuntimeCaches('material')
  rememberMissingMedia(oldKey)
  const freshKey = mediaMissingCacheKey('material', 1, 'original')
  assert.notEqual(freshKey, oldKey)
  assert.equal(hasCachedMissingMedia(freshKey), false)
  assert.equal(mediaMissingCacheKey('history', 1, 'original'), historyKey)
  assert.equal(hasCachedMissingMedia(historyKey), true)
  rememberMissingMedia(freshKey)
  assert.equal(hasCachedMissingMedia(freshKey), true)
  clearMediaRuntimeCaches()
  rememberMissingMedia(freshKey)
  assert.equal(hasCachedMissingMedia(mediaMissingCacheKey('material', 1, 'original')), false)
  assert.notEqual(mediaMissingCacheKey('history', 1, 'original'), historyKey)
})