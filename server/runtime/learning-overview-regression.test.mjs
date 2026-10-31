import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createLearningRepository } from '../domain/learning.repository.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

async function fixture() {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  return { conn, repository: createLearningRepository({ withConfiguredConn: (handler) => handler(conn) }) }
}

test('seven-day learning totals include records beyond both presentation windows and exclude older activity', async () => {
  const { conn, repository } = await fixture()
  try {
    for (let index = 0; index < 36; index++) {
      await conn.execute(`INSERT INTO learning_sessions (method_id, source_title, steps_json, status, completed_at)
        VALUES ('reflect', ?, '[]', 'completed', CURRENT_TIMESTAMP)`, [`学习 ${index}`])
    }
    const [[session]] = await conn.query('SELECT id FROM learning_sessions ORDER BY id LIMIT 1')
    await conn.query(`INSERT INTO learning_attempts (session_id, step_key, action_type, score, confidence, used_hint, error_type, duration_ms)
      VALUES ?`, [Array.from({ length: 511 }, (_, index) => [session.id, 'reflect', 'reflect', index < 11 ? 0 : 1, 4,
      index < 11 ? 1 : 0, index < 11 ? 'concept' : '', 60_000])])
    const [old] = await conn.execute(`INSERT INTO learning_sessions (method_id, source_title, steps_json, status, completed_at)
      VALUES ('reflect', '旧记录', '[]', 'completed', DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 14 DAY))`)
    await conn.execute(`INSERT INTO learning_attempts (session_id, step_key, action_type, score, confidence, used_hint, error_type, duration_ms, created_at)
      VALUES (?, 'reflect', 'reflect', 0, 4, 1, 'old-only', 600000, DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 14 DAY))`, [old.insertId])
    const overview = await repository.load_learning_overview()
    assert.deepEqual(overview.stats, { todayMinutes: 511, completedSessions: 36, attemptCount: 511,
      averageScore: 98, confidenceGap: 2, hintRate: 2, weakErrors: [{ errorType: 'concept', count: 11 }] })
    assert.equal(overview.recentSessions.length, 8)
    assert.ok(overview.skillStates.reduce((sum, state) => sum + state.attemptCount, 0) <= 500)
  } finally { await conn.end() }
})

test('unscored reflection uses the default review interval while a genuine zero score remains short', async () => {
  const { conn, repository } = await fixture()
  try {
    for (const [score, interval] of [[null, 2], [0, 1]]) {
      const started = await repository.start_learning_session({ methodId: 'reflection', methodVersion: 1, sourceType: 'manual', sourceId: null,
        sourceTitle: '反思', goal: 'understand', durationMinutes: 15,
        steps: [{ key: 'reflect', action: 'reflect', title: '反思', prompt: '' }] })
      const completed = await repository.advance_learning_session({ sessionId: started.session.id, stepKey: 'reflect',
        actionType: 'reflect', response: '已反思', score, confidence: 0, usedHint: false, errorType: '',
        durationMs: 1000, feedback: {}, nextStep: 1, completed: true })
      assert.equal(completed.session.reviewIntervalDays, interval)
      assert.ok(completed.session.nextReviewAt)
    }
  } finally { await conn.end() }
})