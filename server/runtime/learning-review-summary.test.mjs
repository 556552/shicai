import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createLearningRepository } from '../domain/learning.repository.mjs'
import { createMysqlConnection } from '../db/connection.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

async function fixture(context) {
  let conn
  if (process.env.MYSQL_TEST_PORT) {
    // 只连接显式指定的临时测试服务，结束时清理独立数据库。
    const database = `shicai_learning_summary_${process.pid}_${Date.now()}`
    const config = { driver: 'mysql', host: '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
      user: 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database }
    const admin = await createMysqlConnection(config, false)
    context.after(async () => {
      await conn?.end()
      await admin.query(`DROP DATABASE IF EXISTS ${database}`)
      await admin.end()
    })
    await admin.query(`CREATE DATABASE ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    conn = await createMysqlConnection(config)
  } else {
    conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
    context.after(() => conn.end())
  }
  for (const name of ['learning_workspace', 'adaptive_learning_review_schedule']) {
    await SCHEMA_MIGRATIONS.find((migration) => migration.name === name).up(conn)
  }
  return { conn, repository: createLearningRepository({ withConfiguredConn: (handler) => handler(conn) }) }
}

test('future learning reviews survive reload and remain distinct from due or claimed reviews beyond list limits', async (context) => {
  const { conn, repository } = await fixture(context)
  const steps = ['recall', 'compare', 'reflect', 'review'].map((key) => ({ key, action: key, title: key, prompt: '' }))
  const payload = { methodId: 'active-recall', methodVersion: 1, sourceType: 'manual', sourceId: null,
    sourceTitle: '独立复习计数验证', goal: 'remember', durationMinutes: 15, steps }
  const { session } = await repository.start_learning_session(payload)
  let completed
  for (const [index, step] of steps.entries()) {
    completed = await repository.advance_learning_session({ sessionId: session.id, stepKey: step.key,
      actionType: step.action, response: '已完成', score: 0.75, confidence: 3, usedHint: false,
      errorType: '', durationMs: 1000, feedback: {}, nextStep: index + 1, completed: index === steps.length - 1 })
  }
  assert.equal(completed.session.reviewIntervalDays, 3)
  assert.equal(completed.overview.upcomingReviewCount, 1)
  assert.equal((await repository.load_learning_overview()).upcomingReviewCount, 1)

  const review = await repository.start_learning_session({ ...payload, reviewSessionId: session.id })
  assert.equal(review.overview.upcomingReviewCount, 0)
  const abandoned = await repository.abandon_learning_session({ sessionId: review.session.id })
  assert.equal(abandoned.overview.upcomingReviewCount, 1)

  await conn.execute('UPDATE learning_sessions SET next_review_at = CURRENT_TIMESTAMP WHERE id = ?', [session.id])
  const due = await repository.load_learning_overview()
  assert.equal(due.upcomingReviewCount, 0)
  assert.equal(due.dueReviews[0].id, session.id)

  for (let index = 0; index < 35; index++) {
    await conn.execute(`INSERT INTO learning_sessions (method_id, source_title, steps_json, status, next_review_at)
      VALUES ('reflect', ?, '[]', 'completed', DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 3 DAY))`, [`未来复习 ${index}`])
  }
  for (const status of ['active', 'abandoned']) {
    await conn.execute(`INSERT INTO learning_sessions (method_id, source_title, steps_json, status, next_review_at)
      VALUES ('reflect', ?, '[]', ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 3 DAY))`, [status, status])
  }
  const overview = await repository.load_learning_overview()
  assert.equal(overview.upcomingReviewCount, 35)
  assert.equal(overview.recentSessions.length, 8)
})