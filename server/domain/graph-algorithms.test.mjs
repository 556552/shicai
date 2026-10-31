import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createMysqlConnection } from '../db/connection.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createRelationsRepository } from './relations.repository.mjs'

function fixture(t, edges, graphQueries) {
  const db = new DatabaseSync(':memory:')
  const conn = new SqliteConnection(db, ':memory:')
  t.after(() => conn.end())
  db.exec(`
    CREATE TABLE material_groups (id INTEGER PRIMARY KEY, name TEXT, deleted_at TEXT);
    CREATE TABLE material_items (id INTEGER PRIMARY KEY, group_id INTEGER, item_type TEXT, title TEXT, value TEXT, deleted_at TEXT);
    CREATE TABLE material_relation_types (type_key TEXT PRIMARY KEY, forward_name TEXT, reverse_name TEXT,
      symmetric INTEGER, color TEXT, enabled INTEGER, sort_order INTEGER, learning_role TEXT);
    CREATE TABLE material_relations (id INTEGER PRIMARY KEY, source_item_id INTEGER, target_item_id INTEGER,
      type_key TEXT, context_text TEXT, revision INTEGER, created_at TEXT, updated_at TEXT);
    INSERT INTO material_groups VALUES (1, '资料库', NULL), (2, '另一资料库', NULL);
    INSERT INTO material_relation_types VALUES ('references', '引用', '被引用', 0, NULL, 1, 0, 'path');
  `)
  const insert = db.prepare("INSERT INTO material_items VALUES (?, ?, 'text', NULL, '正文', NULL)")
  for (let id = 1; id <= 16; id += 1) insert.run(id, id === 3 ? 2 : 1)
  const relation = db.prepare("INSERT INTO material_relations VALUES (?, ?, ?, 'references', '', 1, '2026-10-01', '2026-10-01')")
  edges.forEach(([source, target], index) => relation.run(index + 1, source, target))
  const repository = createRelationsRepository({ withConfiguredConn: (handler) => handler(conn), graphQueries: graphQueries ?? { enabled: () => false } })
  return { conn, db, repository }
}

test('SQL BFS excludes deleted intermediate items and groups while preserving a valid alternative path', async (t) => {
  const { db, repository } = fixture(t, [[1, 2], [2, 3], [3, 4], [1, 5], [5, 6], [6, 4]])
  const payload = { sourceItemId: 1, targetItemId: 4, maxDepth: 4 }
  assert.deepEqual((await repository.find_material_relation_path(payload)).itemIds, [1, 2, 3, 4])
  db.exec("UPDATE material_items SET deleted_at = '2026-10-01' WHERE id = 2")
  assert.deepEqual((await repository.find_material_relation_path(payload)).itemIds, [1, 5, 6, 4])
  db.exec("UPDATE material_items SET deleted_at = NULL WHERE id = 2; UPDATE material_groups SET deleted_at = '2026-10-01' WHERE id = 2")
  assert.deepEqual((await repository.find_material_relation_path(payload)).itemIds, [1, 5, 6, 4])
  const graph = await repository.load_material_graph({ itemId: 1, depth: 3, limit: 10 })
  assert.ok(!graph.nodes.some((node) => node.id === 3))
})

test('SQL neighborhood node budget also bounds returned edges and nodes', async (t) => {
  const { repository } = fixture(t, Array.from({ length: 15 }, (_, index) => [1, index + 2]))
  const graph = await repository.load_material_graph({ itemId: 1, depth: 1, limit: 10 })
  assert.equal(graph.nodes.length, 10)
  assert.equal(graph.edges.length, 9)
  const nodes = new Set(graph.nodes.map((node) => node.id))
  assert.ok(graph.edges.every((edge) => nodes.has(edge.sourceItemId) && nodes.has(edge.targetItemId)))
})

test('a zero-length graph path still requires an active endpoint', async (t) => {
  const { db, repository } = fixture(t, [])
  assert.equal((await repository.find_material_relation_path({ sourceItemId: 1, targetItemId: 1, maxDepth: 4 })).found, true)
  db.exec("UPDATE material_items SET deleted_at = '2026-10-01' WHERE id = 1")
  for (const id of [1, 999]) assert.equal((await repository.find_material_relation_path({ sourceItemId: id, targetItemId: id, maxDepth: 4 })).found, false)
})

test('Neo4j path-count limits cannot bypass the shared neighborhood node budget', async (t) => {
  const edges = Array.from({ length: 15 }, (_, index) => [1, index + 2])
  const { repository } = fixture(t, edges, { enabled: () => true, ready: async () => 'same-version',
    neighborhood: async () => edges.map((_, index) => ({ relationId: index + 1 })) })
  const graph = await repository.load_material_graph({ itemId: 1, depth: 1, limit: 10 })
  assert.equal(graph.nodes.length, 10)
  assert.equal(graph.engine, 'sql')
  assert.match(graph.fallbackReason, /节点/)
})

test('group graph roots enforce the same Neo4j node budget as item graphs', async (t) => {
  const edges = Array.from({ length: 15 }, (_, index) => [1, index + 2])
  const { repository } = fixture(t, edges, { enabled: () => true, ready: async () => 'same-version',
    neighborhood: async () => edges.map((_, index) => ({ relationId: index + 1 })) })
  const graph = await repository.load_material_group_graph({ rootItemId: 1, depth: 1, limit: 10 })
  assert.equal(graph.nodes.length, 10)
  assert.equal(graph.edges.length, 9)
  assert.equal(graph.engine, 'sql')
  assert.match(graph.fallbackReason, /节点/)
})

test('group graphs without roots apply node budgets to disjoint relation pairs', async (t) => {
  const { repository } = fixture(t, Array.from({ length: 8 }, (_, index) => [index * 2 + 1, index * 2 + 2]))
  const graph = await repository.load_material_group_graph({ groupId: 1, depth: 1, limit: 10 })
  assert.equal(graph.nodes.length, 10)
  assert.equal(graph.edges.length, 5)
  // 无起点时仍保持原有关系的新近优先顺序，只缩小到允许的节点预算。
  assert.deepEqual(graph.edges.map((edge) => edge.id), [8, 7, 6, 5, 4])
  const nodes = new Set(graph.nodes.map((node) => node.id))
  assert.ok(graph.edges.every((edge) => nodes.has(edge.sourceItemId) && nodes.has(edge.targetItemId)))
})

test('MySQL graph traversal filters inactive endpoints and enforces node budgets', { skip: !process.env.MYSQL_TEST_PORT }, async (t) => {
  // 只创建独立临时库；CREATE 成功后才允许 finally 删除本次库，不接触现有数据集。
  const database = `shicai_graph_test_${process.pid}_${randomUUID().replaceAll('-', '')}`
  const config = { driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
    user: process.env.MYSQL_TEST_USER || 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database }
  const admin = await createMysqlConnection(config, false)
  let conn, created = false
  try {
    await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    created = true
    conn = await createMysqlConnection(config)
    const [[version]] = await conn.query('SELECT VERSION() AS version')
    t.diagnostic(`MySQL ${version.version}; isolated graph database`)
    for (const sql of [
      'CREATE TABLE material_groups (id INT PRIMARY KEY, name VARCHAR(100), deleted_at DATETIME)',
      'CREATE TABLE material_items (id INT PRIMARY KEY, group_id INT, item_type VARCHAR(32), title VARCHAR(100), value TEXT, deleted_at DATETIME)',
      `CREATE TABLE material_relation_types (type_key VARCHAR(64) PRIMARY KEY, forward_name VARCHAR(100), reverse_name VARCHAR(100),
        symmetric TINYINT, color VARCHAR(32), enabled TINYINT, sort_order INT, learning_role VARCHAR(32))`,
      `CREATE TABLE material_relations (id INT PRIMARY KEY, source_item_id INT, target_item_id INT, type_key VARCHAR(64),
        context_text TEXT, revision INT, created_at DATETIME, updated_at DATETIME, KEY idx_source (source_item_id), KEY idx_target (target_item_id))`,
      "INSERT INTO material_groups VALUES (1, '资料库', NULL), (2, '另一资料库', NULL)",
      "INSERT INTO material_relation_types VALUES ('references', '引用', '被引用', 0, NULL, 1, 0, 'path')",
    ]) await conn.query(sql)
    await conn.query('INSERT INTO material_items VALUES ?', [Array.from({ length: 16 }, (_, index) => {
      const id = index + 1
      return [id, id === 3 ? 2 : 1, 'text', null, '正文', null]
    })])
    const insertEdges = (edges) => conn.query('INSERT INTO material_relations VALUES ?', [edges.map(([source, target], index) =>
      [index + 1, source, target, 'references', '', 1, '2026-10-01', '2026-10-01'])])
    await insertEdges([[1, 2], [2, 3], [3, 4], [1, 5], [5, 6], [6, 4]])
    const repository = createRelationsRepository({ withConfiguredConn: (handler) => handler(conn), graphQueries: { enabled: () => false } })
    const path = () => repository.find_material_relation_path({ sourceItemId: 1, targetItemId: 4, maxDepth: 4 })
    const samePoint = async (id) => (await repository.find_material_relation_path({ sourceItemId: id, targetItemId: id, maxDepth: 4 })).found
    const actual = { activePath: (await path()).itemIds, activeSamePoint: await samePoint(1) }
    await conn.query("UPDATE material_items SET deleted_at = '2026-10-01' WHERE id = 2")
    actual.deletedItemPath = (await path()).itemIds
    actual.deletedSamePoint = await samePoint(2)
    await conn.query('UPDATE material_items SET deleted_at = NULL WHERE id = 2')
    await conn.query("UPDATE material_groups SET deleted_at = '2026-10-01' WHERE id = 2")
    actual.deletedGroupPath = (await path()).itemIds
    actual.deletedGroupSamePoint = await samePoint(3)
    const activeGraph = await repository.load_material_graph({ itemId: 1, depth: 3, limit: 10 })
    actual.includesDeletedGroupNode = activeGraph.nodes.some((node) => node.id === 3)
    actual.missingSamePoint = await samePoint(999)
    await conn.query('UPDATE material_groups SET deleted_at = NULL WHERE id = 2')
    await conn.query('DELETE FROM material_relations')
    await insertEdges(Array.from({ length: 15 }, (_, index) => [1, index + 2]))
    const bounded = await repository.load_material_graph({ itemId: 1, depth: 1, limit: 10 })
    actual.nodeCount = bounded.nodes.length
    actual.edgeCount = bounded.edges.length
    assert.deepEqual(actual, { activePath: [1, 2, 3, 4], activeSamePoint: true,
      deletedItemPath: [1, 5, 6, 4], deletedSamePoint: false, deletedGroupPath: [1, 5, 6, 4], deletedGroupSamePoint: false,
      includesDeletedGroupNode: false, missingSamePoint: false, nodeCount: 10, edgeCount: 9 })
  } finally {
    await conn?.end().catch(() => undefined)
    try { if (created) await admin.query(`DROP DATABASE \`${database}\``) }
    finally { await admin.end() }
  }
})