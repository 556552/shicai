import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { readDbConfigCandidates } from '../db/config.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { publicHttpError } from '../utils/errors.mjs'
import { writePrivateFileAtomic } from '../utils/private-files.mjs'
import { appendJsonLog, readJsonLogLines } from './access.mjs'
import { createMaintenanceBarrier } from './maintenance-barrier.mjs'
import { createServerCommandContext } from './core.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

test('database config uses a valid backup but never silently defaults after corruption', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'rts-db-config-test-'))
  const primary = path.join(directory, 'database-config.json')
  const backup = `${primary}.bak`
  await writeFile(primary, '{broken', { mode: 0o600 })
  await writeFile(backup, JSON.stringify({ driver: 'sqlite', path: path.join(directory, 'library.sqlite3') }), { mode: 0o600 })

  const recovered = await readDbConfigCandidates([
    { configPath: primary },
    { configPath: backup, backup: true },
  ])
  assert.equal(recovered.driver, 'sqlite')
  assert.equal(recovered.path, path.join(directory, 'library.sqlite3'))

  await assert.rejects(
    readDbConfigCandidates([{ configPath: primary }]),
    /已拒绝回退到默认数据库/,
  )
})

test('private atomic writes expose only complete replacement content', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'rts-atomic-file-test-'))
  const target = path.join(directory, 'asset.bin')
  await writePrivateFileAtomic(target, Buffer.from('first'))
  await writePrivateFileAtomic(target, Buffer.from('second'))
  assert.equal((await readFile(target)).toString(), 'second')
  assert.deepEqual((await readdir(directory)).sort(), ['asset.bin'])
})

test('maintenance barrier drains active work and rejects new work during restore', async () => {
  const barrier = createMaintenanceBarrier()
  let releaseShared
  const shared = barrier.runShared(() => new Promise((resolve) => { releaseShared = resolve }))
  await Promise.resolve()
  let exclusiveStarted = false
  const exclusive = barrier.runExclusive(async () => { exclusiveStarted = true })
  await Promise.resolve()
  assert.equal(exclusiveStarted, false)
  await assert.rejects(barrier.runShared(async () => undefined), (error) => (
    error?.statusCode === 503 && error?.code === 'MAINTENANCE_IN_PROGRESS'
  ))
  releaseShared()
  await Promise.all([shared, exclusive])
  assert.equal(exclusiveStarted, true)
  assert.deepEqual(barrier.status(), { activeShared: 0, exclusiveActive: false, exclusivePending: false })
})

test('maintenance barrier restores shared access after an exclusive drain timeout', async () => {
  const barrier = createMaintenanceBarrier({ drainTimeoutMs: 10 })
  let releaseShared
  const shared = barrier.runShared(() => new Promise((resolve) => { releaseShared = resolve }))
  await Promise.resolve()

  await assert.rejects(barrier.runExclusive(async () => undefined), (error) => (
    error?.statusCode === 503 && error?.code === 'MAINTENANCE_DRAIN_TIMEOUT'
  ))
  assert.deepEqual(barrier.status(), { activeShared: 1, exclusiveActive: false, exclusivePending: false })
  await barrier.runShared(async () => undefined)

  releaseShared()
  await shared
  assert.deepEqual(barrier.status(), { activeShared: 0, exclusiveActive: false, exclusivePending: false })
})

test('infrastructure errors are safe and retryable while validation errors remain 4xx', () => {
  const transient = new Error('connect ECONNREFUSED 127.0.0.1:3306')
  transient.code = 'ECONNREFUSED'
  assert.deepEqual(publicHttpError(transient), {
    statusCode: 503,
    message: '数据服务暂时不可用，请稍后重试',
    code: 'SERVICE_UNAVAILABLE',
  })
  assert.deepEqual(publicHttpError(new Error('素材库名称不能为空')), {
    statusCode: 400,
    message: '素材库名称不能为空',
    code: undefined,
    details: undefined,
  })
})

test('concurrent log writes rotate serially and enforce archive count', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'rts-log-test-'))
  const target = path.join(directory, 'audit.log')
  await Promise.all(Array.from({ length: 20 }, (_, index) => appendJsonLog(target, { index }, {
    archiveMaxFiles: 3,
    maxBytes: 1,
    required: true,
    retentionDays: 30,
  })))
  const names = await readdir(directory)
  assert.ok(names.filter((name) => name.startsWith('audit.log.')).length <= 3)
  const lines = await readJsonLogLines(target, { maxFiles: 3, maxLines: 20, retentionDays: 30 })
  assert.deepEqual(lines.map((line) => JSON.parse(line).index), [16, 17, 18, 19])
})

test('log readers stop at the configured tail byte budget', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'rts-log-tail-test-'))
  const target = path.join(directory, 'analytics.log')
  const padding = 'x'.repeat(40_000)
  await writeFile(target, [1, 2, 3].map((index) => JSON.stringify({ index, padding })).join('\n'))

  const lines = await readJsonLogLines(target, { maxBytes: 64 * 1024, maxLines: 10, retentionDays: 30 })
  assert.deepEqual(lines.map((line) => JSON.parse(line).index), [3])
})

test('backup restore normalizes corrupt memory dates and enum values before storage', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    await createServerCommandContext().restoreBackupData(connection, {
      groups: [{ items: [], name: '恢复测试' }],
      history: [{ backupId: 'history-1', countRequested: 1, result: '测试结果' }],
      memoryPlans: [{
        backupId: 'plan-1',
        createdAt: 'not-a-date',
        dueAt: 'not-a-date',
        historyBackupId: 'history-1',
        state: 'invalid',
        updatedAt: 'not-a-date',
      }],
      memoryReviews: [{
        backupId: 'review-1',
        dueAt: 'not-a-date',
        historyBackupId: 'history-1',
        planBackupId: 'plan-1',
        status: 'invalid',
      }],
      memoryReviewLogs: [{
        historyBackupId: 'history-1',
        nextDueAt: 'not-a-date',
        nextState: 'invalid',
        planBackupId: 'plan-1',
        previousState: 'invalid',
        rating: 'invalid',
        requestId: 'restore-resilience-test',
        reviewedAt: 'not-a-date',
      }],
    })
    const [[plan]] = await connection.query('SELECT state, due_at, created_at, updated_at FROM memory_plans LIMIT 1')
    const [[review]] = await connection.query('SELECT status, due_at FROM memory_reviews LIMIT 1')
    const [[log]] = await connection.query('SELECT rating, previous_state, next_state, next_due_at, reviewed_at FROM memory_review_logs LIMIT 1')
    assert.equal(plan.state, 'learning')
    assert.equal(plan.due_at, null)
    assert.match(plan.created_at, /^\d{4}-\d{2}-\d{2} /)
    assert.match(plan.updated_at, /^\d{4}-\d{2}-\d{2} /)
    assert.equal(review.status, 'pending')
    assert.match(review.due_at, /^\d{4}-\d{2}-\d{2} /)
    assert.deepEqual([log.rating, log.previous_state, log.next_state], ['again', 'learning', 'learning'])
    assert.match(log.next_due_at, /^\d{4}-\d{2}-\d{2} /)
    assert.match(log.reviewed_at, /^\d{4}-\d{2}-\d{2} /)
  } finally {
    await connection.end()
  }
})
