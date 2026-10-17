import assert from 'node:assert/strict'
import test from 'node:test'
import { createBackgroundsRepository } from './backgrounds.repository.mjs'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'

function fixedBackgroundRepository(rows) {
  const calls = []
  const repository = createBackgroundsRepository({
    withConfiguredReadConn: (run) => run({ execute: async (sql, params) => {
      calls.push({ sql, params })
      return [rows]
    } }),
    backgroundAssetFromRow: (row) => ({ id: row.id, contentHash: row.content_hash, enabled: Boolean(row.enabled) }),
  })
  return { repository, calls }
}

test('get_background_asset restores a fixed image with a bounded primary-key read regardless of random eligibility', async () => {
  const { repository, calls } = fixedBackgroundRepository([{ id: 7, content_hash: 'fixed', enabled: 0 }])
  const result = await repository.get_background_asset(validateCommandPayload('get_background_asset', { id: '7' }))
  assert.deepEqual(result, { id: 7, contentHash: 'fixed', enabled: false })
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].params, [7])
  assert.match(calls[0].sql, /WHERE id = \? AND deleted_at IS NULL\s+LIMIT 1/)
  assert.doesNotMatch(calls[0].sql, /enabled = 1|weight > 0/)
})

test('get_background_asset returns null for deleted or unavailable images', async () => {
  const { repository } = fixedBackgroundRepository([])
  assert.equal(await repository.get_background_asset({ id: 7 }), null)
})

test('get_background_asset rejects invalid identifiers before database access', () => {
  for (const id of [0, -1, 1.5, 'not-an-id', undefined]) {
    assert.throws(() => validateCommandPayload('get_background_asset', { id }), /背景图片 ID/)
  }
})