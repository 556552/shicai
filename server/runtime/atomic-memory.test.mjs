import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createAtomicMemoryCardSchema } from './atomic-memory-schema.mjs'
import { memoryCardCandidatesFromHistory } from './memory-helpers.mjs'

test('creates one memory card candidate for every result occurrence', () => {
  const candidates = memoryCardCandidatesFromHistory({
    result_name: '图片练习',
    count_requested: 2,
    result: 'a.webp\nb.webp',
    result_payload: JSON.stringify({
      version: 2,
      sequence: [7, 7],
      items: {
        7: {
          itemId: 7,
          itemType: 'gallery',
          title: '同一素材',
          text: '',
          assetIds: [11, 12],
        },
      },
    }),
  })

  assert.equal(candidates.length, 2)
  assert.deepEqual(candidates.map((card) => card.itemKey), ['0:7', '1:7'])
  assert.ok(candidates.every((card) => card.snapshot.item.assetIds.length === 2))
})

test('uses the text result when legacy history has no result payload', () => {
  const candidates = memoryCardCandidatesFromHistory({
    result_name: '旧记录',
    count_requested: 2,
    result: '第一项\n第二项',
    result_payload: null,
  })

  assert.deepEqual(candidates.map((card) => card.answer), ['第一项', '第二项'])
  assert.ok(candidates.every((card) => card.sourceRevision === null && card.sourceHash === null))
})

test('replaces the MySQL history uniqueness index atomically', async () => {
  const queries = []
  await createAtomicMemoryCardSchema({
    driver: 'mysql',
    async query(sql) {
      queries.push(sql.replace(/\s+/g, ' ').trim())
      return [[], []]
    },
  })

  assert.equal(queries.length, 2)
  assert.match(queries[1], /ADD KEY idx_memory_plans_history \(history_id\)/)
  assert.match(queries[1], /DROP INDEX uniq_memory_plan_history/)
  assert.match(queries[1], /ADD COLUMN card_id BIGINT UNSIGNED NULL/)
  assert.match(queries[1], /ADD CONSTRAINT fk_memory_plan_card/)
})

test('removes the history-level uniqueness constraint in SQLite', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await conn.query('CREATE TABLE generation_history (id INTEGER PRIMARY KEY, deleted_at TEXT)')
  await conn.query(`
    CREATE TABLE memory_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      history_id INTEGER NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      note TEXT,
      state TEXT NOT NULL DEFAULT 'learning',
      difficulty REAL NOT NULL DEFAULT 5,
      stability_days REAL NOT NULL DEFAULT 1,
      desired_retention REAL NOT NULL DEFAULT 0.9,
      review_count INTEGER NOT NULL DEFAULT 0,
      lapse_count INTEGER NOT NULL DEFAULT 0,
      last_reviewed_at TEXT,
      due_at TEXT,
      algorithm_version TEXT NOT NULL DEFAULT 'personal-dsr-v1',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (history_id)
    )
  `)
  await conn.query(`
    CREATE TABLE memory_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER NOT NULL,
      history_id INTEGER NOT NULL,
      stage INTEGER NOT NULL,
      interval_minutes INTEGER NOT NULL,
      interval_label TEXT NOT NULL,
      due_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      reviewed_at TEXT,
      postponed_until TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (plan_id, stage)
    )
  `)
  await conn.query(`
    CREATE TABLE memory_review_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id TEXT NOT NULL UNIQUE,
      plan_id INTEGER NOT NULL,
      review_id INTEGER,
      next_review_id INTEGER,
      history_id INTEGER NOT NULL,
      rating TEXT NOT NULL,
      elapsed_days REAL NOT NULL,
      previous_state TEXT NOT NULL,
      previous_difficulty REAL NOT NULL,
      previous_stability_days REAL NOT NULL,
      previous_review_count INTEGER NOT NULL,
      previous_lapse_count INTEGER NOT NULL,
      previous_due_at TEXT,
      next_state TEXT NOT NULL,
      next_difficulty REAL NOT NULL,
      next_stability_days REAL NOT NULL,
      next_due_at TEXT NOT NULL,
      undone INTEGER NOT NULL DEFAULT 0,
      reviewed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `)
  await createAtomicMemoryCardSchema(conn)
  await conn.query('INSERT INTO generation_history (id) VALUES (1)')
  await conn.query(`
    INSERT INTO memory_cards (history_id, item_key, position, front, answer)
    VALUES (1, '0:1', 0, '正面 1', '答案 1'), (1, '1:2', 1, '正面 2', '答案 2')
  `)
  const [cards] = await conn.query('SELECT id FROM memory_cards ORDER BY id')
  await conn.query('INSERT INTO memory_plans (history_id, card_id) VALUES (1, ?)', [cards[0].id])
  await conn.query('INSERT INTO memory_plans (history_id, card_id) VALUES (1, ?)', [cards[1].id])
  const [[count]] = await conn.query('SELECT COUNT(*) AS count FROM memory_plans WHERE history_id = 1')
  assert.equal(Number(count.count), 2)
  await conn.end()
})
