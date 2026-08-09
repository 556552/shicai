import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createSqlitePool } from '../db/sqlite.mjs'

test('SQLite pool reuses one worker connection and serializes exclusive leases', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-studio-worker-'))
  const pool = createSqlitePool({ path: path.join(directory, 'pool.sqlite3') })
  try {
    const first = await pool.getConnection()
    await first.query('CREATE TABLE IF NOT EXISTS worker_probe (id INTEGER PRIMARY KEY, value TEXT NOT NULL)')

    let secondAcquired = false
    const secondPromise = pool.getConnection().then((connection) => {
      secondAcquired = true
      return connection
    })
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(secondAcquired, false)

    first.release()
    const second = await secondPromise
    await second.execute('INSERT INTO worker_probe (id, value) VALUES (?, ?)', [1, 'persisted'])
    const [rows] = await second.query('SELECT value FROM worker_probe WHERE id = ?', [1])
    assert.deepEqual(rows, [{ value: 'persisted' }])
    second.release()
  } finally {
    await pool.end()
    await rm(directory, { recursive: true, force: true })
  }
})

test('SQLite pool leases parallel query-only workers without weakening the writer lease', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-studio-read-pool-'))
  const pool = createSqlitePool({ path: path.join(directory, 'pool.sqlite3') }, { readConnectionLimit: 2 })
  try {
    const writer = await pool.getConnection()
    await writer.query('CREATE TABLE read_probe (id INTEGER PRIMARY KEY, value TEXT NOT NULL)')
    await writer.execute('INSERT INTO read_probe (id, value) VALUES (1, ?)', ['visible'])
    writer.release()
    const [first, second] = await Promise.all([pool.getReadConnection(), pool.getReadConnection()])
    const results = await Promise.all([
      first.query('SELECT value FROM read_probe WHERE id = 1'),
      second.query('SELECT value FROM read_probe WHERE id = 1'),
    ])
    assert.equal(results[0][0][0].value, 'visible')
    assert.equal(results[1][0][0].value, 'visible')
    await assert.rejects(first.execute('INSERT INTO read_probe (id, value) VALUES (2, ?)', ['blocked']), /readonly|read-only|query_only/i)
    first.release()
    second.release()
  } finally {
    await pool.end()
    await rm(directory, { recursive: true, force: true })
  }
})
