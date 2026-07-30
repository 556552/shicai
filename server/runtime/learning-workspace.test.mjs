import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createLearningRepository } from '../domain/learning.repository.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

test('learning workspace resumes sessions and derives actionable progress', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const [groupResult] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['学习资料'])
    const [itemResult] = await connection.execute(
      "INSERT INTO material_items (group_id, item_type, title, value, enabled, weight) VALUES (?, 'text', ?, ?, 1, 1)",
      [Number(groupResult.insertId), '测试概念', '用于验证学习会话'],
    )
    const repository = createLearningRepository({
      withConfiguredConn: (handler) => handler(connection),
    })
    const steps = [
      { key: 'recall', action: 'recall', title: '先回忆', prompt: '写下知道的内容。' },
      { key: 'compare', action: 'compare', title: '再比较', prompt: '与来源对照。' },
    ]

    const started = await repository.start_learning_session({
      methodId: 'active-recall',
      methodVersion: 1,
      sourceType: 'material',
      sourceId: Number(itemResult.insertId),
      sourceTitle: '测试概念',
      goal: 'remember',
      durationMinutes: 15,
      steps,
    })
    assert.equal(started.session.currentStep, 0)
    assert.equal(started.overview.activeSession.id, started.session.id)

    const advanced = await repository.advance_learning_session({
      sessionId: started.session.id,
      stepKey: 'recall',
      actionType: 'recall',
      response: '第一次回答',
      score: 0.5,
      confidence: 3,
      usedHint: false,
      errorType: 'concept',
      durationMs: 2_000,
      feedback: {},
      nextStep: 1,
      completed: false,
    })
    assert.equal(advanced.session.currentStep, 1)
    assert.equal(advanced.overview.stats.weakErrors[0].errorType, 'concept')

    const completed = await repository.advance_learning_session({
      sessionId: started.session.id,
      stepKey: 'compare',
      actionType: 'compare',
      response: '已经完成对照',
      score: 1,
      confidence: 4,
      usedHint: false,
      errorType: '',
      durationMs: 1_000,
      feedback: {},
      nextStep: 2,
      completed: true,
    })
    assert.equal(completed.overview.activeSession, null)
    assert.equal(completed.overview.stats.completedSessions, 1)
    assert.equal(completed.overview.stats.averageScore, 75)
  } finally {
    await connection.end()
  }
})
