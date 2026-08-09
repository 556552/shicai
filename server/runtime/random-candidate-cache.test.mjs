import assert from 'node:assert/strict'
import test from 'node:test'
import { cachedRandomCandidateBundle, clearRandomCandidateCache, randomCandidateDataVersion } from './random-candidate-cache.mjs'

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

test('random candidate data version includes shared database state', async () => {
  const version = await randomCandidateDataVersion({
    query: async () => [[{
      data_version: 8,
      material_updated_at: 'a',
      material_id: 9,
      group_updated_at: 'b',
      stats_updated_at: 'c',
      stats_history_id: 7,
    }]],
  })
  assert.match(version, /^[a-f0-9]{24}$/)
})

test('stale in-flight loads reuse the fresh generation without deleting it', async () => {
  clearRandomCandidateCache()
  let resolveStale
  let resolveFresh
  const stale = cachedRandomCandidateBundle('group:2', () => new Promise((resolve) => { resolveStale = resolve }))
  await Promise.resolve()
  clearRandomCandidateCache()
  const fresh = cachedRandomCandidateBundle('group:2', () => new Promise((resolve) => { resolveFresh = resolve }))
  await Promise.resolve()
  resolveStale({ items: ['stale'] })
  resolveFresh({ items: ['fresh'] })
  assert.deepEqual(await stale, { items: ['fresh'] })
  assert.deepEqual(await fresh, { items: ['fresh'] })
  let unexpectedLoads = 0
  assert.deepEqual(await cachedRandomCandidateBundle('group:2', async () => {
    unexpectedLoads += 1
    return { items: ['unexpected'] }
  }), { items: ['fresh'] })
  assert.equal(unexpectedLoads, 0)
})
