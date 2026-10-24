import assert from 'node:assert/strict'
import test from 'node:test'
import { withConsistentBackupSnapshot } from './backup-snapshot.mjs'

function connection(events) {
  return {
    query: async (sql) => { events.push(sql) },
    commit: async () => { events.push('commit') },
    rollback: async () => { events.push('rollback') },
  }
}

test('backup snapshot releases once before media work and preserves reading order', async () => {
  const events = []
  const result = await withConsistentBackupSnapshot(connection(events), async (release) => {
    events.push('read rows')
    await release()
    await release()
    events.push('read media')
    return { snapshot: true }
  })
  assert.deepEqual(result, { snapshot: true })
  assert.deepEqual(events, ['SET TRANSACTION ISOLATION LEVEL REPEATABLE READ', 'START TRANSACTION WITH CONSISTENT SNAPSHOT', 'read rows', 'commit', 'read media'])
})

test('backup read failure rolls back but a failure after early release does not', async () => {
  for (const earlyRelease of [false, true]) {
    const events = []
    await assert.rejects(withConsistentBackupSnapshot(connection(events), async (release) => {
      if (earlyRelease) await release()
      throw new Error('备份装配失败')
    }), /备份装配失败/)
    assert.equal(events.includes('rollback'), !earlyRelease)
    assert.equal(events.includes('commit'), earlyRelease)
  }
})

test('backup collection without media commits after successful collection', async () => {
  const events = []
  await withConsistentBackupSnapshot(connection(events), async () => { events.push('read rows') })
  assert.equal(events.at(-1), 'commit')
  assert.ok(events.indexOf('read rows') < events.indexOf('commit'))
})