import assert from 'node:assert/strict'
import test from 'node:test'
import { cancelImportSessionsForUnavailableGroup, reconcileImportSessionsForUnavailableGroups } from './import-group-lifecycle.mjs'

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

test('reconcileImportSessionsForUnavailableGroups cancels missing and archived targets', async () => {
  const executes = []
  let scanned = false
  const conn = {
    async query(_sql, params = []) {
      if (!scanned) {
        scanned = true
        return [[
          { id: 1, target_group_id: 5, group_id: null, group_deleted_at: null, group_archived: 0 },
          { id: 2, target_group_id: 8, group_id: 8, group_deleted_at: null, group_archived: 1 },
        ]]
      }
      return [[{ id: Number(params[0]) === 5 ? 1 : 2 }]]
    },
    async execute(sql, params) {
      executes.push({ sql, params })
      return [{ affectedRows: 1 }]
    },
  }
  const count = await reconcileImportSessionsForUnavailableGroups(conn)
  assert.equal(count, 2)
  assert.equal(executes.some((item) => item.params[0] === '目标素材库已删除'), true)
  assert.equal(executes.some((item) => item.params[0] === '目标素材库已归档'), true)
})

test('reconcileImportSessionsForUnavailableGroups is a no-op when every target exists', async () => {
  const conn = {
    async query() { return [[]] },
    async execute() { throw new Error('不应更新') },
  }
  assert.equal(await reconcileImportSessionsForUnavailableGroups(conn), 0)
})
