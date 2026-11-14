import assert from 'node:assert/strict'
import test from 'node:test'
import { withNamedLock } from './named-lock.mjs'

test('a failed named-lock release destroys the pooled connection', async () => {
  let destroyed = false
  const conn = {
    driver: 'mysql',
    destroy() { destroyed = true },
    async query(sql) {
      if (`${sql}`.includes('GET_LOCK')) return [[{ acquired: 1 }]]
      throw new Error('connection lost')
    },
  }
  await withNamedLock(conn, 'library-file-quota', 1, async () => 'done')
  assert.equal(destroyed, true)
})
