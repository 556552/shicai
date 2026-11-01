import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { historySequenceJson } from '../runtime/history-sequence.mjs'
import { createMemoryRepository } from './memory.repository.mjs'

function fixture() {
  const db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE generation_history (id INTEGER PRIMARY KEY, result_payload TEXT, result_sequence_json TEXT, deleted_at TEXT);
    CREATE TABLE memory_cards (id INTEGER PRIMARY KEY, source_item_id INTEGER);
    CREATE TABLE memory_plans (id INTEGER PRIMARY KEY, history_id INTEGER, card_id INTEGER, enabled INTEGER, lapse_count INTEGER, review_count INTEGER, difficulty REAL, stability_days REAL, updated_at TEXT);
    CREATE TABLE material_items (id INTEGER PRIMARY KEY, weight REAL, revision INTEGER, enabled INTEGER, deleted_at TEXT);`)
  const conn = new SqliteConnection(db, ':memory:')
  const insert = db.prepare('INSERT INTO generation_history VALUES (?, ?, ?, ?)')
  for (let id = 1; id <= 8; id++) {
    const payload = id === 7 ? null : id === 8 ? '{invalid' : JSON.stringify({ sequence: id === 5 ? 'invalid sequence' : [id, id, String(id + 10), -1, 'not-id', null], value: '长正文'.repeat(30_000) })
    insert.run(id, payload, historySequenceJson(payload), id === 6 ? '2026-01-01' : null)
    db.prepare('INSERT INTO memory_plans VALUES (?, ?, ?, ?, ?, ?, 4, 2, ?)').run(id, id, id === 2 ? id : null, id === 4 ? 0 : 1, id === 3 ? 2 : 4, 5, `2026-01-0${id}`)
  }
  db.exec('INSERT INTO memory_cards VALUES (2, 20)')
  for (let id = 1; id <= 25; id++) db.prepare('INSERT INTO material_items VALUES (?, 1, 1, 1, NULL)').run(id)
  const reads = []
  const query = conn.query.bind(conn)
  conn.query = async (sql, params) => {
    const result = await query(sql, params)
    if (/FROM memory_plans p/.test(sql)) reads.push(result[0])
    return result
  }
  return { conn, reads, repository: createMemoryRepository({ withConfiguredConn: (handler) => handler(conn), appData: async () => ({}) }) }
}

test('memory weight adjustment reads only sequence projections and keeps card precedence and active scope', async () => {
  const f = fixture()
  try {
    const result = await f.repository.adjust_memory_weights({})
    const [items] = await f.conn.query('SELECT id FROM material_items WHERE revision > 1 ORDER BY id')
    assert.deepEqual(items.map((row) => Number(row.id)), [1, 11, 20])
    assert.match(result.message, /提升 3 个/)
    assert.ok(f.reads.flat().every((row) => !Object.hasOwn(row, 'result_payload')), 'large result bodies must not be hydrated')
    assert.equal(f.reads.flat().find((row) => row.source_item_id === 20).result_sequence_json, null)
  } finally { await f.conn.end() }
})

test('legacy review fallback reads the projected sequence with the original ID order and cap', async () => {
  const sqlReads = []
  const updates = []
  const sequence = [3, '3', 2, 'not-id', -4, null, ...Array.from({ length: 250 }, (_, index) => index + 10)]
  const conn = { beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, async execute(sql, params) {
    if (/SELECT id FROM memory_review_logs/.test(sql)) return [[]]
    if (/FROM memory_reviews r/.test(sql)) return [[{ id: 1, plan_id: 1, history_id: 1, stage: 1, status: 'pending', lapse_count: 0 }]]
    if (/MAX\(stage\)/.test(sql)) return [[{ max_stage: 1 }]]
    if (/SELECT c.source_item_id/.test(sql)) return [[{ source_item_id: null }]]
    if (/FROM generation_history/.test(sql)) { sqlReads.push(sql); return [[{ result_payload: JSON.stringify({ sequence, value: 'long body' }), result_sequence_json: JSON.stringify(sequence) }]] }
    if (/UPDATE material_items/.test(sql)) updates.push(params)
    return [{ affectedRows: params?.length || 1, insertId: 2 }]
  } }
  const identity = (value) => value || 0
  const repository = createMemoryRepository({ withConfiguredConn: (handler) => handler(conn), appData: async () => ({}), loadSettings: async () => ({}), MAX_MYSQL_UNSIGNED_INT: 4294967295,
    normalizeMemoryRating: (value) => value, normalizeMemoryElapsedDays: identity, normalizeMemoryDifficulty: identity, normalizeMemoryStabilityDays: identity, normalizeMemoryCounter: identity,
    incrementMemoryCounter: (value) => Number(value || 0) + 1, memoryRatingLabel: () => 'again', adaptiveMemoryOutcome: () => ({ lapseCount: 1, reviewCount: 1, intervalMinutes: 10, intervalLabel: '10分钟' }) })
  await repository.rate_memory_review({ id: 1, rating: 'again', requestId: 'projection-test' })
  assert.equal(updates[0].length, 200)
  assert.deepEqual(updates[0].slice(0, 4), [3, 2, 10, 11])
  assert.doesNotMatch(sqlReads[0], /SELECT result_payload/)
})