import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { after } from 'node:test'

const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-library-file-hierarchy-'))
process.env.APP_DATA_DIR = directory
after(() => rm(directory, { recursive: true, force: true }))
const { SqliteConnection } = await import('../db/sqlite.mjs')
const { runSchemaMigrations } = await import('../db/migrations.mjs')
const { SCHEMA_MIGRATIONS } = await import('./schema.mjs')
const { createBackupData } = await import('./backup-create.mjs')
const { restoreBackupData } = await import('./backup-restore.mjs')
const { restoreRecycleEntry } = await import('./recycle-bin.mjs')

async function setup(t) {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const insertGroup = async (name, parentId = null) => Number((await conn.execute(
    'INSERT INTO material_groups (name, parent_group_id, content_mode) VALUES (?, ?, ?)',
    [name, parentId, parentId == null ? 'modules' : 'direct'],
  ))[0].insertId)
  const addFile = async (groupId, name) => {
    const storedPath = `uploads/library-files/${randomUUID()}/original.txt`
    const content = Buffer.from(name)
    await mkdir(path.dirname(path.join(directory, storedPath)), { recursive: true })
    await writeFile(path.join(directory, storedPath), content)
    await conn.execute(`INSERT INTO library_files
      (group_id, file_name, relative_path, mime_type, file_size, content_hash, file_path, preview_kind, preview_status)
      VALUES (?, ?, ?, 'text/plain', ?, ?, ?, 'text', 'ready')`,
    [groupId, name, name, content.length, createHash('sha256').update(content).digest('hex'), storedPath])
  }
  return { conn, insertGroup, addFile }
}

test('restoring a metadata backup preserves originals under their own same-named child libraries', async (t) => {
  const { conn, insertGroup, addFile } = await setup(t)
  const firstParent = await insertGroup('课程甲')
  const secondParent = await insertGroup('课程乙')
  const first = await insertGroup('章节', firstParent)
  const second = await insertGroup('章节', secondParent)
  await addFile(first, '甲原件.txt')
  await addFile(second, '乙原件.txt')
  await restoreBackupData(conn, await createBackupData(conn, { assetMode: 'omit' }))

  const [files] = await conn.query(`SELECT g.id AS group_id, p.name AS parent_name, g.name AS child_name, f.file_name, f.file_path
    FROM library_files f JOIN material_groups g ON g.id = f.group_id JOIN material_groups p ON p.id = g.parent_group_id ORDER BY f.id`)
  assert.deepEqual(files.map((file) => [file.parent_name, file.child_name, file.file_name]), [
    ['课程甲', '章节', '甲原件.txt'], ['课程乙', '章节', '乙原件.txt'],
  ])
  assert.notEqual(Number(files[0].group_id), first)
  for (const file of files) assert.equal(await readFile(path.join(directory, file.file_path), 'utf8'), file.file_name)
})

test('complete backup restores a recycled file owner and its parent together', async (t) => {
  const { conn, insertGroup, addFile } = await setup(t)
  const parent = await insertGroup('回收课程')
  const child = await insertGroup('回收章节', parent)
  await addFile(child, '可恢复原件.txt')
  await conn.execute('UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP WHERE id IN (?, ?)', [parent, child])
  await conn.execute('UPDATE material_groups SET deleted_with_parent_id = ? WHERE id = ?', [parent, child])
  const backup = await createBackupData(conn, { assetMode: 'base64' })
  assert.equal(backup.groups.some((group) => group.name === '回收课程' || group.name === '回收章节'), false)
  await restoreBackupData(conn, backup)

  const [[file]] = await conn.query(`SELECT p.id AS parent_id, p.name AS parent_name, p.content_mode, p.deleted_at AS parent_deleted,
      g.name AS child_name, g.deleted_at AS child_deleted, g.deleted_with_parent_id, f.file_path
    FROM library_files f JOIN material_groups g ON g.id = f.group_id JOIN material_groups p ON p.id = g.parent_group_id`)
  assert.deepEqual([file.parent_name, file.child_name, file.content_mode], ['回收课程', '回收章节', 'modules'])
  assert.ok(file.parent_deleted && file.child_deleted)
  assert.equal(Number(file.deleted_with_parent_id), Number(file.parent_id))
  assert.equal(await restoreRecycleEntry(conn, 'material_group', file.parent_id), 2)
  assert.equal(await readFile(path.join(directory, file.file_path), 'utf8'), '可恢复原件.txt')
})

test('legacy complete backups still resolve a child file owner by backup ID', async (t) => {
  const { conn, insertGroup, addFile } = await setup(t)
  const parent = await insertGroup('旧备份课程')
  await addFile(await insertGroup('旧备份章节', parent), '旧备份原件.txt')
  const backup = await createBackupData(conn, { assetMode: 'base64' })
  // 旧文件清单仅存直接有原件的库，父链来自同份备份的素材清单。
  backup.libraryFiles.groups = [{ backupId: backup.libraryFiles.files[0].groupBackupId, name: '旧备份章节' }]
  await restoreBackupData(conn, backup)
  const [[file]] = await conn.query(`SELECT p.name AS parent_name, f.file_path FROM library_files f
    JOIN material_groups g ON g.id = f.group_id JOIN material_groups p ON p.id = g.parent_group_id`)
  assert.equal(file.parent_name, '旧备份课程')
  assert.equal(await readFile(path.join(directory, file.file_path), 'utf8'), '旧备份原件.txt')
})