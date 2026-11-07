import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SqliteConnection } from '../db/sqlite.mjs'
import { loadArchivedMaterialGroups } from './material-archive-query.mjs'
import { MATERIAL_COMMAND_PAYLOAD_SCHEMAS } from '../../shared/materialCommandSchemas.mjs'

const query = MATERIAL_COMMAND_PAYLOAD_SCHEMAS.load_archived_material_groups

test('archive query bounds pages and validates cursors without requiring a payload', () => {
  assert.deepEqual(query(), { search: '', beforeId: null, limit: 30 })
  assert.equal(query({ limit: 100, search: ' 名称 ' }).search, '名称')
  assert.throws(() => query({ limit: 101 }), /每页数量/)
  assert.throws(() => query({ beforeId: -1 }), /分页位置/)
  assert.throws(() => query({ search: 'x'.repeat(201) }), /搜索内容/)
})

test('archive pages omit inherited and deleted archives, search literal names and retain parent status', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await conn.query('CREATE TABLE material_groups (id INTEGER PRIMARY KEY, name TEXT, parent_group_id INTEGER, content_mode TEXT DEFAULT \'direct\', archived INTEGER DEFAULT 0, archived_at TEXT, deleted_at TEXT)')
    await conn.query('INSERT INTO material_groups (id, name, parent_group_id, content_mode, archived, deleted_at) VALUES ?', [[
      [1, '正常库', null, 'direct', 0, null], [2, '归档父库', null, 'modules', 1, null],
      [3, '仅父库归档的子库', 2, 'direct', 0, null], [4, '单独归档子库', 2, 'direct', 1, null],
      [5, '独立归档库 100%_=', null, 'direct', 1, null], [6, '删除库', null, 'modules', 1, '2026-11-01'],
      [7, '已删除子库', 2, 'direct', 1, '2026-11-01'], [8, '父库删除的子库', 6, 'direct', 1, null],
      [9, '父库缺失的子库', 999, 'direct', 1, null],
    ]])
    const first = await loadArchivedMaterialGroups(conn, { limit: 2 })
    assert.deepEqual(first.items.map((group) => group.id), [5, 4])
    assert.equal(first.hasMore, true)
    assert.equal(first.nextBeforeId, 4)
    assert.equal(first.items[1].parentArchived, true)
    assert.equal(first.items[1].parentName, '归档父库')
    const second = await loadArchivedMaterialGroups(conn, { limit: 2, beforeId: first.nextBeforeId })
    assert.deepEqual(second.items.map((group) => group.id), [2])
    assert.equal(second.hasMore, false)
    assert.equal(second.nextBeforeId, null)
    assert.deepEqual((await loadArchivedMaterialGroups(conn, { search: '%_=' })).items.map((group) => group.id), [5])
    assert.deepEqual((await loadArchivedMaterialGroups(conn, { search: '归档父库' })).items.map((group) => group.id), [4, 2])
    await conn.execute('UPDATE material_groups SET archived = 0 WHERE id = 2')
    const restored = await loadArchivedMaterialGroups(conn)
    assert.deepEqual(restored.items.map((group) => group.id), [5, 4])
    assert.equal(restored.items[1].parentArchived, false)
  } finally { await conn.end() }
})