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


test('every coalesced caller rechecks invalidation and shares the fresh result', async () => {
  clearRandomCandidateCache()
  let resolveStale
  let resolveFresh
  let loads = 0
  const loader = () => {
    loads += 1
    return new Promise((resolve) => { if (loads === 1) resolveStale = resolve; else resolveFresh = resolve })
  }
  const stale = Array.from({ length: 32 }, () => cachedRandomCandidateBundle('group:shared', loader))
  await Promise.resolve()
  clearRandomCandidateCache()
  const fresh = cachedRandomCandidateBundle('group:shared', loader)
  await Promise.resolve()
  resolveStale({ items: ['stale'] })
  const expected = { items: ['fresh'] }
  resolveFresh(expected)
  const results = await Promise.all([...stale, fresh])
  assert.ok(results.every((value) => value === expected), 'all waiters must follow the current cache generation')
  assert.equal(loads, 2, 'invalidation must reuse one fresh load for every old waiter')
})

test('pending candidate loads stay coalesced and TTL starts at completion', async (t) => {
  clearRandomCandidateCache()
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  let resolveLoad
  let loads = 0
  const loader = () => { loads += 1; return new Promise((resolve) => { resolveLoad = resolve }) }
  const first = cachedRandomCandidateBundle('group:slow', loader)
  await Promise.resolve()
  const finishFirst = resolveLoad
  now += 60 * 60_000
  const joined = cachedRandomCandidateBundle('group:slow', loader)
  await Promise.resolve()
  const expected = { items: ['loaded'] }
  // 即使旧版启动了第二个加载也将它结束，断言失败时不留下悬挂任务。
  finishFirst(expected)
  resolveLoad(expected)
  assert.deepEqual(await Promise.all([first, joined]), [expected, expected])
  assert.equal(loads, 1, 'a slow pending request must not expire into duplicate database work')
  assert.equal(await cachedRandomCandidateBundle('group:slow', async () => ({ items: ['unexpected'] })), expected)
  now += 60 * 60_000
  const refreshed = { items: ['refreshed'] }
  assert.equal(await cachedRandomCandidateBundle('group:slow', async () => refreshed), refreshed)
})