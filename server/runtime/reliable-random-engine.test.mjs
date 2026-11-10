import assert from 'node:assert/strict'
import test from 'node:test'
import { executeReliableDraw, initialReliableState, normalizeReliableConfig, RELIABLE_RANDOM_ALGORITHM } from './reliable-random-engine.mjs'

const candidate = (id, weight = 1, uniqueKey = id) => ({ id, value: id.toUpperCase(), weight, uniqueKey })
const config = (options = {}) => normalizeReliableConfig({ candidates: [candidate('a'), candidate('b'), candidate('c')], ...options })

function freeze(value) {
  if (value && typeof value === 'object') { Object.freeze(value); Object.values(value).forEach(freeze) }
  return value
}

test('versioned seeds preserve a fixed reference result and complete JSON snapshots', () => {
  const input = config({ candidates: [candidate('a', 3), candidate('b'), candidate('c', 2)], count: 2, maxWinsPerKey: 0 })
  const result = executeReliableDraw(input, initialReliableState(), 'golden-seed')
  assert.equal(RELIABLE_RANDOM_ALGORITHM, 'reliable-v1')
  assert.deepEqual(result.itemIds, ['c', 'a'])
  assert.deepEqual(result.nextState, { round: 1, winCounts: { c: 1, a: 1 }, missRounds: 0 })
  assert.deepEqual(result, executeReliableDraw(JSON.parse(JSON.stringify(input)), initialReliableState(), 'golden-seed'))
  assert.deepEqual(result, JSON.parse(JSON.stringify(result)))
})

test('the configured Nth round must contain a target and resets the missed-round count', () => {
  const input = config({ candidates: [candidate('common', 1_000_000), candidate('rare', 1e-100)], maxWinsPerKey: 0,
    guarantee: { enabled: true, afterMisses: 3, targetKeys: ['rare'] } })
  let state = initialReliableState()
  for (let round = 1; round <= 6; round += 1) {
    const result = executeReliableDraw(input, state, `guarantee-${round}`)
    assert.equal(result.guaranteed, round % 3 === 0)
    assert.deepEqual(result.itemIds, [round % 3 === 0 ? 'rare' : 'common'])
    assert.equal(result.nextState.missRounds, round % 3)
    state = result.nextState
  }
})

test('natural target hits reset the guarantee without marking a forced round', () => {
  const input = config({ candidates: [candidate('target')], maxWinsPerKey: 0,
    guarantee: { enabled: true, afterMisses: 3, targetKeys: ['target'] } })
  let state = initialReliableState()
  for (let round = 0; round < 4; round += 1) {
    const result = executeReliableDraw(input, state, `natural-${round}`)
    assert.equal(result.guaranteed, false)
    assert.equal(result.nextState.missRounds, 0)
    state = result.nextState
  }
})

test('afterMisses one forces every successful batch and respects the full requested count', () => {
  const input = config({ count: 2, maxWinsPerKey: 0, guarantee: { enabled: true, afterMisses: 1, targetKeys: ['c'] } })
  const result = executeReliableDraw(input, initialReliableState(), 'batch')
  assert.equal(result.guaranteed, true)
  assert.equal(result.itemIds.length, 2)
  assert.equal(result.itemIds[0], 'c')
  assert.equal(new Set(result.itemIds).size, 2)
})

test('global capacities apply across rounds and to repeated selections in a batch', () => {
  const input = config({ candidates: [candidate('a')], count: 2, allowRepeat: true, maxWinsPerKey: 0, capacities: { a: 3 } })
  const first = executeReliableDraw(input, initialReliableState(), 'capacity')
  assert.deepEqual(first.itemIds, ['a', 'a'])
  assert.equal(first.nextState.winCounts.a, 2)
  const original = structuredClone(first.nextState)
  assert.throws(() => executeReliableDraw(input, freeze(first.nextState), 'insufficient'), /容量不足/)
  assert.deepEqual(first.nextState, original)
})

test('default unlimited and explicit zero capacities have separate meanings', () => {
  const input = config({ count: 4, allowRepeat: true, maxWinsPerKey: 0, capacities: { a: 0, b: 0 } })
  assert.deepEqual(executeReliableDraw(input, initialReliableState(), 'unlimited').itemIds, ['c', 'c', 'c', 'c'])
  assert.throws(() => executeReliableDraw(config({ capacities: { a: 0, b: 0, c: 0 } }), initialReliableState(), 'empty'), /容量不足/)
})

test('same unique key shares inventory and in-batch identity while id mode keeps candidates separate', () => {
  const candidates = [candidate('a', 1, 'shared'), candidate('b', 1, 'shared')]
  assert.throws(() => executeReliableDraw(config({ candidates, count: 2, maxWinsPerKey: 0 }), initialReliableState(), 'duplicate'), /容量不足/)
  const separate = executeReliableDraw(config({ candidates, count: 2, keyMode: 'id' }), initialReliableState(), 'separate')
  assert.deepEqual([...separate.itemIds].sort(), ['a', 'b'])
  const shared = executeReliableDraw(config({ candidates, allowRepeat: true, count: 2, maxWinsPerKey: 2 }), initialReliableState(), 'shared')
  assert.deepEqual(shared.nextState.winCounts, { shared: 2 })
  assert.throws(() => executeReliableDraw(config({ candidates, allowRepeat: true, count: 2, maxWinsPerKey: 2 }), shared.nextState, 'depleted'), /容量不足/)
})

test('unavailable forced targets fail atomically without relaxing the guarantee', () => {
  const input = config({ maxWinsPerKey: 0, capacities: { c: 0 }, guarantee: { enabled: true, afterMisses: 1, targetKeys: ['c'] } })
  const state = freeze(initialReliableState())
  assert.throws(() => executeReliableDraw(freeze(input), state, 'no-target'), /必中目标/)
  assert.deepEqual(state, initialReliableState())
  const zeroWeight = config({ candidates: [candidate('common'), candidate('target', 0)], maxWinsPerKey: 0,
    guarantee: { enabled: true, afterMisses: 1, targetKeys: ['target'] } })
  assert.throws(() => executeReliableDraw(zeroWeight, state, 'zero-weight'), /必中目标/)
})

test('inputs remain unchanged and archived payloads do not depend on later live data', () => {
  const source = { candidates: [{ ...candidate('a'), item: { text: 'old', nested: [true, 2] } }], maxWinsPerKey: 0 }
  const snapshot = config(source)
  source.candidates[0].value = 'changed'
  source.candidates[0].item.text = 'new'
  const input = freeze(snapshot), before = freeze(initialReliableState())
  const first = executeReliableDraw(input, before, 'historical')
  assert.equal(first.selections[0].item.text, 'old')
  assert.equal(first.values[0], 'A')
  assert.deepEqual(first, executeReliableDraw(input, before, 'historical'))
})

test('zero weights are excluded and tiny remaining weights survive large removals', () => {
  const result = executeReliableDraw(config({ candidates: [candidate('large', 1_000_000), candidate('tiny', 1e-100), candidate('zero', 0)], count: 2 }), initialReliableState(), 'small')
  assert.deepEqual(result.itemIds, ['large', 'tiny'])
  assert.throws(() => executeReliableDraw(config({ candidates: [candidate('zero', 0)] }), initialReliableState(), 'zero'), /容量不足/)
})

test('configuration and persisted states reject invalid boundaries and unknown identities', () => {
  for (const patch of [
    { candidates: [] }, { candidates: [candidate('a'), candidate('a')] }, { count: 0 }, { count: 1001 },
    { allowRepeat: 'false' }, { keyMode: 'bad' }, { maxWinsPerKey: -1 }, { capacities: { unknown: 1 } },
    { candidates: [candidate('a', NaN)] }, { candidates: [candidate('a', -1)] },
    { guarantee: { enabled: true, targetKeys: [] } }, { guarantee: { enabled: true, targetKeys: ['missing'] } },
    { guarantee: { enabled: true, afterMisses: 0, targetKeys: ['a'] } },
  ]) assert.throws(() => config(patch))
  assert.throws(() => normalizeReliableConfig({ candidates: [candidate('a'), candidate('b')] }, { maxCandidates: 1 }), /候选数量/)
  const input = config()
  for (const state of [
    { round: 1, winCounts: {}, missRounds: 0 }, { round: 0, winCounts: { a: 1 }, missRounds: 0 },
    { round: 1, winCounts: { unknown: 1 }, missRounds: 0 }, { round: 1, winCounts: { a: 1 }, missRounds: 2 },
    { round: 2, winCounts: { a: 2 }, missRounds: 0 },
  ]) assert.throws(() => executeReliableDraw(input, state, 'bad-state'))
  assert.throws(() => executeReliableDraw(input, initialReliableState(), ''), /种子/)
})

test('ordinary object keys do not mutate prototypes and item JSON stays bounded', () => {
  const input = config({ candidates: [candidate('__proto__'), candidate('constructor')], count: 2 })
  const result = executeReliableDraw(input, initialReliableState(), 'keys')
  assert.equal(Object.hasOwn(result.nextState.winCounts, '__proto__'), true)
  assert.equal(result.nextState.winCounts.__proto__, 1)
  assert.equal(Object.getPrototypeOf(result.nextState.winCounts), Object.prototype)
  const cyclic = {}; cyclic.self = cyclic
  assert.throws(() => config({ candidates: [{ ...candidate('a'), item: cyclic }] }), /结构预算/)
  assert.throws(() => config({ candidates: [{ ...candidate('a'), item: { invalid: NaN } }] }), /普通对象/)
  assert.throws(() => config({ candidates: [{ ...candidate('a'), item: new Date() }] }), /普通对象/)
})