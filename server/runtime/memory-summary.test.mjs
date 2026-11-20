import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { loadSettings } from '../db/settings.mjs'
import { invalidateMemoryDataCache, loadMemoryData } from './memory-helpers.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

test('memory summaries omit answer bodies while default clients and separate caches retain full content', async (context) => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  invalidateMemoryDataCache()
  try {
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    const answer = '答'.repeat(200000)
    const explanation = '解'.repeat(200000)
    const hint = '提示'.repeat(5000)
    const [history] = await conn.execute("INSERT INTO generation_history (count_requested, allow_repeat, output_format, include_index, result) VALUES (1, 0, 'text', 0, ?)", [answer])
    const [card] = await conn.execute("INSERT INTO memory_cards (history_id, item_key, front, answer, hint, explanation) VALUES (?, 'card', '问题', ?, ?, ?)", [history.insertId, answer, hint, explanation])
    const [plan] = await conn.execute('INSERT INTO memory_plans (history_id, card_id) VALUES (?, ?)', [history.insertId, card.insertId])
    await conn.execute("INSERT INTO memory_reviews (plan_id, history_id, stage, interval_minutes, interval_label, due_at) VALUES (?, ?, 1, 1, '一分钟', '2000-01-01')", [plan.insertId, history.insertId])
    const settings = await loadSettings(conn)
    let queries = 0
    const query = conn.query.bind(conn)
    conn.query = (...args) => { queries += 1; return query(...args) }
    const full = await loadMemoryData(conn, settings)
    const summary = await loadMemoryData(conn, settings, { summary: true })
    assert.equal(full.dueReviews[0].answer, answer)
    assert.equal(full.dueReviews[0].hint, hint)
    assert.equal(full.dueReviews[0].explanation, explanation)
    assert.equal(full.dueReviews[0].resultPreview, answer)
    assert.equal(summary.dueReviews[0].answer, '')
    assert.equal(summary.dueReviews[0].hint, '')
    assert.equal(summary.dueReviews[0].explanation, '')
    assert.equal(summary.dueReviews[0].resultPreview, answer.slice(0, 500))
    assert.equal(summary.dueReviews[0].resultLength, answer.length)
    const count = queries
    assert.equal(await loadMemoryData(conn, settings), full)
    assert.equal(await loadMemoryData(conn, settings, { summary: true }), summary)
    assert.equal(queries, count)
    context.diagnostic(`One maximal text card JSON: full ${Buffer.byteLength(JSON.stringify(full))} bytes → summary ${Buffer.byteLength(JSON.stringify(summary))} bytes`)
  } finally {
    invalidateMemoryDataCache()
    await conn.end()
  }
})
test('disabled plans retain their rating history without completing an active review', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  invalidateMemoryDataCache()
  try {
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    for (const enabled of [0, 1]) {
      const [history] = await conn.execute("INSERT INTO generation_history (count_requested, allow_repeat, output_format, include_index, result) VALUES (1, 0, 'text', 0, '甲')")
      const [plan] = await conn.execute('INSERT INTO memory_plans (history_id, enabled) VALUES (?, ?)', [history.insertId, enabled])
      await conn.execute("INSERT INTO memory_reviews (plan_id, history_id, status, stage, interval_minutes, interval_label, due_at) VALUES (?, ?, ?, 1, 1, '一分钟', NOW())", [plan.insertId, history.insertId, enabled ? 'pending' : 'reviewed'])
      if (!enabled) await conn.execute(`INSERT INTO memory_review_logs (request_id, plan_id, history_id, rating, elapsed_days,
        previous_state, previous_difficulty, previous_stability_days, previous_review_count, previous_lapse_count,
        next_state, next_difficulty, next_stability_days, next_due_at)
        VALUES ('disabled-plan-log', ?, ?, 'good', 1, 'learning', 1, 1, 0, 0, 'review', 1, 1, NOW())`, [plan.insertId, history.insertId])
    }
    const { summary } = await loadMemoryData(conn, await loadSettings(conn), { summary: true })
    assert.equal(summary.totalReviews, 1)
    assert.equal(summary.reviewedCount, 0)
    assert.equal(summary.completionRate, 0)
    assert.equal(summary.recallRate, 100)
  } finally {
    invalidateMemoryDataCache()
    await conn.end()
  }
})