import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createMaterialsRepository } from '../domain/materials.repository.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { parseJsonObject } from '../utils/json.mjs'
import { nonEmptyName } from '../utils/names.mjs'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import { loadGroups } from './app-data.mjs'
import { assertBackupSourceBudget } from './backup-budget.mjs'
import { createBackupData } from './backup-create.mjs'
import { restoreBackupData } from './backup-restore.mjs'
import { MAX_BACKUP_SOURCE_BYTES } from './config.mjs'
import { loadBackupLibraryFileRows, restoreLibraryFileRows } from './library-file-backup.mjs'
import { loadObjectVersionSnapshot, restoreObjectVersionSnapshot } from './object-versions.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

// 真实迁移与SQL行为验证；生产SQL另由 check:mysql-sql 门禁核对。
async function database(t) {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  return conn
}

function repository(conn) {
  return createMaterialsRepository({
    actorLabel: () => 'test',
    appData: async (activeGroupId) => ({ activeGroupId, groups: await loadGroups(conn, { includeDisplayFeedback: false }) }),
    groupExists: async (_conn, id) => Number((await conn.execute('SELECT COUNT(*) AS count FROM material_groups WHERE id = ?', [id]))[0][0].count) > 0,
    nonEmptyName,
    parseJsonObject,
    sourceDeviceLabel: () => 'test',
    syncMaterialGroupTags: async () => undefined,
    withConfiguredConn: async (handler) => handler(conn),
    writeDataVersion: async () => undefined,
    writeOperationJournal: async () => undefined,
  })
}

test('group descriptions are optional, trimmed and bounded without losing explicit clearing', () => {
  for (const command of ['create_group', 'rename_group']) {
    const payload = { id: 1, name: '素材库' }
    assert.equal(validateCommandPayload(command, payload).description, undefined)
    assert.equal(validateCommandPayload(command, { ...payload, description: null }).description, undefined)
    assert.equal(validateCommandPayload(command, { ...payload, description: '  用途\n与来源  ' }).description, '用途\n与来源')
    assert.equal(validateCommandPayload(command, { ...payload, description: '  ' }).description, '')
    assert.throws(() => validateCommandPayload(command, { ...payload, description: '字'.repeat(2001) }), /素材库说明.*过长/)
  }
})

test('group create, load, rename and copy persist descriptions and keep legacy rename behavior', async (t) => {
  const conn = await database(t)
  const commands = repository(conn)
  const created = await commands.create_group({ name: '资料', description: ' 用途\n与来源 ' }, {})
  const id = created.data.activeGroupId
  assert.equal(created.data.groups.find((group) => group.id === id).description, '用途\n与来源')
  for (const extra of [{}, { description: undefined }, { description: null }]) {
    await commands.rename_group({ id, name: '资料新名', ...extra }, {})
    assert.equal((await loadObjectVersionSnapshot(conn, 'material_group', id)).description, '用途\n与来源')
  }
  const copied = await commands.copy_group({ id, name: '资料副本' }, {})
  assert.equal(copied.data.groups.find((group) => group.id === copied.data.activeGroupId).description, '用途\n与来源')
  await commands.rename_group({ id, name: '资料新名', description: '' }, {})
  const [[cleared]] = await conn.execute('SELECT description FROM material_groups WHERE id = ?', [id])
  assert.equal(cleared.description, null)
  const legacy = await commands.create_group({ name: '旧调用' }, {})
  assert.equal(legacy.data.groups.find((group) => group.name === '旧调用').description, '')
})

test('group version restore includes descriptions and legacy snapshots preserve the existing description', async (t) => {
  const conn = await database(t)
  const [result] = await conn.execute('INSERT INTO material_groups (name, description) VALUES (?, ?)', ['资料', '原始说明'])
  const id = Number(result.insertId)
  const version = { target_type: 'material_group', target_id: id }
  const snapshot = await loadObjectVersionSnapshot(conn, 'material_group', id)
  await conn.execute('UPDATE material_groups SET description = ? WHERE id = ?', ['新说明', id])
  assert.equal((await restoreObjectVersionSnapshot(conn, version, snapshot, {})).after.description, '原始说明')
  const legacySnapshot = { ...snapshot }
  delete legacySnapshot.description
  await conn.execute('UPDATE material_groups SET description = ? WHERE id = ?', ['仍应保留', id])
  assert.equal((await restoreObjectVersionSnapshot(conn, version, legacySnapshot, {})).after.description, '仍应保留')
  assert.equal((await restoreObjectVersionSnapshot(conn, version, { ...snapshot, description: '' }, {})).after.description, '')
})

test('backup round trip retains descriptions and old backups restore with an empty description', async (t) => {
  const conn = await database(t)
  await conn.execute('INSERT INTO material_groups (name, description) VALUES (?, ?)', ['资料', '用途\n与来源'])
  const backup = JSON.parse(JSON.stringify(await createBackupData(conn, { assetMode: 'omit' })))
  assert.equal(backup.groups.find((group) => group.name === '资料').description, '用途\n与来源')
  await restoreBackupData(conn, backup)
  assert.equal((await loadGroups(conn, { includeDisplayFeedback: false })).find((group) => group.name === '资料').description, '用途\n与来源')
  await restoreBackupData(conn, { version: 11, groups: [{ name: '旧版资料', items: [] }] })
  assert.equal((await loadGroups(conn, { includeDisplayFeedback: false }))[0].description, '')
})

test('file-owned deleted group metadata retains its description through backup loading and restore', async (t) => {
  const conn = await database(t)
  const [result] = await conn.execute('INSERT INTO material_groups (name, description, deleted_at) VALUES (?, ?, CURRENT_TIMESTAMP)', ['已删除资料', '保留原件归属说明'])
  await conn.execute(`INSERT INTO library_files (group_id, file_name, relative_path, mime_type, content_hash, file_path)
    VALUES (?, ?, ?, ?, ?, ?)`, [result.insertId, 'note.txt', 'note.txt', 'text/plain', 'a'.repeat(64), 'fixture/note.txt'])
  const rows = await loadBackupLibraryFileRows(conn)
  assert.equal(rows.groups[0].description, '保留原件归属说明')
  await conn.query('DELETE FROM library_files')
  await conn.query('DELETE FROM material_groups')
  await restoreLibraryFileRows(conn, { groups: rows.groups, files: [] }, new Map())
  const [[restored]] = await conn.query('SELECT description, deleted_at FROM material_groups')
  assert.equal(restored.description, '保留原件归属说明')
  assert.ok(restored.deleted_at)
})

test('backup source budget includes description bytes for live groups and recycled file ancestors', async (t) => {
  const conn = await database(t)
  const description = '字'.repeat(2000)
  const groupCount = Math.ceil(MAX_BACKUP_SOURCE_BYTES / Buffer.byteLength(description)) + 1
  for (let offset = 0; offset < groupCount; offset += 200) {
    await conn.query('INSERT INTO material_groups (name, description) VALUES ?', [
      Array.from({ length: Math.min(200, groupCount - offset) }, (_, index) => [`预算-${offset + index}`, description]),
    ])
  }
  await assert.rejects(assertBackupSourceBudget(conn, 'omit'), /备份文本与结构数据超过/)
  await conn.query("UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP, content_mode = 'modules'")
  await assertBackupSourceBudget(conn, 'omit')
  await conn.query(`INSERT INTO material_groups (name, parent_group_id, deleted_at)
    SELECT '子库', id, CURRENT_TIMESTAMP FROM material_groups WHERE parent_group_id IS NULL`)
  await conn.query(`INSERT INTO library_files (group_id, file_name, relative_path, mime_type, content_hash, file_path)
    SELECT id, 'note.txt', 'note.txt', 'text/plain', ?, 'fixture/note.txt' FROM material_groups WHERE parent_group_id IS NOT NULL`, ['a'.repeat(64)])
  await assertBackupSourceBudget(conn, 'omit')
  await assert.rejects(assertBackupSourceBudget(conn, 'base64'), /备份文本与结构数据超过/)
})