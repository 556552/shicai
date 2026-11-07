import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'

const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-preset-rules-'))
process.env.APP_DATA_DIR = directory
after(() => rm(directory, { recursive: true, force: true }))
const { SqliteConnection } = await import('../db/sqlite.mjs')
const { runSchemaMigrations, validateSchemaMigrationImplementations } = await import('../db/migrations.mjs')
const { SCHEMA_MIGRATIONS } = await import('./schema.mjs')
const { createServerCommandContext } = await import('./core.mjs')
const { createHistoryRepository } = await import('../domain/history.repository.mjs')
const { createBackupData } = await import('./backup-create.mjs')
const { restoreBackupData } = await import('./backup-restore.mjs')
const { loadPresets } = await import('./app-data.mjs')
const { validateCommandPayload } = await import('../../shared/commandSchemas.mjs')

test('legacy presets migrate intact; complete rule presets persist and remap every source reference through backup', async (t) => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  validateSchemaMigrationImplementations(SCHEMA_MIGRATIONS)
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS.filter((migration) => migration.version < 88))
  await conn.execute("INSERT INTO generation_presets (name, count_requested, allow_repeat, output_format, output_template, include_index) VALUES ('旧预设', 100, 1, 'lines', '', 1)")
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  assert.equal((await loadPresets(conn))[0].ruleSnapshot, null)
  const insert = async (sql, values) => Number((await conn.execute(sql, values))[0].insertId)
  const categoryId = await insert('INSERT INTO material_categories (id, name) VALUES (?, ?)', [101, '测试大类'])
  const libraryId = await insert('INSERT INTO material_groups (id, name, category_id, content_mode) VALUES (?, ?, ?, ?)', [201, '大素材库', categoryId, 'modules'])
  const groupId = await insert('INSERT INTO material_groups (id, name, category_id, parent_group_id) VALUES (?, ?, ?, ?)', [301, '小素材库', categoryId, libraryId])
  const itemId = await insert('INSERT INTO material_items (id, group_id, value) VALUES (?, ?, ?)', [401, groupId, '测试素材'])
  const sourceScope = { kind: 'custom', groupIds: [groupId], itemSelection: { mode: 'selected', itemIds: [itemId] },
    selectionPath: { categoryId, libraryId, moduleId: groupId, libraryCandidateIds: [libraryId], moduleCandidateIds: [groupId] } }
  const ruleSnapshot = { countRequested: 100, allowRepeat: true, includeIndex: true, outputFormat: 'lines', outputTemplate: '{value}',
    groupId, sourceScope, randomSeed: 'backup-seed', randomWeightMode: 'groupRatio', useMixedGroups: true,
    activeMixedGroupIds: [groupId], groupRatios: { [groupId]: 2 }, randomGroupQuotas: { [groupId]: 3 },
    excludePreviousResult: true, randomExcludeScope: 'both', randomTagFilter: '测试', randomTagQuotaText: '测试=2',
    randomCustomFieldFilterText: '颜色=红色', randomCustomFieldQuotaText: '颜色=红色:2', recentHistoryExcludeCount: 4,
    randomFairnessConfig: { mode: 'off', cooldownRounds: 2 } }
  const commands = createHistoryRepository({ ...createServerCommandContext(), withConfiguredConn: (run) => run(conn),
    appData: async () => ({ presets: await loadPresets(conn) }) })
  const payload = validateCommandPayload('save_preset', { name: '完整预设', ...ruleSnapshot, ruleSnapshot })
  await commands.save_preset(payload)
  assert.deepEqual((await loadPresets(conn)).find((preset) => preset.name === '完整预设').ruleSnapshot, ruleSnapshot)
  const backup = await createBackupData(conn, { assetMode: 'omit' })
  const saved = backup.presets.find((preset) => preset.name === '完整预设')
  assert.deepEqual(saved.ruleSnapshot.sourceScope.itemSelection, { mode: 'selected', itemBackupIds: [`item-${itemId}`] })
  await restoreBackupData(conn, backup)
  const restored = (await loadPresets(conn)).find((preset) => preset.name === '完整预设')
  const [[group]] = await conn.query('SELECT id, parent_group_id, category_id FROM material_groups WHERE name = ?', ['小素材库'])
  const [[item]] = await conn.query('SELECT id FROM material_items WHERE value = ?', ['测试素材'])
  const restoredGroupId = Number(group.id)
  assert.notEqual(restoredGroupId, groupId)
  assert.equal(restored.ruleSnapshot.groupId, restoredGroupId)
  assert.deepEqual(restored.ruleSnapshot.activeMixedGroupIds, [restoredGroupId])
  assert.deepEqual(restored.ruleSnapshot.groupRatios, { [restoredGroupId]: 2 })
  assert.deepEqual(restored.ruleSnapshot.randomGroupQuotas, { [restoredGroupId]: 3 })
  assert.deepEqual(restored.ruleSnapshot.sourceScope, restored.sourceScope)
  assert.deepEqual(restored.sourceScope.groupIds, [restoredGroupId])
  assert.deepEqual(restored.sourceScope.itemSelection, { mode: 'selected', itemIds: [Number(item.id)] })
  assert.equal(restored.sourceScope.selectionPath.libraryId, Number(group.parent_group_id))
  assert.equal(restored.sourceScope.selectionPath.categoryId, Number(group.category_id))
  assert.deepEqual(restored.sourceScope.selectionPath.moduleCandidateIds, [restoredGroupId])
  for (const field of ['randomSeed', 'randomWeightMode', 'randomExcludeScope', 'randomTagFilter', 'randomTagQuotaText',
    'randomCustomFieldFilterText', 'randomCustomFieldQuotaText', 'recentHistoryExcludeCount', 'randomFairnessConfig']) {
    assert.deepEqual(restored.ruleSnapshot[field], ruleSnapshot[field])
  }
})