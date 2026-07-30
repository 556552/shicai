import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createAccessRepository } from '../domain/access.repository.mjs'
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
    assert.equal(advanced.overview.skillStates[0].sourceTitle, '测试概念')
    assert.equal(advanced.overview.skillStates[0].attemptCount, 1)
    assert.match(advanced.overview.skillStates[0].recommendation, /无提示回忆/)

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
    assert.equal(completed.session.reviewIntervalDays, 3)
    assert.ok(completed.session.nextReviewAt)

    await connection.execute(
      'UPDATE learning_sessions SET next_review_at = DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 1 DAY) WHERE id = ?',
      [started.session.id],
    )
    const dueOverview = await repository.load_learning_overview()
    assert.equal(dueOverview.dueReviews[0].id, started.session.id)

    const review = await repository.start_learning_session({
      reviewSessionId: started.session.id,
      methodId: 'active-recall',
      methodVersion: 1,
      sourceType: 'material',
      sourceId: Number(itemResult.insertId),
      sourceTitle: '测试概念',
      goal: 'remember',
      durationMinutes: 15,
      steps,
    })
    assert.equal(review.overview.dueReviews.length, 0)
    const reviewedSession = await connection.execute(
      'SELECT reviewed_by_session_id FROM learning_sessions WHERE id = ?',
      [started.session.id],
    )
    assert.equal(Number(reviewedSession[0][0].reviewed_by_session_id), review.session.id)

    const abandonedReview = await repository.abandon_learning_session({ sessionId: review.session.id })
    assert.equal(abandonedReview.changed, true)
    assert.equal(abandonedReview.overview.dueReviews[0].id, started.session.id)
  } finally {
    await connection.end()
  }
})

test('copied custom learning methods keep independent runtime identifiers', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const config = {
      id: 'custom-original',
      category: 'understanding',
      defaultGoal: 'understand',
      defaultMinutes: 15,
      steps: [
        { key: 'first', action: 'reflect', title: '第一步', prompt: '' },
        { key: 'second', action: 'feedback', title: '第二步', prompt: '' },
      ],
    }
    const [result] = await connection.execute(
      `INSERT INTO config_templates (template_type, name, description, config_json, source_group_id)
       VALUES ('learning', ?, ?, ?, NULL)`,
      ['自定义方法', '测试方法复制', JSON.stringify(config)],
    )
    const repository = createAccessRepository({
      actorLabel: () => 'test',
      parseJsonObject: (value) => {
        if (value && typeof value === 'object') return value
        try { return JSON.parse(value ?? '{}') } catch { return {} }
      },
      sourceDeviceLabel: () => 'test',
      withConfiguredConn: (handler) => handler(connection),
      writeDataVersion: async () => undefined,
    })
    const copied = await repository.copy_config_template({ id: Number(result.insertId) }, {})
    const learningTemplates = copied.templates.filter((template) => template.templateType === 'learning')
    assert.equal(learningTemplates.length, 2)
    assert.equal(new Set(learningTemplates.map((template) => template.config.id)).size, 2)
  } finally {
    await connection.end()
  }
})
