import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, mkdir, readdir, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { cleanupPreparedImports } from './import-prepared-cleanup.mjs'
import { withLibraryFileBackupLease } from './library-file-backup.mjs'

async function fixture() {
  const rootDir = await mkdtemp(path.join(tmpdir(), 'import-gc-test-'))
  const raw = new DatabaseSync(':memory:')
  raw.exec(`CREATE TABLE import_sessions (id INTEGER PRIMARY KEY, status TEXT NOT NULL);
    CREATE TABLE import_audit_logs (session_id INTEGER NOT NULL, action TEXT NOT NULL, payload_json TEXT);
    CREATE TABLE material_assets (file_path TEXT, thumbnail_path TEXT);
    CREATE TABLE generation_history_assets (file_path TEXT, thumbnail_path TEXT);
    CREATE TABLE background_assets (file_path TEXT, thumbnail_path TEXT);`)
  const conn = new SqliteConnection(raw, ':memory:')
  let now = Date.now()
  const jobs = []
  async function addJob(sessionId, { status = 'failed', start = true, committed = false, age = 10000 } = {}) {
    const jobId = randomUUID()
    await conn.execute('INSERT OR IGNORE INTO import_sessions (id, status) VALUES (?, ?)', [sessionId, status])
    if (start) await conn.execute('INSERT INTO import_audit_logs (session_id, action) VALUES (?, ?)', [sessionId, `is:${jobId}`])
    const markerDir = path.join(rootDir, 'uploads/import-prepared-journal', `${sessionId}`)
    const jobDir = path.join(rootDir, 'uploads/materials/import-prepared', `${sessionId}`, jobId)
    await mkdir(markerDir, { recursive: true })
    await mkdir(jobDir, { recursive: true })
    const marker = path.join(markerDir, jobId)
    await writeFile(marker, '')
    await utimes(marker, new Date(now - age), new Date(now - age))
    const name = 'abcdef0123456789abcdef01-1234abcd.png'
    const file = path.join(jobDir, name)
    await writeFile(file, 'image')
    const job = { jobId, marker, jobDir, file, relative: `uploads/materials/import-prepared/${sessionId}/${jobId}/${name}` }
    jobs.push(job)
    if (committed) await conn.execute('INSERT INTO import_audit_logs (session_id, action, payload_json) VALUES (?, ?, ?)', [sessionId, `ic:${jobId}`, JSON.stringify({ retainedPaths: [job.relative] })])
    return job
  }
  const run = () => cleanupPreparedImports({ withConnection: (handler) => handler(conn), rootDir, ttlMs: 5000, now })
  const close = async () => { await conn.end(); await rm(rootDir, { recursive: true, force: true }) }
  return { conn, rootDir, addJob, run, close, advance: (milliseconds) => { now += milliseconds } }
}

async function exists(filePath) { return readFile(filePath).then(() => true, (error) => { if (error.code === 'ENOENT') return false; throw error }) }

test('only definitely uncommitted, inactive batches are reclaimed; late files remain recoverable', async () => {
  const f = await fixture()
  try {
    const expired = await f.addJob(1)
    const committed = await f.addJob(2, { committed: true })
    const running = await f.addJob(3, { status: 'running' })
    const unknown = await f.addJob(4, { start: false })
    const recent = await f.addJob(5, { age: 100 })
    const invalid = await f.addJob(6, { committed: true })
    await f.conn.execute('UPDATE import_audit_logs SET payload_json = ? WHERE session_id = ? AND action = ?', ['{}', 6, `ic:${invalid.jobId}`])
    const unknownStatus = await f.addJob(8, { status: 'unrecognized' })
    const deletedSession = await f.addJob(7)
    await f.conn.execute('DELETE FROM import_sessions WHERE id = ?', [7])
    const discarded = path.join(committed.jobDir, '1234567890abcdef12345678-aaaa1234.png')
    await writeFile(discarded, 'unreferenced skipped image')
    await f.run()
    assert.equal(await exists(expired.file), false)
    assert.equal(await exists(expired.marker), true)
    assert.equal(await exists(committed.file), true)
    assert.equal(await exists(discarded), false)
    assert.equal(await exists(committed.marker), false)
    for (const job of [running, unknown, recent, invalid, deletedSession, unknownStatus]) { assert.equal(await exists(job.file), true); assert.equal(await exists(job.marker), true) }
    await mkdir(expired.jobDir, { recursive: true })
    await writeFile(expired.file, 'late worker output')
    f.advance(6000)
    await f.run()
    assert.equal(await exists(expired.file), false)
    assert.equal(await exists(expired.marker), true)
  } finally { await f.close() }
})

test('uncommitted job preserves references in all media tables and rejects unknown or linked paths', async () => {
  const f = await fixture()
  try {
    const a = await f.addJob(1)
    const b = await f.addJob(2)
    const c = await f.addJob(3)
    await f.conn.execute('INSERT INTO material_assets (file_path) VALUES (?)', [a.relative])
    await f.conn.execute('INSERT INTO generation_history_assets (thumbnail_path) VALUES (?)', [b.relative])
    await f.conn.execute('INSERT INTO background_assets (file_path) VALUES (?)', [c.relative])
    const external = path.join(f.rootDir, 'outside.txt')
    await writeFile(external, 'protected')
    const linked = path.join(a.jobDir, 'abcdef0123456789abcdef01-1111aaaa.png')
    await symlink(external, linked)
    await writeFile(path.join(b.jobDir, 'unknown.txt'), 'protected')
    const temp = path.join(c.jobDir, '.abcdef0123456789abcdef01-1234abcd.png.123.abcdef123456.tmp')
    await writeFile(temp, 'temp')
    await f.run()
    for (const job of [a, b, c]) { assert.equal(await exists(job.file), true); assert.equal(await exists(job.marker), true) }
    assert.equal(await readFile(external, 'utf8'), 'protected')
    assert.equal(await readFile(path.join(b.jobDir, 'unknown.txt'), 'utf8'), 'protected')
    assert.equal(await exists(temp), false)
  } finally { await f.close() }
})

test('backup lease protects cleanup until backup completes', async () => {
  const f = await fixture()
  try {
    const job = await f.addJob(1)
    let releaseBackup
    let enteredBackup
    const entered = new Promise((resolve) => { enteredBackup = resolve })
    const blocked = new Promise((resolve) => { releaseBackup = resolve })
    const backup = withLibraryFileBackupLease(f.conn, async () => { enteredBackup(); await blocked })
    await entered
    const cleaning = f.run()
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(await exists(job.file), true)
    releaseBackup()
    await backup
    await cleaning
    assert.equal(await exists(job.file), false)
  } finally { await f.close() }
})

test('cleanup releases its lease between bounded batches and stops if the session is reclaimed', async () => {
  const f = await fixture()
  try {
    const job = await f.addJob(1)
    for (let index = 1; index < 70; index += 1) {
      const suffix = index.toString(16).padStart(8, '0')
      await writeFile(path.join(job.jobDir, `abcdef0123456789abcdef01-${suffix}.png`), 'image')
    }
    const commit = f.conn.commit.bind(f.conn)
    const execute = f.conn.execute.bind(f.conn)
    let commits = 0
    let maximumParameters = 0
    f.conn.execute = (sql, params) => {
      if (/SELECT file_path, thumbnail_path FROM/.test(sql)) maximumParameters = Math.max(maximumParameters, params.length)
      return execute(sql, params)
    }
    f.conn.commit = async () => {
      await commit()
      if (++commits === 1) await execute("UPDATE import_sessions SET status = 'running' WHERE id = 1")
    }
    await f.run()
    assert.equal(commits, 1)
    assert.equal(maximumParameters, 64)
    assert.equal((await readdir(job.jobDir)).length, 38)
    assert.equal(await exists(job.marker), true)
  } finally { await f.close() }
})