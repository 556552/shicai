import assert from 'node:assert/strict'
import test from 'node:test'
import { createMysqlConnection } from '../db/connection.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { createImportsRepository } from '../domain/imports.repository.mjs'
import { createMaterialsRepository } from '../domain/materials.repository.mjs'
import { createServerCommandContext } from './core.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

const mysqlAvailable = Boolean(process.env.MYSQL_TEST_PORT)
const describeMysql = mysqlAvailable ? test : test.skip

function mysqlConfig(database) {
  return {
    driver: 'mysql',
    host: process.env.MYSQL_TEST_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_TEST_PORT),
    user: process.env.MYSQL_TEST_USER || 'root',
    password: process.env.MYSQL_TEST_PASSWORD || '',
    database,
  }
}

async function openIsolatedMysql() {
  const database = `shicai_audit_${process.pid}_${Date.now()}`
  const config = mysqlConfig(database)
  const admin = await createMysqlConnection(config, false)
  let conn
  try {
    await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    conn = await createMysqlConnection(config)
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    return {
      conn,
      database,
      close: async () => {
        await conn.end().catch(() => undefined)
        await admin.query(`DROP DATABASE IF EXISTS \`${database}\``).catch(() => undefined)
        await admin.end().catch(() => undefined)
      },
    }
  } catch (error) {
    await conn?.end().catch(() => undefined)
    await admin.query(`DROP DATABASE IF EXISTS \`${database}\``).catch(() => undefined)
    await admin.end().catch(() => undefined)
    throw error
  }
}

function materialsRepo(conn) {
  return createMaterialsRepository({
    ...createServerCommandContext(),
    withConfiguredConn: (handler) => handler(conn),
    actorLabel: () => 'mysql-audit',
    appData: async () => ({}),
  })
}

describeMysql('mysql category mutations stay acyclic and sibling-unique', async () => {
  const isolated = await openIsolatedMysql()
  const second = await createMysqlConnection(mysqlConfig(isolated.database))
  try {
    const left = materialsRepo(isolated.conn)
    const right = materialsRepo(second)
    const first = await left.create_material_category({ name: '分类甲' }, {})
    const other = await right.create_material_category({ name: '分类乙' }, {})
    const firstId = Number(first.createdCategoryId)
    const otherId = Number(other.createdCategoryId)
    const moves = await Promise.allSettled([
      left.move_material_category({ id: firstId, parentId: otherId }, {}),
      right.move_material_category({ id: otherId, parentId: firstId }, {}),
    ])
    assert.equal(moves.filter((item) => item.status === 'fulfilled').length, 1)
    assert.equal(moves.filter((item) => item.status === 'rejected').length, 1)
    const [rows] = await isolated.conn.query('SELECT id, parent_id FROM material_categories ORDER BY id')
    const parents = new Map(rows.map((row) => [Number(row.id), row.parent_id === null ? null : Number(row.parent_id)]))
    const firstParent = parents.get(firstId)
    const otherParent = parents.get(otherId)
    assert.notEqual(firstParent === otherId && otherParent === firstId, true)

    const duplicates = await Promise.allSettled([
      left.create_material_category({ name: '同级重名' }, {}),
      right.create_material_category({ name: '同级重名' }, {}),
    ])
    assert.equal(duplicates.filter((item) => item.status === 'fulfilled').length, 1)
    assert.equal(duplicates.filter((item) => item.status === 'rejected').length, 1)
    const [sameName] = await isolated.conn.query(
      "SELECT COUNT(*) AS total FROM material_categories WHERE name = '同级重名' AND parent_id IS NULL",
    )
    assert.equal(Number(sameName[0].total), 1)
  } finally {
    await second.end().catch(() => undefined)
    await isolated.close()
  }
})

describeMysql('mysql import deadlock does not keep rolled-back items as saved', async () => {
  const isolated = await openIsolatedMysql()
  const blocker = await createMysqlConnection(mysqlConfig(isolated.database))
  try {
    await isolated.conn.execute("INSERT INTO material_groups (name) VALUES ('mysql-deadlock')")
    await isolated.conn.execute("INSERT INTO import_sessions (session_key, target_group_id, status, locked_by, total_count) VALUES ('mysql-deadlock', 1, 'running', 'worker', 2)")
    for (let index = 1; index <= 2; index++) {
      await isolated.conn.execute(
        "INSERT INTO import_items (session_id, client_item_id, target_group_id, item_type, text_content, status, sort_order) VALUES (1, ?, 1, 'text', ?, 'uploaded', ?)",
        [`item-${index}`, `text-${index}`, index],
      )
    }
    await isolated.conn.execute("INSERT INTO material_categories (name) VALUES ('锁甲'), ('锁乙')")
    const [categories] = await isolated.conn.query('SELECT id FROM material_categories ORDER BY id')
    const leftId = Number(categories[0].id)
    const rightId = Number(categories[1].id)
    // InnoDB 优先回滚撤销量较小的事务；阻塞方只有行锁时会成为受害者，导入反而正常提交。
    // 独立测试表增加阻塞事务的撤销量，使此用例实际覆盖导入事务被数据库整体回滚的分支。
    await isolated.conn.query('CREATE TABLE import_deadlock_weight (id INT PRIMARY KEY, weight INT NOT NULL) ENGINE=InnoDB')
    await isolated.conn.query('INSERT INTO import_deadlock_weight (id, weight) VALUES ?', [
      Array.from({ length: 100 }, (_, index) => [index, 0]),
    ])
    let inserts = 0
    const conn = {
      driver: 'mysql',
      query: isolated.conn.query.bind(isolated.conn),
      beginTransaction: isolated.conn.beginTransaction.bind(isolated.conn),
      commit: isolated.conn.commit.bind(isolated.conn),
      rollback: isolated.conn.rollback.bind(isolated.conn),
      execute: async (sql, params) => {
        if (/INSERT INTO material_items\s/.test(sql) && ++inserts === 2) {
          await isolated.conn.query('SELECT id FROM material_categories WHERE id = ? FOR UPDATE', [leftId])
          await blocker.beginTransaction()
          await blocker.query('UPDATE import_deadlock_weight SET weight = weight + 1')
          await blocker.query('SELECT id FROM material_categories WHERE id = ? FOR UPDATE', [rightId])
          const wait = isolated.conn.query('SELECT id FROM material_categories WHERE id = ? FOR UPDATE', [rightId])
            .then(() => null, (error) => error)
          await new Promise((resolve) => setTimeout(resolve, 40))
          await blocker.query('SELECT id FROM material_categories WHERE id = ? FOR UPDATE', [leftId])
          const deadlock = await wait
          assert.equal(deadlock?.code, 'ER_LOCK_DEADLOCK', '故障注入必须使导入事务成为死锁受害者')
          throw deadlock
        }
        return isolated.conn.execute(sql, params)
      },
    }
    const repository = createImportsRepository({
      ...createServerCommandContext(),
      withConfiguredConn: (handler) => handler(conn),
      withConfiguredReadConn: (handler) => handler(conn),
      actorLabel: () => 'mysql-audit',
    })
    await assert.rejects(
      repository.commit_import_session({
        sessionId: 1,
        _queueWorkerId: 'worker',
        requestId: 'mysql-deadlock',
        clientItemIds: ['item-1', 'item-2'],
      }, {}),
      (error) => error?.code === 'ER_LOCK_DEADLOCK',
    )
    const [materials] = await isolated.conn.query('SELECT id FROM material_items')
    const [items] = await isolated.conn.query('SELECT status, material_item_id FROM import_items')
    assert.equal(materials.length, 0)
    assert.deepEqual(items.map((row) => [row.status, row.material_item_id]), [['uploaded', null], ['uploaded', null]])
  } finally {
    await blocker.rollback().catch(() => undefined)
    await blocker.end().catch(() => undefined)
    await isolated.close()
  }
})
