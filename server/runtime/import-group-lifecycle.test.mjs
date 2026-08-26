import assert from 'node:assert/strict'
import test from 'node:test'
import { cancelImportSessionsForUnavailableGroup } from './import-group-lifecycle.mjs'

test('cancelImportSessionsForUnavailableGroup marks matching sessions cancelled', async () => {
  const executes = []
  const conn = {
    async query() {
      return [[{ id: 7 }, { id: 7 }, { id: 9 }]]
    },
    async execute(sql, params) {
      executes.push({ sql, params })
      return [{ affectedRows: 1 }]
    },
  }
  const count = await cancelImportSessionsForUnavailableGroup(conn, 3, '目标素材库已删除')
  assert.equal(count, 2)
  assert.match(executes[0].sql, /status = 'cancelled'/)
  assert.equal(executes[0].params[0], '目标素材库已删除')
  assert.deepEqual(executes[0].params.slice(1), [7, 9])
  assert.match(executes[1].sql, /status = 'failed'/)
})

test('cancelImportSessionsForUnavailableGroup ignores invalid group ids', async () => {
  const conn = {
    async query() { throw new Error('不应查询') },
    async execute() { throw new Error('不应更新') },
  }
  assert.equal(await cancelImportSessionsForUnavailableGroup(conn, 0, 'x'), 0)
})
