import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { createSharedChangeEventStore } from './shared-change-events.mjs'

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
