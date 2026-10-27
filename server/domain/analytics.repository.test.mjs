import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createAnalyticsRepository, loadQuoteClicks } from './analytics.repository.mjs'

test('quote click analytics exclude items whose quote group is deleted', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await connection.query(`CREATE TABLE quote_groups (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      deleted_at TEXT
    )`)
    await connection.query(`CREATE TABLE quote_items (
      id INTEGER PRIMARY KEY,
      group_id INTEGER NOT NULL,
      value TEXT NOT NULL,
      click_count INTEGER NOT NULL,
      last_clicked_at TEXT,
      deleted_at TEXT
    )`)
    await connection.execute('INSERT INTO quote_groups (id, name, deleted_at) VALUES (1, ?, NULL)', ['活动库'])
    await connection.execute('INSERT INTO quote_groups (id, name, deleted_at) VALUES (2, ?, CURRENT_TIMESTAMP)', ['已删除库'])
    await connection.execute(
      'INSERT INTO quote_items (id, group_id, value, click_count, last_clicked_at) VALUES (11, 1, ?, 3, CURRENT_TIMESTAMP)',
      ['活动语录'],
    )
    await connection.execute(
      'INSERT INTO quote_items (id, group_id, value, click_count, last_clicked_at) VALUES (22, 2, ?, 99, CURRENT_TIMESTAMP)',
      ['隐藏语录'],
    )

    const rows = await loadQuoteClicks(connection, 90)
    assert.deepEqual(rows.map((row) => row.quoteId), [11])
    assert.equal(rows[0]?.groupName, '活动库')
  } finally {
    await connection.end()
  }
})

test('analytics report uses a read lease and releases it without waiting for the event log', async () => {
  let releaseLog
  const pendingLog = new Promise((resolve) => { releaseLog = resolve })
  let readReleased = false
  const repository = createAnalyticsRepository({
    withConfiguredConn: () => { throw new Error('unexpected write lease') },
    withConfiguredReadConn: async (handler) => {
      const result = await handler({ query: async () => [[]] })
      readReleased = true
      return result
    },
    loadProductBehaviorReport: () => pendingLog,
  })
  const pendingReport = repository.load_analytics_report({ days: 1 })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(readReleased, true)
  releaseLog({ eventCount: 3 })
  assert.deepEqual((await pendingReport).productAnalytics, { eventCount: 3 })
})