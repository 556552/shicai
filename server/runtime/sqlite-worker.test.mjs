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
