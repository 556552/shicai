import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createMysqlConnection } from '../db/connection.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createMaterialsRepository } from '../domain/materials.repository.mjs'
import { nonEmptyName } from '../utils/names.mjs'
import { uniquePositiveIds } from './material-helpers.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { restoreRecycleEntry } from './recycle-bin.mjs'

function harness(conn) {
  const commands = createMaterialsRepository({
    actorLabel: () => 'test', sourceDeviceLabel: () => 'test', nonEmptyName, uniquePositiveIds,
    appData: async () => ({}), withConfiguredConn: (run) => run(conn),
    writeDataVersion: async () => {}, writeDataVersions: async () => {}, writeOperationJournal: async () => {}, syncItemTagsBatch: async () => {},
  })
  const create = async (name, options = {}) => (await commands.create_group({ name, ...options }, {})).groupId
  const category = async (name, parentId = null) => Number((await conn.execute('INSERT INTO material_categories (name, parent_id) VALUES (?, ?)', [name, parentId]))[0].insertId)
  const row = async (id) => (await conn.execute('SELECT * FROM material_groups WHERE id = ?', [id]))[0][0]
  return { commands, create, category, row }
}

async function verifyNames(conn) {
  const { create, category } = harness(conn)
  const firstCategory = await category('名称范围甲')
  const secondCategory = await category('名称范围乙')
  const nestedCategory = await category('名称范围子目录', firstCategory)
  const roots = []
  // 目录层级、未分类和父素材库是独立的位置，名称无需全局唯一。
  for (const categoryId of [null, firstCategory, secondCategory, nestedCategory]) {
    roots.push(await create('相同素材库名', { categoryId, contentMode: 'mixed' }))
    await assert.rejects(create('相同素材库名', { categoryId }), /名称已存在/)
  }
  for (const parentGroupId of roots) {
    const child = await create('相同素材库名', { parentGroupId, contentMode: 'mixed' })
    await create('相同素材库名', { parentGroupId: child })
    await assert.rejects(create('相同素材库名', { parentGroupId }), /名称已存在/)
  }
}

async function verifyCopyAndLifecycle(conn) {
  const { commands, create, category, row } = harness(conn)
  const firstCategory = await category('操作范围甲')
  const secondCategory = await category('操作范围乙')
  const thirdCategory = await category('操作范围丙')
  const source = await create('复制资料', { categoryId: firstCategory })
  await create('复制资料 副本', { categoryId: secondCategory })
  const copied = await commands.copy_group({ id: source }, {})
  assert.equal((await row(copied.groupId)).name, '复制资料 副本')
  const nextCopy = await commands.copy_group({ id: source }, {})
  assert.equal((await row(nextCopy.groupId)).name, '复制资料 副本 2')

  const target = await create('移动后的名称', { categoryId: secondCategory })
  await commands.rename_group({ id: source, name: '移动后的名称' }, {})
  await assert.rejects(commands.rename_group({ id: copied.groupId, name: '移动后的名称' }, {}), /名称已存在/)
  await commands.move_material_group({ id: source, categoryId: thirdCategory }, {})
  assert.equal(Number((await row(source)).category_id), thirdCategory)
  await assert.rejects(commands.move_material_group({ id: source, categoryId: secondCategory }, {}), /名称已存在/)
  assert.equal(Number((await row(source)).category_id), thirdCategory)
  await commands.delete_group({ id: source }, {})
  assert.equal(await restoreRecycleEntry(conn, 'material_group', source), 1)
  assert.equal((await row(source)).name, (await row(target)).name)
  assert.equal((await row(source)).deleted_at, null)
  await commands.delete_group({ id: source }, {})
  await create('移动后的名称', { categoryId: thirdCategory })
  await assert.rejects(restoreRecycleEntry(conn, 'material_group', source), /UNIQUE|Duplicate|名称/)
  assert.ok((await row(source)).deleted_at)
}

async function verifyCategoryMoves(conn) {
  const { commands, create, category, row } = harness(conn)
  const firstCategory = await category('归类范围甲')
  const secondCategory = await category('归类范围乙')
  const targetCategory = await category('归类目标')
  const first = await create('归类同名', { categoryId: firstCategory })
  const second = await create('归类同名', { categoryId: secondCategory })
  await commands.assign_groups_to_category({ groupIds: [first], categoryId: targetCategory }, {})
  await assert.rejects(commands.assign_groups_to_category({ groupIds: [second], categoryId: targetCategory }, {}), /素材库名称已存在/)
  assert.equal(Number((await row(second)).category_id), secondCategory)
  await assert.rejects(commands.delete_material_category({ id: secondCategory, targetCategoryId: targetCategory }, {}), /素材库名称已存在/)
  assert.equal((await conn.execute('SELECT id FROM material_categories WHERE id = ?', [secondCategory]))[0].length, 1)
  await commands.delete_material_category({ id: secondCategory, targetCategoryId: null }, {})
  assert.equal((await row(second)).category_id, null)
  assert.equal(Number((await row(second)).name_category_scope), 0)
  await assert.rejects(create('归类同名'), /名称已存在/)
}

async function verifyUpgrade(conn) {
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS.filter((migration) => migration.version <= 90))
  const { create, category, row } = harness(conn)
  const firstCategory = await category('升级范围甲')
  const secondCategory = await category('升级范围乙')
  const original = await create('升级保留素材库', { categoryId: firstCategory })
  const [item] = await conn.execute("INSERT INTO material_items (group_id, value) VALUES (?, '升级保留正文')", [original])
  await assert.rejects(create('升级保留素材库', { categoryId: secondCategory }), /名称已存在/)
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const migration = SCHEMA_MIGRATIONS.find((entry) => entry.version === 91)
  assert.ok(migration, 'existing databases need an append-only migration')
  await migration.up(conn)
  assert.equal(Number((await row(original)).category_id), firstCategory)
  const [[retained]] = await conn.execute('SELECT group_id, value FROM material_items WHERE id = ?', [item.insertId])
  assert.equal(Number(retained.group_id), original)
  assert.equal(retained.value, '升级保留正文')
  await create('升级保留素材库', { categoryId: secondCategory })
  await assert.rejects(create('升级保留素材库', { categoryId: firstCategory }), /名称已存在/)
}

for (const [name, verify] of [
  ['library names are independent across directories and library depths', verifyNames],
  ['copy, rename, move and recovery only conflict at the same location', verifyCopyAndLifecycle],
  ['v90 upgrade retains IDs and content and can safely resume', verifyUpgrade],
  ['category assignment and deletion roll back actual destination conflicts', verifyCategoryMoves],
]) test(name, async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    if (verify !== verifyUpgrade) await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    await verify(conn)
  } finally { await conn.end() }
})

test('MySQL directory-scoped names preserve migration and command behavior', { skip: !process.env.MYSQL_TEST_PORT }, async () => {
  const config = { driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
    user: process.env.MYSQL_TEST_USER || 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database: `shicai_group_names_${process.pid}_${Date.now()}` }
  const admin = await createMysqlConnection(config, false)
  let conn
  try {
    await admin.query(`CREATE DATABASE \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    conn = await createMysqlConnection(config)
    await verifyUpgrade(conn)
    await verifyNames(conn)
    await verifyCopyAndLifecycle(conn)
    await verifyCategoryMoves(conn)
  } finally {
    await conn?.end()
    await admin.query(`DROP DATABASE IF EXISTS \`${config.database}\``)
    await admin.end()
  }
})