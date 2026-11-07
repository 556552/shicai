import assert from 'node:assert/strict'
import test from 'node:test'
import { selectRandomQuotas } from '../../shared/randomQuotaSelection.mjs'
import { createSeededRandom } from '../../shared/seededRandom.mjs'

const candidate = (uniqueKey, weight = 1, id = uniqueKey) => ({ uniqueKey, weight, id, item: { id } })
const orderedSample = (pool, count, repeat) => Array.from({ length: Math.min(count, repeat ? count : pool.length) }, (_, index) => pool[index % pool.length])
const keys = (selections) => selections.map((item) => item.uniqueKey)

test('overlapping quotas reassign a scarce candidate instead of rejecting a feasible result', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((key) => candidate(key))
  const result = selectRandomQuotas({ candidates: [a, b, c], count: 3,
    quotas: [{ count: 1, candidates: [a, b] }, { count: 1, candidates: [a] }], sample: orderedSample })
  assert.deepEqual(result.batches.map((batch) => keys(batch.selections)), [['b'], ['a'], ['c']])
  assert.deepEqual(result.batches.map((batch) => batch.quotaIndex), [0, 1, null])
})

test('iterative augmentation follows several quotas and preserves each quota representative', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((key) => candidate(key))
  const otherA = candidate('a', 1, 'quota-3-a')
  const result = selectRandomQuotas({ candidates: [a, b, c, d], count: 4,
    quotas: [{ count: 1, candidates: [a, b] }, { count: 1, candidates: [b, c] },
      { count: 1, candidates: [c, d] }, { count: 1, candidates: [otherA] }], sample: orderedSample })
  assert.deepEqual(result.batches.map((batch) => keys(batch.selections)), [['b'], ['c'], ['d'], ['a']])
  assert.equal(result.batches[3].selections[0], otherA)
  assert.equal(new Set(keys(result.selections)).size, 4)
})

test('disjoint and repeat quotas keep the original small sample fast path', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((key) => candidate(key))
  const calls = []
  const sample = (pool, count, repeat) => { calls.push([pool.length, count, repeat]); return orderedSample(pool, count, repeat) }
  selectRandomQuotas({ candidates: [a, b, c, d], count: 2,
    quotas: [{ count: 1, candidates: [a, b] }, { count: 1, candidates: [c, d] }], sample })
  assert.deepEqual(calls, [[2, 1, false], [2, 1, false]])
  calls.length = 0
  const repeated = selectRandomQuotas({ candidates: [a], count: 3, allowRepeat: true,
    quotas: [{ count: 2, candidates: [a] }, { count: 1, candidates: [a] }], sample })
  assert.deepEqual(keys(repeated.selections), ['a', 'a', 'a'])
  assert.deepEqual(calls, [[1, 2, true], [1, 1, true]])
})

test('seeded weighted priority is reproducible and retains the injected weighting', () => {
  const pool = [candidate('heavy', 100), candidate('light'), candidate('spare')]
  const draw = (seed) => {
    const random = createSeededRandom(seed)
    return selectRandomQuotas({ candidates: pool, count: 2,
      quotas: [{ count: 1, candidates: pool }, { count: 1, candidates: pool }],
      sample: (items, count) => items.map((item) => ({ item, score: -Math.log(Math.max(Number.MIN_VALUE, random())) / item.weight }))
        .sort((left, right) => left.score - right.score).slice(0, count).map(({ item }) => item),
    })
  }
  assert.deepEqual(draw('replay'), draw('replay'))
  const heavyFirst = Array.from({ length: 100 }, (_, index) => draw(`seed-${index}`).selections[0].uniqueKey === 'heavy').filter(Boolean).length
  assert.ok(heavyFirst > 90)
})

test('impossible shared capacity and configured complexity budgets fail without truncation', () => {
  const pool = ['a', 'b', 'c'].map((key) => candidate(key))
  const options = { candidates: pool, count: 3,
    quotas: [{ count: 2, candidates: pool.slice(0, 2) }, { count: 1, candidates: pool.slice(0, 2) }], sample: orderedSample }
  assert.throws(() => selectRandomQuotas(options), /无法同时满足全部配额/)
  assert.throws(() => selectRandomQuotas({ ...options, maxEdges: 3 }), /候选超过计算预算/)
  assert.throws(() => selectRandomQuotas({ ...options, maxSteps: 1 }), /匹配超过计算预算/)
  assert.throws(() => selectRandomQuotas({ ...options, count: 2 }), /配额合计/)
})

test('large overlapping capacities use linear free-candidate scans without recursive stacks', () => {
  const pool = Array.from({ length: 3000 }, (_, index) => candidate(String(index)))
  const result = selectRandomQuotas({ candidates: pool, count: 3000, maxSteps: 5000,
    quotas: [{ count: 1500, candidates: pool }, { count: 1500, candidates: pool }], sample: orderedSample })
  assert.equal(result.selections.length, 3000)
  assert.equal(new Set(keys(result.selections)).size, 3000)
})