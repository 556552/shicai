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
        if (sql.includes('SELECT i.id, i.group_id, i.revision')) return [[{ id: 3, group_id: 1, content_hash: 'other' }]]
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

test('smart views keep the source snapshot separate from history groups and recheck their rule', async () => {
  clearRandomCandidateCache()
  let ruleJson = '{}'
  let changeDuringDraw = false
  const conn = {
    async execute(sql) {
      assert.match(sql, /FROM smart_views/)
      return [[{ id: 1, rule_json: ruleJson }]]
    },
    async query(sql, params) {
      if (sql.includes('AS dataset_scope')) return [[{ dataset_scope: 'smart-view-test' }]]
      if (sql.includes('FROM material_items i')) return [[{ id: 7, revision: 1, group_id: 3, value: '甲', enabled: 1 }]]
      if (sql.includes('field_schema_json FROM material_groups')) return [[{ id: 3, field_schema_json: '{}' }]]
      assert.match(sql, /FROM generation_history h/)
      assert.deepEqual(params, [3])
      return [[]]
    },
  }
  const repo = createRandomRepository({
    materialRandomCandidates, normalizeRandomPreviousPayload, normalizeRandomRulePayload,
    withConfiguredConn: (handler) => handler(conn),
    generateRandomSelection(...args) {
      if (changeDuringDraw) ruleJson = '{"groupIds":[99]}'
      return generateRandomSelection(...args)
    },
  })
  const draw = () => repo.generate_random_selection({
    source: { kind: 'smartView', smartViewId: 1 }, rule: { count: 1 }, compact: true, recentHistoryLimit: 1,
  })
  assert.deepEqual((await draw()).itemIds, [7])
  changeDuringDraw = true
  await assert.rejects(draw, { code: 'RANDOM_SOURCE_CHANGED' })
})

test('an empty dynamic smart view is reloaded when an item crosses its time boundary', async () => {
  clearRandomCandidateCache()
  let eligible = false
  const conn = {
    execute: async () => [[{ id: 1, rule_json: JSON.stringify({ conditions: [
      { field: 'created_at', operator: 'older_than_days', value: 1 },
    ] }) }]],
    async query(sql) {
      if (sql.includes('AS dataset_scope')) return [[{ dataset_scope: 'dynamic' }]]
      if (sql.includes('field_schema_json FROM material_groups')) return [[{ id: 1, field_schema_json: '{}' }]]
      assert.match(sql, /DATE_SUB/)
      return [eligible ? [{ id: 7, revision: 1, group_id: 1, value: '甲', enabled: 1, row_bytes: 512 }] : []]
    },
  }
  const repo = createRandomRepository({
    materialRandomCandidates, normalizeRandomPreviousPayload, normalizeRandomRulePayload, generateRandomSelection,
    withConfiguredConn: (handler) => handler(conn),
  })
  const draw = () => repo.generate_random_selection({
    source: { kind: 'smartView', smartViewId: 1 }, rule: { count: 1 }, compact: true,
  })
  await assert.rejects(draw, /没有可随机抽取的素材/)
  eligible = true
  assert.deepEqual((await draw()).itemIds, [7])
})

test('database draws evaluate formula dependencies only for the current filters and quotas', async () => {
  clearRandomCandidateCache()
  const schema = { fields: [
    { id: 'base', name: '底数', type: 'number', importAliases: ['原始'] },
    { id: 'double', name: '加倍', type: 'formula', formula: '{原始} * 2' },
    { id: 'combined', name: '合计', type: 'formula', formula: '{double} + {加倍}' },
  ] }
  const items = [1, 2, 3].map((value) => ({ id: value, groupId: 1, value: String(value), customFields: { base: value } }))
  let loads = 0, leases = 0
  const conn = { query: async (sql, params) => {
    if (sql.includes('SELECT i.id, i.group_id, i.revision')) return [params.map((id) => ({ id, group_id: 1 }))]
    if (sql.includes('AS dataset_scope')) return [[{ dataset_scope: 'formula-worker' }]]
    assert.match(sql, /field_schema_json FROM material_groups/)
    return [[{ id: 1, field_schema_json: JSON.stringify(schema) }]]
  } }
  const repo = createRandomRepository({
    materialRandomCandidates, normalizeRandomRulePayload, normalizeRandomPreviousPayload,
    loadItems: async () => { loads += 1; return items },
    withConfiguredConn: async (fn) => { leases += 1; try { return await fn(conn) } finally { leases -= 1 } },
    generateRandomSelectionAsync: (rule, candidates, previous, bundle) => {
      assert.equal(leases, 0)
      assert.deepEqual(candidates.map((item) => item.customFields), [{ base: 1 }, { base: 2 }, { base: 3 }])
      return generateRandomSelectionAsync(rule, candidates, previous, bundle)
    },
  })
  const draw = async (rule) => (await repo.generate_random_selection({ groupId: 1, compact: true, rule: { seed: 'x', ...rule } })).itemIds
  const match = (fieldId, value) => ({ customFields: [{ fieldId, value, operator: 'eq' }] })
  assert.deepEqual(await draw({ filters: match('combined', 8) }), [2])
  assert.deepEqual(await draw({ quotas: [{ count: 1, filters: match('double', 6) }] }), [3])
  assert.deepEqual(await draw({ filters: match('double', 2) }), [1])
  assert.deepEqual((await draw({ count: 3 })).sort(), [1, 2, 3])
  assert.equal(loads, 1)
  clearRandomCandidateCache()
})