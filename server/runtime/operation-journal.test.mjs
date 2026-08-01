import assert from 'node:assert/strict'
import test from 'node:test'
import { writeOperationJournal } from './operation-journal.mjs'

test('operation journal accepts omitted nullable JSON fields', async () => {
  const calls = []
  const conn = {
    async execute(sql, params) {
      calls.push({ sql, params })
      return [{ affectedRows: 1 }]
    },
  }

  await writeOperationJournal(conn, {
    action: 'delete_material_category',
    targetType: 'material_category',
    after: { categoryId: 1 },
  })

  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].params.slice(7), [null, null, '{"categoryId":1}'])
})
