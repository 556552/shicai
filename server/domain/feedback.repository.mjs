const DEFAULT_FEEDBACK_SETTINGS = Object.freeze({
  captureSystemNotices: true,
  coachEnabled: true,
  coachingMode: 'balanced',
  enabled: true,
  promptAfterGeneration: true,
  quietHoursEnd: 8,
  quietHoursStart: 22,
  retentionDays: 0,
  sensitiveMode: false,
  trainingReminders: false,
})

function parseJsonObject(value) {
  try {
    const parsed = JSON.parse(value ?? '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function feedbackDateTime(value) {
  const text = `${value ?? ''}`.trim()
  if (!text) return null
  const parsed = Date.parse(/[zZ]$|[+-]\d\d:\d\d$/.test(text) ? text : `${text.replace(' ', 'T')}Z`)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null
}

function databaseDateTime(value) {
  return new Date(value).toISOString().slice(0, 23).replace('T', ' ')
}

function feedbackEventFromRow(row) {
  return {
    context: `${row.context ?? 'system'}`,
    createdAt: feedbackDateTime(row.created_at),
    id: `${row.event_uid ?? ''}`,
    label: `${row.label ?? ''}`,
    loopId: row.loop_uid ?? undefined,
    meta: parseJsonObject(row.meta_json),
    note: row.note ?? undefined,
    phase: `${row.phase ?? 'outcome'}`,
    reason: row.reason ?? undefined,
    source: `${row.source ?? 'explicit'}`,
    value: `${row.value ?? ''}`,
  }
}

function feedbackSettingsFromRow(row) {
  if (!row) return { ...DEFAULT_FEEDBACK_SETTINGS }
  return {
    captureSystemNotices: Number(row.capture_system_notices) !== 0,
    coachEnabled: Number(row.coach_enabled) !== 0,
    coachingMode: ['active', 'balanced', 'gentle'].includes(row.coaching_mode)
      ? row.coaching_mode
      : DEFAULT_FEEDBACK_SETTINGS.coachingMode,
    enabled: Number(row.enabled) !== 0,
    promptAfterGeneration: Number(row.prompt_after_generation) !== 0,
    quietHoursEnd: Number(row.quiet_hours_end ?? DEFAULT_FEEDBACK_SETTINGS.quietHoursEnd),
    quietHoursStart: Number(row.quiet_hours_start ?? DEFAULT_FEEDBACK_SETTINGS.quietHoursStart),
    retentionDays: Number(row.retention_days ?? DEFAULT_FEEDBACK_SETTINGS.retentionDays),
    sensitiveMode: Number(row.sensitive_mode) !== 0,
    trainingReminders: Number(row.training_reminders) !== 0,
  }
}

async function loadFeedbackState(conn) {
  const [preferenceRows] = await conn.query(
    `SELECT enabled, prompt_after_generation, capture_system_notices, coach_enabled, coaching_mode,
       training_reminders, quiet_hours_start, quiet_hours_end, sensitive_mode, retention_days, events_cleared_at
     FROM feedback_preferences
     WHERE id = 1
     LIMIT 1`,
  )
  const [eventRows] = await conn.query(
    `SELECT event_uid, context, phase, source, loop_uid, label, value, reason, note, meta_json, created_at
     FROM feedback_events
     ORDER BY created_at DESC, id DESC
     LIMIT 20000`,
  )
  return {
    clearedAt: feedbackDateTime(preferenceRows[0]?.events_cleared_at),
    events: eventRows.reverse().map(feedbackEventFromRow),
    settings: feedbackSettingsFromRow(preferenceRows[0]),
    settingsConfigured: Boolean(preferenceRows[0]),
    version: 1,
  }
}

export function createFeedbackRepository(ctx) {
  const { withConfiguredConn } = ctx

  return {
    async append_feedback_events(payload) {
      return withConfiguredConn(async (conn) => {
        if (!payload.events.length) return { savedCount: 0 }
        await conn.beginTransaction()
        try {
          const [preferenceRows] = await conn.query(
            'SELECT events_cleared_at FROM feedback_preferences WHERE id = 1 LIMIT 1',
          )
          const clearedAt = Date.parse(feedbackDateTime(preferenceRows[0]?.events_cleared_at) ?? '')
          let savedCount = 0
          for (const event of payload.events) {
            if (Number.isFinite(clearedAt) && Date.parse(event.createdAt) <= clearedAt) continue
            const [existingRows] = await conn.execute(
              'SELECT event_uid FROM feedback_events WHERE event_uid = ? LIMIT 1',
              [event.id],
            )
            if (existingRows.length) continue
            const deletesLoop = Boolean(event.loopId && event.meta?.deleted === true)
            if (event.loopId && !deletesLoop) {
              const [deletedRows] = await conn.execute(
                "SELECT event_uid FROM feedback_events WHERE loop_uid = ? AND value = 'training-deleted' LIMIT 1",
                [event.loopId],
              )
              if (deletedRows.length) continue
            }
            if (deletesLoop) {
              // 中文注释：墓碑先清除远端原文，并阻止离线设备稍后把已删除闭环重新同步回来。
              await conn.execute('DELETE FROM feedback_events WHERE loop_uid = ?', [event.loopId])
            }
            const [result] = await conn.execute(
              `INSERT INTO feedback_events
                (event_uid, context, phase, source, loop_uid, label, value, reason, note, meta_json, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE event_uid = VALUES(event_uid)`,
              [
                event.id,
                event.context,
                event.phase,
                event.source,
                event.loopId ?? null,
                event.label,
                event.value,
                event.reason ?? null,
                event.note ?? null,
                JSON.stringify(event.meta ?? {}),
                databaseDateTime(event.createdAt),
              ],
            )
            if (Number(result.affectedRows ?? 0) > 0) savedCount += 1
          }
          await conn.commit()
          return { savedCount }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async clear_feedback_events() {
      return withConfiguredConn(async (conn) => {
        const clearedAt = new Date().toISOString()
        await conn.beginTransaction()
        try {
          await conn.execute(
            `INSERT INTO feedback_preferences (id, events_cleared_at)
             VALUES (1, ?)
             ON DUPLICATE KEY UPDATE events_cleared_at = VALUES(events_cleared_at)`,
            [databaseDateTime(clearedAt)],
          )
          const [result] = await conn.query('DELETE FROM feedback_events')
          await conn.commit()
          return { clearedAt, deletedCount: Number(result.affectedRows ?? 0) }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async load_feedback_state() {
      return withConfiguredConn(loadFeedbackState)
    },

    async save_feedback_settings(payload) {
      return withConfiguredConn(async (conn) => {
        const settings = { ...DEFAULT_FEEDBACK_SETTINGS, ...payload.settings }
        await conn.execute(
          `INSERT INTO feedback_preferences
            (id, enabled, prompt_after_generation, capture_system_notices, coach_enabled, coaching_mode,
             training_reminders, quiet_hours_start, quiet_hours_end, sensitive_mode, retention_days)
           VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             enabled = VALUES(enabled),
             prompt_after_generation = VALUES(prompt_after_generation),
             capture_system_notices = VALUES(capture_system_notices),
             coach_enabled = VALUES(coach_enabled),
             coaching_mode = VALUES(coaching_mode),
             training_reminders = VALUES(training_reminders),
             quiet_hours_start = VALUES(quiet_hours_start),
             quiet_hours_end = VALUES(quiet_hours_end),
             sensitive_mode = VALUES(sensitive_mode),
             retention_days = VALUES(retention_days)`,
          [
            settings.enabled ? 1 : 0,
            settings.promptAfterGeneration ? 1 : 0,
            settings.captureSystemNotices ? 1 : 0,
            settings.coachEnabled ? 1 : 0,
            settings.coachingMode,
            settings.trainingReminders ? 1 : 0,
            settings.quietHoursStart,
            settings.quietHoursEnd,
            settings.sensitiveMode ? 1 : 0,
            settings.retentionDays,
          ],
        )
        if (settings.retentionDays > 0) {
          const cutoff = new Date(Date.now() - settings.retentionDays * 24 * 60 * 60 * 1_000)
            .toISOString().slice(0, 19).replace('T', ' ')
          await conn.execute('DELETE FROM feedback_events WHERE created_at < ?', [cutoff])
        }
        return { settings }
      })
    },
  }
}
