import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import mysql from 'mysql2/promise'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createLibraryFileReadSessionsSchema, libraryReadSessionAllows, renewLibraryReadSession } from './library-file-read-sessions.mjs'
import { LIBRARY_FILE_READ_SESSION_LIMIT, LIBRARY_FILE_READ_SESSIONS_PER_FILE } from './library-file-config.mjs'

const timestamp = (value) => new Date(value).toISOString().slice(0, 23).replace('T', ' ')
const hash = (value) => createHash('sha256').update(value).digest('hex')
const previous = 'A'.repeat(43)
const now = () => Date.now()

function deferred() {
  let resolve
  const promise = new Promise((done) => { resolve = done })
  return { promise, resolve }
}

async function fixture(t) {
  let conn, connect
  if (process.env.MYSQL_TEST_PORT) {
    const database = `shicai_read_sessions_${process.pid}_${Date.now()}`
    const options = { host: process.env.MYSQL_TEST_HOST || '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
      user: process.env.MYSQL_TEST_USER || 'root', password: process.env.MYSQL_TEST_PASSWORD || undefined }
    const admin = await mysql.createConnection(options)
    const connections = []
    t.after(async () => {
      await Promise.all(connections.map((entry) => entry.end()))
      await admin.query(`DROP DATABASE IF EXISTS ${database}`)
      await admin.end()
    })
    await admin.query(`CREATE DATABASE ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    connect = async () => {
      const raw = await mysql.createConnection({ ...options, database })
      connections.push(raw)
      // MySQL 命名锁跨库共享，测试只替换锁名，避免占用其他窗口或产品实例的锁。
      return { driver: 'mysql', execute: (...args) => raw.execute(...args),
        query: (sql, args) => raw.query(sql, /GET_LOCK|RELEASE_LOCK/.test(sql) ? [database, ...args.slice(1)] : args) }
    }
    conn = await connect()
  } else {
    const raw = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
    conn = { driver: raw.driver, execute: (...args) => raw.execute(...args), query: (...args) => raw.query(...args) }
    connect = async () => conn
    t.after(() => raw.end())
  }
  await conn.query('CREATE TABLE library_files (id BIGINT UNSIGNED PRIMARY KEY)')
  const fileCount = Math.ceil(LIBRARY_FILE_READ_SESSION_LIMIT / LIBRARY_FILE_READ_SESSIONS_PER_FILE) + 10
  await conn.query('INSERT INTO library_files VALUES ?', [Array.from({ length: fileCount }, (_, index) => [index + 1])])
  await createLibraryFileReadSessionsSchema(conn)
  return { conn, connect, fileCount }
}

async function insert(conn, count, { start = 0, fileId, expiresAt, perFile = LIBRARY_FILE_READ_SESSIONS_PER_FILE }) {
  const rows = Array.from({ length: count }, (_, index) => [hash(`fixture:${start + index}`), fileId + Math.floor(index / perFile), expiresAt])
  for (let offset = 0; offset < rows.length; offset += 500) {
    await conn.query('INSERT INTO library_file_read_sessions VALUES ?', [rows.slice(offset, offset + 500)])
  }
}

const allows = (conn, fileId, token) => libraryReadSessionAllows(
  new URL(`http://localhost/api/library-files/${fileId}/original?ticket=session.${token}`), (handler) => handler(conn),
)

test('expired sessions on the requested file do not inherit unrelated global cleanup backlog', async (t) => {
  const { conn } = await fixture(t)
  await insert(conn, 100, { fileId: 2, expiresAt: timestamp(now() - 120_000) })
  await insert(conn, LIBRARY_FILE_READ_SESSIONS_PER_FILE, { start: 100, fileId: 1, expiresAt: timestamp(now() - 60_000) })
  const token = await renewLibraryReadSession(conn, 1)
  assert.equal(await allows(conn, 1, token), true)
  const [[count]] = await conn.query('SELECT COUNT(*) AS total_count FROM library_file_read_sessions')
  assert.equal(Number(count.total_count), 1)
})

test('live per-file and global physical limits remain enforced', async (t) => {
  const { conn, fileCount } = await fixture(t)
  await insert(conn, LIBRARY_FILE_READ_SESSIONS_PER_FILE, { fileId: 1, expiresAt: timestamp(now() + 60_000) })
  await assert.rejects(renewLibraryReadSession(conn, 1), { statusCode: 429 })
  await insert(conn, LIBRARY_FILE_READ_SESSION_LIMIT - LIBRARY_FILE_READ_SESSIONS_PER_FILE,
    { start: LIBRARY_FILE_READ_SESSIONS_PER_FILE, fileId: 2, expiresAt: timestamp(now() + 60_000) })
  await assert.rejects(renewLibraryReadSession(conn, fileCount), { statusCode: 429 })
  await conn.execute('UPDATE library_file_read_sessions SET token_hash = ?, expires_at = ? WHERE token_hash = ?',
    [hash(previous), timestamp(now() - 1000), hash('fixture:0')])
  assert.equal(await renewLibraryReadSession(conn, 1, previous), previous)
  assert.equal(await allows(conn, 1, previous), true)
  const [[count]] = await conn.query('SELECT COUNT(*) AS total_count FROM library_file_read_sessions')
  assert.equal(Number(count.total_count), LIBRARY_FILE_READ_SESSION_LIMIT)
})

test('renewing an existing live or expired token is one atomic statement and does not allocate a new slot', async (t) => {
  const { conn } = await fixture(t)
  await conn.execute('INSERT INTO library_file_read_sessions VALUES (?, 1, ?)', [hash(previous), timestamp(now() - 1000)])
  for (let index = 0; index < 2; index += 1) {
    const statements = []
    const counted = { ...conn, execute: async (sql, args) => { statements.push(sql); return conn.execute(sql, args) },
      query: async (sql, args) => { statements.push(sql); return conn.query(sql, args) } }
    assert.equal(await renewLibraryReadSession(counted, 1, previous), previous)
    assert.equal(statements.length, 1)
    assert.match(statements[0], /^UPDATE /)
    assert.equal(await allows(conn, 1, previous), true)
  }
  const other = await renewLibraryReadSession(conn, 2, previous)
  assert.notEqual(other, previous)
  assert.equal(await allows(conn, 2, other), true)
  assert.equal(await allows(conn, 2, previous), false)
  assert.equal(await allows(conn, 1, previous), true)
})

test('cleanup before the renewal UPDATE cannot make renewal return a nonexistent token', async (t) => {
  const { conn, connect } = await fixture(t)
  await conn.execute('INSERT INTO library_file_read_sessions VALUES (?, 1, ?)', [hash(previous), timestamp(now() - 1000)])
  const reached = deferred(), release = deferred()
  let delayedOnce = false
  const delayed = { ...conn, execute: async (sql, args) => {
    if (!delayedOnce && sql.startsWith('UPDATE library_file_read_sessions')) {
      delayedOnce = true
      reached.resolve()
      await release.promise
    }
    return conn.execute(sql, args)
  } }
  const pending = renewLibraryReadSession(delayed, 1, previous)
  await reached.promise
  try { await renewLibraryReadSession(await connect(), 2) } finally { release.resolve() }
  assert.equal(await allows(conn, 1, await pending), true)
})

test('global cleanup rechecks expiration after a concurrent renewal', async (t) => {
  const { conn, connect } = await fixture(t)
  await conn.execute('INSERT INTO library_file_read_sessions VALUES (?, 1, ?)', [hash(previous), timestamp(now() - 1000)])
  const reached = deferred(), release = deferred()
  const delayed = { ...conn, query: async (sql, args) => {
    const result = await conn.query(sql, args)
    if (sql.startsWith('SELECT token_hash')) {
      reached.resolve()
      await release.promise
    }
    return result
  } }
  const pending = renewLibraryReadSession(delayed, 2)
  await reached.promise
  try { assert.equal(await renewLibraryReadSession(await connect(), 1, previous), previous) } finally { release.resolve() }
  assert.equal(await allows(conn, 2, await pending), true)
  assert.equal(await allows(conn, 1, previous), true)
})

test('requested-file cleanup is bounded even if an old configuration left extra expired rows', async (t) => {
  const { conn } = await fixture(t)
  await insert(conn, 200, { fileId: 2, expiresAt: timestamp(now() - 120_000) })
  await insert(conn, 2 * LIBRARY_FILE_READ_SESSIONS_PER_FILE,
    { start: 200, fileId: 1, perFile: Infinity, expiresAt: timestamp(now() - 60_000) })
  await assert.rejects(renewLibraryReadSession(conn, 1), { statusCode: 429 })
  const [[count]] = await conn.query('SELECT COUNT(*) AS file_count FROM library_file_read_sessions WHERE file_id = 1')
  assert.equal(Number(count.file_count), LIBRARY_FILE_READ_SESSIONS_PER_FILE)
  assert.equal(await allows(conn, 1, await renewLibraryReadSession(conn, 1)), true)
})

test('MySQL concurrent creation with the same prior token shares one capacity slot', { skip: !process.env.MYSQL_TEST_PORT }, async (t) => {
  const { conn, connect } = await fixture(t)
  const other = await connect()
  const tokens = await Promise.all([renewLibraryReadSession(conn, 1, previous), renewLibraryReadSession(other, 1, previous)])
  assert.deepEqual(tokens, [previous, previous])
  const [[count]] = await conn.query('SELECT COUNT(*) AS total_count FROM library_file_read_sessions')
  assert.equal(Number(count.total_count), 1)
  assert.equal(await allows(conn, 1, previous), true)
})