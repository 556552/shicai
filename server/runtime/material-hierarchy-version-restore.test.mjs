import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createMysqlConnection } from '../db/connection.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { createVersionsRepository } from '../domain/versions.repository.mjs'
import { createMaterialGroupHierarchyCommands } from './material-group-hierarchy-commands.mjs'
import { loadObjectVersionSnapshot } from './object-versions.mjs'
import { loadGroups } from './app-data.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

async function verifyRestore(conn, mode) {
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const ctx = { actorLabel: () => 'test', sourceDeviceLabel: () => 'test',
    withConfiguredConn: (run) => run(conn), appData: async () => ({ groups: await loadGroups(conn, { includeDisplayFeedback: false }) }),
    nonEmptyName: (name) => name.trim(), writeDataVersion: async () => {}, writeOperationJournal: async () => {} }
  const commands = createMaterialGroupHierarchyCommands(ctx)
  const create = async (name, parentGroupId = null, contentMode = mode) => (await commands.create_group({ name, parentGroupId, contentMode }, {})).groupId
  const row = async (id) => (await conn.execute('SELECT * FROM material_groups WHERE id = ?', [id]))[0][0]
  const restore = async (snapshot) => {
    const [version] = await conn.execute("INSERT INTO data_versions (target_type, target_id, action, before_json) VALUES ('material_group', ?, 'rename_group', ?)", [snapshot.id, JSON.stringify(snapshot)])
    return createVersionsRepository(ctx).restore_object_version({ versionId: Number(version.insertId) }, {})
  }
  const snapshot = (id) => loadObjectVersionSnapshot(conn, 'material_group', id)
  const root = await create('原目录下的父库')
  const parent = await create('原来的深层父库', root)
  const target = await create('待恢复的混合库', parent, 'mixed')
  const child = await create('待恢复的下级内容', target, 'direct')
  const protectedBranch = await create('子树内此前独立删除', target, 'modules')
  const protectedChild = await create('独立删除分支的子库', protectedBranch, 'direct')
  const independent = await create('此前独立删除', parent, 'direct')
  const archived = await create('此前独立归档', parent, 'direct')
  await conn.execute("INSERT INTO material_items (group_id, value) VALUES (?, '原有正文')", [target])
  const before = await snapshot(target)
  await commands.delete_group({ id: independent }, {})
  await commands.delete_group({ id: protectedBranch }, {})
  await commands.archive_group({ id: archived }, {})
  await commands.delete_group({ id: root }, {})
  await restore(before)
  for (const id of [root, parent, target, child]) {
    assert.equal((await row(id)).deleted_at, null)
    assert.equal((await row(id)).deleted_with_parent_id, null)
  }
  assert.ok((await row(independent)).deleted_at, 'independently deleted siblings must remain in recycle bin')
  assert.equal(Number((await row(archived)).archived), 1)
  assert.equal((await conn.execute('SELECT value FROM material_items WHERE group_id = ?', [target]))[0][0].value, '原有正文')

  // 恢复旧位置只恢复该快照需要的祖先，不复活后来移入的无关父分支。
  const otherRoot = await create('后来移入的父库')
  const otherParent = await create('后来移入的深层父库', otherRoot)
  const otherSibling = await create('后来父库的其他子库', otherParent, 'direct')
  await commands.move_material_group({ id: target, parentGroupId: otherParent }, {})
  await commands.delete_group({ id: otherRoot }, {})
  await commands.delete_group({ id: root }, {})
  await restore(before)
  assert.equal(Number((await row(target)).parent_group_id), parent)
  for (const id of [root, parent, target, child]) assert.equal((await row(id)).deleted_at, null)
  for (const id of [protectedBranch, protectedChild, independent, otherRoot, otherParent, otherSibling]) assert.ok((await row(id)).deleted_at)

  // 重名失败必须回滚已经恢复的目标祖先和删除来源标记。
  await restore(before)
  const conflict = await create('同名占位', parent, 'mixed')
  const conflicting = { ...before, name: '同名占位' }
  await commands.delete_group({ id: root }, {})
  await assert.rejects(restore(conflicting), /UNIQUE|Duplicate|名称/)
  for (const id of [root, parent, target, child, conflict]) assert.ok((await row(id)).deleted_at)
  assert.equal(Number((await row(target)).deleted_with_parent_id), root)

  // 快照恢复使用历史名称和目录；删除后当前位置的替代库不应阻止恢复。
  const [oldCategory] = await conn.execute("INSERT INTO material_categories (name) VALUES ('历史所属目录')")
  const [newCategory] = await conn.execute("INSERT INTO material_categories (name) VALUES ('后来所属目录')")
  const historical = (await commands.create_group({ name: '历史素材库名', categoryId: oldCategory.insertId, contentMode: 'mixed' }, {})).groupId
  const historicalChild = await create('历史素材库的子库', historical, 'direct')
  const historicalSnapshot = await snapshot(historical)
  await commands.move_material_group({ id: historical, categoryId: newCategory.insertId }, {})
  await conn.execute("UPDATE material_groups SET name = '后来素材库名' WHERE id = ?", [historical])
  await commands.delete_group({ id: historical }, {})
  const replacements = []
  for (const categoryId of [oldCategory.insertId, newCategory.insertId]) {
    replacements.push((await commands.create_group({ name: '后来素材库名', categoryId }, {})).groupId)
  }
  await restore(historicalSnapshot)
  assert.equal((await row(historical)).name, '历史素材库名')
  assert.equal(Number((await row(historical)).category_id), Number(oldCategory.insertId))
  assert.equal((await row(historical)).deleted_at, null)
  assert.equal((await row(historicalChild)).deleted_at, null)
  for (const id of replacements) assert.equal((await row(id)).deleted_at, null)

  // 目标历史位置确实有同名库时，预写的名称、目录和子树恢复仍整体回滚。
  await commands.move_material_group({ id: historical, categoryId: newCategory.insertId }, {})
  await conn.execute("UPDATE material_groups SET name = '失败前素材库名' WHERE id = ?", [historical])
  await commands.delete_group({ id: historical }, {})
  await commands.create_group({ name: '历史素材库名', categoryId: oldCategory.insertId }, {})
  await assert.rejects(restore(historicalSnapshot), /UNIQUE|Duplicate|名称/)
  assert.equal((await row(historical)).name, '失败前素材库名')
  assert.equal(Number((await row(historical)).category_id), Number(newCategory.insertId))
  for (const id of [historical, historicalChild]) assert.ok((await row(id)).deleted_at)
  assert.equal(Number((await row(historicalChild)).deleted_with_parent_id), historical)
}

for (const mode of ['modules', 'mixed']) test(`version recovery restores the snapshot ancestor chain and rolls back conflicts under ${mode}`, async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try { await verifyRestore(conn, mode) } finally { await conn.end() }
})

test('MySQL version recovery preserves multilevel ownership and atomic rollback', { skip: !process.env.MYSQL_TEST_PORT }, async () => {
  const config = { driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
    user: process.env.MYSQL_TEST_USER || 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database: `shicai_version_tree_${process.pid}_${Date.now()}` }
  const admin = await createMysqlConnection(config, false)
  let conn
  try {
    await admin.query(`CREATE DATABASE \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    conn = await createMysqlConnection(config)
    await verifyRestore(conn, 'mixed')
  } finally {
    await conn?.end()
    await admin.query(`DROP DATABASE IF EXISTS \`${config.database}\``)
    await admin.end()
  }
})