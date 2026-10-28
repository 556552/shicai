import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { loadRelationsForItem, materialNodesByIds, materialNodeFromRow, relationFromRow } from './relation-helpers.mjs'

// 保留优化前的完整投影，差分验证预览、排序和关系元数据。
const baselineSelect = `
  SELECT r.id, r.source_item_id, r.target_item_id, r.type_key, r.context_text, r.revision,
    r.created_at, r.updated_at,
    t.forward_name, t.reverse_name, t.symmetric, t.color, t.enabled, t.sort_order,
    t.learning_role,
    source.id AS source_id, source.group_id AS source_group_id, source.item_type AS source_item_type,
    source.title AS source_title, source.value AS source_value, source_group.name AS source_group_name,
    target.id AS target_id, target.group_id AS target_group_id, target.item_type AS target_item_type,
    target.title AS target_title, target.value AS target_value, target_group.name AS target_group_name
  FROM material_relations r
  INNER JOIN material_relation_types t ON t.type_key = r.type_key
  INNER JOIN material_items source ON source.id = r.source_item_id AND source.deleted_at IS NULL
  INNER JOIN material_groups source_group ON source_group.id = source.group_id AND source_group.deleted_at IS NULL
  INNER JOIN material_items target ON target.id = r.target_item_id AND target.deleted_at IS NULL
  INNER JOIN material_groups target_group ON target_group.id = target.group_id AND target_group.deleted_at IS NULL
  WHERE r.source_item_id = ? OR r.target_item_id = ?
  ORDER BY r.updated_at DESC, r.id DESC LIMIT ?`

async function fixture(t, values) {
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
    INSERT INTO material_groups VALUES (1, '资料库', NULL);
    INSERT INTO material_relation_types VALUES ('references', '引用', '被引用', 0, NULL, 1, 0, 'path');
  `)
  const insert = db.prepare('INSERT INTO material_items VALUES (?, 1, ?, ?, ?, NULL)')
  values.forEach((value, index) => insert.run(index + 1, index % 2 ? 'text' : 'markdown', index % 2 ? '标题' : null, value))
  const edge = db.prepare("INSERT INTO material_relations VALUES (?, 1, ?, 'references', ?, 1, '2026-10-01', '2026-10-01')")
  values.slice(1).forEach((_, index) => edge.run(index + 1, index + 2, `关系${index}`))
  return conn
}

test('relation and standalone node previews preserve Unicode, NUL and boundary semantics', async (t) => {
  const values = ['', null, '短正文', 'a'.repeat(1000), '中'.repeat(1000), '😀'.repeat(300), 'a'.repeat(239) + '😀tail']
  for (const length of [0, 1, 119, 239, 240, 241]) values.push('中'.repeat(length) + '\0' + '😀尾部'.repeat(300))
  let seed = 71
  const alphabet = ['a', '中', '😀', '\n', '\t', '\0', 'e\u0301']
  for (let sample = 0; sample < 80; sample += 1) {
    let value = ''
    for (let index = 0; index < 300 + sample; index += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      value += alphabet[seed % alphabet.length]
    }
    values.push(value)
  }
  const conn = await fixture(t, values)
  const nodes = await materialNodesByIds(conn, values.map((_, index) => index + 1))
  const [originalNodes] = await conn.query(`SELECT i.id AS node_id, i.group_id AS node_group_id, i.item_type AS node_item_type,
    i.title AS node_title, i.value AS node_value, g.name AS node_group_name FROM material_items i
    INNER JOIN material_groups g ON g.id = i.group_id WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL ORDER BY i.id`)
  assert.deepEqual(nodes, originalNodes.map((row) => materialNodeFromRow(row, 'node')))
  values.forEach((value, index) => {
    if (!value?.includes('\0')) assert.equal(nodes[index].valuePreview, `${value ?? ''}`.slice(0, 240))
  })
  const [baseline] = await conn.query(baselineSelect, [1, 1, values.length])
  assert.deepEqual(await loadRelationsForItem(conn, 1, values.length), baseline.map(relationFromRow))
})

test('relation and node queries return bounded previews before reaching the application', async (t) => {
  const values = Array.from({ length: 61 }, (_, index) => `${index}:` + '正文😀'.repeat(10_000))
  const conn = await fixture(t, values)
  const projected = []
  const tracked = { query: async (...args) => {
    const result = await conn.query(...args)
    projected.push(...result[0])
    return result
  } }
  const relations = await loadRelationsForItem(tracked, 1, 100)
  const nodes = await materialNodesByIds(tracked, [1, 2, 3])
  assert.equal(relations.length, 60)
  assert.equal(nodes.length, 3)
  for (const row of projected) {
    for (const [key, value] of Object.entries(row)) {
      if (key.endsWith('_value')) assert.ok([...value].length <= 240, `${key} returned the full document`)
    }
  }
  const [baseline] = await conn.query(baselineSelect, [1, 1, 100])
  assert.deepEqual(relations, baseline.map(relationFromRow))
})