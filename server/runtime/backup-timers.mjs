function timerBackupRow(row) {
  return {
    revision: Math.max(1, Number(row.revision) || 1),
    clientSessionId: row.client_session_id,
    completionPolicy: row.completion_policy,
    mode: row.timer_mode,
    name: row.name,
    note: row.note ?? '',
    status: row.status,
    targetDurationMs: row.target_duration_ms === null ? null : Number(row.target_duration_ms),
    accumulatedMs: Math.max(0, Number(row.accumulated_ms) || 0),
    runningSinceMs: row.running_since_ms === null ? null : Number(row.running_since_ms),
    pausedSinceMs: row.paused_since_ms === null ? null : Number(row.paused_since_ms),
    startedAtMs: Number(row.started_at_ms),
    endedAtMs: row.ended_at_ms === null ? null : Number(row.ended_at_ms),
    contextModule: row.context_module ?? '',
    contextLabel: row.context_label ?? '',
    createdAtMs: Number(row.created_at_ms),
    updatedAtMs: Number(row.updated_at_ms),
    deletedAtMs: row.deleted_at_ms === null ? null : Number(row.deleted_at_ms),
  }
}

export async function loadBackupTimers(conn) {
  const [rows] = await conn.query(
    `SELECT revision, client_session_id, name, note, status, timer_mode, completion_policy, target_duration_ms, accumulated_ms,
       running_since_ms, paused_since_ms, started_at_ms, ended_at_ms, context_module, context_label,
       deleted_at_ms, created_at_ms, updated_at_ms
     FROM timer_sessions ORDER BY id`,
  )
  const [runtimeRows] = await conn.query(
    'SELECT notifications_enabled, sound_enabled, haptics_enabled FROM timer_runtime WHERE id = 1 LIMIT 1',
  )
  return {
    timerSessions: rows.map(timerBackupRow),
    timerPreferences: {
      notificationsEnabled: Number(runtimeRows[0]?.notifications_enabled) !== 0,
      soundEnabled: Number(runtimeRows[0]?.sound_enabled) !== 0,
      hapticsEnabled: Number(runtimeRows[0]?.haptics_enabled) !== 0,
    },
  }
}

export async function restoreBackupTimers(conn, backup) {
  const sessions = Array.isArray(backup.timerSessions) ? backup.timerSessions : []
  const now = Date.now()
  let activeSessionId = null
  await conn.query('DELETE FROM timer_sessions')
  for (const source of sessions) {
    if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('备份计时记录格式不正确')
    const wasActive = source.status === 'running' || source.status === 'paused'
    const runningDelta = source.status === 'running' && Number.isFinite(Number(source.runningSinceMs))
      ? Math.max(0, Math.min(now - Number(source.runningSinceMs), 30 * 24 * 60 * 60 * 1_000))
      : 0
    const status = wasActive && activeSessionId === null ? 'paused' : wasActive ? 'cancelled' : source.status
    if (!['paused', 'completed', 'cancelled'].includes(status)) throw new Error('备份计时状态不正确')
    const targetDurationMs = source.targetDurationMs === null || source.targetDurationMs === undefined
      ? null
      : Math.max(1_000, Number(source.targetDurationMs) || 1_000)
    const mode = ['countdown', 'countup', 'open_ended'].includes(source.mode)
      ? source.mode
      : targetDurationMs === null ? 'open_ended' : 'countup'
    const completionPolicy = mode === 'countdown' && source.completionPolicy === 'auto_finish' ? 'auto_finish' : 'manual'
    const [result] = await conn.execute(
      `INSERT INTO timer_sessions
       (revision, client_session_id, name, note, status, timer_mode, completion_policy, target_duration_ms, accumulated_ms,
        running_since_ms, paused_since_ms, started_at_ms, ended_at_ms, context_module, context_label,
        deleted_at_ms, created_at_ms, updated_at_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        Math.max(1, Number(source.revision) || 1), `${source.clientSessionId ?? ''}`.slice(0, 80),
        `${source.name || '未命名计时'}`.slice(0, 80), `${source.note ?? ''}`.slice(0, 2_000), status,
        mode, completionPolicy, mode === 'open_ended' ? null : targetDurationMs ?? 1_000,
        Math.max(0, Number(source.accumulatedMs) || 0) + runningDelta, status === 'paused' ? now : null,
        Math.max(1, Number(source.startedAtMs) || now), status === 'cancelled' && wasActive ? now : source.endedAtMs ?? null,
        `${source.contextModule ?? ''}`.slice(0, 40), `${source.contextLabel ?? ''}`.slice(0, 120),
        source.deletedAtMs ?? null, Math.max(1, Number(source.createdAtMs) || now), now,
      ],
    )
    if (status === 'paused') activeSessionId = Number(result.insertId)
  }
  await conn.execute(
    `UPDATE timer_runtime SET active_session_id = ?, notifications_enabled = ?, sound_enabled = ?,
     haptics_enabled = ?, updated_at_ms = ? WHERE id = 1`,
    [
      activeSessionId,
      backup.timerPreferences?.notificationsEnabled ? 1 : 0,
      backup.timerPreferences?.soundEnabled ? 1 : 0,
      backup.timerPreferences?.hapticsEnabled ? 1 : 0,
      now,
    ],
  )
}
