import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { generateRandomSelection } from '../random-engine.mjs'
import { RANDOM_CANDIDATE_MAX_BYTES } from './material-collection.mjs'
import { materialRandomCandidates } from './random-command-runtime.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { loadSmartViewItems } from './smart-views.mjs'

for (const [name, sizes] of [
  ['single oversized item', [RANDOM_CANDIDATE_MAX_BYTES + 1]],
  ['cumulative overflow', [Math.floor(RANDOM_CANDIDATE_MAX_BYTES / 2) + 1, Math.floor(RANDOM_CANDIDATE_MAX_BYTES / 2) + 1]],
]) {
  test(`smart-view random candidates reject ${name} before reading bodies`, async () => {
    let bodyReads = 0
    const conn = { query: async (sql, params) => {
      if (sql.includes(' AS row_bytes')) {
        const afterId = Number(params.at(-1))
        return [sizes.map((row_bytes, index) => ({ id: index + 1, row_bytes })).filter((row) => row.id > afterId)]
      }
      bodyReads++
      return [[{ id: 1, group_id: 1, value: 'body', enabled: 1 }]]
    } }
    await assert.rejects(loadSmartViewItems(conn, {}, { randomCandidate: true }), /字节预算/)
    // 累计超限允许读完前一个合法批次，绝不能水合导致越界的那一条。
    assert.ok(bodyReads < sizes.length)
  })
}

test('smart-view random candidates reject bodies that grow between length and content reads', async () => {
  let bodyReads = 0
  const conn = { query: async (sql) => {
    if (sql.includes(' AS row_bytes')) return [[{ id: 1, row_bytes: 600 }]]
    bodyReads++
    assert.match(sql, /OCTET_LENGTH/)
    assert.match(sql, /<= CASE i\.id WHEN \? THEN \?/)
    return [[]]
  } }
  await assert.rejects(loadSmartViewItems(conn, {}, { randomCandidate: true }), /已变化/)
  assert.equal(bodyReads, 1)
})

test('smart-view random batches preserve every matching candidate and seeded selection', async () => {
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
    await db.query('INSERT INTO material_items (group_id, item_type, value, enabled, weight, favorite, tags_json, custom_fields_json) VALUES ?', [
      Array.from({ length: 405 }, (_, index) => [1, 'text', `素材-${index}`, index % 7 ? 1 : 0, index % 5 + 1, index % 3 ? 1 : 0, JSON.stringify([`tag-${index % 4}`]), JSON.stringify({ level: index % 3 })]),
    ])
    await db.query('UPDATE random_item_stats SET hit_count = 1 WHERE item_id = 2')
    for (const rule of [
      {},
      { groupIds: [1], conditions: [{ field: 'last_used_at', operator: 'never' }] },
      { match: 'any', conditions: [{ field: 'favorite', operator: 'is', value: true }, { field: 'weight', operator: 'gte', value: 4 }] },
    ]) {
      const expected = materialRandomCandidates(await loadSmartViewItems(db, rule), new Map(), { includeItem: false })
      assert.ok(expected.length > 200, 'fixture crosses the existing batch boundary')
      const batches = []
      const conn = { query: async (...args) => {
        const result = await db.query(...args)
        if (!args[0].includes(' AS row_bytes')) batches.push(result[0].length)
        return result
      } }
      const actual = materialRandomCandidates(await loadSmartViewItems(conn, rule, { randomCandidate: true }), new Map(), { includeItem: false })
      assert.deepEqual(actual, expected)
      assert.ok(batches.length > 1)
      assert.ok(batches.every((count) => count <= 200))
      for (const seed of ['first', 'second', 'third']) {
        const drawRule = { count: 15, seed, weightMode: 'item', allowRepeat: false }
        assert.deepEqual(generateRandomSelection(drawRule, actual).itemIds, generateRandomSelection(drawRule, expected).itemIds)
      }
    }
  } finally { await db.end() }
})