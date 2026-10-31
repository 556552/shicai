import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createFeedbackRepository } from '../domain/feedback.repository.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createServerCommandContext } from './core.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

test('feedback state persists privacy-safe events and preferences idempotently', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-08-02T12:00:00Z') })
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = createFeedbackRepository({
      withConfiguredConn: (handler) => handler(connection),
    })
    const event = {
      context: 'learning',
      createdAt: '2026-07-30T08:00:00.000Z',
      envelope: {
        actor: 'user',
        consentScope: 'sync',
        evidenceReferences: [{ id: 'artifact:test-1', kind: 'artifact', verificationStatus: 'verified' }],
        occurredAt: '2026-07-30T08:00:00.000Z',
        provenance: { source: 'user', verificationStatus: 'user-confirmed' },
        recordedAt: '2026-07-30T08:00:01.000Z',
        retentionPolicy: 'account-setting',
        schemaVersion: 2,
        sensitivity: 'personal',
        storageScope: 'account',
      },
      id: 'event:test-1',
      label: '完成一次延迟回忆',
      loopId: 'learning:test-1',
      meta: { score: 0.75, usedHint: false },
      note: '需要继续确认',
      phase: 'reflection',
      reason: 'concept',
      source: 'explicit',
      value: 'partial',
    }

    assert.deepEqual(await repository.append_feedback_events({ events: [event] }), { savedCount: 1 })
    assert.deepEqual(await repository.append_feedback_events({ events: [event] }), { savedCount: 0 })
    await repository.save_feedback_settings({
      settings: {
        adaptiveInterventionsEnabled: false,
        allowExperimentalInterventions: true,
        captureSystemNotices: false,
        coachEnabled: false,
        coachingMode: 'gentle',
        enabled: true,
        fadeOutEnabled: false,
        promptAfterGeneration: false,
        quietHoursEnd: 7,
        quietHoursStart: 21,
        researchModeEnabled: true,
        researchDesign: 'aa',
        retentionDays: 90,
        sensitiveMode: true,
        trainingReminders: true,
      },
    })

    const state = await repository.load_feedback_state()
    assert.equal(state.settingsConfigured, true)
    assert.equal(state.settings.retentionDays, 90)
    assert.equal(state.settings.coachingMode, 'gentle')
    assert.equal(state.settings.adaptiveInterventionsEnabled, false)
    assert.equal(state.settings.fadeOutEnabled, false)
    assert.equal(state.settings.researchModeEnabled, true)
    assert.equal(state.settings.researchDesign, 'aa')
    assert.equal(state.settings.allowExperimentalInterventions, true)
    assert.equal(state.settings.trainingReminders, true)
    assert.equal(state.settings.sensitiveMode, true)
    assert.equal(state.events.length, 1)
    assert.equal(state.events[0].id, event.id)
    assert.equal(state.events[0].createdAt, event.createdAt)
    assert.deepEqual(state.events[0].meta, event.meta)
    assert.deepEqual(state.events[0].envelope, event.envelope)
    assert.deepEqual(await repository.append_feedback_events({ events: [{
      ...event,
      envelope: { ...event.envelope, retentionPolicy: 'local-only', storageScope: 'local-only' },
      id: 'event:local-only',
    }] }), { savedCount: 0 })
    assert.deepEqual(await repository.append_feedback_events({ events: [{
      ...event,
      createdAt: '2020-01-01T00:00:00.000Z',
      id: 'event:expired-by-retention',
    }] }), { savedCount: 0 })

    const cleared = await repository.clear_feedback_events()
    assert.equal(cleared.deletedCount, 1)
    assert.ok(Number.isFinite(Date.parse(cleared.clearedAt)))
    assert.deepEqual(await repository.append_feedback_events({ events: [event] }), { savedCount: 0 })
    assert.equal((await repository.load_feedback_state()).events.length, 0)
  } finally {
    await connection.end()
  }
})

test('feedback synchronization returns only events after the durable cursor and detects resets', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = createFeedbackRepository({
      withConfiguredConn: (handler) => handler(connection),
    })
    const event = (id, createdAt) => ({
      context: 'work',
      createdAt,
      id,
      label: '增量同步测试',
      phase: 'outcome',
      source: 'explicit',
      value: 'ok',
    })
    await repository.append_feedback_events({ events: [event('event:cursor-1', '2026-08-01T08:00:00.000Z')] })
    const initial = await repository.load_feedback_state({ afterId: 0 })
    assert.ok(initial.cursor > 0)
    assert.deepEqual(initial.events.map((entry) => entry.id), ['event:cursor-1'])

    await repository.append_feedback_events({ events: [event('event:cursor-2', '2026-08-01T09:00:00.000Z')] })
    const incremental = await repository.load_feedback_state({ afterId: initial.cursor })
    assert.deepEqual(incremental.events.map((entry) => entry.id), ['event:cursor-2'])
    assert.ok(incremental.cursor > initial.cursor)
    assert.equal(incremental.reset, false)

    const exported = await repository.export_feedback_archive()
    await repository.import_feedback_archive({ archive: exported.archive, mode: 'replace' })
    const replaced = await repository.load_feedback_state({ afterId: incremental.cursor })
    assert.equal(replaced.reset, true)
    assert.ok(replaced.cursor > incremental.cursor)
    assert.deepEqual(replaced.events.map((entry) => entry.id), ['event:cursor-1', 'event:cursor-2'])
    const unchanged = await repository.load_feedback_state({ afterId: replaced.cursor })
    assert.equal(unchanged.reset, false)
    assert.deepEqual(unchanged.events, [])
    await connection.execute('DELETE FROM feedback_events WHERE id = ?', [replaced.cursor])
    await repository.append_feedback_events({ events: [event('event:cursor-3', '2026-08-01T10:00:00.000Z')] })
    const deletedCursor = await repository.load_feedback_state({ afterId: replaced.cursor })
    assert.equal(deletedCursor.reset, true)
    assert.deepEqual(deletedCursor.events.map((entry) => entry.id), ['event:cursor-1', 'event:cursor-3'])

    await repository.clear_feedback_events()
    const reset = await repository.load_feedback_state({ afterId: deletedCursor.cursor })
    assert.equal(reset.reset, true)
    assert.equal(reset.cursor, 0)
    assert.deepEqual(reset.events, [])
  } finally {
    await connection.end()
  }
})

test('backup round trip keeps feedback and adaptive learning evidence linked', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const [groupResult] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['学习资料'])
    const [itemResult] = await connection.execute(
      "INSERT INTO material_items (group_id, item_type, title, value, enabled, weight) VALUES (?, 'text', ?, ?, 1, 1)",
      [Number(groupResult.insertId), '测试概念', '用于验证备份引用'],
    )
    const [sessionResult] = await connection.execute(
      `INSERT INTO learning_sessions
        (method_id, method_version, source_type, source_id, source_title, goal, duration_minutes,
         status, current_step, steps_json, started_at, completed_at, next_review_at, review_interval_days)
       VALUES ('active-recall', 1, 'material', ?, ?, 'remember', 15,
         'completed', 1, '[]', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP,
         DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 3 DAY), 3)`,
      [Number(itemResult.insertId), '测试概念'],
    )
    await connection.execute(
      `INSERT INTO learning_attempts
        (session_id, step_key, action_type, object_type, object_id, response_text,
         score, confidence, used_hint, error_type, duration_ms, feedback_json)
       VALUES (?, 'recall', 'recall', 'material', ?, '一次回答', 0.5, 3, 1, 'concept', 1000, '{}')`,
      [Number(sessionResult.insertId), Number(itemResult.insertId)],
    )
    await connection.query(
      `INSERT INTO feedback_preferences
        (id, enabled, prompt_after_generation, capture_system_notices, retention_days)
       VALUES (1, 1, 0, 1, 90)`,
    )
    await connection.execute(
      `INSERT INTO feedback_events
        (event_uid, context, phase, source, label, value, meta_json, created_at)
       VALUES ('event:backup', 'learning', 'reflection', 'explicit', '完成复习', 'partial', '{}', CURRENT_TIMESTAMP)`,
    )
    await connection.execute(
      `INSERT INTO feedback_events
        (event_uid, context, phase, source, label, value, meta_json, created_at)
       VALUES ('event:expired-backup', 'learning', 'reflection', 'explicit', '过期反馈', 'partial', '{}', '2020-01-01 00:00:00')`,
    )

    const runtime = createServerCommandContext()
    const backup = await runtime.createBackupData(connection, { assetMode: 'omit' })
    assert.ok(backup.version >= 10)
    assert.equal(backup.learningSessions.length, 1)
    assert.equal(backup.learningAttempts[0].usedHint, true)
    assert.equal(backup.feedbackPreferences.retentionDays, 90)

    await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['恢复回滚标记'])
    await assert.rejects(
      runtime.restoreBackupData(connection, backup, { afterRestore: async () => { throw new Error('日志写入失败') } }),
      /日志写入失败/,
    )
    const [rollbackRows] = await connection.execute('SELECT id FROM material_groups WHERE name = ?', ['恢复回滚标记'])
    assert.equal(rollbackRows.length, 1, '恢复后的日志失败必须回滚整个恢复事务')
    await runtime.restoreBackupData(connection, backup)
    const [sessionRows] = await connection.query(
      'SELECT source_id, review_interval_days FROM learning_sessions',
    )
    const [attemptRows] = await connection.query(
      'SELECT object_id, used_hint FROM learning_attempts',
    )
    const [feedbackRows] = await connection.query(
      'SELECT event_uid FROM feedback_events',
    )
    assert.equal(Number(sessionRows[0].source_id), Number(attemptRows[0].object_id))
    assert.equal(Number(sessionRows[0].review_interval_days), 3)
    assert.equal(Number(attemptRows[0].used_hint), 1)
    assert.equal(feedbackRows[0].event_uid, 'event:backup')
    assert.equal(feedbackRows.length, 1, '完整备份恢复必须执行反馈保留策略')
  } finally {
    await connection.end()
  }
})

test('feedback training deletion redacts the loop and rejects stale offline events', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = createFeedbackRepository({
      withConfiguredConn: (handler) => handler(connection),
    })
    const prediction = {
      context: 'work',
      createdAt: '2026-08-01T08:00:00.000Z',
      id: 'event:training-prediction',
      label: '反馈训练 · 行动前预测',
      loopId: 'training:delete-test',
      meta: { goal: '私密目标', training: true, trainingStage: 'prediction' },
      note: '私密预测内容',
      phase: 'intent',
      source: 'explicit',
      value: 'predicted',
    }
    const deletion = {
      context: 'system',
      createdAt: '2026-08-01T09:00:00.000Z',
      id: 'event:training-deletion',
      label: '删除反馈训练记录',
      loopId: 'training:delete-test',
      meta: { deleted: true, training: true },
      phase: 'action',
      source: 'explicit',
      value: 'training-deleted',
    }

    assert.deepEqual(await repository.append_feedback_events({ events: [prediction] }), { savedCount: 1 })
    assert.deepEqual(await repository.append_feedback_events({ events: [deletion] }), { savedCount: 1 })
    assert.deepEqual(await repository.append_feedback_events({ events: [deletion] }), { savedCount: 0 })
    let state = await repository.load_feedback_state()
    assert.equal(state.events.length, 1)
    assert.equal(state.events[0].id, deletion.id)
    assert.equal(state.events[0].note, undefined)

    assert.deepEqual(await repository.append_feedback_events({ events: [{
      ...prediction,
      id: 'event:training-prediction-from-offline-device',
    }] }), { savedCount: 0 })
    state = await repository.load_feedback_state()
    assert.deepEqual(state.events.map((event) => event.id), [deletion.id])

    await connection.execute(
      "UPDATE feedback_events SET created_at = '2020-01-01 00:00:00' WHERE event_uid = ?",
      [deletion.id],
    )
    await repository.save_feedback_settings({ settings: { retentionDays: 30 } })
    const [tombstoneRows] = await connection.execute(
      'SELECT event_uid FROM feedback_events WHERE event_uid = ?',
      [deletion.id],
    )
    assert.equal(tombstoneRows.length, 1, '保留期清理不能删除防止离线复活的训练墓碑')
    assert.deepEqual(await repository.append_feedback_events({ events: [{
      ...prediction,
      createdAt: new Date().toISOString(),
      id: 'event:training-prediction-after-retention-cleanup',
    }] }), { savedCount: 0 })
  } finally {
    await connection.end()
  }
})

test('Watch batches are transactional, idempotent and retire obsolete actions', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const issued = []
    const repository = createFeedbackRepository({
      issueAccessToken: (_req, options) => {
        issued.push(options)
        return 'watch-scoped-token'
      },
      withConfiguredConn: (handler) => handler(connection),
    })
    await repository.append_feedback_events({ events: [{
      context: 'work',
      createdAt: '2026-08-01T08:00:00.000Z',
      id: 'watch-batch-prediction',
      label: '反馈训练 · 行动前预测',
      loopId: 'watch-batch-loop',
      meta: { confidence: 70, goal: '批量同步', training: true, trainingStage: 'prediction' },
      note: '预计可以完成',
      phase: 'intent',
      source: 'explicit',
      value: 'predicted',
    }] })

    const first = await repository.sync_feedback_watch_actions({ actions: [{
      context: 'work',
      id: 'watch-answer-first',
      kind: 'outcome',
      loopId: 'watch-batch-loop',
      occurredAt: '2026-08-01T09:00:00.000Z',
      value: 'partial',
    }, {
      context: 'work',
      id: 'watch-answer-stale',
      kind: 'outcome',
      loopId: 'watch-batch-loop',
      occurredAt: '2026-08-01T09:00:01.000Z',
      value: 'achieved',
    }] })

    assert.deepEqual(first.acknowledgedActionIds, ['watch-answer-first'])
    assert.deepEqual(first.terminalActionIds, ['watch-answer-stale'])
    assert.equal(first.terminalErrors[0].message, '这条训练已在其他设备记录结果')
    assert.equal(first.state.events.filter((event) => event.meta.trainingStage === 'result_marker').length, 1)
    assert.equal(first.projection.prompts.length, 0)
    const [preferenceRows] = await connection.query('SELECT id FROM feedback_preferences WHERE id = 1')
    assert.equal(preferenceRows.length, 1, '首次 Watch 同步必须建立可锁定的并发哨兵行')

    const replay = await repository.sync_feedback_watch_actions({ actions: [{
      context: 'work',
      id: 'watch-answer-first',
      kind: 'outcome',
      loopId: 'watch-batch-loop',
      occurredAt: '2026-08-01T09:00:00.000Z',
      value: 'partial',
    }] })
    assert.deepEqual(replay.acknowledgedActionIds, ['watch-answer-first'])
    assert.equal(replay.state.events.filter((event) => event.id === 'watch-answer-first').length, 1)

    const token = await repository.issue_feedback_watch_token({}, {})
    assert.equal(token.token, 'watch-scoped-token')
    assert.deepEqual(issued[0].allowedCommands, ['sync_feedback_watch_actions'])
    assert.equal(issued[0].scope, 'feedback-watch')
  } finally {
    await connection.end()
  }
})

test('Watch sensitive captures explicitly mark withheld content without persisting the note', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = createFeedbackRepository({
      withConfiguredConn: (handler) => handler(connection),
    })
    await repository.save_feedback_settings({ settings: { sensitiveMode: true } })
    const result = await repository.sync_feedback_watch_actions({ actions: [{
      context: 'life',
      id: 'watch-private-signal',
      kind: 'signal',
      loopId: 'watch-private-loop',
      note: '不应保存的手表正文',
      occurredAt: '2026-08-01T08:00:00.000Z',
      value: 'uncertain',
    }] })
    const event = result.state.events.find((item) => item.id === 'watch-private-signal')

    assert.equal(event.note, undefined)
    assert.equal(event.meta.contentWithheld, true)
    assert.equal(event.meta.goal, '私密训练')
  } finally {
    await connection.end()
  }
})

test('Watch verification advances through scheduled long-term horizons', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = createFeedbackRepository({
      withConfiguredConn: (handler) => handler(connection),
    })
    await repository.append_feedback_events({ events: [{
      context: 'work',
      createdAt: '2026-01-01T08:00:00.000Z',
      id: 'watch-horizon-prediction',
      label: '反馈训练 · 行动前预测',
      loopId: 'watch-horizon-loop',
      meta: { confidence: 70, goal: '长期验证', training: true, trainingStage: 'prediction' },
      phase: 'intent',
      source: 'explicit',
      value: 'predicted',
    }, {
      context: 'work',
      createdAt: '2026-01-01T09:00:00.000Z',
      id: 'watch-horizon-adjustment',
      label: '反馈训练 · 下一次调整',
      loopId: 'watch-horizon-loop',
      meta: {
        followUpAt: '2026-01-02T09:00:00.000Z',
        followUpDays: 1,
        training: true,
        trainingStage: 'adjustment',
      },
      phase: 'action',
      source: 'explicit',
      value: 'adjusted',
    }] })
    const verify = (id, occurredAt) => repository.sync_feedback_watch_actions({ actions: [{
      context: 'work',
      id,
      kind: 'verification',
      loopId: 'watch-horizon-loop',
      occurredAt,
      value: 'effective',
    }] })

    const early = await verify('watch-horizon-early', '2026-01-01T10:00:00.000Z')
    assert.deepEqual(early.terminalActionIds, ['watch-horizon-early'])
    assert.equal(early.terminalErrors[0].message, '还没有到验证时间')
    await verify('watch-horizon-1', '2026-01-02T09:00:00.000Z')
    await verify('watch-horizon-7', '2026-01-08T09:00:00.000Z')
    const final = await verify('watch-horizon-30', '2026-01-31T09:00:00.000Z')
    const horizons = final.state.events
      .filter((event) => event.loopId === 'watch-horizon-loop' && event.meta.trainingStage === 'verification')
      .map((event) => event.meta.verificationHorizonDays)

    assert.deepEqual(horizons, [1, 7, 30])
    const latest = final.state.events.find((event) => event.id === 'watch-horizon-30')
    assert.equal(latest.meta.countsTowardRetention, true)
    assert.equal(latest.meta.scheduledFor, '2026-01-31T09:00:00.000Z')
    assert.equal(latest.meta.nextVerificationHorizonDays, 90)
  } finally {
    await connection.end()
  }
})

test('feedback archive supports replace migration and idempotent merge', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = createFeedbackRepository({
      issueAccessToken: () => 'unused',
      withConfiguredConn: (handler) => handler(connection),
    })
    const event = {
      context: 'work',
      createdAt: '2026-08-02T08:00:00.000Z',
      id: 'archive-event-1',
      label: '反馈训练 · 行动前预测',
      loopId: 'archive-loop-1',
      meta: { confidence: 60, goal: '归档迁移', training: true, trainingStage: 'prediction' },
      note: '预计完成',
      phase: 'intent',
      source: 'explicit',
      value: 'predicted',
    }
    await repository.append_feedback_events({ events: [event] })
    const exported = await repository.export_feedback_archive()
    assert.equal(exported.archive.version, 1)
    assert.equal(exported.eventCount, 1)

    const paginated = await repository.export_feedback_archive({ afterId: 0, limit: 1, paginated: true })
    assert.equal(paginated.archive.version, 2)
    assert.equal(paginated.totalEventCount, 1)
    assert.equal(paginated.hasMore, false)
    assert.ok(paginated.snapshotMaxId > 0)

    await repository.clear_feedback_events()
    const replaced = await repository.import_feedback_archive({ archive: exported.archive, mode: 'replace' })
    assert.equal(replaced.importedCount, 1)
    assert.equal(replaced.state.events[0].id, event.id)

    const merged = await repository.import_feedback_archive({ archive: exported.archive, mode: 'merge' })
    assert.equal(merged.importedCount, 0)
    assert.equal(merged.skippedCount, 1)
    assert.equal(merged.state.events.length, 1)
  } finally {
    await connection.end()
  }
})

test('feedback archive pagination keeps a fixed snapshot while new events arrive', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = createFeedbackRepository({ withConfiguredConn: (handler) => handler(connection) })
    const event = (id, createdAt) => ({
      context: 'work', createdAt, id, label: '归档快照', phase: 'outcome', source: 'explicit', value: 'ok',
    })
    await repository.append_feedback_events({ events: [
      event('archive-snapshot-1', '2026-08-02T08:00:00.000Z'),
      event('archive-snapshot-2', '2026-08-02T09:00:00.000Z'),
    ] })
    const first = await repository.export_feedback_archive({ afterId: 0, limit: 1, paginated: true })
    assert.equal(first.hasMore, true)
    await repository.append_feedback_events({
      events: [event('archive-after-snapshot', '2026-08-02T10:00:00.000Z')],
    })
    const second = await repository.export_feedback_archive({
      afterId: first.cursor,
      limit: 1,
      paginated: true,
      snapshotMaxId: first.snapshotMaxId,
    })
    assert.deepEqual(second.archive.events.map((entry) => entry.id), ['archive-snapshot-2'])
    assert.equal(second.hasMore, false)
    assert.equal(second.totalEventCount, 2)
    await connection.execute('DELETE FROM feedback_events WHERE event_uid = ?', ['archive-snapshot-2'])
    await assert.rejects(repository.export_feedback_archive({
      afterId: first.cursor,
      limit: 1,
      paginated: true,
      snapshotMaxId: first.snapshotMaxId,
      snapshotTotalEventCount: first.totalEventCount,
    }), /快照已发生变化/)
  } finally {
    await connection.end()
  }
})

test('feedback archive chunk transfer applies replace only after every chunk is present', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
    const repository = createFeedbackRepository({ withConfiguredConn: (handler) => handler(connection) })
    const event = (id, createdAt) => ({
      context: 'work', createdAt, id, label: '原子归档导入', phase: 'outcome', source: 'explicit', value: 'ok',
    })
    await repository.append_feedback_events({
      events: [event('archive-original', '2026-08-02T07:00:00.000Z')],
    })
    const transferId = 'archive-transfer-test'
    const first = await repository.import_feedback_archive({
      archive: { events: [event('archive-new-1', '2026-08-02T08:00:00.000Z')], version: 2 },
      chunkIndex: 0,
      finalChunk: false,
      mode: 'replace',
      transferId,
    })
    assert.equal(first.staged, true)
    assert.deepEqual((await repository.load_feedback_state()).events.map((entry) => entry.id), ['archive-original'])

    await assert.rejects(repository.import_feedback_archive({
      archive: { events: [event('archive-new-3', '2026-08-02T10:00:00.000Z')], version: 2 },
      chunkIndex: 2,
      finalChunk: true,
      mode: 'replace',
      transferId,
    }), /分块不完整/)
    assert.deepEqual((await repository.load_feedback_state()).events.map((entry) => entry.id), ['archive-original'])

    const completed = await repository.import_feedback_archive({
      archive: { events: [event('archive-new-2', '2026-08-02T09:00:00.000Z')], version: 2 },
      chunkIndex: 1,
      finalChunk: true,
      mode: 'replace',
      transferId,
    })
    assert.equal(completed.importedCount, 2)
    assert.deepEqual(completed.state.events.map((entry) => entry.id), ['archive-new-1', 'archive-new-2'])

    const retried = await repository.import_feedback_archive({
      archive: { events: [event('archive-new-2', '2026-08-02T09:00:00.000Z')], version: 2 },
      chunkIndex: 1,
      finalChunk: true,
      mode: 'replace',
      transferId,
    })
    assert.deepEqual(retried.state.events.map((entry) => entry.id), ['archive-new-1', 'archive-new-2'])
  } finally {
    await connection.end()
  }
})

test('feedback incremental cursor SQL avoids MySQL reserved aliases', async () => {
  const source = await readFile(new URL('../domain/feedback.repository.mjs', import.meta.url), 'utf8')
  assert.match(source, /AS event_cursor FROM feedback_events/)
  assert.doesNotMatch(source, /AS cursor FROM feedback_events/)
})
