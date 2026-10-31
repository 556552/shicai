import assert from 'node:assert/strict'
import test from 'node:test'
import { performance } from 'node:perf_hooks'
import {
  currentDatabaseRequestMetrics,
  finishDatabaseRequestMetrics,
  instrumentDatabaseConnection,
  instrumentDatabasePool,
  measureDatabaseOperation,
  snapshotDatabaseRequestMetrics,
  withDatabaseRequestMetrics,
} from './request-metrics.mjs'
import { limitPoolAcquisition } from './pool-admission.mjs'

const sampled = { sampleRate: 1 }
function deferred() {
  let resolve, reject
  const promise = new Promise((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

function driver(overrides = {}) {
  return {
    async query() { return [[{ ok: 1 }]] },
    async execute() { return [[{ ok: 2 }]] },
    async beginTransaction() {}, async commit() {}, async rollback() {},
    release() {}, destroy() {},
    ...overrides,
  }
}

test('samples once per request, leaves unsampled operations untouched, and restores parent context', async () => {
  let choices = 0
  const result = Promise.resolve('result')
  await withDatabaseRequestMetrics('sampled', async (store) => {
    assert.equal(currentDatabaseRequestMetrics(), store)
    await withDatabaseRequestMetrics('off', async () => {
      assert.equal(currentDatabaseRequestMetrics(), undefined)
      assert.equal(measureDatabaseOperation('query', () => result), result)
      assert.equal(snapshotDatabaseRequestMetrics(), undefined)
    }, { sampleRate: 0, random: () => { throw new Error('disabled sampling must not draw') } })
    assert.equal(currentDatabaseRequestMetrics(), store)
    await measureDatabaseOperation('query', () => result)
    assert.equal(snapshotDatabaseRequestMetrics().queryCount, 1)
    assert.equal(snapshotDatabaseRequestMetrics().sampleRate, 0.25)
  }, { sampleRate: 0.25, random: () => { choices += 1; return 0.2 } })
  assert.equal(choices, 1)
  assert.equal(currentDatabaseRequestMetrics(), undefined)
  withDatabaseRequestMetrics('miss', () => assert.equal(snapshotDatabaseRequestMetrics(), undefined), { sampleRate: 0.25, random: () => 0.8 })
})

test('counts SQL and transactions once and keeps statement values out of snapshots', async () => {
  const calls = []
  const raw = driver({ async execute(...args) { assert.equal(this, raw); calls.push(args); return 'saved' } })
  const connection = instrumentDatabaseConnection(raw)
  assert.equal(instrumentDatabaseConnection(connection), connection)
  await withDatabaseRequestMetrics('request-1', async () => {
    await connection.query('SELECT secret FROM private_table')
    assert.equal(await connection.execute('UPDATE private_table SET secret = ?', ['private-value']), 'saved')
    await connection.beginTransaction()
    await connection.commit()
    await connection.rollback()
    const metrics = snapshotDatabaseRequestMetrics()
    assert.equal(metrics.requestId, 'request-1')
    assert.equal(metrics.queryCount, 5)
    assert.ok(metrics.queryMs >= 0)
    assert.equal(metrics.queryErrorCount, 0)
    assert.equal(metrics.acquireCount, 0)
    assert.deepEqual(calls, [['UPDATE private_table SET secret = ?', ['private-value']]])
    assert.doesNotMatch(JSON.stringify(metrics), /secret|private/)
  }, sampled)
})

test('reused connections attribute concurrent SQL to the calling request', async () => {
  const a = deferred(), b = deferred()
  const connection = instrumentDatabaseConnection(driver({ query: (key) => key === 'a' ? a.promise : b.promise }))
  const first = withDatabaseRequestMetrics('a', async () => { await connection.query('a'); return snapshotDatabaseRequestMetrics() }, sampled)
  const second = withDatabaseRequestMetrics('b', async () => {
    await connection.query('b')
    await connection.execute('another')
    return snapshotDatabaseRequestMetrics()
  }, sampled)
  b.resolve('b'); a.resolve('a')
  const [left, right] = await Promise.all([first, second])
  assert.equal(left.requestId, 'a')
  assert.equal(right.requestId, 'b')
  assert.equal(left.queryCount, 1)
  assert.equal(right.queryCount, 2)
})

test('pool queue drain in a releasing request keeps acquisition metrics on the waiting request', async () => {
  const pool = instrumentDatabasePool(limitPoolAcquisition({
    getConnection: async () => driver(), end: async () => {},
  }, { connectionLimit: 1, queueLimit: 2, acquireTimeoutMs: 1000 }))
  assert.equal(instrumentDatabasePool(pool), pool)
  let release
  const releasing = deferred()
  const first = withDatabaseRequestMetrics('holder', async () => {
    const connection = await pool.getConnection()
    release = () => connection.release()
    await releasing.promise
    release()
    return snapshotDatabaseRequestMetrics()
  }, sampled)
  while (!release) await Promise.resolve()
  const second = withDatabaseRequestMetrics('waiter', async () => {
    const connection = await pool.getConnection()
    await connection.query('SELECT 1')
    connection.release()
    return snapshotDatabaseRequestMetrics()
  }, sampled)
  releasing.resolve()
  const [left, right] = await Promise.all([first, second])
  assert.equal(left.acquireCount, 1)
  assert.equal(left.queryCount, 0)
  assert.equal(right.acquireCount, 1)
  assert.equal(right.queryCount, 1)
  await pool.end()
})

test('records errors and timeouts once while retaining the original failure', async () => {
  const connectionError = Object.assign(new Error('connect timeout'), { code: 'ETIMEDOUT' })
  const queryError = Object.assign(new Error('query timeout'), { code: 'PROTOCOL_SEQUENCE_TIMEOUT' })
  const sqlError = Object.assign(new Error('invalid SQL'), { code: 'ER_PARSE_ERROR' })
  await withDatabaseRequestMetrics('failed', async () => {
    await assert.rejects(measureDatabaseOperation('acquire', () => Promise.reject(connectionError)), (error) => error === connectionError)
    await assert.rejects(measureDatabaseOperation('query', () => Promise.reject(queryError)), (error) => error === queryError)
    assert.throws(() => measureDatabaseOperation('query', () => { throw sqlError }), (error) => error === sqlError)
    const metrics = snapshotDatabaseRequestMetrics()
    assert.equal(metrics.acquireCount, 1)
    assert.equal(metrics.acquireErrorCount, 1)
    assert.equal(metrics.acquireTimeoutCount, 1)
    assert.equal(metrics.queryCount, 2)
    assert.equal(metrics.queryErrorCount, 2)
    assert.equal(metrics.queryTimeoutCount, 1)
  }, sampled)
})

test('finishing freezes totals and excludes work that completes or starts after the response', async () => {
  const pending = deferred()
  await withDatabaseRequestMetrics('closed', async (store) => {
    await measureDatabaseOperation('query', () => Promise.resolve(1))
    const inFlight = measureDatabaseOperation('query', () => pending.promise)
    const finished = finishDatabaseRequestMetrics(store)
    pending.resolve(2)
    await inFlight
    await measureDatabaseOperation('query', () => Promise.resolve(3))
    assert.deepEqual(snapshotDatabaseRequestMetrics(store), finished)
    assert.deepEqual(finishDatabaseRequestMetrics(store), finished)
    assert.equal(finished.queryCount, 2)
    assert.equal(Object.hasOwn(finished, 'active'), false)
  }, sampled)
  assert.equal(finishDatabaseRequestMetrics(undefined), undefined)
})

test('tracks connection and SQL elapsed time separately without double-counting failures', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  await withDatabaseRequestMetrics('timed', async () => {
    await measureDatabaseOperation('acquire', async () => { now += 12.345 })
    await measureDatabaseOperation('query', async () => { now += 30 })
    await assert.rejects(measureDatabaseOperation('query', async () => {
      now += 7
      throw Object.assign(new Error('query timeout'), { code: 'DB_QUERY_TIMEOUT' })
    }))
    const metrics = snapshotDatabaseRequestMetrics()
    assert.equal(metrics.acquireMs, 12.35)
    assert.equal(metrics.queryMs, 37)
    assert.equal(metrics.acquireCount, 1)
    assert.equal(metrics.queryCount, 2)
    assert.equal(metrics.queryErrorCount, 1)
    assert.equal(metrics.queryTimeoutCount, 1)
  }, sampled)
})

test('snapshots include in-flight SQL and acquisition time and close freezes their partial durations', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const query = deferred(), acquire = deferred()
  await withDatabaseRequestMetrics('disconnected', async (store) => {
    const queryResult = measureDatabaseOperation('query', () => query.promise)
    now = 1000
    const acquireResult = measureDatabaseOperation('acquire', () => acquire.promise)
    now = 10000
    assert.equal(snapshotDatabaseRequestMetrics().queryMs, 10000)
    assert.equal(snapshotDatabaseRequestMetrics().acquireMs, 9000)
    now = 12000
    const finished = finishDatabaseRequestMetrics(store)
    assert.equal(finished.queryMs, 12000)
    assert.equal(finished.acquireMs, 11000)
    now = 20000
    query.resolve(1); acquire.resolve(2)
    await Promise.all([queryResult, acquireResult])
    assert.deepEqual(snapshotDatabaseRequestMetrics(store), finished)
    assert.deepEqual(finishDatabaseRequestMetrics(store), finished)
  }, sampled)
})