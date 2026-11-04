import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'

const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-source-reference-backup-'))
process.env.APP_DATA_DIR = directory
after(() => rm(directory, { recursive: true, force: true }))
const { SqliteConnection } = await import('../db/sqlite.mjs')
const { runSchemaMigrations } = await import('../db/migrations.mjs')
const { SCHEMA_MIGRATIONS } = await import('./schema.mjs')
const { createServerCommandContext } = await import('./core.mjs')
const { createRandomRepository } = await import('../domain/random.repository.mjs')
const { createBackupData } = await import('./backup-create.mjs')
const { restoreBackupData } = await import('./backup-restore.mjs')
const { loadSettings, saveSettingsToDb } = await import('../db/settings.mjs')

test('a moved module with a deleted original parent remains blocked after backup while history stays readable', async (t) => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const insert = async (sql, params) => Number((await conn.execute(sql, params))[0].insertId)
  const oldParent = await insert('INSERT INTO material_groups (name, content_mode) VALUES (?, ?)', ['旧父库', 'modules'])
  const newParent = await insert('INSERT INTO material_groups (name, content_mode) VALUES (?, ?)', ['新父库', 'modules'])
  const moduleId = await insert('INSERT INTO material_groups (name, parent_group_id) VALUES (?, ?)', ['仍然存在的模块', oldParent])
  await insert('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [moduleId, '仍然存在的素材'])
  const source = { kind: 'group', groupId: moduleId, categoryId: null, itemSelection: { mode: 'all' },
    selectionPath: { categoryId: null, libraryId: oldParent, moduleId, librarySeed: 'original-library' } }
  await saveSettingsToDb(conn, { ...(await loadSettings(conn)), defaultGroupId: moduleId, generationSourceScope: source })
  await conn.execute(`INSERT INTO generation_presets (name, count_requested, allow_repeat, output_format, output_template, include_index, source_scope_json)
    VALUES (?, 1, 0, 'lines', '', 0, ?)`, ['保留旧范围', JSON.stringify(source)])
  await conn.execute(`INSERT INTO generation_history (group_id, count_requested, allow_repeat, output_format, include_index, result, rule_snapshot)
    VALUES (?, 1, 0, 'lines', 0, ?, ?)`, [moduleId, '仍可查看的历史结果', JSON.stringify({ groupId: moduleId, sourceScope: source })])
  await conn.execute('UPDATE material_groups SET parent_group_id = ? WHERE id = ?', [newParent, moduleId])
  await conn.execute('UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [oldParent])
  const backup = await createBackupData(conn, { assetMode: 'omit' })
  assert.deepEqual(backup.settings.generationSourceScope.itemSelection, { mode: 'selected', itemBackupIds: [] })
  assert.equal(backup.groups.some((group) => group.name === '旧父库'), false)
  await restoreBackupData(conn, backup)
  const settings = await loadSettings(conn)
  const [[module]] = await conn.query('SELECT id, parent_group_id FROM material_groups WHERE name = ?', ['仍然存在的模块'])
  const [[parent]] = await conn.query('SELECT id FROM material_groups WHERE name = ?', ['新父库'])
  assert.equal(Number(module.parent_group_id), Number(parent.id))
  const [[preset]] = await conn.query('SELECT source_scope_json FROM generation_presets WHERE name = ?', ['保留旧范围'])
  const [[history]] = await conn.query('SELECT result, rule_snapshot FROM generation_history')
  assert.equal(history.result, '仍可查看的历史结果')
  const commands = createRandomRepository({ ...createServerCommandContext(),
    withConfiguredConn: (run) => run(conn), withConfiguredReadConn: (run) => run(conn) })
  for (const scope of [settings.generationSourceScope, JSON.parse(preset.source_scope_json), JSON.parse(history.rule_snapshot).sourceScope]) {
    assert.deepEqual(scope.itemSelection, { mode: 'selected', itemIds: [] })
    await assert.rejects(commands.generate_random_selection({ source: scope, rule: { count: 1, allowRepeat: false } }))
  }
  const fresh = await commands.generate_random_selection({ source: { kind: 'group', groupId: Number(module.id) }, rule: { count: 1, allowRepeat: false } })
  assert.equal(fresh.values[0], '仍然存在的素材')
})