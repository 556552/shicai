import assert from 'node:assert/strict'
import test from 'node:test'
import { cachedRandomCandidateBundle, clearRandomCandidateCache } from './random-candidate-cache.mjs'

test('random candidate cache coalesces loaders and invalidates by resource generation', async () => {
  clearRandomCandidateCache()
  let loads = 0
  const loader = async () => ({ items: [++loads] })
  const [first, second] = await Promise.all([
    cachedRandomCandidateBundle('group:1', loader),
    cachedRandomCandidateBundle('group:1', loader),
  ])
  assert.deepEqual(first, { items: [1] })
  assert.equal(second, first)
  assert.equal(loads, 1)

  clearRandomCandidateCache()
  assert.deepEqual(await cachedRandomCandidateBundle('group:1', loader), { items: [2] })
})
