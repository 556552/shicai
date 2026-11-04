import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { loadItemsForGroups, loadMaterialPage } from './material-helpers.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

test('material export query can include disabled items explicitly', async () => {
  const queries = []
  const conn = {
    query: async (sql) => {
      queries.push(sql)
      return [[], []]
    },
  }

  await loadItemsForGroups(conn, [1])
  assert.ok(queries.every((sql) => /enabled = 1/.test(sql)))
  queries.length = 0
  await loadItemsForGroups(conn, [1], { includeDisabled: true })
  assert.ok(queries.every((sql) => !/enabled = 1/.test(sql)))
})

test('custom field pages use the normalized index and only hydrate the requested page', async () => {
  const queries = []
  const conn = {
    execute: async (sql) => {
      if (sql.includes('SELECT field_schema_json')) {
        return [[{
          field_schema_json: JSON.stringify({
            fields: [{ id: 'difficulty', name: '难度', type: 'text' }],
          }),
        }], []]
      }
      if (sql.includes('material_custom_field_index_state')) return [[], []]
      throw new Error(`unexpected execute: ${sql}`)
    },
    query: async (sql) => {
      queries.push(sql)
      if (sql.includes('COUNT(*) AS count')) return [[{ count: 1 }], []]
      if (sql.includes('SELECT i.id')) return [[{ id: 2 }], []]
      if (sql.includes('WHERE id IN')) {
        return [[{
          id: 2,
          revision: 1,
          group_id: 1,
          item_type: 'text',
          title: '目标素材',
          value: '正文',
          tags_json: '[]',
          enabled: 1,
          weight: 1,
          custom_fields_json: JSON.stringify({ difficulty: '困难' }),
        }], []]
      }
      throw new Error(`unexpected query: ${sql}`)
    },
  }

  const page = await loadMaterialPage(conn, {
    groupId: 1,
    customFieldFilters: [{ fieldId: 'difficulty', operator: 'eq', value: '困难' }],
    limit: 1,
    offset: 0,
  })

  assert.equal(page.total, 1)
  assert.deepEqual(page.items.map((item) => item.id), [2])
  assert.match(queries[0], /material_custom_field_index/)
  assert.match(queries[0], /SELECT i\.id/)
  assert.equal(queries.length, 2)
  assert.doesNotMatch(queries.join('\n'), /SELECT i\.id, i\.custom_fields_json/)
  assert.match(queries[1], /WHERE id IN/)
})

test('material search projection preserves exact field boundaries and follows revisions', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const [groupResult] = await connection.execute(
      'INSERT INTO material_groups (name, field_schema_json) VALUES (?, ?)',
      ['索引测试库', JSON.stringify({ fields: [{ id: 'difficulty', name: '难度', type: 'text' }] })],
    )
    const groupId = Number(groupResult.insertId)
    await connection.execute(
      `INSERT INTO material_items
        (group_id, item_type, title, value, tags_json, custom_fields_json, source_meta_json)
       VALUES (?, 'text', ?, ?, '[]', ?, ?)`,
      [groupId, '标题', 'Alpha Needle', JSON.stringify({ difficulty: '困难' }), JSON.stringify({ source: '资料库' })],
    )
    await connection.execute(
      `INSERT INTO material_items
        (group_id, item_type, title, value, tags_json, custom_fields_json)
       VALUES (?, 'text', 'def', 'abc', '[]', '{}')`,
      [groupId],
    )

    const searchPage = await loadMaterialPage(connection, { groupId, searchTerm: 'needle', limit: 20 })
    assert.equal(searchPage.total, 1)
    assert.equal(searchPage.items[0]?.value, 'Alpha Needle')
    const boundaryPage = await loadMaterialPage(connection, { groupId, searchTerm: 'abcdef', limit: 20 })
    assert.equal(boundaryPage.total, 0)
    const customPage = await loadMaterialPage(connection, {
      groupId,
      customFieldFilters: [{ fieldId: 'difficulty', operator: 'eq', value: '困难' }],
      limit: 20,
    })
    assert.equal(customPage.total, 1)

    await connection.execute(
      "UPDATE material_items SET value = '已更新', revision = revision + 1 WHERE id = ?",
      [searchPage.items[0].id],
    )
    const refreshedPage = await loadMaterialPage(connection, { groupId, searchTerm: 'needle', limit: 20 })
    assert.equal(refreshedPage.total, 0)
  } finally {
    await connection.end()
  }
})

test('custom field pages use a stable cursor after the first page', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const fieldSchema = { fields: [{ id: 'difficulty', name: '难度', type: 'text' }] }
    const [groupResult] = await connection.execute(
      'INSERT INTO material_groups (name, field_schema_json) VALUES (?, ?)',
      ['游标测试库', JSON.stringify(fieldSchema)],
    )
    const groupId = Number(groupResult.insertId)
    for (const difficulty of ['中等', '困难', '简单']) {
      await connection.execute(
        `INSERT INTO material_items (group_id, item_type, value, tags_json, custom_fields_json)
         VALUES (?, 'text', ?, '[]', ?)`,
        [groupId, difficulty, JSON.stringify({ difficulty })],
      )
    }
    const query = {
      groupId,
      customFieldSort: { fieldId: 'difficulty', direction: 'asc' },
      limit: 1,
    }
    const first = await loadMaterialPage(connection, query)
    const second = await loadMaterialPage(connection, { ...query, offset: 1, cursor: first.nextCursor })

    assert.equal(first.total, 3)
    assert.equal(first.hasMore, true)
    assert.ok(first.nextCursor)
    assert.equal(second.offset, 1)
    assert.notEqual(second.items[0]?.id, first.items[0]?.id)
  } finally {
    await connection.end()
  }
})
