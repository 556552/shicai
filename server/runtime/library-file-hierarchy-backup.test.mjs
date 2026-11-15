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
  const insertGroup = async (name, parentId = null, mode = parentId == null ? 'modules' : 'direct', categoryId = null) => Number((await conn.execute(
    'INSERT INTO material_groups (name, parent_group_id, content_mode, category_id) VALUES (?, ?, ?, ?)',
    [name, parentId, mode, categoryId],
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

test('deep mixed backup restores own content and file ownership from shuffled manifests', async (t) => {
  const { conn, insertGroup, addFile } = await setup(t)
  const root = await insertGroup('多层根库', null, 'mixed')
  const branch = await insertGroup('多层目录库', root, 'modules')
  const middle = await insertGroup('多层混合库', branch, 'mixed')
  const leaf = await insertGroup('多层末端库', middle)
  await addFile(root, '根原件.txt')
  await addFile(leaf, '末端原件.txt')
  await conn.query('INSERT INTO material_items (group_id, value) VALUES ?', [[[root, '根素材'], [middle, '中层素材'], [leaf, '末层素材']]])
  const backup = await createBackupData(conn, { assetMode: 'base64' })
  assert.equal(backup.materialHierarchyVersion, 2)
  assert.equal(backup.libraryFiles.groups.filter((group) => group.name.startsWith('多层')).length, 4)
  backup.groups.reverse(); backup.libraryFiles.groups.reverse()
  await restoreBackupData(conn, backup)
  const [groups] = await conn.query("SELECT id, parent_group_id, content_mode, name FROM material_groups WHERE name LIKE '多层%' ORDER BY id")
  assert.deepEqual(groups.map((group) => group.content_mode), ['mixed', 'modules', 'mixed', 'direct'])
  assert.deepEqual(groups.slice(1).map((group) => Number(group.parent_group_id)), groups.slice(0, 3).map((group) => Number(group.id)))
  const [items] = await conn.query("SELECT g.name, i.value FROM material_items i JOIN material_groups g ON g.id = i.group_id ORDER BY i.id")
  assert.deepEqual(items.map((item) => [item.name, item.value]), [['多层根库', '根素材'], ['多层混合库', '中层素材'], ['多层末端库', '末层素材']])
  const [files] = await conn.query('SELECT g.name, f.file_path, f.file_name FROM library_files f JOIN material_groups g ON g.id = f.group_id ORDER BY f.id')
  assert.deepEqual(files.map((file) => file.name), ['多层根库', '多层末端库'])
  for (const file of files) assert.equal(await readFile(path.join(directory, file.file_path), 'utf8'), file.file_name)
})

test('deep recycled file owner retains the actual ancestor deletion origin across backup', async (t) => {
  const { conn, insertGroup, addFile } = await setup(t)
  const root = await insertGroup('删除来源根库', null, 'mixed')
  const middle = await insertGroup('删除来源中层', root, 'modules')
  const leaf = await insertGroup('删除来源末层', middle)
  const independent = await insertGroup('之前独立删除', middle)
  await addFile(leaf, '级联原件.txt')
  await addFile(independent, '独立原件.txt')
  await conn.execute('UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP WHERE id IN (?, ?, ?, ?)', [root, middle, leaf, independent])
  await conn.execute('UPDATE material_groups SET deleted_with_parent_id = ? WHERE id IN (?, ?)', [root, middle, leaf])
  const backup = await createBackupData(conn, { assetMode: 'base64' })
  backup.libraryFiles.groups.reverse()
  await restoreBackupData(conn, backup)
  const [groups] = await conn.query("SELECT id, name, parent_group_id, deleted_with_parent_id FROM material_groups WHERE name IN ('删除来源根库', '删除来源中层', '删除来源末层', '之前独立删除')")
  const byName = new Map(groups.map((group) => [group.name, group]))
  const restoredRoot = Number(byName.get('删除来源根库').id)
  assert.equal(Number(byName.get('删除来源末层').deleted_with_parent_id), restoredRoot)
  assert.notEqual(Number(byName.get('删除来源末层').parent_group_id), restoredRoot)
  assert.equal(await restoreRecycleEntry(conn, 'material_group', restoredRoot), 3)
  const [[prior]] = await conn.execute('SELECT deleted_at FROM material_groups WHERE id = ?', [byName.get('之前独立删除').id])
  assert.ok(prior.deleted_at)
})

for (const assetMode of ['omit', 'base64']) test(`${assetMode} backup keeps same-named libraries and originals within their category paths`, async (t) => {
  const { conn, insertGroup, addFile } = await setup(t)
  const categoryIds = []
  for (const directoryName of ['目录甲', '目录乙']) {
    const [parent] = await conn.execute('INSERT INTO material_categories (name) VALUES (?)', [directoryName])
    const [category] = await conn.execute('INSERT INTO material_categories (name, parent_id) VALUES (?, ?)', [`${directoryName}下级`, parent.insertId])
    categoryIds.push(Number(category.insertId))
  }
  for (const [index, categoryId] of [...categoryIds, null].entries()) {
    const root = await insertGroup('同名资料', null, 'mixed', categoryId)
    const child = await insertGroup('同名资料', root)
    for (const [level, groupId] of [['根', root], ['子', child]]) {
      const label = `${index}-${level}`
      await conn.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [groupId, label])
      await addFile(groupId, `${label}.txt`)
    }
  }
  const backup = await createBackupData(conn, { assetMode })
  backup.groups.reverse()
  backup.libraryFiles.groups.reverse()
  await restoreBackupData(conn, backup)
  const [rows] = await conn.query(`SELECT directory.name AS directory_name, category.name AS category_name,
      g.name, g.parent_group_id, i.value, f.file_name, f.file_path
    FROM material_groups g JOIN material_items i ON i.group_id = g.id
    JOIN material_groups root ON root.id = COALESCE(g.parent_group_id, g.id)
    LEFT JOIN material_categories category ON category.id = root.category_id
    LEFT JOIN material_categories directory ON directory.id = category.parent_id
    LEFT JOIN library_files f ON f.group_id = g.id ORDER BY i.value`)
  assert.equal(rows.length, 6)
  for (const row of rows) {
    const [index, level] = row.value.split('-')
    assert.equal(row.name, '同名资料')
    assert.equal(row.directory_name, ['目录甲', '目录乙', null][Number(index)])
    assert.equal(row.category_name, ['目录甲下级', '目录乙下级', null][Number(index)])
    assert.equal(row.parent_group_id == null, level === '根')
    assert.equal(row.file_name, `${row.value}.txt`)
    assert.equal(await readFile(path.join(directory, row.file_path), 'utf8'), row.file_name)
  }
})