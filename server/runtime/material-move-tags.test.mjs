import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createMaterialsRepository } from '../domain/materials.repository.mjs'
import { parseJsonObject } from '../utils/json.mjs'
import * as tags from './tags.mjs'

function repository(conn, overrides = {}) {
  return createMaterialsRepository({
    actorLabel: () => 'move-tags-test', appData: async () => ({}), parseJsonObject,
    uniquePositiveIds: (ids) => [...new Set(ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))],
    groupExists: async (connection, id) => Boolean((await connection.query(
      'SELECT id FROM material_groups WHERE id = ? AND deleted_at IS NULL', [id],
    ))[0][0]),
    syncMaterialGroupTags: tags.syncMaterialGroupTags,
    syncMaterialItemsTags: tags.syncMaterialItemsTags,
    withConfiguredConn: (handler) => handler(conn), writeOperationJournal: async () => undefined,
    ...overrides,
  })
}

async function fixture(t, count = 100, textSize = 128, customFields = false) {
  const db = new DatabaseSync(':memory:')
  const conn = new SqliteConnection(db, ':memory:')
  t.after(() => conn.end())
  db.exec(`CREATE TABLE material_groups (id INTEGER PRIMARY KEY, field_schema_json TEXT, deleted_at TEXT, archived INTEGER DEFAULT 0, parent_group_id INTEGER, content_mode TEXT DEFAULT 'direct');
    CREATE TABLE material_items (id INTEGER PRIMARY KEY, group_id INTEGER, revision INTEGER, title TEXT,
      value TEXT, tags_json TEXT, custom_fields_json TEXT, deleted_at TEXT);
    CREATE INDEX material_group ON material_items (group_id);
    CREATE TABLE material_custom_field_index_state (material_id INTEGER PRIMARY KEY);
    CREATE TABLE tags (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE);
    CREATE TABLE item_tags (target_type TEXT, item_id INTEGER, tag_id INTEGER, PRIMARY KEY (target_type, item_id, tag_id));`)
  for (const groupId of [1, 2, 3]) {
    const schema = customFields ? { fields: [{ id: 'field', name: `字段${groupId}`, type: groupId === 3 ? 'number' : 'text' }] } : {}
    await conn.execute('INSERT INTO material_groups (id, field_schema_json, deleted_at) VALUES (?, ?, NULL)', [groupId, JSON.stringify(schema)])
  }
  const insert = db.prepare('INSERT INTO material_items VALUES (?, ?, 1, ?, ?, ?, ?, ?)')
  for (let id = 1; id <= count; id += 1) {
    insert.run(id, id <= count / 2 ? 1 : 2, `标题 #title${id % 3}`, `内容 #body${id % 5} ${'x'.repeat(textSize)}`,
      id % 3 === 0 ? JSON.stringify([`explicit${id % 7}`]) : id % 3 === 1 ? '[]' : '{invalid',
      JSON.stringify({ field: `值${id}` }), id % 19 === 0 ? '2000-01-01' : null)
  }
  await tags.syncMaterialGroupTags(conn, 1)
  await tags.syncMaterialGroupTags(conn, 2)
  return conn
}

function trackConnection(conn, rejectTagInsert = false) {
  const stats = { calls: 0, textRows: 0, maxTextRows: 0, textBytes: 0, deletedLinks: 0, insertedLinks: 0 }
  const call = async (method, sql, params) => {
    if (rejectTagInsert && /INSERT IGNORE INTO item_tags/.test(sql)) throw new Error('simulated tag index failure')
    stats.calls += 1
    const result = await conn[method](sql, params)
    if (Array.isArray(result[0])) {
      const rows = result[0].filter((row) => Object.hasOwn(row, 'value'))
      stats.textRows += rows.length
      stats.maxTextRows = Math.max(stats.maxTextRows, rows.length)
      stats.textBytes += rows.reduce((sum, row) => sum + Buffer.byteLength(row.value ?? ''), 0)
    }
    if (/DELETE FROM item_tags/.test(sql)) stats.deletedLinks += Number(result[0].affectedRows)
    if (/INSERT IGNORE INTO item_tags/.test(sql)) stats.insertedLinks += Number(result[0].affectedRows)
    return result
  }
  return {
    stats,
    connection: {
      driver: conn.driver, query: (...args) => call('query', ...args), execute: (...args) => call('execute', ...args),
      beginTransaction: () => conn.beginTransaction(), commit: () => conn.commit(), rollback: () => conn.rollback(),
    },
  }
}

async function snapshot(conn) {
  const [items] = await conn.query('SELECT id, group_id, revision, custom_fields_json, tags_json, deleted_at FROM material_items ORDER BY id')
  const [groups] = await conn.query('SELECT id, field_schema_json FROM material_groups ORDER BY id')
  const [links] = await conn.query(`SELECT it.item_id, t.name FROM item_tags it JOIN tags t ON t.id = it.tag_id
    WHERE it.target_type = 'material' ORDER BY it.item_id, t.name`)
  return { items, groups, links }
}

test('moving one item reads and rebuilds only its own tags', async (t) => {
  const conn = await fixture(t, 2000, 8192)
  const tracked = trackConnection(conn)
  await repository(tracked.connection).move_items({ ids: [1, 1], groupId: 1, targetGroupId: 2 }, {})
  assert.equal(tracked.stats.textRows, 1, 'moving one item must not read both full libraries')
  assert.ok(tracked.stats.calls < 15, `unexpected SQL amplification: ${tracked.stats.calls}`)
  assert.equal(tracked.stats.deletedLinks, 2)
  assert.equal(tracked.stats.insertedLinks, 2)
  assert.equal((await conn.query('SELECT group_id, revision FROM material_items WHERE id = 1'))[0][0].revision, 2)
})

test('moving across groups matches former tag rebuilds, field remapping and scoped selection', async (t) => {
  const current = await fixture(t, 600, 64, true)
  const original = await fixture(t, 600, 64, true)
  const payloads = [
    { ids: [1, 1, 19, 20, 301, 9999], groupId: 1, targetGroupId: 3 },
    { ids: Array.from({ length: 520 }, (_, index) => index + 2), targetGroupId: 3 },
    { ids: [1, 20], groupId: 3, targetGroupId: 3 },
  ]
  for (const payload of payloads) {
    const ids = [...new Set(payload.ids)]
    const [beforeRows] = await original.query(`SELECT group_id FROM material_items
      WHERE id IN (${ids.map(() => '?').join(',')}) AND deleted_at IS NULL${payload.groupId ? ' AND group_id = ?' : ''}`,
    payload.groupId ? [...ids, payload.groupId] : ids)
    const sourceGroupIds = [...new Set(beforeRows.map((row) => Number(row.group_id)))]
    // 保留原同步实现作差分参照，命令的选中范围、事务及字段映射仍走真实仓储。
    const legacy = async (conn) => {
      await tags.syncMaterialGroupTags(conn, payload.targetGroupId)
      for (const sourceGroupId of sourceGroupIds) {
        if (sourceGroupId !== payload.targetGroupId) await tags.syncMaterialGroupTags(conn, sourceGroupId)
      }
    }
    const tracked = trackConnection(current)
    const actual = await repository(tracked.connection).move_items(payload, {})
    const expected = await repository(original, { syncMaterialItemsTags: legacy }).move_items(payload, {})
    assert.deepEqual(actual, expected)
    assert.deepEqual(await snapshot(current), await snapshot(original))
    assert.ok(tracked.stats.maxTextRows <= 250, `selected text batch grew to ${tracked.stats.maxTextRows}`)
  }
  assert.equal((await current.query('SELECT group_id, revision FROM material_items WHERE id = 19'))[0][0].revision, 1)
})

test('tag failure rolls back moved groups, revisions and custom fields', async (t) => {
  const conn = await fixture(t, 60, 64, true)
  const before = await snapshot(conn)
  const tracked = trackConnection(conn, true)
  await assert.rejects(repository(tracked.connection).move_items({ ids: [1, 31], targetGroupId: 3 }, {}), /simulated tag index failure/)
  assert.deepEqual(await snapshot(conn), before)
})

test('empty, missing and deleted selections preserve move rejection behavior', async (t) => {
  const conn = await fixture(t, 60)
  const before = await snapshot(conn)
  for (const ids of [[], [9999], [19, 38, 57]]) {
    await assert.rejects(repository(conn).move_items({ ids, targetGroupId: 2 }, {}), /请先选择素材/)
  }
  assert.deepEqual(await snapshot(conn), before)
})