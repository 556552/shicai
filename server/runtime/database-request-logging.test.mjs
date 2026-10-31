import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'

const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-db-request-log-'))
process.env.APP_DATA_DIR = directory
const { appendJsonLog, logAccess, logError } = await import(process.env.DATABASE_LOGGING_TEST_SOURCE || './access.mjs')
const { accessLogPath, errorLogPath } = await import('./config.mjs')
const { instrumentDatabaseConnection, snapshotDatabaseRequestMetrics, withDatabaseRequestMetrics } = await import('../db/request-metrics.mjs')
after(() => rm(directory, { recursive: true, force: true }))

const request = () => ({ method: 'POST', url: '/api/list_groups?private=ignored', headers: {}, socket: { remoteAddress: '127.0.0.1' } })
const response = () => Object.assign(new EventEmitter(), { statusCode: 200, writableFinished: false })
const connection = instrumentDatabaseConnection({ query: async () => [[{ secret: 'not-logged' }]] })
async function entries(filePath) {
  // 同一日志队列的哨兵写入等待此前 finish/close 的异步写入，无需定时轮询。
  await appendJsonLog(filePath, { testBarrier: true }, { required: true })
  return (await readFile(filePath, 'utf8')).trim().split('\n').map(JSON.parse).filter((entry) => !entry.testBarrier)
}

test('request logs retain their captured metrics when completion fires in another request context', async () => {
  const first = response()
  const second = response()
  await withDatabaseRequestMetrics('request-first', async () => {
    logAccess(request(), first, 'request-first', Date.now())
    await connection.query('SELECT ?', ['private-parameter'])
  }, { sampleRate: 1 })
  await withDatabaseRequestMetrics('request-second', async () => {
    logAccess(request(), second, 'request-second', Date.now())
    await connection.query('SELECT 2')
    await connection.query('SELECT 3')
    first.writableFinished = true
    first.emit('finish')
    first.emit('close')
    second.writableFinished = true
    second.emit('finish')
    second.emit('close')
  }, { sampleRate: 1 })
  const logs = (await entries(accessLogPath)).filter((entry) => ['request-first', 'request-second'].includes(entry.requestId))
  assert.equal(logs.length, 2)
  assert.deepEqual(logs.map((entry) => [entry.requestId, entry.database.requestId, entry.database.queryCount]), [
    ['request-first', 'request-first', 1], ['request-second', 'request-second', 2],
  ])
  assert.ok(logs.every((entry) => entry.path === '/api/list_groups' && !entry.aborted))
  assert.doesNotMatch(JSON.stringify(logs), /SELECT|private-parameter|not-logged/)
})

test('aborted requests log once and later database work does not change the snapshot', async () => {
  const res = response()
  await withDatabaseRequestMetrics('request-aborted', async () => {
    logAccess(request(), res, 'request-aborted', Date.now())
    await connection.query('SELECT 1')
    res.emit('close')
    const finished = snapshotDatabaseRequestMetrics()
    await connection.query('SELECT 2')
    res.emit('finish')
    assert.deepEqual(snapshotDatabaseRequestMetrics(), finished)
  }, { sampleRate: 1 })
  const logs = (await entries(accessLogPath)).filter((entry) => entry.requestId === 'request-aborted')
  assert.equal(logs.length, 1)
  assert.equal(logs[0].aborted, true)
  assert.equal(logs[0].database.queryCount, 1)
})

test('unsampled requests omit database metrics even when finished inside a sampled context', async () => {
  const res = response()
  await withDatabaseRequestMetrics('request-unsampled', async () => {
    logAccess(request(), res, 'request-unsampled', Date.now())
    await connection.query('SELECT 1')
  }, { sampleRate: 0 })
  await withDatabaseRequestMetrics('request-unrelated', async () => {
    res.emit('finish')
    assert.equal(snapshotDatabaseRequestMetrics().queryCount, 0)
  }, { sampleRate: 1 })
  const log = (await entries(accessLogPath)).find((entry) => entry.requestId === 'request-unsampled')
  assert.equal(Object.hasOwn(log, 'database'), false)
})

test('error and access logs share the existing request id and numeric database summary', async () => {
  const req = request()
  const res = response()
  res.statusCode = 500
  const failure = Object.assign(new Error('database timed out'), { code: 'PROTOCOL_SEQUENCE_TIMEOUT' })
  const failing = instrumentDatabaseConnection({ execute: async () => { throw failure } })
  await withDatabaseRequestMetrics('request-failure', async () => {
    logAccess(req, res, 'request-failure', Date.now())
    await assert.rejects(failing.execute('SELECT ?', ['sensitive-value']), (error) => error === failure)
    logError(failure, req, 'request-failure')
    res.emit('finish')
  }, { sampleRate: 1 })
  for (const filePath of [accessLogPath, errorLogPath]) {
    const log = (await entries(filePath)).find((entry) => entry.requestId === 'request-failure')
    assert.equal(log.database.requestId, log.requestId)
    assert.equal(log.database.queryErrorCount, 1)
    assert.equal(log.database.queryTimeoutCount, 1)
    assert.doesNotMatch(JSON.stringify(log.database), /SELECT|sensitive-value/)
  }
})