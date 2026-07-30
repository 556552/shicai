import assert from 'node:assert/strict'
import test from 'node:test'
import { createVersionsRepository } from '../domain/versions.repository.mjs'

test('sync conflict snapshots preserve request order across entity types', async () => {
  const repository = createVersionsRepository({
    withConfiguredConn: (handler) => handler({}),
    loadMaterialSnapshots: async (_conn, ids) => ids.map((id) => ({ id, revision: 4, assets: [] })),
    loadQuoteSnapshots: async (_conn, ids) => ids.map((id) => ({ id, revision: 5 })),
    loadHistorySnapshots: async () => [],
  })

  const result = await repository.load_sync_conflict_snapshots({
    entries: [
      { entityKey: 'quote:8', target: 'quote', id: 8 },
      { entityKey: 'material:7', target: 'material', id: 7 },
      { entityKey: 'history:9', target: 'history', id: 9 },
    ],
  })

  assert.deepEqual(result, [
    { entityKey: 'quote:8', target: 'quote', snapshot: { id: 8, revision: 5 } },
    { entityKey: 'material:7', target: 'material', snapshot: { id: 7, revision: 4, assets: [] } },
    { entityKey: 'history:9', target: 'history', snapshot: null },
  ])
})
