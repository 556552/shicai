import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { recordFeedbackPushAttempts, saveFeedbackPushOutcomes, saveMemoryPushOutcomes } from './notification-batch-writes.mjs'

function connection() {
  const database = new DatabaseSync(':memory:')
  database.exec(`CREATE TABLE memory_push_subscriptions (
    endpoint_hash TEXT PRIMARY KEY, enabled INTEGER DEFAULT 1, failure_count INTEGER DEFAULT 0,
    last_delivery_key TEXT, last_success_at TEXT, last_error TEXT);
    CREATE TABLE feedback_notification_deliveries (
      endpoint_hash TEXT, delivery_key TEXT, loop_uid TEXT, status TEXT, attempt_count INTEGER,
      last_attempt_at TEXT, next_attempt_at TEXT, last_error TEXT, delivered_at TEXT,
      UNIQUE(endpoint_hash, delivery_key));`)
  return new SqliteConnection(database, ':memory:')
}

function outcome(index, ok = true) {
  return {
    row: { endpoint_hash: `endpoint-${index}` }, subscription: { endpoint_hash: `endpoint-${index}` },
    state: { deliveryKey: `key-${index}` }, deliveryKey: `key-${index}`,
    selected: { loopId: `loop-${index}` }, attempt: index % 5 + 1, ok,
    error: { statusCode: index % 3 === 0 ? 410 : 500, message: `failure-${index}` },
  }
}

test('notification writes preserve per-endpoint delivery and retry states in bounded batches', async (context) => {
  const conn = connection()
  const entries = Array.from({ length: 501 }, (_, index) => outcome(index, index % 2 === 0))
  try {
    for (let index = 0; index < entries.length; index += 1) {
      await conn.execute('INSERT INTO memory_push_subscriptions (endpoint_hash, failure_count) VALUES (?, ?)', [`endpoint-${index}`, index % 5])
    }
    let statements = 0
    const original = conn.execute.bind(conn)
    conn.execute = (...args) => { statements += 1; return original(...args) }
    await saveMemoryPushOutcomes(conn, entries)
    assert.equal(statements, 4)
    const [subscriptions] = await conn.query('SELECT * FROM memory_push_subscriptions ORDER BY endpoint_hash')
    for (const row of subscriptions) {
      const index = Number(row.endpoint_hash.split('-')[1])
      const entry = entries[index]
      assert.equal(row.failure_count, entry.ok ? 0 : index % 5 + 1)
      assert.equal(row.enabled, !entry.ok && (entry.error.statusCode === 410 || index % 5 + 1 >= 4) ? 0 : 1)
      assert.equal(row.last_error, entry.ok ? '' : entry.error.message)
      if (entry.ok) assert.equal(row.last_delivery_key, entry.deliveryKey)
    }
    statements = 0
    await recordFeedbackPushAttempts(conn, entries)
    assert.equal(statements, 3)
    // 已存在投递重复记录仍更新尝试数，其他 delivery_key 不会被结果批写误伤。
    await recordFeedbackPushAttempts(conn, entries.map((entry) => ({ ...entry, deliveryKey: 'unrelated', attempt: 5 })))
    statements = 0
    const now = new Date('2026-10-28T10:00:00Z')
    await saveFeedbackPushOutcomes(conn, entries, now)
    assert.equal(statements, 4)
    const [deliveries] = await conn.query("SELECT * FROM feedback_notification_deliveries WHERE delivery_key <> 'unrelated'")
    for (const row of deliveries) {
      const entry = entries[Number(row.endpoint_hash.split('-')[1])]
      assert.equal(row.status, entry.ok ? 'delivered' : 'failed')
      assert.equal(row.attempt_count, entry.attempt)
      assert.equal(row.last_error, entry.ok ? '' : entry.error.message)
      assert.equal(row.next_attempt_at, entry.ok ? null : new Date(now.getTime() + Math.min(360, 5 * 3 ** (entry.attempt - 1)) * 60_000).toISOString().slice(0, 19).replace('T', ' '))
    }
    const [unrelated] = await conn.query("SELECT DISTINCT status FROM feedback_notification_deliveries WHERE delivery_key = 'unrelated'")
    assert.deepEqual(unrelated.map((row) => row.status), ['pending'])
    context.diagnostic('SQLite :memory: 501 subscriptions: memory outcome writes 501→4; feedback attempt writes 501→3, mixed outcome writes 584→4')
  } finally {
    await conn.end()
  }
})