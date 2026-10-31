import assert from 'node:assert/strict'
import test from 'node:test'
import { createAccessRepository } from './access.repository.mjs'
import { projectMaterialCategoryHierarchy } from '../runtime/app-data.mjs'
import { createReadingRepository } from './reading.repository.mjs'
import { loadItemsForGroups } from '../runtime/material-helpers.mjs'
import { historyLikePattern } from '../runtime/history-helpers.mjs'

test('direct Chinese search does not calculate pinyin for already matched text', async (t) => {
  const Collator = Intl.Collator
  let comparisons = 0
  t.mock.method(Intl, 'Collator', function (...args) {
    const collator = new Collator(...args)
    return { compare: (...values) => { comparisons++; return collator.compare(...values) } }
  })
  const rows = Array.from({ length: 8 }, (_, id) => ({ id, value: '数据库性能数据库性能', title: '', group_id: 1 }))
  const conn = { driver: 'mysql', query: async (sql) => [sql.includes('FROM material_items mi') ? rows : []] }
  const repository = createAccessRepository({ historyLikePattern, withConfiguredConn: (run) => run(conn) })
  const result = await repository.global_search({ query: '数据库', mode: 'lexical', limit: 8 })
  assert.equal(result.total, 8)
  assert.equal(comparisons, 0)
})

test('acyclic category chains reuse completed ancestor paths', () => {
  const rows = Array.from({ length: 2000 }, (_, index) => ({ id: index + 1, parentId: index || null, sortOrder: index, directGroupCount: 0, directItemCount: 0 }))
  const original = Map.prototype.get
  let visits = 0
  Map.prototype.get = function (key) { visits++; return original.call(this, key) }
  try {
    const result = projectMaterialCategoryHierarchy(rows)
    assert.equal(result.at(-1).depth, 1999)
    assert.ok(visits < 2000 * 10, `unexpected ancestor work: ${visits}`)
  } finally { Map.prototype.get = original }
})

test('group collections reject oversized results before loading full text', async () => {
  let fullReads = 0
  const conn = { query: async (sql) => {
    if (/OCTET_LENGTH/.test(sql)) return [[{ item_count: 60000, total_bytes: 1024 * 1024 * 1024 }]]
    fullReads++
    return [[]]
  } }
  await assert.rejects(loadItemsForGroups(conn, [1]), /素材|预算|范围/)
  assert.equal(fullReads, 0)
})

test('reading insight computation releases its database lease', async () => {
  let leased = false, computed = false
  const conn = { beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, execute: async (sql) => [sql.includes('FROM material_items') ? [{ id: 1, group_id: 1, title: 'title', value: '数据库性能'.repeat(40), revision: 1 }] : []] }
  const withConn = async (run) => { leased = true; try { return await run(conn) } finally { leased = false } }
  const repository = createReadingRepository({ withConfiguredConn: withConn, withConfiguredReadConn: withConn, sha256: (value) => value,
    runDocumentTask: async () => { computed = true; assert.equal(leased, false); return { summary: 'summary', questions: ['question'] } },
  })
  const result = await repository.generate_reading_insights({ itemId: 1 })
  assert.equal(computed, true)
  assert.equal(result.summary, 'summary')
})
test('large lexical scoring yields outside a read lease and retains deterministic ranking', async () => {
  let leased = false, ticks = 0
  const rows = Array.from({ length: 128 }, (_, index) => ({ id: index + 1, value: '数据库性能'.repeat(1600), title: '', group_id: 1 }))
  const conn = { driver: 'mysql', query: async (sql) => [sql.includes('FROM material_items mi') ? rows : []] }
  const withConn = async (run) => { leased = true; try { return await run(conn) } finally { leased = false } }
  const repository = createAccessRepository({ historyLikePattern, withConfiguredConn: withConn })
  const timer = setInterval(() => { assert.equal(leased, false); ticks++ }, 1)
  try {
    const result = await repository.global_search({ query: '数据库', mode: 'lexical', limit: 8 })
    assert.deepEqual(result.groups[0].items.map((item) => item.targetId), [1, 2, 3, 4, 5, 6, 7, 8])
    assert.ok(ticks > 0)
  } finally { clearInterval(timer) }
})

test('reading insight computation cannot overwrite a newer material revision', async () => {
  let revision = 1, writes = 0
  const conn = { beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, execute: async (sql) => {
    if (sql.startsWith('INSERT INTO material_reading_states')) writes++
    return [sql.includes('FROM material_items') ? [{ id: 1, group_id: 1, title: 'title', value: '正文', revision }] : []]
  } }
  const repository = createReadingRepository({ withConfiguredConn: (run) => run(conn), sha256: (value) => value,
    runDocumentTask: async () => { revision++; return { summary: 'old summary', questions: [] } },
  })
  await assert.rejects(repository.generate_reading_insights({ itemId: 1 }), /已变化/)
  assert.equal(writes, 0)
})