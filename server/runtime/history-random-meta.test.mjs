import assert from 'node:assert/strict'
import test from 'node:test'
import { createHistoryMediaSnapshot, loadHistorySnapshots } from './history-helpers.mjs'

async function roundTripMeta(meta) {
  const connection = {
    query: async (sql) => {
      if (sql.includes('FROM material_items')) return [[{ id: 7, group_id: 2, item_type: 'text', title: null, value: '素材' }]]
      if (sql.includes('FROM material_assets')) return [[]]
      throw new Error(`unexpected query: ${sql}`)
    },
  }
  const resultPayload = await createHistoryMediaSnapshot(connection, 12, [7], meta)
  const [history] = await loadHistorySnapshots({
    query: async () => [[{ id: 12, group_id: 2, result_payload: resultPayload }]],
  }, [12])
  return history.resultPayload.meta
}

test('history round trip preserves item and custom-field filters with existing metadata', async () => {
  const filters = {
    tags: ['exam'], itemTypes: ['text'], groupIds: [2], tagMatch: 'all', itemIds: [7, 8],
    customFields: [
      { fieldId: 'difficulty', operator: 'gte', value: 3 },
      { fieldId: 'subject', operator: 'eq', value: ['数学', '语文'] },
      { fieldId: 'enabled', operator: 'eq', value: true },
    ],
  }
  const meta = await roundTripMeta({ algorithm: 'weighted-v6', seed: 'history', filters, diagnostics: { inputCount: 2 } })

  assert.deepEqual(meta.filters, filters)
  assert.equal(meta.algorithm, 'weighted-v6')
  assert.equal(meta.seed, 'history')
  assert.deepEqual(meta.diagnostics, { inputCount: 2 })
})

test('history round trip keeps an explicit empty item filter', async () => {
  assert.deepEqual((await roundTripMeta({ filters: { itemIds: [] } })).filters, { itemIds: [] })
})

test('history keeps the full supported item range and bounds oversized item filters', async () => {
  const itemIds = Array.from({ length: 50_000 }, (_, index) => index + 1)
  const meta = await roundTripMeta({ filters: { itemIds }, quotas: [{ count: 1, filters: { itemIds } }] })
  assert.equal(meta.filters.itemIds.length, 50_000)
  assert.deepEqual(meta.filters.itemIds, itemIds)
  assert.deepEqual(meta.quotas[0].filters.itemIds, itemIds)
  const bounded = await roundTripMeta({ filters: { itemIds: [...itemIds, 50_001] } })
  assert.equal(bounded.filters.itemIds.length, 50_000)
  assert.equal(bounded.filters.itemIds.at(-1), 50_000)
})

test('history round trip preserves all quota filters without nested quota metadata', async () => {
  const quotas = [
    { count: 2, filters: { itemIds: [7, 8], customFields: [{ fieldId: 'difficulty', operator: 'lte', value: 3 }] } },
    { count: 1, filters: { groupIds: [2], tags: ['exam'], tagMatch: 'all', itemTypes: ['text'] } },
    { count: 1, filters: { itemIds: [] } },
    { count: 1 },
  ]
  const meta = await roundTripMeta({ quotas: quotas.map((quota) => ({ ...quota, quotas: [{ count: 10001 }] })) })

  assert.deepEqual(meta.quotas, quotas)
})

test('history quota metadata is bounded by generation count and rejects partial quota plans', async () => {
  const maxQuotas = Array.from({ length: 10_000 }, () => ({ count: 1 }))
  assert.equal((await roundTripMeta({ quotas: maxQuotas })).quotas.length, 10_000)
  assert.equal((await roundTripMeta({ quotas: [...maxQuotas, { count: 1 }] })).quotas, undefined)
  assert.equal((await roundTripMeta({ quotas: [{ count: 10_000 }, { count: 1 }] })).quotas, undefined)
  assert.equal((await roundTripMeta({ quotas: [{ count: 1 }, { count: 0 }] })).quotas, undefined)
})

test('history custom-field metadata does not recursively retain nested arrays or objects', async () => {
  const meta = await roundTripMeta({ filters: {
    customFields: [{ fieldId: 'subject', operator: 'eq', value: ['数学', ['语文'], { unexpected: true }] }],
  } })

  assert.deepEqual(meta.filters.customFields, [{ fieldId: 'subject', operator: 'eq', value: ['数学'] }])
})