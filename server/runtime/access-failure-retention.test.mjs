import assert from 'node:assert/strict'
import test from 'node:test'

process.env.ACCESS_FAILURE_SOURCE_LIMIT = '2'
const { assertAccessNotLocked, recordAccessFailure, clearAccessFailures, summarizeAccessFailures } = await import('./access.mjs')
const request = (ip) => ({ headers: {}, socket: { remoteAddress: ip } })

test('failure source capacity cannot evict a live lock or grow with new addresses', () => {
  const first = request('capacity-1'), second = request('capacity-2'), third = request('capacity-3')
  recordAccessFailure(first)
  recordAccessFailure(second)
  assert.throws(() => assertAccessNotLocked(third), { statusCode: 429 })
  assert.throws(() => recordAccessFailure(third), (error) => error.statusCode === 429 && error.retryAfterSeconds >= 1)
  assert.equal(summarizeAccessFailures(100).length, 2)
  clearAccessFailures(first)
  assert.doesNotThrow(() => assertAccessNotLocked(third))
  clearAccessFailures(second)
  clearAccessFailures(third)
})

test('expired sources release storage while live counts and lock windows remain intact', async () => {
  const { createAccessFailureStore } = await import('./access-failure-store.mjs')
  let time = 0
  const store = createAccessFailureStore({ maxSources: 10_000, windowMs: 100, maxFailures: 3, now: () => time, schedule: false })
  for (let index = 0; index < 10_000; index++) store.record(store.info(String(index)))
  store.record(store.info('0'))
  store.record(store.info('0'))
  assert.equal(store.info('0').count, 3)
  assert.equal(store.info('0').expiresAt, 100)
  assert.equal(store.size, 10_000)
  time = 100
  assert.equal(store.size, 0)
  assert.equal(store.info('new').count, 0)
  store.close()
})

test('removing the earliest source keeps saturation retry time aligned with the live window', async () => {
  const { createAccessFailureStore } = await import('./access-failure-store.mjs')
  let time = 0
  const store = createAccessFailureStore({ maxSources: 2, windowMs: 10_000, maxFailures: 3, now: () => time, schedule: false })
  store.record(store.info('first'))
  time = 1000
  store.record(store.info('second'))
  store.delete('first')
  time = 2000
  store.record(store.info('third'))
  assert.deepEqual(store.info('fourth'), { key: 'fourth', count: 3, expiresAt: 11_000, saturated: true })
  assert.equal(store.info('second').expiresAt, 11_000)
  store.close()
})

test('bounded TTL store preserves the latest main fixed-window rules over mixed operations', async () => {
  const { createAccessFailureStore } = await import('./access-failure-store.mjs')
  let time = 100_000, seed = 17
  const baseline = new Map()
  const maxSources = 20, windowMs = 1000, maxFailures = 3
  const store = createAccessFailureStore({ maxSources, windowMs, maxFailures, now: () => time, schedule: false })
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0)
  const prune = () => { for (const [key, entry] of baseline) { if (entry.expiresAt > time) break; baseline.delete(key) } }
  const info = (key) => {
    prune()
    const current = baseline.get(key)
    if (current) return { key, ...current }
    if (baseline.size >= maxSources) return { key, count: maxFailures, expiresAt: baseline.values().next().value.expiresAt, saturated: true }
    return { key, count: 0, expiresAt: time + windowMs }
  }
  for (let index = 0; index < 2000; index++) {
    time += random() % 11
    const key = String(random() % 47)
    if (index % 7 === 0) { baseline.delete(key); store.delete(key) }
    else {
      const expected = info(key)
      const actual = store.info(key)
      assert.deepEqual(actual, expected)
      if (index % 3 && !expected.saturated) {
        baseline.set(key, { count: expected.count + 1, expiresAt: expected.expiresAt })
        store.record(actual)
      }
    }
    prune()
    assert.deepEqual([...store.entries()], [...baseline])
  }
  store.close()
})

test('idle timer reclaims expired sources without another lookup', async (t) => {
  const { createAccessFailureStore } = await import('./access-failure-store.mjs')
  t.mock.timers.enable({ apis: ['setInterval'] })
  let time = 0
  const store = createAccessFailureStore({ maxSources: 2, windowMs: 1000, maxFailures: 3, now: () => time })
  store.record(store.info('idle'))
  const stored = store.entries()
  time = 1000
  t.mock.timers.tick(1000)
  assert.deepEqual([...stored], [])
  store.close()
})