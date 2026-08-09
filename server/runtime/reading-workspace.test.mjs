import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createReadingRepository } from '../domain/reading.repository.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createMemoryPlanForHistory } from './memory-helpers.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { loadLatestMaterialSourceArtifact, sourceArtifactCanonicalText } from './source-artifacts.mjs'

test('reading workspace persists progress, annotations, insights and derived learning items', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const [groupResult] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['阅读资料'])
    const text = '主动回忆要求先尝试回答问题，再查看答案。间隔复习会根据记忆表现逐渐延长复习间隔。稳定掌握后延长间隔，遗忘时缩短间隔。'
    const [itemResult] = await connection.execute(
      "INSERT INTO material_items (group_id, item_type, title, value, enabled, weight) VALUES (?, 'text', ?, ?, 1, 1)",
      [Number(groupResult.insertId), '学习方法', text],
    )
    const itemId = Number(itemResult.insertId)
    const repository = createReadingRepository({
      createMemoryPlanForHistory,
      loadSettings: async () => ({ memoryDesiredRetention: 0.9 }),
      sha256: (value) => createHash('sha256').update(value).digest('hex'),
      syncItemTags: async () => undefined,
      withConfiguredConn: (handler) => handler(connection),
    })

    const initial = await repository.get_reading_workspace({ itemId })
    assert.equal(initial.state.status, 'unread')

    const progress = await repository.save_reading_progress({
      itemId,
      progress: 0.5,
      positionOffset: 24,
      positionLabel: '正文 50%',
    })
    assert.equal(progress.state.status, 'reading')
    assert.equal(progress.state.positionOffset, 24)

    const annotationResult = await repository.save_reading_annotation({
      itemId,
      annotationType: 'note',
      startOffset: 0,
      endOffset: 20,
      note: '主动回忆是复习前的检索练习',
      color: '#ffe58f',
    })
    assert.equal(annotationResult.annotation.excerpt, text.slice(0, 20))

    const insights = await repository.generate_reading_insights({ itemId, force: false })
    assert.ok(insights.summary.length > 0)
    assert.ok(insights.reviewQuestions.length >= 2)

    const material = await repository.create_material_from_reading_annotation({
      annotationId: annotationResult.annotation.id,
      targetGroupId: null,
    })
    assert.equal(material.created, true)
    const [materialRows] = await connection.execute('SELECT value FROM material_items WHERE id = ?', [material.itemId])
    assert.match(materialRows[0].value, /批注：主动回忆/)
    const sourceArtifact = await loadLatestMaterialSourceArtifact(connection, material.itemId)
    assert.equal(sourceArtifactCanonicalText(sourceArtifact), materialRows[0].value)
    assert.equal(sourceArtifact.integrityVerified, true)

    const memory = await repository.create_memory_card_from_reading_annotation({
      annotationId: annotationResult.annotation.id,
      targetGroupId: null,
    })
    assert.equal(memory.created, true)
    const [planRows] = await connection.execute('SELECT id FROM memory_plans WHERE history_id = ?', [memory.historyId])
    assert.equal(planRows.length, 1)

    const restored = await repository.get_reading_workspace({ itemId })
    assert.equal(restored.annotations.length, 1)
    assert.equal(restored.annotations[0].createdMaterialItemId, material.itemId)
    assert.equal(restored.annotations[0].createdHistoryId, memory.historyId)
    assert.equal(restored.state.reviewQuestions.length, insights.reviewQuestions.length)
  } finally {
    await connection.end()
  }
})
