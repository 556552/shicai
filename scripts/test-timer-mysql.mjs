import assert from 'node:assert/strict'
import mysql from 'mysql2/promise'
import { createMysqlConnection } from '../server/db/connection.mjs'
import { createTimersRepository } from '../server/domain/timers.repository.mjs'
import { loadBackupTimers, restoreBackupTimers } from '../server/runtime/backup-timers.mjs'
import { SCHEMA_MIGRATIONS } from '../server/runtime/schema.mjs'

const host = process.env.MYSQL_TEST_HOST || '127.0.0.1'
const port = Number(process.env.MYSQL_TEST_PORT || 3306)
const user = process.env.MYSQL_TEST_USER || 'root'
const password = process.env.MYSQL_TEST_PASSWORD || ''
const database = `rts_timer_${Date.now()}_${process.pid}`
const config = { driver: 'mysql', host, port, user, password, database }
let admin
let connection

try {
  admin = await mysql.createConnection({ host, port, user, password: password || undefined })
  await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
  connection = await createMysqlConnection(config)
  for (const version of [26, 65, 67, 68]) {
    await SCHEMA_MIGRATIONS.find((migration) => migration.version === version).up(connection)
  }
  const repository = createTimersRepository({
    withConfiguredConn: (handler) => handler(connection),
    withConfiguredReadConn: (handler) => handler(connection),
  })

  const countup = await repository.start_timer({
    clientSessionId: 'mysql-timer:countup', completionPolicy: 'manual', contextLabel: 'MySQL 验证',
    contextModule: 'test', mode: 'countup', name: '正向计时', requestId: 'mysql:start:countup',
    startedAtMs: Date.now() - 1_500, targetDurationMs: 60_000,
  })
  const paused = await repository.pause_timer({ id: countup.activeSession.id, expectedRevision: 1, requestId: 'mysql:pause' })
  const resumed = await repository.resume_timer({ id: paused.activeSession.id, expectedRevision: 2, requestId: 'mysql:resume' })
  await repository.finish_timer({
    id: resumed.activeSession.id, expectedRevision: 3, name: '正向计时', note: 'MySQL 闭环', requestId: 'mysql:finish',
  })

  const countdown = await repository.start_timer({
    clientSessionId: 'mysql-timer:countdown', completionPolicy: 'auto_finish', contextLabel: 'MySQL 验证',
    contextModule: 'test', mode: 'countdown', name: '自动倒计时', requestId: 'mysql:start:countdown',
    startedAtMs: Date.now() - 2_000, targetDurationMs: 1_000,
  })
  const completed = await repository.finish_timer({
    id: countdown.activeSession.id, expectedRevision: 1, name: '自动倒计时', note: '', requestId: 'mysql:auto-finish',
  })
  assert.equal(completed.recentRecords[0].accumulatedMs, 1_000)

  await repository.save_timer_preferences({
    notificationsEnabled: true, soundEnabled: true, hapticsEnabled: true, requestId: 'mysql:preferences',
  })
  const page = await repository.list_timer_records({ limit: 50, mode: 'countdown', offset: 0, search: '', status: 'completed' })
  assert.equal(page.total, 1)
  assert.deepEqual(page.summary, {
    cancelledCount: 0, completedCount: 1, countdownCount: 1, countupCount: 0, openEndedCount: 0, totalDurationMs: 1_000,
  })

  const openEnded = await repository.start_timer({
    clientSessionId: 'mysql-timer:open', completionPolicy: 'manual', contextLabel: 'MySQL 验证',
    contextModule: 'test', mode: 'open_ended', name: '无限计时', requestId: 'mysql:start:open',
    startedAtMs: Date.now() - 1_000, targetDurationMs: null,
  })
  assert.equal(openEnded.activeSession.mode, 'open_ended')
  const backup = await loadBackupTimers(connection)
  await restoreBackupTimers(connection, backup)
  const restored = await repository.load_timer_state()
  assert.equal(restored.activeSession.status, 'paused')
  assert.deepEqual(restored.preferences, { hapticsEnabled: true, notificationsEnabled: true, soundEnabled: true })
  console.log(`Timer MySQL checks passed (${host}:${port}, isolated database dropped)`)
} finally {
  await connection?.end().catch(() => undefined)
  if (admin) {
    await admin.query(`DROP DATABASE IF EXISTS \`${database}\``).catch(() => undefined)
    await admin.end().catch(() => undefined)
  }
}
