import { normalizedBackupDateTime } from '../utils/validation.mjs'
import { createBatchInserter } from '../utils/sql-batch.mjs'

export async function restoreBackupLearningAndFeedback(conn, backup, {
  historyKeyToId,
  itemKeyToId,
  memoryCardKeyToId,
}) {
  const learningSessionKeyToId = new Map()
  const learningSessions = Array.isArray(backup.learningSessions) ? backup.learningSessions : []
  const restoredLearningSessions = []
  const restoreLearningSourceId = (sourceType, sourceBackupId) => {
    if (!sourceBackupId) return null
    if (sourceType === 'material' || sourceType === 'reading') {
      return itemKeyToId.get(`${sourceBackupId}`.trim()) ?? null
    }
    if (sourceType === 'memory') {
      return memoryCardKeyToId?.get(`${sourceBackupId}`.trim()) ?? null
    }
    if (sourceType === 'history') {
      return historyKeyToId.get(`${sourceBackupId}`.trim()) ?? null
    }
    return null
  }
  for (const session of learningSessions.slice(0, 100_000)) {
    const sourceType = `${session.sourceType ?? 'manual'}`
    const [result] = await conn.execute(
      `INSERT INTO learning_sessions
        (method_id, method_version, source_type, source_id, source_title, goal,
         duration_minutes, status, current_step, steps_json, started_at, completed_at,
         next_review_at, review_interval_days, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `${session.methodId ?? 'active-recall'}`.slice(0, 80),
        Math.max(1, Number(session.methodVersion) || 1),
        sourceType,
        restoreLearningSourceId(sourceType, session.sourceBackupId),
        `${session.sourceTitle ?? '未命名学习内容'}`.slice(0, 240),
        `${session.goal ?? 'understand'}`.slice(0, 20),
        Math.max(1, Number(session.durationMinutes) || 15),
        ['active', 'completed', 'abandoned'].includes(session.status) ? session.status : 'completed',
        Math.max(0, Number(session.currentStep) || 0),
        JSON.stringify(Array.isArray(session.steps) ? session.steps : []),
        normalizedBackupDateTime(session.startedAt),
        normalizedBackupDateTime(session.completedAt),
        normalizedBackupDateTime(session.nextReviewAt),
        session.reviewIntervalDays === null ? null : Math.max(1, Number(session.reviewIntervalDays) || 1),
        normalizedBackupDateTime(session.createdAt)
          ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
        normalizedBackupDateTime(session.updatedAt)
          ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
      ],
    )
    const sessionId = Number(result.insertId)
    const backupId = `${session.backupId ?? ''}`.trim()
    if (backupId) learningSessionKeyToId.set(backupId, sessionId)
    restoredLearningSessions.push({ session, sessionId })
  }
  for (const restored of restoredLearningSessions) {
    const reviewedById = learningSessionKeyToId.get(`${restored.session.reviewedBySessionBackupId ?? ''}`.trim())
    if (reviewedById) {
      await conn.execute('UPDATE learning_sessions SET reviewed_by_session_id = ? WHERE id = ?', [
        reviewedById,
        restored.sessionId,
      ])
    }
  }
  const attempts = createBatchInserter(conn, `INSERT INTO learning_attempts
    (session_id, step_key, action_type, object_type, object_id, response_text,
     score, confidence, used_hint, error_type, duration_ms, feedback_json, created_at)
   VALUES ?`)
  for (const attempt of (Array.isArray(backup.learningAttempts) ? backup.learningAttempts : []).slice(0, 500_000)) {
    const sessionId = learningSessionKeyToId.get(`${attempt.sessionBackupId ?? ''}`.trim())
    if (!sessionId) continue
    const objectType = `${attempt.objectType ?? 'manual'}`
    await attempts.add([
        sessionId,
        `${attempt.stepKey ?? 'step'}`.slice(0, 64),
        `${attempt.actionType ?? 'reflect'}`.slice(0, 20),
        objectType,
        restoreLearningSourceId(objectType, attempt.objectBackupId),
        `${attempt.response ?? ''}`.slice(0, 50_000),
        attempt.score === null ? null : Math.max(0, Math.min(1, Number(attempt.score) || 0)),
        attempt.confidence === null ? null : Math.max(0, Math.min(4, Number(attempt.confidence) || 0)),
        attempt.usedHint ? 1 : 0,
        `${attempt.errorType ?? ''}`.slice(0, 32) || null,
        Math.max(0, Number(attempt.durationMs) || 0),
        JSON.stringify(attempt.feedback && typeof attempt.feedback === 'object' ? attempt.feedback : {}),
        normalizedBackupDateTime(attempt.createdAt)
          ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
    ])
  }
  await attempts.flush()

  const preferences = backup.feedbackPreferences && typeof backup.feedbackPreferences === 'object'
    ? backup.feedbackPreferences
    : {}
  const feedbackRetentionDays = [0, 30, 90, 180, 365, 1095].includes(Number(preferences.retentionDays))
    ? Number(preferences.retentionDays) : 0
  const feedbackRetentionCutoff = feedbackRetentionDays > 0
    ? Date.now() - feedbackRetentionDays * 24 * 60 * 60 * 1_000 : Number.NEGATIVE_INFINITY
  const feedbackRestoredAt = new Date().toISOString().slice(0, 23).replace('T', ' ')
  await conn.execute(
    `INSERT INTO feedback_preferences
      (id, enabled, prompt_after_generation, capture_system_notices, coach_enabled, coaching_mode,
       training_reminders, quiet_hours_start, quiet_hours_end, sensitive_mode, retention_days, events_cleared_at,
       adaptive_interventions_enabled, fade_out_enabled, research_mode_enabled, allow_experimental_interventions, research_design)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      preferences.enabled === false ? 0 : 1,
      preferences.promptAfterGeneration === true ? 1 : 0,
      preferences.captureSystemNotices === false ? 0 : 1,
      preferences.coachEnabled === false ? 0 : 1,
      ['active', 'balanced', 'gentle'].includes(preferences.coachingMode)
        ? preferences.coachingMode
        : 'balanced',
      preferences.trainingReminders ? 1 : 0,
      Number.isInteger(Number(preferences.quietHoursStart))
        ? Math.max(0, Math.min(23, Number(preferences.quietHoursStart)))
        : 22,
      Number.isInteger(Number(preferences.quietHoursEnd))
        ? Math.max(0, Math.min(23, Number(preferences.quietHoursEnd)))
        : 8,
      preferences.sensitiveMode ? 1 : 0,
      feedbackRetentionDays,
      feedbackRestoredAt,
      preferences.adaptiveInterventionsEnabled === false ? 0 : 1,
      preferences.fadeOutEnabled === false ? 0 : 1,
      preferences.researchModeEnabled ? 1 : 0,
      preferences.allowExperimentalInterventions ? 1 : 0,
      ['aa', 'micro-randomized', 'off', 'shadow'].includes(preferences.researchDesign) ? preferences.researchDesign : 'off',
    ],
  )
  for (const event of (Array.isArray(backup.feedbackEvents) ? backup.feedbackEvents : [])) {
    const meta = event.meta && typeof event.meta === 'object' && !Array.isArray(event.meta)
      ? { ...event.meta }
      : {}
    if (meta.historyBackupId) {
      meta.historyId = historyKeyToId.get(`${meta.historyBackupId}`.trim()) ?? null
      delete meta.historyBackupId
    }
    const createdAt = normalizedBackupDateTime(event.createdAt)
    if (!event.id || !createdAt) continue
    if (meta.deleted !== true && Date.parse(`${createdAt.replace(' ', 'T')}Z`) <= feedbackRetentionCutoff) continue
    await conn.execute(
      `INSERT INTO feedback_events
        (event_uid, context, phase, source, loop_uid, label, value, reason, note, meta_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE event_uid = VALUES(event_uid)`,
      [
        `${event.id}`.slice(0, 120),
        `${event.context ?? 'system'}`.slice(0, 20),
        `${event.phase ?? 'outcome'}`.slice(0, 20),
        `${event.source ?? 'explicit'}`.slice(0, 20),
        `${event.loopId ?? ''}`.slice(0, 120) || null,
        `${event.label ?? '反馈事件'}`.slice(0, 240),
        `${event.value ?? ''}`.slice(0, 120),
        `${event.reason ?? ''}`.slice(0, 120) || null,
        `${event.note ?? ''}`.slice(0, 500) || null,
        JSON.stringify(meta),
        createdAt,
      ],
    )
  }
}
