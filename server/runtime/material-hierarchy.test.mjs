import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createMysqlConnection } from '../db/connection.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { runSchemaMigrations, validateSchemaMigrationImplementations } from '../db/migrations.mjs'
import { DEFAULT_SETTINGS, loadSettings, saveSettingsToDb } from '../db/settings.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { createMaterialsRepository } from '../domain/materials.repository.mjs'
import { parseJsonObject } from '../utils/json.mjs'
import { lockMaterialContentGroups } from './material-hierarchy.mjs'
import { createMaterialGroupHierarchyCommands } from './material-group-hierarchy-commands.mjs'
import { assertMaterialLeafGroup, projectMaterialGroupHierarchy } from './material-hierarchy.mjs'
import { groupExists, loadItemsForGroups, loadMaterialPage } from './material-helpers.mjs'
import { loadGroups, loadMaterialCategories } from './app-data.mjs'
import { restoreRecycleEntry } from './recycle-bin.mjs'
import { smartViewWhereClause } from './smart-views.mjs'

async function harness(connection = null) {
  const conn = connection ?? new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const versions = []
  const commands = createMaterialGroupHierarchyCommands({
    actorLabel: () => 'test', sourceDeviceLabel: () => 'test',
    appData: async () => ({ groups: await loadGroups(conn, { includeDisplayFeedback: false }) }),
    loadSettings, saveSettingsToDb, DEFAULT_SETTINGS,
    nonEmptyName: (value) => { if (!value.trim()) throw new Error('名称不能为空'); return value.trim() },
    syncItemTagsBatch: async () => undefined,
    withConfiguredConn: (handler) => handler(conn),
    writeDataVersion: async (...args) => { versions.push(args) }, writeOperationJournal: async () => undefined,
  })
  const create = async (name, options = {}) => (await commands.create_group({ name, ...options }, {})).groupId
  return { conn, commands, create, versions }
}

test('hierarchy migration preserves existing library IDs, content and direct mode', async () => {
  validateSchemaMigrationImplementations(SCHEMA_MIGRATIONS)
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS.filter((migration) => migration.version < 87))
    const [created] = await conn.execute("INSERT INTO material_groups (name) VALUES ('原有素材库')")
    await conn.execute("INSERT INTO material_items (group_id, value) VALUES (?, '原有正文')", [created.insertId])
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    const [[group]] = await conn.execute('SELECT * FROM material_groups WHERE id = ?', [created.insertId])
    assert.equal(group.parent_group_id, null)
    assert.equal(group.content_mode, 'direct')
    assert.equal(await groupExists(conn, created.insertId), true)
    assert.equal((await loadItemsForGroups(conn, [created.insertId]))[0].value, '原有正文')
  } finally { await conn.end() }
})

test('library names are sibling scoped and nested containers reject cycles and direct content writes', async () => {
  const { conn, commands, create } = await harness()
  try {
    const parent = await create('课程甲', { contentMode: 'modules' })
    const other = await create('课程乙', { contentMode: 'modules' })
    const module = await create('定义', { parentGroupId: parent })
    await create('定义', { parentGroupId: other })
    await assert.rejects(create('定义', { parentGroupId: parent }), /名称已存在/)
    await assert.rejects(create('嵌套', { parentGroupId: module }), /父库/)
    const nested = await create('容器嵌套', { parentGroupId: parent, contentMode: 'modules' })
    await commands.move_material_group({ id: parent, parentGroupId: other }, {})
    await assert.rejects(commands.move_material_group({ id: other, parentGroupId: nested }, {}), /自身的子素材库/)
    await assert.rejects(commands.move_material_group({ id: module, parentGroupId: module }, {}), /自身/)
    assert.equal(await groupExists(conn, parent), false)
    assert.equal(await groupExists(conn, module), true)
    await assert.rejects(assertMaterialLeafGroup(conn, parent), /先选择具体模块/)
  } finally { await conn.end() }
})

test('parent archive hides descendants from catalog, pages, collections and smart views without unarchiving modules', async () => {
  const { conn, commands, create } = await harness()
  try {
    const parent = await create('归档课程', { contentMode: 'modules' })
    const active = await create('当前模块', { parentGroupId: parent })
    const archived = await create('原已归档模块', { parentGroupId: parent })
    await conn.query('INSERT INTO material_items (group_id, value) VALUES ?', [[[active, '正文甲'], [archived, '正文乙']]])
    await commands.archive_group({ id: archived }, {})
    assert.equal((await loadItemsForGroups(conn, [active])).length, 1)
    await commands.archive_group({ id: parent }, {})
    assert.equal(await groupExists(conn, active), false)
    assert.equal((await loadMaterialPage(conn, { groupId: active })).total, 0)
    assert.deepEqual(await loadItemsForGroups(conn, [active]), [])
    assert.equal((await loadGroups(conn, { includeDisplayFeedback: false })).some((group) => group.id === active), false)
    const where = smartViewWhereClause({ groupIds: [active] })
    const [[count]] = await conn.query(`SELECT COUNT(*) AS total FROM material_items i WHERE ${where.sql}`, where.params)
    assert.equal(count.total, 0)
    await assert.rejects(commands.archive_group({ id: archived, archived: false }, {}), /父库/)
    await commands.archive_group({ id: parent, archived: false }, {})
    assert.equal(await groupExists(conn, active), true)
    assert.equal(await groupExists(conn, archived), false)
  } finally { await conn.end() }
})

test('removing the default library only writes the default setting', async () => {
  const { conn, commands, create } = await harness()
  try {
    const parent = await create('默认模块的父库', { contentMode: 'modules' })
    const module = await create('默认模块', { parentGroupId: parent })
    const other = await create('待删除的普通库')
    const order = [other, parent, module]
    await saveSettingsToDb(conn, { ...DEFAULT_SETTINGS, defaultGroupId: module, materialGroupOrderIds: order })
    // 捕捉全量设置回写，即使此轮没有另一连接提交不同值。
    await conn.query(`CREATE TRIGGER protect_other_settings BEFORE UPDATE ON app_settings
      WHEN OLD.setting_key <> 'default_group_id' BEGIN SELECT RAISE(ABORT, 'unexpected setting update'); END`)
    await commands.archive_group({ id: parent }, {})
    const afterArchive = await loadSettings(conn)
    assert.equal(afterArchive.defaultGroupId, 1)
    assert.deepEqual(afterArchive.materialGroupOrderIds, order)
    await conn.execute("UPDATE app_settings SET setting_value = ? WHERE setting_key = 'default_group_id'", [String(other)])
    await commands.delete_group({ id: other }, {})
    const afterDelete = await loadSettings(conn)
    assert.equal(afterDelete.defaultGroupId, 1)
    assert.deepEqual(afterDelete.materialGroupOrderIds, order)
  } finally { await conn.end() }
})

test('moving existing libraries retains material IDs and category aggregation counts roots once', async () => {
  const { conn, commands, create, versions } = await harness()
  try {
    const [category] = await conn.execute("INSERT INTO material_categories (name) VALUES ('课程分类')")
    const categoryId = Number(category.insertId)
    const parent = await create('模块课程', { categoryId, contentMode: 'modules' })
    const plain = await create('原有普通库')
    const [inserted] = await conn.execute("INSERT INTO material_items (group_id, value) VALUES (?, '保留正文')", [plain])
    await commands.move_material_group({ id: plain, parentGroupId: parent }, {})
    const [[item]] = await conn.execute('SELECT id, group_id FROM material_items WHERE id = ?', [inserted.insertId])
    assert.equal(item.group_id, plain)
    let groups = await loadGroups(conn, { includeDisplayFeedback: false })
    assert.equal(groups.find((group) => group.id === plain).categoryId, categoryId)
    assert.equal(groups.find((group) => group.id === parent).aggregateItemCount, 1)
    assert.equal(groups.find((group) => group.id === parent).moduleCount, 1)
    const categories = await loadMaterialCategories(conn, groups)
    assert.equal(categories.find((entry) => entry.id === categoryId).directGroupCount, 1)
    assert.equal(categories.find((entry) => entry.id === categoryId).directItemCount, 1)
    assert.equal(versions.findLast((entry) => entry[3] === 'move_material_group')[5].parentGroupId, parent)
    await commands.move_material_group({ id: plain, parentGroupId: null, categoryId }, {})
    groups = await loadGroups(conn, { includeDisplayFeedback: false })
    assert.equal(groups.find((group) => group.id === plain).parentGroupId, null)
    assert.equal(groups.find((group) => group.id === plain).itemCount, 1)
    await commands.move_material_group({ id: plain, parentGroupId: null, categoryId: null }, {})
    const [[unclassified]] = await conn.execute('SELECT category_id FROM material_groups WHERE id = ?', [plain])
    assert.equal(unclassified.category_id, null)
    const projected = projectMaterialGroupHierarchy([{ id: 1, categoryId: null, contentMode: 'modules', itemCount: 0 }, { id: 2, parentGroupId: 1, categoryId: 99, itemCount: 1 }])
    assert.equal(projected[1].categoryId, null)
  } finally { await conn.end() }
})

test('parent delete and restore preserve the tree and previously deleted modules stay deleted', async () => {
  const { conn, commands, create } = await harness()
  try {
    const parent = await create('回收课程', { contentMode: 'modules' })
    const current = await create('同时删除模块', { parentGroupId: parent })
    const previous = await create('先前删除模块', { parentGroupId: parent })
    await commands.delete_group({ id: previous }, {})
    await commands.delete_group({ id: parent }, {})
    assert.equal(await groupExists(conn, current), false)
    const [[deleted]] = await conn.execute('SELECT deleted_with_parent_id FROM material_groups WHERE id = ?', [current])
    assert.equal(deleted.deleted_with_parent_id, parent)
    assert.equal(await restoreRecycleEntry(conn, 'material_group', parent), 2)
    assert.equal(await groupExists(conn, current), true)
    assert.equal(await groupExists(conn, previous), false)
    await restoreRecycleEntry(conn, 'material_group', previous)
    assert.equal(await groupExists(conn, previous), true)
  } finally { await conn.end() }
})

test('restoring a cascaded module reports the parent-tree restoration before the command commits', async () => {
  const { conn, commands, create } = await harness()
  try {
    const parent = await create('从模块恢复课程', { contentMode: 'modules' })
    const first = await create('从回收站点击的模块', { parentGroupId: parent })
    const sibling = await create('同时级联删除模块', { parentGroupId: parent })
    await commands.delete_group({ id: parent }, {})
    await conn.beginTransaction()
    try {
      // restore_recycle_entry 把 0 当作未恢复并回滚；从子模块入口也必须报告实际恢复数。
      assert.equal(await restoreRecycleEntry(conn, 'material_group', first), 3)
      await conn.commit()
    } catch (error) { await conn.rollback(); throw error }
    assert.equal(await groupExists(conn, first), true)
    assert.equal(await groupExists(conn, sibling), true)
  } finally { await conn.end() }
})

test('copying a container copies its modules, content and archived states with new IDs', async () => {
  const { conn, commands, create } = await harness()
  try {
    const parent = await create('复制课程', { contentMode: 'modules' })
    const first = await create('复制模块', { parentGroupId: parent })
    const archived = await create('已归档复制模块', { parentGroupId: parent })
    await conn.execute("INSERT INTO material_items (group_id, value, weight) VALUES (?, '复制正文', 3)", [first])
    await commands.archive_group({ id: archived }, {})
    const result = await commands.copy_group({ id: parent }, {})
    assert.notEqual(result.groupId, parent)
    const [modules] = await conn.execute('SELECT id, name, archived FROM material_groups WHERE parent_group_id = ? ORDER BY id', [result.groupId])
    assert.equal(modules.length, 2)
    assert.notEqual(modules[0].id, first)
    assert.equal(modules[1].archived, 1)
    const [[item]] = await conn.execute('SELECT value, weight FROM material_items WHERE group_id = ?', [modules[0].id])
    assert.equal(item.value, '复制正文')
    assert.equal(item.weight, 3)
  } finally { await conn.end() }
})

test('MySQL hierarchy migration, scoped uniqueness, moves, copies and ancestor guards execute on the real driver', { skip: !process.env.MYSQL_TEST_PORT }, async () => {
  const config = { driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT), user: process.env.MYSQL_TEST_USER || 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database: `shicai_hierarchy_${process.pid}_${Date.now()}` }
  const admin = await createMysqlConnection(config, false)
  let conn
  try {
    await admin.query(`CREATE DATABASE \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    conn = await createMysqlConnection(config)
    const { commands, create } = await harness(conn)
    const parent = await create('MySQL课程', { contentMode: 'modules' })
    const other = await create('MySQL另一课程', { contentMode: 'modules' })
    const module = await create('共同模块名', { parentGroupId: parent })
    await create('共同模块名', { parentGroupId: other })
    await assert.rejects(create('共同模块名', { parentGroupId: parent }), /名称已存在/)
    await conn.execute("INSERT INTO material_items (group_id, value, weight) VALUES (?, 'MySQL正文', 2)", [module])
    const ordinary = await create('移入普通库')
    await commands.move_material_group({ id: ordinary, parentGroupId: parent }, {})
    await commands.archive_group({ id: parent }, {})
    assert.equal(await groupExists(conn, module), false)
    assert.deepEqual(await loadItemsForGroups(conn, [module]), [])
    await commands.archive_group({ id: parent, archived: false }, {})
    assert.equal(await groupExists(conn, module), true)
    const copied = await commands.copy_group({ id: parent }, {})
    const groups = await loadGroups(conn, { includeDisplayFeedback: false })
    assert.equal(groups.find((group) => group.id === copied.groupId).moduleCount, 2)
    assert.equal(groups.find((group) => group.id === copied.groupId).aggregateItemCount, 1)
    await commands.delete_group({ id: parent }, {})
    await restoreRecycleEntry(conn, 'material_group', parent)
    assert.equal(await groupExists(conn, module), true)
    const [[maxGroup]] = await conn.query('SELECT MAX(id) AS last_id FROM material_groups')
    const chainStart = Number(maxGroup.last_id) + 1
    const deepRows = Array.from({ length: 1105 }, (_, index) => [chainStart + index, `深库${index}`, index ? chainStart + index - 1 : null, index === 1104 ? 'direct' : 'mixed'])
    await conn.query('INSERT INTO material_groups (id, name, parent_group_id, content_mode) VALUES ?', [deepRows])
    assert.equal(await groupExists(conn, chainStart + 1104), true, 'session supports a tree deeper than the MySQL default recursion budget')
    await assert.rejects(commands.move_material_group({ id: chainStart, parentGroupId: chainStart + 1103 }, {}), /自身的子素材库/)
    await commands.archive_group({ id: chainStart }, {})
    assert.equal(await groupExists(conn, chainStart + 1104), false)
    await commands.archive_group({ id: chainStart, archived: false }, {})
    await conn.beginTransaction()
    await lockMaterialContentGroups(conn, [chainStart + 1104])
    await conn.commit()
  } finally {
    await conn?.end()
    await admin.query(`DROP DATABASE IF EXISTS \`${config.database}\``)
    await admin.end()
  }
})

test('mixed libraries keep own content and deep child content through copy, archive and recovery', async () => {
  const { conn, commands, create } = await harness()
  try {
    const root = await create('混合课程', { contentMode: 'mixed' })
    const branch = await create('层级', { parentGroupId: root, contentMode: 'modules' })
    const mixed = await create('层级', { parentGroupId: branch, contentMode: 'mixed' })
    const leaf = await create('内容', { parentGroupId: mixed })
    await conn.query('INSERT INTO material_items (group_id, value) VALUES ?', [[[root, '根素材'], [mixed, '中层素材'], [leaf, '末层素材']]])
    const removed = await create('独立删除', { parentGroupId: mixed })
    await commands.delete_group({ id: removed }, {})
    const copied = await commands.copy_group({ id: root, requestId: 'mixed-copy-replay' }, {})
    assert.equal((await commands.copy_group({ id: root, requestId: 'mixed-copy-replay' }, {})).groupId, copied.groupId)
    let groups = await loadGroups(conn, { includeDisplayFeedback: false })
    assert.equal(groups.find((group) => group.id === root).aggregateItemCount, 3)
    assert.equal(groups.find((group) => group.id === copied.groupId).aggregateItemCount, 3)
    assert.equal(groups.find((group) => group.id === copied.groupId).contentMode, 'mixed')
    await commands.archive_group({ id: leaf }, {})
    await commands.archive_group({ id: root }, {})
    assert.equal(await groupExists(conn, mixed), false)
    await commands.archive_group({ id: root, archived: false }, {})
    assert.equal(await groupExists(conn, mixed), true)
    assert.equal(await groupExists(conn, leaf), false)
    await commands.delete_group({ id: root }, {})
    const [[deleted]] = await conn.execute('SELECT deleted_with_parent_id FROM material_groups WHERE id = ?', [leaf])
    assert.equal(Number(deleted.deleted_with_parent_id), root)
    assert.equal(await restoreRecycleEntry(conn, 'material_group', mixed), 4)
    assert.equal(await groupExists(conn, mixed), true)
    assert.equal(await groupExists(conn, leaf), false, 'independent archive remains')
    assert.equal(await groupExists(conn, removed), false, 'independent deletion remains')
    groups = await loadGroups(conn, { includeDisplayFeedback: false })
    assert.equal(groups.find((group) => group.id === root).aggregateItemCount, 2)
  } finally { await conn.end() }
})

test('mode changes preserve recoverable content and replay without overriding subsequent changes', async () => {
  const { conn, commands, create } = await harness()
  try {
    const id = await create('模式切换')
    const first = { id, contentMode: 'mixed', expectedContentMode: 'direct', requestId: 'mode-first-request' }
    await commands.set_group_content_mode(first, {})
    await commands.set_group_content_mode({ id, contentMode: 'direct', expectedContentMode: 'mixed', requestId: 'mode-second-request' }, {})
    await commands.set_group_content_mode(first, {})
    assert.equal((await conn.execute('SELECT content_mode FROM material_groups WHERE id = ?', [id]))[0][0].content_mode, 'direct')
    await assert.rejects(commands.set_group_content_mode({ ...first, contentMode: 'modules' }, {}), /不同内容/)
    await commands.set_group_content_mode({ id, contentMode: 'mixed' }, {})
    const child = await create('回收子库', { parentGroupId: id })
    await commands.delete_group({ id: child }, {})
    await assert.rejects(commands.set_group_content_mode({ id, contentMode: 'direct' }, {}), /子素材库/)
    await conn.execute("INSERT INTO material_items (group_id, value, deleted_at) VALUES (?, '回收素材', CURRENT_TIMESTAMP)", [id])
    await assert.rejects(commands.set_group_content_mode({ id, contentMode: 'modules' }, {}), /素材或原文件/)
    await assert.rejects(commands.set_group_content_mode({ id, contentMode: 'modules', expectedContentMode: 'direct' }, {}), /形式已变化/)
  } finally { await conn.end() }
})

test('merging mixed own content preserves child libraries and their original material IDs', async () => {
  const { conn, create } = await harness()
  try {
    const source = await create('合并混合来源', { contentMode: 'mixed' })
    const target = await create('合并目标子库', { parentGroupId: source })
    const ordinary = await create('普通来源')
    const [first] = await conn.execute("INSERT INTO material_items (group_id, value) VALUES (?, '来源本层')", [source])
    const [second] = await conn.execute("INSERT INTO material_items (group_id, value) VALUES (?, '目标原内容')", [target])
    await conn.execute("INSERT INTO material_items (group_id, value) VALUES (?, '普通内容')", [ordinary])
    const repository = createMaterialsRepository({ actorLabel: () => 'test', appData: async () => ({}), parseJsonObject,
      uniquePositiveIds: (values) => [...new Set(values.map(Number))], groupExists,
      withConfiguredConn: (run) => run(conn), syncMaterialGroupTags: async () => {}, writeOperationJournal: async () => {} })
    await repository.merge_groups({ sourceGroupIds: [source, ordinary], targetGroupId: target, archiveSources: true }, {})
    assert.equal(await groupExists(conn, source), true)
    assert.equal(await groupExists(conn, target), true)
    assert.equal(await groupExists(conn, ordinary), false)
    const [items] = await conn.execute('SELECT id, group_id FROM material_items WHERE group_id = ? ORDER BY id', [target])
    assert.equal(items.length, 3)
    assert.deepEqual(items.slice(0, 2).map((item) => Number(item.id)), [Number(first.insertId), Number(second.insertId)])
  } finally { await conn.end() }
})