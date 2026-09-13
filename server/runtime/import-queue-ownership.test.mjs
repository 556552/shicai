import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createMysqlConnection } from '../db/connection.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'

const source = await readFile(new URL('./import-queue.mjs', import.meta.url), 'utf8')
let nextDatabase = 0

function isolatedFunction(name, next, context) {
  const start = source.indexOf(`async function ${name}(`)
  const body = source.slice(start, source.indexOf(`\n${next}`, start)).trim()
  return new Function(...Object.keys(context), `return (${body})`)(...Object.values(context))
}

async function queueConnection() {
  let conn
  if (process.env.MYSQL_TEST_PORT) {
    const database = `shicai_queue_${process.pid}_${Date.now()}_${++nextDatabase}`
    conn = await createMysqlConnection({
      driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1',
      port: Number(process.env.MYSQL_TEST_PORT), user: process.env.MYSQL_TEST_USER || 'root',
      password: process.env.MYSQL_TEST_PASSWORD || '', database,
    }, false)
    const end = conn.end.bind(conn)
    conn.end = async () => {
      try { await conn.query(`DROP DATABASE IF EXISTS \`${database}\``) } finally { await end() }
    }
    await conn.query(`CREATE DATABASE \`${database}\``)
    await conn.query(`USE \`${database}\``)
  } else {
    conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  }
  await conn.query(`CREATE TABLE import_sessions (
    id INTEGER PRIMARY KEY, session_key TEXT, target_group_id INTEGER, status TEXT,
    locked_by TEXT, locked_at TEXT, heartbeat_at TEXT, completed_at TEXT, started_at TEXT,
    pause_requested INTEGER DEFAULT 0, cancel_requested INTEGER DEFAULT 0,
    next_retry_at TEXT, updated_at TEXT, deleted_at TEXT, priority INTEGER DEFAULT 0
  )`)
  return conn
}

for (const control of ['pause', 'cancel']) {
  test(`a stale import worker cannot ${control} a replacement worker's session`, async () => {
    const conn = await queueConnection()
    try {
      await conn.execute(`INSERT INTO import_sessions (id, status, locked_by, ${control}_requested) VALUES (1, 'running', 'old', 1)`)
      const execute = conn.execute.bind(conn)
      conn.execute = async (sql, params) => {
        const result = await execute(sql, params)
        if (sql.startsWith('SELECT pause_requested')) {
          // 在旧 worker 读取控制位后模拟其他实例接管，后续写入必须重新核对租约。
          await execute(`UPDATE import_sessions SET locked_by = 'replacement', ${control}_requested = 0 WHERE id = 1`)
        }
        return result
      }
      const nextBatch = isolatedFunction('nextQueuedImportBatch', 'function importBatchClientIds(', {
        withConfiguredConn: (task) => task(conn), boundedPositiveInteger: () => 80, IMPORT_QUEUE_BATCH_LIMIT: 80,
        loadImportSession: async () => ({ status: 'running', lockedBy: 'old' }),
      })
      assert.equal(await nextBatch(1, 'old'), null)
      const [[row]] = await conn.query('SELECT status, locked_by FROM import_sessions WHERE id = 1')
      assert.deepEqual({ ...row }, { status: 'running', locked_by: 'replacement' })
    } finally {
      await conn.end()
    }
  })

  test(`claim rechecks a ${control} request arriving after candidate selection`, async () => {
    const conn = await queueConnection()
    try {
      await conn.execute("INSERT INTO import_sessions (id, session_key, status) VALUES (1, 'queued', 'queued')")
      const execute = conn.execute.bind(conn)
      conn.execute = async (sql, params) => {
        const result = await execute(sql, params)
        if (sql.includes('SELECT id, session_key, target_group_id')) {
          await execute(`UPDATE import_sessions SET ${control}_requested = 1 WHERE id = 1`)
        }
        return result
      }
      const claim = isolatedFunction('claimQueuedImportSession', 'async function recoverImportQueueIfDue(', {
        withConfiguredConn: (task) => task(conn), importQueueWorkerId: 'worker', recoverImportQueueIfDue: async () => {},
      })
      assert.equal(await claim(), null)
      const [[row]] = await conn.query('SELECT status, locked_by FROM import_sessions WHERE id = 1')
      assert.deepEqual({ ...row }, { status: 'queued', locked_by: null })
    } finally {
      await conn.end()
    }
  })
}