import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { executeReliableDraw as executeV1 } from './reliable-random-engine.mjs'
import { executeReliableDraw, initialReliableState, normalizeReliableConfig } from './reliable-random-engine-v2.mjs'

const candidate = (id, weight = 1, uniqueKey = id) => ({ id, value: id.toUpperCase(), weight, uniqueKey })
const config = (options = {}) => normalizeReliableConfig({ candidates: [candidate('a'), candidate('b'), candidate('c')], maxWinsPerKey: 0, ...options })

function freeze(value) {
  if (value && typeof value === 'object') { Object.freeze(value); Object.values(value).forEach(freeze) }
  return value
}

test('v2 has its own fixed replay vector while v1 stays unchanged', () => {
  const input = config({ candidates: [candidate('a', 3), candidate('b'), candidate('c', 2)], count: 2 })
  const result = executeReliableDraw(input, initialReliableState(), 'golden-seed')
  assert.equal(result.algorithm, 'reliable-v2')
  assert.deepEqual(result.itemIds, ['a', 'b'])
  assert.deepEqual(result.nextState, { round: 1, winCounts: { a: 1, b: 1 }, missRounds: 0 })
  assert.deepEqual(executeV1(input, initialReliableState(), 'golden-seed').itemIds, ['c', 'a'])
  assert.deepEqual(result, executeReliableDraw(JSON.parse(JSON.stringify(input)), initialReliableState(), 'golden-seed'))
  assert.deepEqual(result, JSON.parse(JSON.stringify(result)))
})

test('equal subnormal weights no longer favor the final candidate', () => {
  const normal = config({ candidates: [candidate('a', Number.MIN_VALUE), candidate('b', Number.MIN_VALUE)] })
  const reversed = { ...normal, candidates: [...normal.candidates].reverse() }
  const wins = { a: 0, b: 0 }
  for (let index = 0; index < 4096; index += 1) {
    const seed = `fairness-audit-${index}`
    const first = executeReliableDraw(normal, initialReliableState(), seed).itemIds[0]
    const second = executeReliableDraw(reversed, initialReliableState(), seed).itemIds[0]
    assert.notEqual(first, second)
    wins[first] += 1
  }
  // 固定输入的回归检测，不把小样本接近均匀当成数学公平性的证明。
  assert.ok(wins.a > 1800 && wins.a < 2300, JSON.stringify(wins))
})

test('byte stream remains reproducible across HMAC blocks and rejection attempts', () => {
  const input = config({ candidates: [candidate('a'), candidate('b', 2), candidate('c', 3)], count: 1000, allowRepeat: true })
  const result = executeReliableDraw(input, initialReliableState(), 'v2-long-stream')
  assert.equal(createHash('sha256').update(JSON.stringify(result.itemIds)).digest('hex'), 'e004d1dc947dc8df8b214fcf30530ae595d72b8092136c932c38dffd0525d997')
  assert.deepEqual(result.nextState.winCounts, { a: 188, c: 502, b: 310 })
  assert.deepEqual(result, executeReliableDraw(input, initialReliableState(), 'v2-long-stream'))
})

test('v2 continues v1 state without changing capacity or guarantee rules', () => {
  const input = config({ candidates: [candidate('common', 1_000_000), candidate('rare', Number.MIN_VALUE)], capacities: { rare: 1 },
    guarantee: { enabled: true, afterMisses: 3, targetKeys: ['rare'] } })
  let state = executeV1(input, initialReliableState(), 'upgrade-one').nextState
  state = executeReliableDraw(input, state, 'upgrade-two').nextState
  assert.equal(state.missRounds, 2)
  const forced = executeReliableDraw(input, state, 'upgrade-three')
  assert.equal(forced.guaranteed, true)
  assert.deepEqual(forced.itemIds, ['rare'])
  assert.equal(forced.nextState.missRounds, 0)
  state = executeReliableDraw(input, forced.nextState, 'upgrade-four').nextState
  state = executeReliableDraw(input, state, 'upgrade-five').nextState
  const before = structuredClone(state)
  assert.throws(() => executeReliableDraw(input, freeze(state), 'depleted'), /必中目标/)
  assert.deepEqual(state, before)
})

test('extreme weights still fill full batches and share strict identity capacity', () => {
  const input = config({ candidates: [candidate('huge', 1_000_000), candidate('tiny', Number.MIN_VALUE)], count: 2 })
  assert.deepEqual(executeReliableDraw(input, initialReliableState(), 'all-weights').itemIds, ['huge', 'tiny'])
  const repeated = config({ candidates: [candidate('a', 1, 'shared'), candidate('b', 2, 'shared')],
    count: 2, allowRepeat: true, capacities: { shared: 3 } })
  const first = executeReliableDraw(repeated, initialReliableState(), 'repeat')
  assert.deepEqual(first.nextState.winCounts, { shared: 2 })
  assert.throws(() => executeReliableDraw(repeated, first.nextState, 'repeat-full'), /容量不足/)
  assert.throws(() => executeReliableDraw({ ...repeated, allowRepeat: false }, initialReliableState(), 'no-repeat'), /容量不足/)
  assert.throws(() => executeReliableDraw(config({ candidates: [candidate('zero', 0)] }), initialReliableState(), 'zero'), /容量不足/)
})

test('frozen inputs and payloads stay immutable, invalid state or seed fails before drawing', () => {
  const input = freeze(config({ candidates: [{ ...candidate('__proto__'), item: { text: 'history' } }] }))
  const state = freeze(initialReliableState())
  const result = executeReliableDraw(input, state, 'frozen')
  assert.deepEqual(result.nextState.winCounts, { ['__proto__']: 1 })
  assert.equal(result.selections[0].item.text, 'history')
  assert.deepEqual(state, initialReliableState())
  assert.throws(() => executeReliableDraw(input, state, ''), /种子/)
  assert.throws(() => executeReliableDraw(input, { round: 1, winCounts: {}, missRounds: 0 }, 'bad-state'), /统计与完成轮数/)
  assert.throws(() => executeReliableDraw(input, { round: 0, winCounts: {}, missRounds: 1 }, 'bad-miss'), /连续未中/)
})