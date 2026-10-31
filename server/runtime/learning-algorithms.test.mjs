import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createLearningRepository } from '../domain/learning.repository.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { adaptiveMemoryOutcome } from './memory-helpers.mjs'

test('learning review scheduling distinguishes missing scores and confidence from measured zero', async (t) => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const repository = createLearningRepository({ withConfiguredConn: (handler) => handler(conn) })
  for (const [score, confidence, expectedDays] of [[null, 0, 2], [0, 4, 1], [1, 0, 7], [1, 4, 14]]) {
    const { session } = await repository.start_learning_session({
      methodId: 'reflect', methodVersion: 1, sourceType: 'manual', sourceId: null, sourceTitle: '评分边界', goal: 'understand',
      durationMinutes: 10, steps: [{ key: 'reflect', action: 'reflect', title: '反思', prompt: '' }],
    })
    const result = await repository.advance_learning_session({
      sessionId: session.id, stepKey: 'reflect', actionType: 'reflect', response: '', score, confidence,
      usedHint: false, errorType: '', durationMs: 0, feedback: {}, nextStep: 1, completed: true,
    })
    assert.equal(result.session.reviewIntervalDays, expectedDays, `score=${score}; confidence=${confidence}`)
  }
})

test('DSR scheduling retains finite bounds and ordered ratings in all modes and repeated review states', () => {
  for (const mode of ['light', 'standard', 'intensive']) {
    for (const reviewCount of [0, 1, 100, 4_294_967_295]) {
      for (const stability of [0.05, 1, 20, 365]) {
        const plan = { algorithm_version: `personal-dsr-v1:${mode}`, difficulty: 5, stability_days: stability,
          review_count: reviewCount, lapse_count: reviewCount, elapsed_days: 20, desired_retention: 0.9 }
        const outcomes = ['again', 'hard', 'good', 'easy'].map((rating) => adaptiveMemoryOutcome(plan, rating))
        for (const outcome of outcomes) {
          for (const key of ['difficulty', 'stabilityDays', 'intervalMinutes', 'reviewCount', 'lapseCount']) assert.ok(Number.isFinite(outcome[key]))
          assert.ok(outcome.intervalMinutes >= 1 && outcome.intervalMinutes <= 365 * 1440)
          assert.ok(outcome.reviewCount <= 4_294_967_295)
          assert.equal(outcome.algorithmVersion, `personal-dsr-v1:${mode}`)
        }
        assert.ok(outcomes[1].intervalMinutes <= outcomes[2].intervalMinutes)
        assert.ok(outcomes[2].intervalMinutes <= outcomes[3].intervalMinutes)
        const stricter = adaptiveMemoryOutcome({ ...plan, desired_retention: 0.97 }, 'good')
        assert.ok(stricter.intervalMinutes <= outcomes[2].intervalMinutes)
      }
    }
  }
})

test('mastery keeps the configured half-life weighting and discounts hint dependence', async (t) => {
  const now = Date.parse('2026-08-31T12:00:00Z')
  t.mock.method(Date, 'now', () => now)
  const rows = [0, 1].map((score) => ({ score, confidence: 4, used_hint: 0, source_type: 'manual', source_id: null,
    source_title: '同一知识点', created_at: new Date(now - (score ? 0 : 30 * 86_400_000)).toISOString() }))
  const conn = { query: async (sql) => [sql.includes('FROM learning_attempts') ? rows : []] }
  const repository = createLearningRepository({ withConfiguredConn: (handler) => handler(conn) })
  assert.equal((await repository.load_learning_overview()).skillStates[0].masteryScore, 67)
  rows[1].used_hint = 1
  assert.equal((await repository.load_learning_overview()).skillStates[0].masteryScore, 62)
})