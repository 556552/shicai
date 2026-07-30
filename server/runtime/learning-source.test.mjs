import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createLearningRepository } from '../domain/learning.repository.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

test('learning source loads linked content on demand and keeps responses bounded', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const [groupResult] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['学习资料'])
    const sourceContent = `核心概念：主动回忆。\n${'示例内容'.repeat(20_000)}`
    const [itemResult] = await connection.execute(
      "INSERT INTO material_items (group_id, item_type, title, value, enabled, weight) VALUES (?, 'text', ?, ?, 1, 1)",
      [Number(groupResult.insertId), '主动回忆', sourceContent],
    )
    const repository = createLearningRepository({
      withConfiguredConn: (handler) => handler(connection),
    })
    const started = await repository.start_learning_session({
      methodId: 'active-recall',
      methodVersion: 1,
      sourceType: 'material',
      sourceId: Number(itemResult.insertId),
      sourceTitle: '主动回忆',
      goal: 'remember',
      durationMinutes: 15,
      steps: [{ key: 'recall', action: 'recall', title: '先回忆', prompt: '写下知道的内容。' }],
    })

    const source = await repository.load_learning_source({ sessionId: started.session.id })
    assert.equal(source.title, '主动回忆')
    assert.equal(source.sourceType, 'material')
    assert.equal(source.truncated, true)
    assert.match(source.content, /^核心概念：主动回忆。/)
    assert.ok(source.content.length < sourceContent.length)
  } finally {
    await connection.end()
  }
})
