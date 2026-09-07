import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { createSharedChangeEventStore } from './shared-change-events.mjs'

async function waitFor(predicate, timeoutMs = 200) {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('等待共享变更事件重试超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

test('shared resource events cross instances once without replaying history', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  const withConnection = (handler) => handler(connection)
  const received = []
  const receivedByFirst = []
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const first = createSharedChangeEventStore({
      instanceId: 'instance-a',
      onEvent: (event) => receivedByFirst.push(event),
      pollMs: 60_000,
      retentionDays: 7,
      withConnection,
    })
    const second = createSharedChangeEventStore({
      instanceId: 'instance-b',
      onEvent: (event) => received.push(event),
      pollMs: 60_000,
      retentionDays: 7,
      withConnection,
    })
    await second.syncNow()
    await first.persist({ command: 'update_item', resources: [{ name: 'materials' }] })
    await second.syncNow()
    await second.syncNow()

    // 本地写入不能越过先到的远端事件，否则交错提交时会丢失资源失效通知。
    await second.persist({ command: 'update_quote', resources: [{ name: 'quotes' }] })
    await first.persist({ command: 'update_item', resources: [{ name: 'materials' }] })
    await first.syncNow()

    assert.deepEqual(received, [{
      command: 'update_item',
      resources: [{ name: 'materials' }],
      sourceClientId: '',
    }])
    assert.deepEqual(receivedByFirst, [{
      command: 'update_quote',
      resources: [{ name: 'quotes' }],
      sourceClientId: '',
    }])
    first.close()
    second.close()
  } finally {
    await connection.end()
  }
})

test('shared resource event is retained and retried after a transient database failure', async () => {
  let insertAttempts = 0
  const persisted = []
  const store = createSharedChangeEventStore({
    instanceId: 'instance-retry',
    onEvent() {},
    pollMs: 60_000,
    writeRetryMs: 5,
    withConnection: async (handler) => handler({
      query: async () => [[{ max_id: 0 }]],
      execute: async (sql, params) => {
        if (!/INSERT INTO resource_change_events/.test(sql)) return [{ affectedRows: 0 }]
        insertAttempts += 1
        if (insertAttempts === 1) throw Object.assign(new Error('数据库暂时不可用'), { code: 'ECONNRESET' })
        persisted.push(params)
        return [{ affectedRows: 1 }]
      },
    }),
  })
  try {
    await assert.rejects(
      store.persist({ command: 'update_item', resources: [{ name: 'materials' }] }),
      /数据库暂时不可用/,
    )
    await waitFor(() => persisted.length === 1)
    assert.equal(insertAttempts, 2)
    assert.equal(persisted[0][1], 'update_item')
    assert.deepEqual(JSON.parse(persisted[0][2]), [{ name: 'materials' }])
  } finally {
    store.close()
  }
})


test('switching databases discards the old cursor, failed writes and late poll results', async () => {
  let rows = [{ id: 500, instance_id: 'other', command_name: 'old', resources_json: '[{"name":"materials"}]' }]
  let holdPoll = false
  let releasePoll
  let captured
  const received = []
  const persisted = []
  const store = createSharedChangeEventStore({
    instanceId: 'test', pollMs: 60000, writeRetryMs: 60000, onEvent: (event) => received.push(event.command),
    withConnection: (fn) => fn({
      query: async () => [[{ max_id: rows.at(-1)?.id ?? 0 }]],
      execute: async (sql, params) => {
        if (/INSERT/.test(sql)) {
          if (rows[0]?.command_name === 'old') throw new Error('old database offline')
          persisted.push(params[1])
          return [{ affectedRows: 1 }]
        }
        const result = rows.filter((row) => row.id > params[0])
        if (holdPoll) {
          captured = true
          await new Promise((resolve) => { releasePoll = resolve })
        }
        return [result]
      },
    }),
  })
  try {
    await store.syncNow()
    await assert.rejects(store.persist({ command: 'old-write', resources: [{ name: 'materials' }] }), /offline/)
    rows.push({ ...rows[0], id: 501 })
    holdPoll = true
    const oldPoll = store.syncNow()
    await waitFor(() => captured)
    const resume = await store.suspend()
    rows = []
    holdPoll = false
    resume()
    await store.syncNow()
    releasePoll()
    await oldPoll
    rows.push({ id: 1, instance_id: 'other', command_name: 'new', resources_json: '[{"name":"quotes"}]' })
    await store.syncNow()
    await store.persist({ command: 'new-write', resources: [{ name: 'quotes' }] })
    assert.deepEqual(received, ['new'])
    assert.deepEqual(persisted, ['new-write'])
  } finally {
    releasePoll?.()
    store.close()
  }
})
