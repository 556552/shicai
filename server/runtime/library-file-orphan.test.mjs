import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import test, { after } from 'node:test'

const directory = await mkdtemp(path.join(os.tmpdir(), 'library-orphan-restart-'))
process.env.APP_DATA_DIR = directory
process.env.LIBRARY_FILE_GC_SCAN_BATCH_SIZE = '2'
const { SqliteConnection } = await import('../db/sqlite.mjs')
const { createLibraryFilesSchema } = await import('./library-file-schema.mjs')
const { scanLibraryFileOrphans } = await import('./library-file-gc.mjs')
const { removeUnreferencedLibraryFilePaths, withLibraryFileBackupLease } = await import('./library-file-backup.mjs')
after(() => rm(directory, { recursive: true, force: true }))

test('aged crash leftovers are boundedly reclaimed while shared, recycled, recent and linked files survive', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await conn.query('CREATE TABLE material_groups (id INTEGER PRIMARY KEY, name TEXT)')
  await conn.query("INSERT INTO material_groups (id, name) VALUES (1, '回收保护库')")
  await createLibraryFilesSchema(conn)
  const names = ['orphan.bin', 'interrupted.pending', 'retained.bin', 'recent.bin', 'link.bin']
  const folder = 'uploads/library-files/11111111-1111-4111-8111-111111111111'
  await mkdir(path.join(directory, folder), { recursive: true })
  const stale = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)
  for (const name of names.slice(0, 4)) {
    await writeFile(path.join(directory, folder, name), name)
    if (name !== 'recent.bin') await utimes(path.join(directory, folder, name), stale, stale)
  }
  const outside = path.join(directory, 'outside.bin')
  await writeFile(outside, 'outside')
  await symlink(outside, path.join(directory, folder, 'link.bin'))
  await conn.execute(`INSERT INTO library_files
    (group_id, file_name, relative_path, mime_type, file_size, content_hash, file_path, deleted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`, [1, 'retained.bin', 'retained.bin', 'application/octet-stream', 12,
    '0'.repeat(64), `${folder}/retained.bin`])
  let batches = 0
  const runner = async (paths) => { batches += 1; assert.ok(paths.length <= 2); return removeUnreferencedLibraryFilePaths(conn, paths, { defer: false }) }
  try {
    await withLibraryFileBackupLease(conn, async () => {
      for (let index = 0; index < 8; index += 1) await scanLibraryFileOrphans(runner)
      assert.equal(await readFile(path.join(directory, folder, 'orphan.bin'), 'utf8'), 'orphan.bin')
    })
    for (let index = 0; index < 12; index += 1) await scanLibraryFileOrphans(runner)
    assert.ok(batches > 0)
    await assert.rejects(readFile(path.join(directory, folder, 'orphan.bin')), { code: 'ENOENT' })
    await assert.rejects(readFile(path.join(directory, folder, 'interrupted.pending')), { code: 'ENOENT' })
    assert.equal(await readFile(path.join(directory, folder, 'retained.bin'), 'utf8'), 'retained.bin')
    assert.equal(await readFile(path.join(directory, folder, 'recent.bin'), 'utf8'), 'recent.bin')
    assert.equal(await readFile(outside, 'utf8'), 'outside')
  } finally { await conn.end() }
})

test('a real upload interrupted after disk persistence is reclaimed after restart and the safety age', async () => {
  const input = path.join(directory, 'crash-input.bin')
  const databasePath = path.join(directory, 'crash.sqlite')
  await writeFile(input, 'interrupted upload bytes')
  await assert.rejects(promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
    import { DatabaseSync } from 'node:sqlite'
    const { SqliteConnection } = await import(${JSON.stringify(new URL('../db/sqlite.mjs', import.meta.url).href)})
    const { createLibraryFilesSchema } = await import(${JSON.stringify(new URL('./library-file-schema.mjs', import.meta.url).href)})
    const { createLibraryFilesRepository, BINARY_LIBRARY_UPLOAD } = await import(${JSON.stringify(new URL('../domain/libraryfiles.repository.mjs', import.meta.url).href)})
    const conn = new SqliteConnection(new DatabaseSync(process.env.TEST_DATABASE), process.env.TEST_DATABASE)
    await conn.query("CREATE TABLE material_groups (id INTEGER PRIMARY KEY, name TEXT, deleted_at TEXT, archived INTEGER DEFAULT 0, parent_group_id INTEGER, content_mode TEXT DEFAULT 'direct')")
    await conn.query("INSERT INTO material_groups (id, name) VALUES (1, 'crash')")
    await createLibraryFilesSchema(conn)
    const execute = conn.execute.bind(conn)
    conn.execute = (sql, values) => /^INSERT INTO library_files/.test(sql) ? process.exit(9) : execute(sql, values)
    const repository = createLibraryFilesRepository({ withConfiguredConn: (handler) => handler(conn),
      actorLabel: () => '', writeOperationJournal: async () => undefined })
    await repository.upload_library_file({ groupId: 1, name: 'crash.bin', relativePath: 'crash.bin',
      [BINARY_LIBRARY_UPLOAD]: process.env.TEST_INPUT }, {})
  `], { env: { ...process.env, TEST_DATABASE: databasePath, TEST_INPUT: input, LIBRARY_FILE_DISK_WATERMARK_BYTES: '0' } }), (error) => error.code === 9)
  const folders = await readdir(path.join(directory, 'uploads/library-files'))
  const crashedFolder = folders.find((folder) => folder !== '11111111-1111-4111-8111-111111111111')
  assert.ok(crashedFolder)
  const crashedPath = path.join(directory, 'uploads/library-files', crashedFolder, 'original.bin')
  assert.equal(await readFile(crashedPath, 'utf8'), 'interrupted upload bytes')
  const stale = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)
  await utimes(crashedPath, stale, stale)
  const conn = new SqliteConnection(new DatabaseSync(databasePath), databasePath)
  try {
    const [[rows]] = await conn.query('SELECT COUNT(*) AS value FROM library_files')
    assert.equal(Number(rows.value), 0)
    for (let index = 0; index < 20; index += 1) await scanLibraryFileOrphans((paths) => removeUnreferencedLibraryFilePaths(conn, paths, { defer: false }))
    await assert.rejects(readFile(crashedPath), { code: 'ENOENT' })
  } finally { await conn.end() }
})

test('interrupted upload and conversion staging is reclaimed without following links or deleting recent writes', async () => {
  const staging = path.join(directory, 'tmp/library-files')
  const stale = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)
  const old = path.join(staging, 'upload-ABC123'), active = path.join(staging, 'office-DEF456')
  await mkdir(old, { recursive: true }); await mkdir(active, { recursive: true })
  await writeFile(path.join(old, 'original.bin'), 'interrupted')
  await utimes(path.join(old, 'original.bin'), stale, stale)
  await writeFile(path.join(active, 'recent.bin'), 'active')
  await utimes(old, stale, stale); await utimes(active, stale, stale)
  const outside = path.join(directory, 'staging-outside.bin')
  await writeFile(outside, 'protected'); await symlink(outside, path.join(active, 'link'))
  for (let index = 0; index < 40; index += 1) await scanLibraryFileOrphans(async () => true)
  await assert.rejects(readFile(path.join(old, 'original.bin')), { code: 'ENOENT' })
  assert.equal(await readFile(path.join(active, 'recent.bin'), 'utf8'), 'active')
  assert.equal(await readFile(outside, 'utf8'), 'protected')
})