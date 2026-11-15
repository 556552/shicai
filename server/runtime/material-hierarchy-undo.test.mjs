import assert from 'node:assert/strict'
import { SQL_BATCH_SIZE } from '../utils/sql-batch.mjs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createMysqlConnection } from '../db/connection.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { createMaterialGroupHierarchyCommands } from './material-group-hierarchy-commands.mjs'
import { groupExists } from './material-helpers.mjs'
import { writeOperationJournal } from './operation-journal.mjs'
import { undoOperation } from './operation-history.mjs'

for (const driver of ['sqlite', 'mysql']) for (const mode of ['modules', 'mixed']) {
  test(`${driver} undoing a deleted ${mode} subtree restores its later-deleted ancestors without reviving independent removals`, { skip: driver === 'mysql' && !process.env.MYSQL_TEST_PORT }, async () => {
    const config = { driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
      user: process.env.MYSQL_TEST_USER || 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database: `shicai_hierarchy_undo_${mode}_${process.pid}_${Date.now()}` }
    let conn, admin
    try {
      if (driver === 'mysql') {
        admin = await createMysqlConnection(config, false)
        await admin.query(`CREATE DATABASE \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
        conn = await createMysqlConnection(config)
      } else conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
      await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
      const commands = createMaterialGroupHierarchyCommands({
        actorLabel: () => 'test', sourceDeviceLabel: () => 'test', appData: async () => ({}),
        nonEmptyName: (value) => value.trim(), syncItemTagsBatch: async () => {},
        withConfiguredConn: (run) => run(conn), writeDataVersion: async () => {}, writeOperationJournal,
      })
      const create = async (name, options = {}) => (await commands.create_group({ name, ...options }, {})).groupId
      const root = await create('根库', { contentMode: mode })
      const branch = await create('中层库', { parentGroupId: root, contentMode: 'mixed' })
      const nested = await create('深层容器', { parentGroupId: branch, contentMode: 'modules' })
      const leaf = await create('原素材库', { parentGroupId: nested })
      const archived = await create('独立归档', { parentGroupId: branch })
      const removed = await create('独立删除', { parentGroupId: branch })
      const [item] = await conn.execute("INSERT INTO material_items (group_id, value) VALUES (?, '原有素材')", [leaf])
      await commands.archive_group({ id: archived }, {})
      await commands.delete_group({ id: removed }, {})
      await commands.delete_group({ id: branch }, {})
      const [[operation]] = await conn.query("SELECT id FROM operation_journal WHERE action = 'delete_group' ORDER BY id DESC LIMIT 1")
      await commands.delete_group({ id: root }, {})
      const collision = await create('根库')
      await assert.rejects(undoOperation(conn, Number(operation.id), 'test', null), /UNIQUE|Duplicate|名称/)
      const [stillDeleted] = await conn.query('SELECT deleted_at FROM material_groups WHERE id IN (?, ?, ?, ?)', [root, branch, nested, leaf])
      assert.ok(stillDeleted.every((group) => group.deleted_at !== null), 'failed ancestor recovery must roll back the entire subtree')
      assert.equal((await conn.execute('SELECT status FROM operation_journal WHERE id = ?', [operation.id]))[0][0].status, 'active')
      await commands.delete_group({ id: collision }, {})
      await undoOperation(conn, Number(operation.id), 'test', null)
      assert.equal(await groupExists(conn, branch), true, 'undo must restore required ancestors before reporting success')
      assert.equal(await groupExists(conn, leaf), true)
      const [restored] = await conn.query('SELECT id, deleted_at, deleted_with_parent_id FROM material_groups WHERE id IN (?, ?, ?, ?, ?)', [root, branch, nested, leaf, archived])
      assert.equal(restored.length, 5)
      assert.ok(restored.every((group) => group.deleted_at === null && group.deleted_with_parent_id === null))
      assert.equal(await groupExists(conn, archived), false, 'independent archive remains')
      assert.equal(await groupExists(conn, removed), false, 'independent deletion remains')
      const [[preserved]] = await conn.execute('SELECT group_id, value FROM material_items WHERE id = ?', [item.insertId])
      assert.equal(Number(preserved.group_id), leaf)
      assert.equal(preserved.value, '原有素材')
      assert.equal((await conn.execute('SELECT status FROM operation_journal WHERE id = ?', [operation.id]))[0][0].status, 'undone')
    } finally {
      await conn?.end()
      if (admin) { await admin.query(`DROP DATABASE IF EXISTS \`${config.database}\``); await admin.end() }
    }
  })
}

async function assertUndoSeeds(before, expectedSeeds) {
  let restored = false
  const conn = {
    async beginTransaction() {}, async commit() {}, async rollback() {},
    async execute(sql, params) {
      if (sql.startsWith('SELECT * FROM operation_journal')) return [[{ id: 1, action: 'delete_group', target_type: 'material_group', reversible: 1, status: 'active', before_json: JSON.stringify(before) }]]
      if (sql.startsWith('WITH RECURSIVE material_hierarchy_ancestors')) {
        assert.equal(params.length, expectedSeeds.length, 'only stable deletion roots should be bound for a large subtree')
        assert.deepEqual(params, expectedSeeds)
        return [expectedSeeds.map((id) => ({ id, parent_group_id: null, content_mode: 'mixed', deleted_at: '2026-11-15' }))]
      }
      if (sql.startsWith('UPDATE material_groups')) { restored = true; return [{ affectedRows: 2 }] }
      if (sql.startsWith('UPDATE operation_journal') || sql.includes('INSERT INTO operation_journal')) return [{ affectedRows: 1 }]
      throw new Error(`Unexpected SQL: ${sql}`)
    },
    async query(sql, params) {
      if (sql.startsWith('UPDATE material_groups')) return this.execute(sql, params)
      assert.match(sql, /deleted_with_parent_id IN/)
      return [[]]
    },
  }
  await undoOperation(conn, 1, 'test', null)
  assert.equal(restored, true)
}

test('large deletion journals restore through the stable entry root instead of binding every descendant', async () => {
  await assertUndoSeeds({ groupIds: Array.from({ length: 100000 }, (_, index) => index + 1), groups: [{ id: 100000 }] }, [100000])
})

test('older or ambiguous deletion journals preserve every recorded group seed', async () => {
  for (const groups of [undefined, [], [{}], [{ id: 99 }], [{ id: 10 }, {}], [{ id: 10 }, { id: 11 }]]) {
    await assertUndoSeeds({ groupIds: [10, 11], groups }, [10, 11])
  }
})

test('legacy large multi-root deletion journals batch ancestor reads and restore every root and child', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    const rootIds = Array.from({ length: SQL_BATCH_SIZE * 2 + 1 }, (_, index) => 1000 + index * 2)
    const rows = rootIds.flatMap((id, index) => [
      [id, `根${id}`, null, index % 2 ? 'mixed' : 'modules', null, '2026-11-15 10:00:00'],
      [id + 1, '子库', id, 'direct', id, '2026-11-15 10:00:00'],
    ])
    await conn.query('INSERT INTO material_groups (id, name, parent_group_id, content_mode, deleted_with_parent_id, deleted_at) VALUES ?', [rows])
    await writeOperationJournal(conn, { action: 'delete_group', targetType: 'material_group', before: { groupIds: rootIds }, summary: '旧版批量删除' })
    const [[operation]] = await conn.query('SELECT id FROM operation_journal ORDER BY id DESC LIMIT 1')
    let ancestorReads = 0
    const watched = new Proxy(conn, { get(target, key) {
      const value = Reflect.get(target, key)
      if (key === 'execute') return async (sql, params) => {
        if (sql.startsWith('WITH RECURSIVE material_hierarchy_ancestors')) {
          assert.ok(params.length <= SQL_BATCH_SIZE, 'legacy fallback must not bind the whole journal in one query')
          ancestorReads++
        }
        return value.call(target, sql, params)
      }
      return typeof value === 'function' ? value.bind(target) : value
    } })
    await undoOperation(watched, Number(operation.id), 'test', null)
    assert.equal(ancestorReads, 3)
    const [restored] = await conn.query('SELECT id, deleted_at, deleted_with_parent_id FROM material_groups WHERE id >= 1000 ORDER BY id')
    assert.deepEqual(restored.map((group) => Number(group.id)), rows.map((row) => row[0]))
    assert.ok(restored.every((group) => group.deleted_at === null && group.deleted_with_parent_id === null))
  } finally { await conn.end() }
})