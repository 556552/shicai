import { AsyncLocalStorage } from 'node:async_hooks'
import { performance } from 'node:perf_hooks'
import { DB_METRICS_SAMPLE_RATE } from './config.mjs'

const requestScope = new AsyncLocalStorage()
const CONNECTION_WRAPPED = Symbol('database-metrics-connection')
const POOL_WRAPPED = Symbol('database-metrics-pool')
const TIMEOUT_CODES = new Set(['DB_CONNECTION_ACQUIRE_TIMEOUT', 'DB_QUERY_TIMEOUT', 'PROTOCOL_SEQUENCE_TIMEOUT', 'ETIMEDOUT', 'ER_QUERY_TIMEOUT'])

export function withDatabaseRequestMetrics(requestId, callback, { sampleRate = DB_METRICS_SAMPLE_RATE, random = Math.random } = {}) {
  const rate = Number.isFinite(sampleRate) && sampleRate >= 0 && sampleRate <= 1 ? sampleRate : DB_METRICS_SAMPLE_RATE
  const sampled = rate > 0 && (rate === 1 || random() < rate)
  const store = sampled ? {
    active: true, pending: new Set(), requestId, sampleRate: rate,
    acquireCount: 0, acquireMs: 0, acquireErrorCount: 0, acquireTimeoutCount: 0,
    queryCount: 0, queryMs: 0, queryErrorCount: 0, queryTimeoutCount: 0,
  } : undefined
  // 未采样的新请求也建立独立边界，不能继承外层请求的累计状态。
  return requestScope.run(store, () => callback(store))
}

export function currentDatabaseRequestMetrics() {
  return requestScope.getStore()
}

export function snapshotDatabaseRequestMetrics(store = currentDatabaseRequestMetrics()) {
  if (!store) return undefined
  const now = store.active && store.pending.size ? performance.now() : 0
  let acquireMs = store.acquireMs, queryMs = store.queryMs
  for (const pending of store.pending) {
    if (pending.kind === 'acquire') acquireMs += now - pending.started
    else queryMs += now - pending.started
  }
  return {
    requestId: store.requestId, sampleRate: store.sampleRate,
    acquireCount: store.acquireCount, acquireMs: Math.round(acquireMs * 100) / 100,
    acquireErrorCount: store.acquireErrorCount, acquireTimeoutCount: store.acquireTimeoutCount,
    queryCount: store.queryCount, queryMs: Math.round(queryMs * 100) / 100,
    queryErrorCount: store.queryErrorCount, queryTimeoutCount: store.queryTimeoutCount,
  }
}

export function finishDatabaseRequestMetrics(store) {
  if (!store) return undefined
  if (store.active) {
    // 客户端断开时 SQL 可能仍在执行，保留截至响应结束的等待而非误报为零。
    const now = store.pending.size ? performance.now() : 0
    for (const pending of store.pending) store[`${pending.kind}Ms`] += now - pending.started
    store.pending.clear()
    store.active = false
  }
  return snapshotDatabaseRequestMetrics(store)
}

export function measureDatabaseOperation(kind, operation) {
  const store = currentDatabaseRequestMetrics()
  if (!store?.active) return operation()
  const pending = { kind, started: performance.now() }
  store.pending.add(pending)
  store[`${kind}Count`] += 1
  const settle = (error, failed = false) => {
    if (!store.active || !store.pending.delete(pending)) return
    store[`${kind}Ms`] += performance.now() - pending.started
    if (failed) {
      store[`${kind}ErrorCount`] += 1
      if (TIMEOUT_CODES.has(error?.code)) store[`${kind}TimeoutCount`] += 1
    }
  }
  let result
  try { result = operation() } catch (error) { settle(error, true); throw error }
  return Promise.resolve(result).then((value) => {
    settle()
    return value
  }, (error) => {
    settle(error, true)
    throw error
  })
}

export function instrumentDatabaseConnection(connection) {
  if (!connection || Object.hasOwn(connection, CONNECTION_WRAPPED)) return connection
  for (const method of ['query', 'execute', 'beginTransaction', 'commit', 'rollback']) {
    if (typeof connection[method] !== 'function') continue
    const call = connection[method].bind(connection)
    // 在调用时捕获请求，不能把可复用的连接绑定到首次创建它的请求。
    connection[method] = (...args) => measureDatabaseOperation('query', () => call(...args))
  }
  Object.defineProperty(connection, CONNECTION_WRAPPED, { value: true })
  return connection
}

export function instrumentDatabasePool(pool) {
  if (Object.hasOwn(pool, POOL_WRAPPED)) return pool
  const methods = new Map()
  for (const method of ['getConnection', 'getReadConnection']) {
    const acquire = pool[method]
    if (typeof acquire !== 'function') continue
    if (!methods.has(acquire)) {
      // 从申请到拿到租约计时，覆盖准入队列、驱动等待及新连接握手。
      methods.set(acquire, (...args) => Promise.resolve(measureDatabaseOperation('acquire', () => acquire.apply(pool, args)))
        .then(instrumentDatabaseConnection))
    }
    pool[method] = methods.get(acquire)
  }
  Object.defineProperty(pool, POOL_WRAPPED, { value: true })
  return pool
}