import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createMysqlConnection } from '../db/connection.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { loadGroups } from './app-data.mjs'
import { loadMaterialPage } from './material-helpers.mjs'
import { materialPageWithSequenceNumbers } from './material-page-sequence.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

async function verifySequencePages(conn) {
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const groupIds = []
  const schema = JSON.stringify({ fields: [{ id: 'difficulty', name: '难度', type: 'number' }] })
  for (const name of ['序号甲', '序号乙', '已归档']) {
    const [result] = await conn.execute('INSERT INTO material_groups (name, field_schema_json) VALUES (?, ?)', [name, schema])
    groupIds.push(Number(result.insertId))
  }
  // 交错 ID、删除间隙、禁用/置顶/收藏不能改变“组内全部有效素材”的序号语义。
  const values = Array.from({ length: 120 }, (_, index) => [
    groupIds[index % groupIds.length], `正文 ${index}`, index % 4 ? 1 : 0, index % 7,
    index % 11 === 0 ? 1 : 0, index % 13 === 0 ? 1 : 0,
    JSON.stringify({ difficulty: index % 5 }), index % 17 === 0 ? '2026-01-01 00:00:00' : null,
  ])
  await conn.query(`INSERT INTO material_items
    (group_id, value, enabled, weight, favorite, pinned, custom_fields_json, deleted_at) VALUES ?`, [values])
  await conn.execute('UPDATE material_groups SET archived = 1 WHERE id = ?', [groupIds[2]])
  // 保留改造前关联 COUNT 作为独立参照，避免用新窗口算法验证自己。
  const [reference] = await conn.query(`SELECT i.id, (
    SELECT COUNT(*) FROM material_items ranked
    WHERE ranked.group_id = i.group_id AND ranked.deleted_at IS NULL AND ranked.id <= i.id
  ) AS sequence_number FROM material_items i WHERE i.deleted_at IS NULL`)
  const expected = new Map(reference.map((row) => [Number(row.id), Number(row.sequence_number)]))
  const queries = [
    ...['created_desc', 'updated_desc', 'weight_desc', 'weight_asc', 'type_asc'].map((sortMode) => ({ sortMode })),
    ...['enabled', 'disabled', 'favorite', 'pinned'].map((statusFilter) => ({ groupId: groupIds[0], statusFilter })),
    { groupId: groupIds[1], customFieldFilters: [{ fieldId: 'difficulty', operator: 'gte', value: 2 }] },
    { groupId: groupIds[0], customFieldSort: { fieldId: 'difficulty', direction: 'desc' } },
    { groupId: groupIds[1], customFieldGroupBy: 'difficulty' },
    { groupId: groupIds[0], offset: 5 },
    { groupId: groupIds[2] },
  ]
  for (const query of queries) {
    let cursor
    const seen = new Set()
    for (let pageIndex = 0; pageIndex < 3; pageIndex += 1) {
      const page = await loadMaterialPage(conn, { ...query, limit: 7, cursor })
      assert.ok(page.items.length <= 7)
      for (const item of page.items) {
        assert.equal(item.sequenceNumber, expected.get(item.id), JSON.stringify(query))
        assert.notEqual(item.groupId, groupIds[2])
        assert.equal(seen.has(item.id), false, 'cursor must not repeat a row')
        seen.add(item.id)
      }
      if (!page.hasMore) break
      assert.ok(page.nextCursor)
      cursor = page.nextCursor
    }
  }
}

test('sequence window sorts only the ID range covered by each page', () => {
  const sql = materialPageWithSequenceNumbers('SELECT id, group_id FROM material_items LIMIT 200')
  assert.match(sql, /ranked.id BETWEEN bounds.min_id AND bounds.max_id/)
  assert.match(sql, /earlier.id < bounds.min_id/)
})

test('material sequence pages match legacy ranks across filters, gaps, groups and cursors', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try { await verifySequencePages(conn) } finally { await conn.end() }
})

test('mysql material sequence CTE preserves ranks in one query snapshot', { skip: !process.env.MYSQL_TEST_PORT }, async () => {
  const config = {
    driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_TEST_PORT), user: process.env.MYSQL_TEST_USER || 'root',
    password: process.env.MYSQL_TEST_PASSWORD || '', database: `shicai_sequence_${process.pid}_${Date.now()}`,
  }
  const admin = await createMysqlConnection(config, false)
  let conn
  try {
    await admin.query(`CREATE DATABASE \`${config.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    conn = await createMysqlConnection(config)
    await verifySequencePages(conn)
    // 模拟恢复后单库汇总缺行，核对目录、首屏、翻页和组内序号。
    const catalog = () => loadGroups(conn, { includeDisplayFeedback: false })
    const groups = await catalog()
    const groupId = groups.find((group) => group.name === '序号甲').id
    const query = { groupId, limit: 7 }
    const first = await loadMaterialPage(conn, query)
    const next = { ...query, cursor: first.nextCursor }
    const second = await loadMaterialPage(conn, next)
    const [removed] = await conn.execute('DELETE FROM material_catalog_totals WHERE group_id = ?', [groupId])
    assert.equal(removed.affectedRows, 1)
    assert.deepEqual(await catalog(), groups)
    assert.deepEqual(await loadMaterialPage(conn, query), first)
    assert.deepEqual(await loadMaterialPage(conn, next), second)
    await conn.execute("INSERT INTO material_items (group_id, value) VALUES (?, '补入')", [groupId])
    const expected = await loadGroups({ query: conn.query.bind(conn) }, { includeDisplayFeedback: false })
    assert.deepEqual(await catalog(), expected)
  } finally {
    await conn?.end()
    await admin.query(`DROP DATABASE IF EXISTS \`${config.database}\``)
    await admin.end()
  }
})