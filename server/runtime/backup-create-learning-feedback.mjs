import { parseJsonArray, parseJsonObject } from '../utils/json.mjs'
import { feedbackSettingsFromRow } from '../domain/feedback.repository.mjs'

export async function loadBackupLearningFeedbackRows(conn) {
  const [learningSessionRows] = await conn.query(`
    SELECT id, method_id, method_version, source_type, source_id, source_title, goal,
      duration_minutes, status, current_step, steps_json,
      DATE_FORMAT(started_at, '%Y-%m-%d %H:%i:%s') AS started_at,
      DATE_FORMAT(completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at,
      DATE_FORMAT(next_review_at, '%Y-%m-%d %H:%i:%s') AS next_review_at,
      review_interval_days, reviewed_by_session_id,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM learning_sessions
    ORDER BY id ASC
  `)
  const [learningAttemptRows] = await conn.query(`
    SELECT id, session_id, step_key, action_type, object_type, object_id, response_text,
      score, confidence, used_hint, error_type, duration_ms, feedback_json,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM learning_attempts
    ORDER BY id ASC
  `)
  const [feedbackPreferenceRows] = await conn.query(`
    SELECT enabled, prompt_after_generation, capture_system_notices, coach_enabled, coaching_mode,
      training_reminders, quiet_hours_start, quiet_hours_end, sensitive_mode, retention_days,
      adaptive_interventions_enabled, fade_out_enabled, research_mode_enabled, allow_experimental_interventions, research_design,
      DATE_FORMAT(events_cleared_at, '%Y-%m-%d %H:%i:%s') AS events_cleared_at
    FROM feedback_preferences
    WHERE id = 1
    LIMIT 1
  `)
  const [feedbackEventRows] = await conn.query(`
    SELECT event_uid, context, phase, source, loop_uid, label, value, reason, note, meta_json,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM feedback_events
    ORDER BY id ASC
  `)
  return { learningSessionRows, learningAttemptRows, feedbackPreferenceRows, feedbackEventRows }
}

export function createBackupLearningAndFeedback(rows, { historyIdToBackupId, itemIdToBackupId, memoryCardIdToBackupId }) {
  const learningSessionBackupIdById = new Map(
    rows.learningSessionRows.map((session) => [Number(session.id), `learning-session-${session.id}`]),
  )
  const sourceBackupId = (sourceType, sourceId) => {
    if (sourceId === null || sourceId === undefined) return null
    if (sourceType === 'material' || sourceType === 'reading') return itemIdToBackupId.get(Number(sourceId)) ?? null
    if (sourceType === 'memory') return memoryCardIdToBackupId?.get(Number(sourceId)) ?? null
    if (sourceType === 'history') return historyIdToBackupId.get(Number(sourceId)) ?? null
    return null
  }
  const learningSessions = rows.learningSessionRows.map((session) => ({
    backupId: learningSessionBackupIdById.get(Number(session.id)),
    methodId: session.method_id,
    methodVersion: Number(session.method_version),
    sourceType: session.source_type,
    sourceBackupId: sourceBackupId(session.source_type, session.source_id),
    sourceTitle: session.source_title,
    goal: session.goal,
    durationMinutes: Number(session.duration_minutes),
    status: session.status,
    currentStep: Number(session.current_step),
    steps: parseJsonArray(session.steps_json),
    startedAt: session.started_at,
    completedAt: session.completed_at,
    nextReviewAt: session.next_review_at,
    reviewIntervalDays: session.review_interval_days === null ? null : Number(session.review_interval_days),
    reviewedBySessionBackupId: session.reviewed_by_session_id === null
      ? null
      : learningSessionBackupIdById.get(Number(session.reviewed_by_session_id)) ?? null,
    createdAt: session.created_at,
    updatedAt: session.updated_at,
  }))
  const learningAttempts = rows.learningAttemptRows.map((attempt) => ({
    sessionBackupId: learningSessionBackupIdById.get(Number(attempt.session_id)),
    stepKey: attempt.step_key,
    actionType: attempt.action_type,
    objectType: attempt.object_type,
    objectBackupId: sourceBackupId(attempt.object_type, attempt.object_id),
    response: attempt.response_text ?? '',
    score: attempt.score === null ? null : Number(attempt.score),
    confidence: attempt.confidence === null ? null : Number(attempt.confidence),
    usedHint: Number(attempt.used_hint) !== 0,
    errorType: attempt.error_type ?? '',
    durationMs: Number(attempt.duration_ms ?? 0),
    feedback: parseJsonObject(attempt.feedback_json),
    createdAt: attempt.created_at,
  })).filter((attempt) => attempt.sessionBackupId)
  const feedbackPreferences = rows.feedbackPreferenceRows[0] ? {
    ...feedbackSettingsFromRow(rows.feedbackPreferenceRows[0]),
    eventsClearedAt: rows.feedbackPreferenceRows[0].events_cleared_at,
  } : null
  const feedbackEvents = rows.feedbackEventRows.map((event) => {
    const meta = parseJsonObject(event.meta_json) ?? {}
    const historyBackupId = Number.isInteger(Number(meta.historyId))
      ? historyIdToBackupId.get(Number(meta.historyId)) ?? null
      : null
    if (historyBackupId) {
      delete meta.historyId
      meta.historyBackupId = historyBackupId
    }
    return {
      id: event.event_uid,
      context: event.context,
      phase: event.phase,
      source: event.source,
      loopId: event.loop_uid,
      label: event.label,
      value: event.value,
      reason: event.reason,
      note: event.note,
      meta,
      createdAt: event.created_at,
    }
  })
  return { learningSessions, learningAttempts, feedbackPreferences, feedbackEvents }
}
