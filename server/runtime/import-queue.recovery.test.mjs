import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { importBatchClientIds, recoverStaleImportSessions } from './import-queue.mjs'

test('stale import recovery uses the same heartbeat fallback as ops alerts', async () => {
  const source = await readFile(new URL('./import-queue.mjs', import.meta.url), 'utf8')
  assert.match(source, /COALESCE\(heartbeat_at, locked_at, updated_at\) < DATE_SUB\(CURRENT_TIMESTAMP, INTERVAL \? SECOND\)/)
  assert.doesNotMatch(source, /heartbeat_at IS NULL AND locked_at IS NOT NULL AND locked_at </)
})

test('import queue budgets loaded text, metadata, source artifacts, and thumbnails', async () => {
  const source = await readFile(new URL('./import-queue.mjs', import.meta.url), 'utf8')
  assert.match(source, /OCTET_LENGTH\(COALESCE\(ii\.text_content, ''\)\)/)
  assert.match(source, /OCTET_LENGTH\(COALESCE\(ii\.source_artifact_json, ''\)\)/)
  assert.match(source, /SUM\(ia\.thumbnail_size\)/)
  assert.deepEqual(importBatchClientIds([
    { client_item_id: 'first', payload_bytes: 600, compressed_size: 100, asset_bytes: 0 },
    { client_item_id: 'second', payload_bytes: 500, compressed_size: 100, asset_bytes: 0 },
  ], 1000), ['first'])
})

test('import queue rejects a single item that exceeds the batch memory budget', () => {
  assert.throws(() => importBatchClientIds([
    { client_item_id: 'oversized', payload_bytes: 1001, compressed_size: 0, asset_bytes: 0 },
  ], 1000), (error) => error?.code === 'IMPORT_ITEM_BATCH_TOO_LARGE')
})

test('stale import recovery stops retrying after the configured retry budget', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await connection.query(`CREATE TABLE import_sessions (
      id INTEGER PRIMARY KEY,
      status TEXT NOT NULL,
      locked_by TEXT,
      locked_at TEXT,
      heartbeat_at TEXT,
      updated_at TEXT,
      error_message TEXT,
      next_retry_at TEXT,
      completed_at TEXT,
      retry_count INTEGER NOT NULL DEFAULT 0,
      pause_requested INTEGER NOT NULL DEFAULT 0,
      cancel_requested INTEGER NOT NULL DEFAULT 0
    )`)
    await connection.query(
      `INSERT INTO import_sessions
        (id, status, locked_by, locked_at, heartbeat_at, updated_at, retry_count)
       VALUES
        (1, 'running', 'remote-worker', '2020-01-01 00:00:00', '2020-01-01 00:00:00', '2020-01-01 00:00:00', 100),
        (2, 'running', 'remote-worker', '2020-01-01 00:00:00', '2020-01-01 00:00:00', '2020-01-01 00:00:00', 0)`,
    )
    await recoverStaleImportSessions(connection)
    const [rows] = await connection.query(
      'SELECT id, status, retry_count, completed_at FROM import_sessions ORDER BY id ASC',
    )
    assert.equal(rows[0].status, 'failed')
    assert.equal(rows[0].retry_count, 101)
    assert.ok(rows[0].completed_at)
    assert.equal(rows[1].status, 'queued')
    assert.equal(rows[1].retry_count, 1)
    assert.equal(rows[1].completed_at, null)
  } finally {
    await connection.end()
  }
})
