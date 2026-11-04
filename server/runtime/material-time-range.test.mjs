import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import { loadMaterialPage } from './material-helpers.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

test('material time ranges are optional and validated for direct and resource page queries', () => {
  assert.equal(validateCommandPayload('load_material_page', { groupId: 1 }).createdWithinDays, undefined)
  assert.equal(validateCommandPayload('load_material_page', { groupId: 1, createdWithinDays: null }).createdWithinDays, undefined)
  assert.equal(validateCommandPayload('load_material_page', { groupId: 1, createdWithinDays: '30' }).createdWithinDays, 30)
  for (const value of [0, -1, 36_501, 'invalid']) {
    assert.throws(() => validateCommandPayload('load_material_page', { groupId: 1, createdWithinDays: value }), /素材时间范围/)
  }
  const resource = validateCommandPayload('load_app_resources', { resources: ['materials'], materialQuery: { groupId: 1, createdWithinDays: 7 } })
  assert.equal(resource.materialQuery.createdWithinDays, 7)
})

test('material counts, cursor pages and custom-field pages apply the same creation window', async (t) => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const [group] = await conn.execute('INSERT INTO material_groups (name, field_schema_json) VALUES (?, ?)', ['时间筛选', JSON.stringify({ fields: [{ id: 'topic', name: '主题', type: 'text' }] })])
  const groupId = Number(group.insertId)
  for (const [days, enabled] of [[1, 1], [10, 0], [29, 1], [31, 1], [90, 1]]) {
    await conn.execute(`INSERT INTO material_items (group_id, value, enabled, tags_json, custom_fields_json, created_at)
      VALUES (?, ?, ?, '[]', ?, DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY))`, [groupId, `${days}天前`, enabled, JSON.stringify({ topic: '目标' }), days])
  }
  assert.equal((await loadMaterialPage(conn, { groupId })).total, 5)
  const query = { groupId, createdWithinDays: 30, limit: 2 }
  const first = await loadMaterialPage(conn, query)
  assert.equal(first.total, 3)
  assert.deepEqual(first.items.map((item) => item.value), ['1天前', '10天前'])
  assert.equal(first.items[1].enabled, false)
  assert.ok(first.nextCursor)
  const second = await loadMaterialPage(conn, { ...query, offset: 2, cursor: first.nextCursor })
  assert.equal(second.total, 3)
  assert.deepEqual(second.items.map((item) => item.value), ['29天前'])
  assert.equal(second.hasMore, false)
  const custom = await loadMaterialPage(conn, { ...query, customFieldFilters: [{ fieldId: 'topic', operator: 'eq', value: '目标' }], limit: 10 })
  assert.equal(custom.total, 3)
  assert.deepEqual(custom.items.map((item) => item.value), ['1天前', '10天前', '29天前'])
  assert.equal((await loadMaterialPage(conn, { groupId, createdWithinDays: 7 })).total, 1)
  assert.equal((await loadMaterialPage(conn, { groupId, createdWithinDays: null })).total, 5)
})

test('production material time predicates remain parameterized MySQL SQL in count and item reads', async () => {
  const calls = []
  const conn = { driver: 'mysql', query: async (sql, params) => { calls.push({ sql, params }); return sql.includes('COUNT(*) AS count') ? [[{ count: 0 }], []] : [[], []] } }
  await loadMaterialPage(conn, { groupId: 8, createdWithinDays: 30, offset: 200 })
  assert.equal(calls.length, 2)
  for (const { sql, params } of calls) {
    assert.match(sql, /i\.created_at >= DATE_SUB\(CURRENT_TIMESTAMP, INTERVAL \? DAY\)/)
    assert.deepEqual(params, [8, 30])
    assert.doesNotMatch(sql, /INTERVAL 30 DAY/)
  }
})