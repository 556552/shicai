import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

async function isolatedPool() {
  const source = await readFile(new URL('./sqlite.mjs', import.meta.url), 'utf8')
  const timers = new Set()
  let closed = 0
  const context = vm.createContext({
    createSqliteWorkerConnection: () => ({ driver: 'sqlite', end: async () => { closed += 1 } }),
    setTimeout(handler) {
      const timer = { handler, unref() {} }
      timers.add(timer)
      return timer
    },
    clearTimeout: (timer) => timers.delete(timer),
    queueSizes: [],
  })
  // 中文注释：在独立运行域观测等待队列扫描规模，不把测试钩子加进生产连接池。
  vm.runInContext(`
    const originalFilter = Array.prototype.filter
    Array.prototype.filter = function (...args) {
      queueSizes.push(this.length)
      return originalFilter.apply(this, args)
    }
    ${source.slice(source.indexOf('export function createSqlitePool(')).replace(/^export /, '')}
  `, context)
  return {
    pool: context.createSqlitePool({ path: 'unused.sqlite3' }, { queueLimit: 2 }),
    queueSizes: context.queueSizes,
    expire() {
      for (const timer of [...timers]) {
        timers.delete(timer)
        timer.handler()
      }
    },
    closed: () => closed,
  }
}

test('expired SQLite pool waiters do not accumulate behind a long-lived lease', async () => {
  const runtime = await isolatedPool()
  const lease = await runtime.pool.getConnection()
  try {
    for (let index = 0; index < 100; index += 1) {
      const pending = assert.rejects(runtime.pool.getConnection(), { code: 'DB_CONNECTION_ACQUIRE_TIMEOUT' })
      runtime.expire()
      await pending
    }
    assert.ok(Math.max(0, ...runtime.queueSizes) <= 2, 'retained waiters must remain within the configured queue budget')
  } finally {
    lease.release()
    await runtime.pool.end()
  }
})

test('closing a SQLite pool rejects queued leases before the active lease is released', async () => {
  const runtime = await isolatedPool()
  const lease = await runtime.pool.getConnection()
  let outcome = 'pending'
  const queued = runtime.pool.getConnection().then((next) => {
    outcome = 'acquired'
    next.release()
  }, (error) => {
    assert.match(error.message, /已关闭/)
    outcome = 'rejected'
  })
  const ending = runtime.pool.end()
  try {
    await Promise.resolve()
    await Promise.resolve()
    assert.equal(outcome, 'rejected')
    assert.equal(runtime.closed(), 0)
  } finally {
    lease.release()
    await queued
    await ending
  }
  assert.equal(runtime.closed(), 1)
  await assert.rejects(runtime.pool.getConnection(), /已关闭/)
})