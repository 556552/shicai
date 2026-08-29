import assert from 'node:assert/strict'
import test from 'node:test'
import { createRandomRepository } from '../domain/random.repository.mjs'
import { generateRandomSelection } from '../random-engine.mjs'
import { generateRandomSelectionAsync } from './random-worker-client.mjs'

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

test('database-backed random generation uses the configured read lease', async () => {
  let readLeases = 0
  const conn = {
    async query(sql) {
      if (/FROM data_versions/.test(sql)) {
        return [[{
          data_version: 1,
          material_updated_at: '2026-08-29 00:00:00',
          material_id: 1,
          group_updated_at: '2026-08-29 00:00:00',
        }], []]
      }
      if (/field_schema_json/.test(sql)) return [[{ id: 1, field_schema_json: '{}' }], []]
      throw new Error(`unexpected query: ${sql}`)
    },
  }
  const context = {
    generateRandomSelection: () => ({ itemIds: [1], selections: [], meta: {}, diagnostics: {} }),
    loadItems: async () => [{ id: 1, groupId: 1, value: '读池素材', enabled: true, weight: 1, tags: [] }],
    loadItemsByIds: async () => [],
    loadRandomItemStats: async () => ({}),
    loadSettings: async () => ({ defaultGroupId: 1 }),
    materialRandomCandidates: (items) => items.map((item) => ({ ...item, uniqueKey: `${item.id}` })),
    normalizeRandomPreviousPayload: (value) => value ?? {},
    normalizeRandomRulePayload: (value) => value ?? {},
  }
  const commands = createRandomRepository({
    ...context,
    withConfiguredConn: () => {
      throw new Error('read-only generation must not acquire the writer lease')
    },
    withConfiguredReadConn: async (handler) => {
      readLeases += 1
      return handler(conn)
    },
  })

  const result = await commands.generate_random_selection({
    groupId: 1,
    compact: true,
    rule: { count: 1, allowRepeat: false },
    previous: {},
  })

  assert.deepEqual(result.itemIds, [1])
  assert.equal(readLeases, 1)

  let fallbackLeases = 0
  const fallbackCommands = createRandomRepository({
    ...context,
    withConfiguredConn: async (handler) => {
      fallbackLeases += 1
      return handler(conn)
    },
  })
  await fallbackCommands.generate_random_selection({ groupId: 1, compact: true, rule: { count: 1 }, previous: {} })
  assert.equal(fallbackLeases, 1)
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
