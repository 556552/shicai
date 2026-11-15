import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'
import { limitPoolAcquisition } from './pool-admission.mjs'
import { instrumentDatabaseConnection, instrumentDatabasePool, measureDatabaseOperation, snapshotDatabaseRequestMetrics, withDatabaseRequestMetrics } from './request-metrics.mjs'

const source = await readFile(process.env.MYSQL_POOL_TEST_SOURCE || new URL('./connection.mjs', import.meta.url), 'utf8')
const flush = async () => { for (let turn = 0; turn < 12; turn += 1) await Promise.resolve() }
const deferred = () => {
  let resolve, reject
  const promise = new Promise((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

function runtime({ connect, query, execute, destroy, initialize } = {}) {
  const stats = { connects: 0, initializations: 0, releases: 0, destroys: 0, ends: 0, driverQueued: 0, options: null }
  let busy = false
  const driverQueue = []
  const raw = {
    connection: {},
    query(statement, values) {
      const sql = typeof statement === 'string' ? statement : statement.sql
      // 真实工厂先设置会话；初始化不能进入测试刻意挂起的业务 SQL 驱动。
      if (sql === 'SET SESSION cte_max_recursion_depth = 4294967295') {
        stats.initializations += 1
        return initialize ? initialize.call(this, statement, values) : Promise.resolve([{}])
      }
      return query ? query.call(this, statement, values) : Promise.resolve([[{ ok: 1 }]])
    },
    execute: execute || (async () => [[{ ok: 1 }]]),
    async beginTransaction() {}, async commit() {}, async rollback() {},
    release() {
      stats.releases += 1
      if (driverQueue.length) { stats.driverQueued -= 1; driverQueue.shift().resolve(raw) }
      else busy = false
    },
    destroy() { stats.destroys += 1; busy = false; raw.connection = {}; destroy?.() },
  }
  const driver = {
    getConnection() {
      stats.connects += 1
      if (connect) return connect(raw)
      if (!busy) { busy = true; return Promise.resolve(raw) }
      if (!stats.options.waitForConnections) return Promise.reject(new Error('No connections available.'))
      if (driverQueue.length >= stats.options.queueLimit) return Promise.reject(new Error('Queue limit reached.'))
      const waiter = deferred()
      driverQueue.push(waiter); stats.driverQueued += 1
      return waiter.promise
    },
    async end() {
      stats.ends += 1
      for (const waiter of driverQueue.splice(0)) waiter.reject(new Error('Pool is closed.'))
      stats.driverQueued = 0
    },
  }
  const context = {
    mysql: {
      createPool(options) { stats.options = options; return driver },
      createConnection: () => Promise.resolve(raw),
    },
    limitPoolAcquisition, instrumentDatabaseConnection, instrumentDatabasePool, measureDatabaseOperation, setTimeout, clearTimeout, console,
    DB_ACQUIRE_TIMEOUT_MS: 50, DB_QUERY_TIMEOUT_MS: 100,
    DB_POOL_CONNECTION_LIMIT: 1, DB_POOL_EFFECTIVE_CONNECTION_LIMIT: 1,
    DB_POOL_QUEUE_LIMIT: 2, DB_POOL_MAX_IDLE: 1, DB_POOL_IDLE_TIMEOUT_MS: 1000,
    DB_CONNECT_TIMEOUT_MS: 100, validateDbConfig() {},
  }
  // 在独立作用域使用可控驱动验证真实工厂，避免生产代码增加测试注入接口。
  vm.runInNewContext(source.replace(/^import [\s\S]*? from ['"][^'"]+['"]\n/gm, '').replace(/^export /gm, ''), context)
  const config = { host: 'local', port: 3306, user: 'test', database: 'test' }
  return { pool: context.createMysqlPool(config), createConnection: () => context.createMysqlConnection(config), stats, raw }
}

test('expired acquisition waiters free capacity while a lease remains occupied', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { pool, stats } = runtime()
  const held = await pool.getConnection()
  for (let iteration = 0; iteration < 20; iteration += 1) {
    const first = assert.rejects(pool.getConnection(), { code: 'DB_CONNECTION_ACQUIRE_TIMEOUT' })
    const second = assert.rejects(pool.getConnection(), { code: 'DB_CONNECTION_ACQUIRE_TIMEOUT' })
    await assert.rejects(pool.getConnection(), { code: 'DB_CONNECTION_QUEUE_FULL' })
    t.mock.timers.tick(50)
    await Promise.all([first, second])
  }
  assert.equal(stats.connects, 1, 'queued callers must not enter the non-cancellable driver queue')
  assert.equal(stats.driverQueued, 0)
  held.release()
  await pool.end()
})

test('admission is FIFO and each lease releases capacity at most once', async () => {
  const { pool, stats } = runtime()
  const held = await pool.getConnection()
  const order = []
  const next = pool.getConnection().then((connection) => { order.push(1); return connection })
  const last = pool.getConnection().then((connection) => { order.push(2); return connection })
  held.release(); held.release(); held.destroy()
  const second = await next
  assert.deepEqual(order, [1])
  assert.equal(stats.connects, 2)
  second.destroy(); second.destroy(); second.release()
  const third = await last
  assert.deepEqual(order, [1, 2])
  third.release()
  assert.equal(stats.releases, 2)
  assert.equal(stats.destroys, 1)
  await pool.end()
})

test('timed-out handshakes release late connections before admitting the next caller', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const opening = deferred()
  let calls = 0
  const { pool, stats, raw } = runtime({ connect: (connection) => ++calls === 1 ? opening.promise : Promise.resolve(connection) })
  const failed = assert.rejects(pool.getConnection(), { code: 'DB_CONNECTION_ACQUIRE_TIMEOUT' })
  t.mock.timers.tick(50)
  await failed
  const next = pool.getConnection()
  assert.equal(stats.connects, 1)
  opening.resolve(raw)
  const lease = await next
  assert.equal(stats.releases, 1)
  assert.equal(stats.connects, 2)
  lease.release()
  await pool.end()
})

test('connection failure returns capacity and retains the original driver error', async () => {
  const failure = new Error('connect failed')
  let calls = 0
  const { pool, stats } = runtime({ connect: (connection) => ++calls === 1 ? Promise.reject(failure) : Promise.resolve(connection) })
  const failed = assert.rejects(pool.getConnection(), (error) => error === failure)
  const next = pool.getConnection()
  await failed
  const lease = await next
  assert.equal(stats.connects, 2)
  lease.release()
  await pool.end()
})

test('closing rejects queued and opening requests, cleans late success, and closes only once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const opening = deferred()
  const { pool, stats, raw } = runtime({ connect: () => opening.promise })
  const first = assert.rejects(pool.getConnection(), /已关闭|closed/)
  const second = assert.rejects(pool.getConnection(), /已关闭|closed/)
  await Promise.all([pool.end(), pool.end(), first, second])
  opening.resolve(raw)
  await flush()
  assert.equal(stats.ends, 1)
  assert.equal(stats.releases, 1)
  assert.equal(stats.connects, 1)
  t.mock.timers.tick(100)
  await assert.rejects(pool.getConnection(), /已关闭|closed/)
})

test('late connection failure after pool close is handled without reopening admission', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const opening = deferred()
  const { pool, stats } = runtime({ connect: () => opening.promise })
  const failed = assert.rejects(pool.getConnection(), /已关闭|closed/)
  await pool.end()
  await failed
  opening.reject(new Error('late handshake error'))
  await flush()
  assert.equal(stats.connects, 1)
  assert.equal(stats.ends, 1)
})

test('lease timeout rejects queued commands and later calls without waiting for the driver', async () => {
  const running = deferred(), queued = deferred()
  const failure = Object.assign(new Error('query timeout'), { code: 'PROTOCOL_SEQUENCE_TIMEOUT' })
  let calls = 0
  const { pool, stats } = runtime({
    query: () => { calls += 1; return running.promise },
    execute: () => { calls += 1; return queued.promise },
  })
  const connection = await pool.getConnection()
  const outcomes = []
  const first = connection.query('SELECT 1').catch((error) => outcomes.push(error))
  const second = connection.execute('SELECT 2').catch((error) => outcomes.push(error))
  running.reject(failure)
  await flush()
  assert.equal(outcomes.length, 2, 'queued command must settle before its underlying driver Promise')
  assert.ok(outcomes.every((error) => error === failure))
  await assert.rejects(connection.query('SELECT 3'), (error) => error === failure)
  await assert.rejects(connection.execute('SELECT 4'), (error) => error === failure)
  assert.equal(calls, 2)
  assert.equal(stats.destroys, 1)
  queued.reject(new Error('late driver error'))
  await Promise.allSettled([first, second])
  await flush()
  assert.equal(stats.destroys, 1)
  connection.release()
  await pool.end()
})

test('timeout remains the reported error when destroying the lease throws', async () => {
  const failure = Object.assign(new Error('query timeout'), { code: 'PROTOCOL_SEQUENCE_TIMEOUT' })
  const { pool, stats } = runtime({ query: async () => { throw failure }, destroy: () => { throw new Error('cleanup failed') } })
  const connection = await pool.getConnection()
  await assert.rejects(connection.query('SELECT 1'), (error) => error === failure)
  connection.release()
  const next = await pool.getConnection()
  next.release()
  assert.equal(stats.destroys, 1)
  assert.equal(stats.connects, 2)
  await pool.end()
})

for (const method of ['query', 'execute']) {
  test(`${method} timeout destroys its lease, frees admission and preserves the error`, async () => {
    const failure = Object.assign(new Error('query timeout'), { code: 'PROTOCOL_SEQUENCE_TIMEOUT' })
    const { pool, stats } = runtime({ [method]: async () => { throw failure } })
    const first = await pool.getConnection()
    const queued = pool.getConnection()
    await assert.rejects(first[method]({ sql: 'SELECT 1', timeout: 7 }), (error) => error === failure)
    assert.equal(stats.destroys, 1)
    first.release()
    const second = await queued
    second.release()
    assert.equal(stats.connects, 2)
    assert.equal(stats.releases, 1)
    await pool.end()
  })

  test(`${method} ordinary errors keep the connection and preserve statement options`, async () => {
    const failure = Object.assign(new Error('SQL rejected'), { code: 'ER_PARSE_ERROR' })
    const calls = []
    const { pool, stats, raw } = runtime({ [method]: async function (...args) { assert.equal(this, raw); calls.push(args); throw failure } })
    const connection = await pool.getConnection()
    await assert.rejects(connection[method]('SELECT ?', [3]), (error) => error === failure)
    await assert.rejects(connection[method]({ sql: 'SELECT ?', timeout: 7, rowsAsArray: true }, [4]), (error) => error === failure)
    assert.equal(calls[0][0].timeout, 100)
    assert.equal(calls[1][0].timeout, 7)
    assert.equal(calls[1][0].rowsAsArray, true)
    assert.equal(stats.destroys, 0)
    connection.release()
    await pool.end()
  })
}

test('actual MySQL factories collect pooled and direct connection work per sampled request', async () => {
  const { pool, createConnection } = runtime()
  await withDatabaseRequestMetrics('mysql-request', async () => {
    const pooled = await pool.getConnection()
    await pooled.query('SELECT 1')
    await pooled.beginTransaction()
    await pooled.execute('SELECT 2')
    await pooled.commit()
    pooled.release()
    const direct = await createConnection()
    await direct.query('SELECT 3')
    const metrics = snapshotDatabaseRequestMetrics()
    assert.equal(metrics.acquireCount, 2)
    assert.equal(metrics.queryCount, 5)
    assert.equal(metrics.queryErrorCount, 0)
  }, { sampleRate: 1 })
  await pool.end()
})

test('acquisition and command timeouts from the MySQL factories are attributed exactly once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const failure = Object.assign(new Error('query timeout'), { code: 'PROTOCOL_SEQUENCE_TIMEOUT' })
  const { pool } = runtime({ query: async () => { throw failure } })
  const held = await pool.getConnection()
  await withDatabaseRequestMetrics('timed-out-request', async () => {
    const pending = assert.rejects(pool.getConnection(), { code: 'DB_CONNECTION_ACQUIRE_TIMEOUT' })
    t.mock.timers.tick(50)
    await pending
    await assert.rejects(held.query('SELECT 1'), (error) => error === failure)
    const metrics = snapshotDatabaseRequestMetrics()
    assert.equal(metrics.acquireCount, 1)
    assert.equal(metrics.acquireErrorCount, 1)
    assert.equal(metrics.acquireTimeoutCount, 1)
    assert.equal(metrics.queryCount, 1)
    assert.equal(metrics.queryErrorCount, 1)
    assert.equal(metrics.queryTimeoutCount, 1)
  }, { sampleRate: 1 })
  held.release()
  await pool.end()
})

test('hierarchy session initialization runs once per physical connection and ordinary failure frees admission', async () => {
  const failure = Object.assign(new Error('session setup failed'), { code: 'ER_UNKNOWN_SYSTEM_VARIABLE' })
  let calls = 0
  const { pool, stats } = runtime({ initialize: async (statement) => {
    assert.equal(statement.timeout, 100, 'session setup keeps the query timeout')
    if (++calls === 1) throw failure
    return [{}]
  } })
  const failed = assert.rejects(pool.getConnection(), (error) => error === failure)
  const pending = pool.getConnection()
  await failed
  const connection = await pending
  assert.equal(stats.destroys, 1)
  assert.equal(stats.initializations, 2)
  connection.release()
  const reused = await pool.getConnection()
  assert.equal(stats.initializations, 2, 'a reused physical connection keeps its established session setting')
  reused.release()
  await pool.end()
})

test('initialization timeout is attributed to acquisition once and keeps its original error', async () => {
  const failure = Object.assign(new Error('session setup timeout'), { code: 'PROTOCOL_SEQUENCE_TIMEOUT' })
  const { pool, stats } = runtime({ initialize: async () => { throw failure } })
  await withDatabaseRequestMetrics('session-timeout', async () => {
    await assert.rejects(pool.getConnection(), (error) => error === failure)
    const metrics = snapshotDatabaseRequestMetrics()
    assert.equal(metrics.acquireCount, 1)
    assert.equal(metrics.acquireErrorCount, 1)
    assert.equal(metrics.acquireTimeoutCount, 1)
    assert.equal(metrics.queryCount, 0, 'initialization is part of acquisition, not a second business query')
  }, { sampleRate: 1 })
  assert.equal(stats.destroys, 1)
  await pool.end()
})

test('failed initialization cleanup cannot replace the session error', async () => {
  const failure = new Error('session setup failed')
  const { pool, stats } = runtime({ initialize: async () => { throw failure }, destroy: () => { throw new Error('cleanup failed') } })
  await assert.rejects(pool.getConnection(), (error) => error === failure)
  assert.equal(stats.destroys, 1)
  await pool.end()
})