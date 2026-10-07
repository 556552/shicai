import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { after } from 'node:test'
import { promisify } from 'node:util'

// 每个测试进程只用专属文件目录和隔离数据库，不读取产品数据。
const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-file-lifecycle-'))
process.env.APP_DATA_DIR = directory
const { SqliteConnection } = await import('../db/sqlite.mjs')
const { runSchemaMigrations } = await import('../db/migrations.mjs')
const { SCHEMA_MIGRATIONS } = await import('./schema.mjs')
const { createLibraryFilesSchema } = await import('./library-file-schema.mjs')
const { createMysqlConnection } = await import('../db/connection.mjs')
const { createBackupData } = await import('./backup-create.mjs')
const { restoreBackupData } = await import('./backup-restore.mjs')
const { createBackupZipFile, restoreBackupZipFile } = await import('./backup-zip.mjs')
const { storeLibraryFileFromPath, resolveLibraryFilePath } = await import('../media/library-files.mjs')
const { copyLibraryFilesForGroup, moveLibraryFilesForGroups, removeUnreferencedLibraryFilePaths } = await import('./library-file-backup.mjs')
const { renewLibraryReadSession, libraryReadSessionAllows } = await import('./library-file-read-sessions.mjs')
after(() => rm(directory, { recursive: true, force: true }))
const sha256 = (value) => createHash('sha256').update(value).digest('hex')
const execute = promisify(execFile)

async function openDatabase() {
  if (!process.env.MYSQL_TEST_PORT) {
    const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    await createLibraryFilesSchema(conn)
    return { conn, close: () => conn.end() }
  }
  const database = `shicai_files_test_${process.pid}_${Date.now()}`
  const config = { driver: 'mysql', host: '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT), user: 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database }
  const admin = await createMysqlConnection(config, false)
  let conn
  try {
    await admin.query(`CREATE DATABASE ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    conn = await createMysqlConnection(config)
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    await createLibraryFilesSchema(conn)
    return { conn, connect: () => createMysqlConnection(config), close: async () => { await conn.end(); await admin.query(`DROP DATABASE ${database}`); await admin.end() } }
  } catch (error) {
    await conn?.end()
    await admin.query(`DROP DATABASE IF EXISTS ${database}`)
    await admin.end()
    throw error
  }
}

async function fixture(conn) {
  const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['文件和资源包'])
  const primaryContent = Buffer.from('# 完整 Markdown\n![图](../图片/示例.bin)\n\n正文不改写。\n')
  const dependencyContent = Buffer.from([0, 255, 78, 128, 42])
  const primaryInput = path.join(directory, `primary-${group.insertId}-${Date.now()}.md`)
  const dependencyInput = path.join(directory, `dependency-${group.insertId}-${Date.now()}.bin`)
  await writeFile(primaryInput, primaryContent)
  await writeFile(dependencyInput, dependencyContent)
  const primary = await storeLibraryFileFromPath(primaryInput, { name: '说明.md' })
  const dependency = await storeLibraryFileFromPath(dependencyInput, { name: '示例.bin' })
  const [file] = await conn.execute(`INSERT INTO library_files
    (group_id, file_name, relative_path, mime_type, file_size, content_hash, file_path, preview_kind, preview_status, metadata_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [group.insertId, '说明.md', '文档/说明.md', 'text/markdown', primary.size,
    primary.sha256, primary.filePath, 'markdown', 'ready', JSON.stringify({ primaryRelativePath: '文档/说明.md' })])
  await conn.execute(`INSERT INTO library_file_resources
    (file_id, role, relative_path, path_hash, file_name, mime_type, file_size, content_hash, file_path)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [file.insertId, 'resource', '图片/示例.bin', sha256('图片/示例.bin'),
    '示例.bin', 'application/octet-stream', dependency.size, dependency.sha256, dependency.filePath])
  return { groupId: Number(group.insertId), fileId: Number(file.insertId), primary, dependency, primaryContent, dependencyContent }
}

test('full backup restores original bytes and Unicode Markdown resource paths independently of image decoding', async () => {
  const { conn, close } = await openDatabase()
  try {
    const source = await fixture(conn)
    const zip = path.join(directory, `backup-${Date.now()}.zip`)
    const saved = await createBackupZipFile(conn, zip, { createBackupData })
    assert.equal(saved.backup.libraryFiles.files.length, 1)
    assert.equal(saved.backup.libraryFiles.files[0].resources[0].relative_path, '图片/示例.bin')
    await restoreBackupZipFile(conn, zip, { restoreBackupData })
    const [[file]] = await conn.query('SELECT * FROM library_files')
    const [[resource]] = await conn.query('SELECT * FROM library_file_resources')
    assert.equal(file.relative_path, '文档/说明.md')
    assert.equal(resource.relative_path, '图片/示例.bin')
    assert.equal(resource.path_hash, sha256('图片/示例.bin'))
    assert.deepEqual(await readFile(resolveLibraryFilePath(file.file_path)), source.primaryContent)
    assert.deepEqual(await readFile(resolveLibraryFilePath(resource.file_path)), source.dependencyContent)
    assert.equal(file.content_hash, source.primary.sha256)
    assert.equal(resource.content_hash, source.dependency.sha256)
    assert.notEqual(file.file_path, source.primary.filePath)
  } finally { await close() }
})

test('library copies share immutable files, merges preserve resources and GC waits for the final reference', async () => {
  const { conn, close } = await openDatabase()
  try {
    const source = await fixture(conn)
    const [target] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['复制目标'])
    assert.equal(await copyLibraryFilesForGroup(conn, source.groupId, target.insertId), 1)
    const [[copy]] = await conn.execute('SELECT * FROM library_files WHERE group_id = ?', [target.insertId])
    assert.notEqual(Number(copy.id), source.fileId)
    assert.equal(copy.file_path, source.primary.filePath)
    const [[copiedResource]] = await conn.execute('SELECT * FROM library_file_resources WHERE file_id = ?', [copy.id])
    assert.equal(copiedResource.file_path, source.dependency.filePath)
    assert.equal(await moveLibraryFilesForGroups(conn, [target.insertId], source.groupId), 1)
    await conn.execute('DELETE FROM library_files WHERE id = ?', [source.fileId])
    await removeUnreferencedLibraryFilePaths(conn, [source.primary.filePath, source.dependency.filePath])
    assert.deepEqual(await readFile(resolveLibraryFilePath(source.primary.filePath)), source.primaryContent)
    await conn.execute('DELETE FROM library_files WHERE id = ?', [copy.id])
    await removeUnreferencedLibraryFilePaths(conn, [source.primary.filePath, source.dependency.filePath])
    await assert.rejects(readFile(resolveLibraryFilePath(source.primary.filePath)), { code: 'ENOENT' })
    await assert.rejects(readFile(resolveLibraryFilePath(source.dependency.filePath)), { code: 'ENOENT' })
  } finally { await close() }
})

test('legacy backups retain existing files and recycled owner groups; invalid file manifests preserve current data', async () => {
  const { conn, close } = await openDatabase()
  try {
    const source = await fixture(conn)
    const invalid = await createBackupData(conn, { assetMode: 'base64' })
    invalid.libraryFiles.files[0].resources[0].relative_path = '../outside.bin'
    await assert.rejects(restoreBackupData(conn, invalid), /相对路径无效/)
    const [[unchanged]] = await conn.query('SELECT id FROM library_files')
    assert.equal(Number(unchanged.id), source.fileId)
    await conn.execute('UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ?', ['test', source.groupId])
    await restoreBackupData(conn, { version: 11, groups: [{ name: '旧版素材库', items: [] }] })
    const [[file]] = await conn.query('SELECT * FROM library_files')
    const [[group]] = await conn.execute('SELECT * FROM material_groups WHERE id = ?', [file.group_id])
    assert.equal(group.name, '文件和资源包')
    assert.ok(group.deleted_at)
    assert.equal(file.file_path, source.primary.filePath)
    assert.deepEqual(await readFile(resolveLibraryFilePath(file.file_path)), source.primaryContent)
    const [[resource]] = await conn.query('SELECT * FROM library_file_resources')
    assert.equal(resource.file_path, source.dependency.filePath)
  } finally { await close() }
})

test('legacy group keys cannot reassign retained files or make recycled owner groups visible', async () => {
  for (const recycled of [false, true]) {
    const { conn, close } = await openDatabase()
    try {
      const source = await fixture(conn)
      if (recycled) await conn.execute('UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ?', ['test', source.groupId])
      await restoreBackupData(conn, { version: 11, groups: [{ backupId: `group-${source.groupId}`, name: '同编号但不同名称的旧库', items: [] }] })
      const [[file]] = await conn.query('SELECT * FROM library_files')
      const [[group]] = await conn.execute('SELECT * FROM material_groups WHERE id = ?', [file.group_id])
      assert.equal(group.name, '文件和资源包')
      assert.equal(Boolean(group.deleted_at), recycled)
      assert.deepEqual(await readFile(resolveLibraryFilePath(file.file_path)), source.primaryContent)
    } finally { await close() }
  }
})

test('legacy same-name active groups cannot revive a retained recycled group', async () => {
  const { conn, close } = await openDatabase()
  try {
    const source = await fixture(conn)
    await conn.execute('UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ?', ['test', source.groupId])
    await restoreBackupData(conn, { version: 11, groups: [{ name: '文件和资源包', items: [] }] })
    const [[group]] = await conn.query('SELECT g.* FROM material_groups g INNER JOIN library_files f ON g.id = f.group_id')
    assert.ok(group.deleted_at)
    assert.match(group.name, /^文件和资源包/)
    assert.notEqual(group.name, '文件和资源包')
  } finally { await close() }
})

test('unrelated preview binaries are rejected before the restore transaction changes current data', async () => {
  const { conn, close } = await openDatabase()
  try {
    const source = await fixture(conn)
    const backup = await createBackupData(conn)
    const preview = Buffer.from('# 未关联的预览')
    backup.libraryFiles.files[0].previewBinary = { fileSize: preview.length, contentHash: sha256(preview), dataBase64: preview.toString('base64') }
    backup.libraryFiles.files[0].preview_kind = 'markdown'
    await assert.rejects(restoreBackupData(conn, backup), /预览.*资源/)
    const [[file]] = await conn.query('SELECT * FROM library_files')
    assert.equal(Number(file.id), source.fileId)
    assert.equal(file.file_path, source.primary.filePath)
    await createBackupData(conn)
  } finally { await close() }
})

test('file read sessions stay out of backups and are revoked by restored or permanently deleted originals', async () => {
  const { conn, close } = await openDatabase()
  try {
    const source = await fixture(conn)
    const token = await renewLibraryReadSession(conn, source.fileId)
    const url = new URL(`http://localhost/api/library-files/${source.fileId}/original?ticket=session.${token}`)
    assert.equal(await libraryReadSessionAllows(url, (handler) => handler(conn)), true)
    const backup = await createBackupData(conn)
    const serialized = JSON.stringify(backup)
    assert.equal(serialized.includes(token), false)
    assert.equal(serialized.includes(sha256(token)), false)
    assert.equal(serialized.includes('library_file_read_sessions'), false)
    await restoreBackupData(conn, backup)
    const [[sessions]] = await conn.query('SELECT COUNT(*) AS value FROM library_file_read_sessions')
    assert.equal(Number(sessions.value), 0)
    assert.equal(await libraryReadSessionAllows(url, (handler) => handler(conn)), false)
    const [[restored]] = await conn.query('SELECT id FROM library_files')
    const freshToken = await renewLibraryReadSession(conn, restored.id)
    const freshUrl = new URL(`http://localhost/api/library-files/${restored.id}/original?ticket=session.${freshToken}`)
    await conn.execute('DELETE FROM library_files WHERE id = ?', [restored.id])
    assert.equal(await libraryReadSessionAllows(freshUrl, (handler) => handler(conn)), false)
  } finally { await close() }
})

test('MySQL copies use current reads and hold source locks until shared resource references protect GC', {
  skip: !process.env.MYSQL_TEST_PORT && '需要 MySQL 验证真实行锁和一致性快照', timeout: 30_000,
}, async () => {
  const { conn, connect, close } = await openDatabase()
  const peer = await connect()
  try {
    const source = await fixture(conn)
    const [firstTarget] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['当前读复制'])
    const [secondTarget] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['并发复制'])
    const firstBytes = Buffer.from('资源第一次替换')
    const secondBytes = Buffer.from('资源第二次替换')
    const firstInput = path.join(directory, `replacement-first-${Date.now()}.bin`)
    const secondInput = path.join(directory, `replacement-second-${Date.now()}.bin`)
    await writeFile(firstInput, firstBytes); await writeFile(secondInput, secondBytes)
    const first = await storeLibraryFileFromPath(firstInput, { name: 'replacement.bin' })
    const second = await storeLibraryFileFromPath(secondInput, { name: 'replacement.bin' })
    const replaceResource = async (stored) => {
      await peer.beginTransaction()
      await peer.execute('SELECT id FROM library_files WHERE id = ? FOR UPDATE', [source.fileId])
      await peer.execute('UPDATE library_file_resources SET file_path = ?, file_size = ?, content_hash = ? WHERE file_id = ?',
        [stored.filePath, stored.size, stored.sha256, source.fileId])
      await peer.execute('UPDATE library_files SET revision = revision + 1 WHERE id = ?', [source.fileId])
      await peer.commit()
    }
    // 先建立旧的一致性快照，再完成替换。复制必须读取最新资源，不能重用旧快照路径。
    await conn.beginTransaction()
    await conn.query('SELECT * FROM library_file_resources WHERE file_id = ?', [source.fileId])
    await replaceResource(first)
    await copyLibraryFilesForGroup(conn, source.groupId, firstTarget.insertId)
    await conn.commit()
    const [[firstCopy]] = await conn.execute('SELECT id FROM library_files WHERE group_id = ?', [firstTarget.insertId])
    const [[firstResource]] = await conn.execute('SELECT file_path FROM library_file_resources WHERE file_id = ?', [firstCopy.id])
    assert.equal(firstResource.file_path, first.filePath)
    await removeUnreferencedLibraryFilePaths(conn, [source.dependency.filePath])
    await assert.rejects(readFile(resolveLibraryFilePath(source.dependency.filePath)), { code: 'ENOENT' })

    // 复制已读取源且尚未提交时，资源替换必须等待父文件锁，不能提前回收复制即将引用的路径。
    await conn.beginTransaction()
    await copyLibraryFilesForGroup(conn, source.groupId, secondTarget.insertId)
    let replacementCommitted = false
    const replacing = replaceResource(second).then(() => { replacementCommitted = true })
    await new Promise((resolve) => setTimeout(resolve, 50))
    assert.equal(replacementCommitted, false)
    await conn.commit()
    await replacing
    await conn.execute('DELETE FROM library_files WHERE id = ?', [firstCopy.id])
    await removeUnreferencedLibraryFilePaths(conn, [first.filePath])
    assert.deepEqual(await readFile(resolveLibraryFilePath(first.filePath)), firstBytes)
    const [[secondCopy]] = await conn.execute('SELECT id FROM library_files WHERE group_id = ?', [secondTarget.insertId])
    const [[secondResource]] = await conn.execute('SELECT file_path FROM library_file_resources WHERE file_id = ?', [secondCopy.id])
    assert.equal(secondResource.file_path, first.filePath)
    await conn.execute('DELETE FROM library_files WHERE id = ?', [secondCopy.id])
    await removeUnreferencedLibraryFilePaths(conn, [first.filePath])
    await assert.rejects(readFile(resolveLibraryFilePath(first.filePath)), { code: 'ENOENT' })
    assert.deepEqual(await readFile(resolveLibraryFilePath(second.filePath)), secondBytes)
  } finally {
    await conn.rollback(); await peer.rollback(); await peer.end(); await close()
  }
})

test('MySQL backup pins retired resource bytes until concurrent replacement and physical GC can safely finish', {
  skip: !process.env.MYSQL_TEST_PORT && '需要 MySQL 验证跨连接备份与物理 GC 租约', timeout: 30_000,
}, async () => {
  const { conn, connect, close } = await openDatabase()
  const peer = await connect()
  let continueBackup
  let exporting
  try {
    const source = await fixture(conn)
    const replacementBytes = Buffer.from('备份期间替换的新资源')
    const input = path.join(directory, `backup-replacement-${Date.now()}.bin`)
    await writeFile(input, replacementBytes)
    const replacement = await storeLibraryFileFromPath(input, { name: 'replacement.bin' })
    const reachedBinary = new Promise((resolve) => { continueBackup = { reached: resolve } })
    const gate = new Promise((resolve) => { continueBackup.resume = resolve })
    let paused = false
    const zip = path.join(directory, `concurrent-backup-${Date.now()}.zip`)
    exporting = createBackupZipFile(conn, zip, { createBackupData: (connection, options) => createBackupData(connection, {
      ...options, zipFiles: { ...options.zipFiles, addFile: async (...args) => {
        if (!paused) { paused = true; continueBackup.reached(); await gate }
        await options.zipFiles.addFile(...args)
      } },
    }) })
    await reachedBinary
    // 二进制阶段已经释放一致性快照，替换可提交，但最终 GC 必须尊重独立备份租约。
    await peer.beginTransaction()
    await peer.execute('SELECT id FROM library_files WHERE id = ? FOR UPDATE', [source.fileId])
    await peer.execute('UPDATE library_file_resources SET file_path = ?, file_size = ?, content_hash = ? WHERE file_id = ?',
      [replacement.filePath, replacement.size, replacement.sha256, source.fileId])
    await peer.commit()
    const [[database]] = await peer.query('SELECT DATABASE() AS name')
    // 另一进程被租约挡住后写入持久候选并退出；备份进程结束读取后仍能恢复该队列。
    await execute(process.execPath, ['--input-type=module', '-e', `
      const { createMysqlConnection } = await import(${JSON.stringify(new URL('../db/connection.mjs', import.meta.url).href)})
      const { removeUnreferencedLibraryFilePaths } = await import(${JSON.stringify(new URL('./library-file-backup.mjs', import.meta.url).href)})
      const conn = await createMysqlConnection({ driver: 'mysql', host: '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
        user: 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database: process.env.LIBRARY_GC_TEST_DATABASE })
      try { await removeUnreferencedLibraryFilePaths(conn, [process.env.LIBRARY_GC_TEST_PATH]) } finally { await conn.end() }
    `], { env: { ...process.env, LIBRARY_GC_TEST_DATABASE: database.name, LIBRARY_GC_TEST_PATH: source.dependency.filePath } })
    assert.deepEqual(await readFile(resolveLibraryFilePath(source.dependency.filePath)), source.dependencyContent)
    assert.ok((await readdir(path.join(directory, 'tmp/library-file-gc'))).some((name) => name.endsWith('.json')))
    continueBackup.resume()
    const saved = await exporting
    assert.equal(saved.backup.libraryFiles.files[0].resources[0].content_hash, source.dependency.sha256)
    await assert.rejects(readFile(resolveLibraryFilePath(source.dependency.filePath)), { code: 'ENOENT' })
    assert.deepEqual((await readdir(path.join(directory, 'tmp/library-file-gc'))).filter((name) => name.endsWith('.json')), [])
    await restoreBackupZipFile(conn, zip, { restoreBackupData })
    const [[resource]] = await conn.query('SELECT * FROM library_file_resources')
    assert.deepEqual(await readFile(resolveLibraryFilePath(resource.file_path)), source.dependencyContent)
  } finally {
    continueBackup?.resume?.()
    await exporting?.catch(() => undefined)
    await conn.rollback(); await peer.rollback(); await peer.end(); await close()
  }
})