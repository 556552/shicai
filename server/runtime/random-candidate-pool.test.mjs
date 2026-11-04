import assert from 'node:assert/strict'
import test from 'node:test'
import { createRandomRepository } from '../domain/random.repository.mjs'
import { generateRandomSelection } from '../random-engine.mjs'
import { generateRandomSelectionAsync } from './random-worker-client.mjs'
import { clearRandomCandidateCache } from './random-candidate-cache.mjs'
import { materialRandomCandidates, normalizeRandomPreviousPayload, normalizeRandomRulePayload } from './random-command-runtime.mjs'

test('ephemeral candidate pools use server random without opening the database', async () => {
  const commands = createRandomRepository({
    generateRandomSelection,
    normalizeRandomPreviousPayload: (value) => value ?? {},
    normalizeRandomRulePayload: (value) => ({ ...value, engine: 'server' }),
    withConfiguredConn: () => {
      throw new Error('ephemeral candidates must not open the database')
    },
  })

  const result = await commands.generate_random_selection({
    candidates: [
      { id: 'a', value: '第一段', weight: 1, enabled: true, uniqueKey: 'a', item: { id: 'a' } },
      { id: 'b', value: '第二段', weight: 1, enabled: true, uniqueKey: 'b', item: { id: 'b' } },
    ],
    compact: true,
    previous: {},
    rule: { count: 4, allowRepeat: true, seed: 'server-seed', weightMode: 'equal' },
  })

  assert.equal(result.itemIds.length, 4)
  assert.equal(result.meta.engine, 'server')
  assert.equal('selections' in result, false)
  assert.equal('values' in result, false)
})

test('server random filters ephemeral candidates by custom field values', () => {
  const result = generateRandomSelection({
    count: 1,
    allowRepeat: false,
    filters: { customFields: [{ fieldId: 'department', operator: 'eq', value: '研发' }] },
  }, [
    { id: 1, value: '甲', customFields: { department: '研发' }, item: { id: 1 } },
    { id: 2, value: '乙', customFields: { department: '市场' }, item: { id: 2 } },
  ])
  assert.deepEqual(result.itemIds, [1])
})

test('large server random pools run in the bounded worker without changing seeded results', async () => {
  const candidates = Array.from({ length: 2_100 }, (_, index) => ({
    id: index + 1,
    value: `素材 ${index + 1}`,
    weight: index % 5 + 1,
    uniqueKey: `item-${index + 1}`,
  }))
  const rule = { count: 8, allowRepeat: false, seed: 'worker-seed', weightMode: 'item' }
  const expected = generateRandomSelection(rule, candidates, {})
  const actual = await generateRandomSelectionAsync(rule, candidates, {})
  assert.deepEqual(actual.itemIds, expected.itemIds)
  assert.equal(actual.meta.poolHash, expected.meta.poolHash)
})

for (const excludeScope of ['uniqueKey', 'both']) {
  test(`recent history exclusions include matching content keys in ${excludeScope} mode`, async () => {
    clearRandomCandidateCache()
    const items = [
      { id: 1, groupId: 1, value: '相同内容', contentHash: 'same', weight: 1 },
      { id: 2, groupId: 1, value: '相同内容', contentHash: 'same', weight: 1 },
      { id: 3, groupId: 1, value: '其他内容', contentHash: 'other', weight: 1 },
      { id: 4, groupId: 1, value: '会话已抽取', contentHash: 'session', weight: 1 },
    ]
    const conn = {
      async query(sql) {
        if (sql.includes('AS dataset_scope')) return [[{ dataset_scope: 'recent-history' }]]
        if (sql.includes('field_schema_json FROM material_groups')) return [[{ id: 1, field_schema_json: '{}' }]]
        if (sql.includes('FROM generation_history h')) return [[{ sequence_json: '[1]', legacy_payload: null }]]
        throw new Error(`Unexpected query: ${sql}`)
      },
    }
    const commands = createRandomRepository({
      generateRandomSelection, materialRandomCandidates, normalizeRandomPreviousPayload, normalizeRandomRulePayload,
      loadItems: async () => items,
      withConfiguredConn: (handler) => handler(conn),
    })
    const result = await commands.generate_random_selection({
      groupId: 1,
      compact: true,
      recentHistoryLimit: 1,
      previous: { selectedUniqueKeys: ['session'] },
      rule: { count: 1, allowRepeat: false, seed: 'recent-history-key', excludePrevious: true, excludeScope },
    })
    assert.deepEqual(result.itemIds, [3])
    assert.equal(result.diagnostics.previousExcludedCount, 3)
  })
}
