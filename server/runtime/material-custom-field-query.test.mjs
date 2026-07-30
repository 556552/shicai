import assert from 'node:assert/strict'
import test from 'node:test'
import { loadItemsForGroups, loadMaterialPage } from './material-helpers.mjs'

test('material export query can include disabled items explicitly', async () => {
  const queries = []
  const conn = {
    query: async (sql) => {
      queries.push(sql)
      return [[], []]
    },
  }

  await loadItemsForGroups(conn, [1])
  await loadItemsForGroups(conn, [1], { includeDisabled: true })

  assert.match(queries[0], /enabled = 1/)
  assert.doesNotMatch(queries[1], /enabled = 1/)
})

test('custom field pages scan lightweight rows and only hydrate the requested page', async () => {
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
      throw new Error(`unexpected execute: ${sql}`)
    },
    query: async (sql) => {
      queries.push(sql)
      if (sql.includes('SELECT i.id, i.custom_fields_json')) {
        return [[
          { id: 1, custom_fields_json: JSON.stringify({ difficulty: '简单' }) },
          { id: 2, custom_fields_json: JSON.stringify({ difficulty: '困难' }) },
        ], []]
      }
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
  assert.match(queries[0], /SELECT i\.id, i\.custom_fields_json/)
  assert.doesNotMatch(queries[0], /i\.value/)
  assert.match(queries[1], /WHERE id IN/)
})
