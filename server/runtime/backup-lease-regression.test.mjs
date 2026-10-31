import assert from 'node:assert/strict'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
const directory = await mkdtemp(path.join(os.tmpdir(), 'backup-lease-regression-'))
process.env.APP_DATA_DIR = directory
const { SqliteConnection } = await import('../db/sqlite.mjs')
const { runSchemaMigrations } = await import('../db/migrations.mjs')
const { SCHEMA_MIGRATIONS } = await import('./schema.mjs')
const { createBackupData } = await import('./backup-create.mjs')
const { createBackupRepository } = await import('../domain/backup.repository.mjs')
const { insertMaterialSourceArtifact } = await import('./source-artifacts.mjs')
const { removeUnreferencedLibraryFilePaths } = await import('./library-file-backup.mjs')

test('JSON backup repository returns its business lease before archive I/O and retains file GC protection', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_700_000_000_000 })
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  let leased = false
  try {
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['备份租约'])
    const [item] = await conn.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [group.insertId, '完整正文'])
    await insertMaterialSourceArtifact(conn, item.insertId, null, '完整正文')
    const referenceFiles = new Map()
    const reference = await createBackupData(conn, { assetMode: 'path', zipFiles: referenceFiles })
    const archivedFiles = new Map()
    let archiveCalls = 0
    const withConfiguredConn = async (handler) => {
      assert.equal(leased, false)
      leased = true
      try { return await handler(conn) } finally { leased = false }
    }
    const repository = createBackupRepository({ withConfiguredConn, writeBackupStatus: async () => { assert.equal(leased, false) },
      createBackupData: (connection) => createBackupData(connection, { assetMode: 'path', createLeaseConnection: async () => ({ driver: 'sqlite' }),
        zipFiles: { async add(name, bytes) {
          archiveCalls++
          assert.equal(leased, false, 'archive work must not retain the business lease')
          await withConfiguredConn((current) => current.query('SELECT 1'))
          assert.equal(await removeUnreferencedLibraryFilePaths(conn, ['uploads/library-files/not-present'], { defer: false }), false)
          archivedFiles.set(name, bytes)
        } },
      }),
    })
    assert.deepEqual(await repository.create_backup({}), reference)
    assert.deepEqual(archivedFiles, referenceFiles)
    assert.ok(archiveCalls > 0)
  } finally { await conn.end(); await rm(directory, { recursive: true, force: true }) }
})

test('independent MySQL GC connection and capacity are released after archive failure', async () => {
  const { withLibraryFileBackupLease } = await import('./library-file-backup.mjs')
  const events = []
  const createLeaseConnection = async () => ({ driver: 'mysql',
    query: async (sql) => { events.push(sql.includes('GET_LOCK') ? 'lock' : 'unlock'); return [[{ acquired: 1 }]] },
    end: async () => { events.push('end') },
  })
  const connection = async () => { throw new Error('empty GC queue must not acquire a business lease') }
  await assert.rejects(withLibraryFileBackupLease(connection, async () => { throw new Error('archive failure') }, { createLeaseConnection }), /archive failure/)
  assert.deepEqual(events, ['lock', 'unlock', 'end'])
  assert.equal(await withLibraryFileBackupLease(connection, async () => 'released', { createLeaseConnection }), 'released')
})

test('backup admission covers manifest serialization and final ZIP writes', async () => {
  const { createBackupZipFile } = await import('./backup-zip.mjs')
  const { withBackupCapacity } = await import('./backup-lease.mjs')
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'backup-manifest-capacity-'))
  let snapshotReady
  const ready = new Promise((resolve) => { snapshotReady = resolve })
  const backup = createBackupZipFile(null, path.join(temporary, 'backup.zip'), { createBackupData: async () => {
    snapshotReady()
    return { groups: [], text: 'x'.repeat(8 * 1024 * 1024) }
  } })
  try {
    await ready
    await assert.rejects(withBackupCapacity(async () => undefined), { statusCode: 429 })
    await backup
    assert.equal(await withBackupCapacity(async () => 'available'), 'available')
  } finally { await backup.catch(() => undefined); await rm(temporary, { recursive: true, force: true }) }
})

test('cancelled ZIP construction removes the partial archive and returns its permit', async () => {
  const { createBackupZipFile } = await import('./backup-zip.mjs')
  const { withBackupCapacity } = await import('./backup-lease.mjs')
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'backup-cancel-'))
  const target = path.join(temporary, 'backup.zip')
  const controller = new AbortController()
  try {
    await assert.rejects(createBackupZipFile(null, target, { signal: controller.signal, createBackupData: async () => {
      controller.abort(new Error('cancel fixture'))
      return { groups: [] }
    } }), /cancel fixture/)
    await assert.rejects(stat(target), { code: 'ENOENT' })
    assert.equal(await withBackupCapacity(async () => 'released'), 'released')
  } finally { await rm(temporary, { recursive: true, force: true }) }
})