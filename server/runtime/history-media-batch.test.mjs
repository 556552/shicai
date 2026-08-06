import assert from 'node:assert/strict'
import test from 'node:test'
import { createHistoryMediaSnapshot } from './history-helpers.mjs'

test('history media snapshots batch asset writes and map returned identifiers', async () => {
  const writes = []
  const connection = {
    execute: async (sql) => {
      if (sql.includes('FROM generation_history_assets')) {
        return [[
          { id: 101, source_item_id: 7 },
          { id: 102, source_item_id: 7 },
        ], []]
      }
      throw new Error(`unexpected execute: ${sql}`)
    },
    query: async (sql, params) => {
      if (sql.includes('FROM material_items')) {
        return [[{ id: 7, group_id: 2, item_type: 'gallery', title: '图集', value: '' }], []]
      }
      if (sql.includes('FROM material_assets')) {
        return [[
          { item_id: 7, file_name: 'a.png', file_path: 'a', mime_type: 'image/png', file_size: 10, sort_order: 0 },
          { item_id: 7, file_name: 'b.png', file_path: 'b', mime_type: 'image/png', file_size: 20, sort_order: 1 },
        ], []]
      }
      if (sql.includes('INSERT INTO generation_history_assets')) {
        writes.push(params[0])
        return [{ affectedRows: params[0].length }, []]
      }
      throw new Error(`unexpected query: ${sql}`)
    },
  }

  const snapshot = JSON.parse(await createHistoryMediaSnapshot(connection, 12, [7], {}))
  assert.equal(writes.length, 1)
  assert.equal(writes[0].length, 2)
  assert.deepEqual(snapshot.items['7'].assetIds, [101, 102])
})
