function parseJson(value, fallback) {
  try {
    const parsed = JSON.parse(value ?? '')
    return parsed ?? fallback
  } catch {
    return fallback
  }
}

function learningSessionFromRow(row) {
  if (!row) return null
  return {
    id: Number(row.id),
    methodId: `${row.method_id ?? ''}`,
    methodVersion: Number(row.method_version ?? 1),
    sourceType: `${row.source_type ?? 'manual'}`,
    sourceId: row.source_id === null || row.source_id === undefined ? null : Number(row.source_id),
    sourceTitle: `${row.source_title ?? ''}`,
    goal: `${row.goal ?? 'understand'}`,
    durationMinutes: Number(row.duration_minutes ?? 15),
    status: `${row.status ?? 'active'}`,
    currentStep: Number(row.current_step ?? 0),
    steps: parseJson(row.steps_json, []),
    startedAt: row.started_at ?? null,
    completedAt: row.completed_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  }
}

async function loadLearningSession(conn, sessionId) {
  const [rows] = await conn.execute(
    `SELECT id, method_id, method_version, source_type, source_id, source_title,
       goal, duration_minutes, status, current_step, steps_json,
       started_at, completed_at, created_at, updated_at
     FROM learning_sessions
     WHERE id = ?
     LIMIT 1`,
    [sessionId],
  )
  return learningSessionFromRow(rows[0])
}

async function loadLearningOverview(conn) {
  const [sessionRows] = await conn.query(
    `SELECT id, method_id, method_version, source_type, source_id, source_title,
       goal, duration_minutes, status, current_step, steps_json,
       started_at, completed_at, created_at, updated_at
     FROM learning_sessions
     ORDER BY updated_at DESC, id DESC
     LIMIT 30`,
  )
  const sessions = sessionRows.map(learningSessionFromRow)
  const [attemptRows] = await conn.query(
    `SELECT score, confidence, used_hint, error_type, duration_ms, created_at
     FROM learning_attempts
     ORDER BY id DESC
     LIMIT 500`,
  )
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1_000
  const recentAttempts = attemptRows.filter((row) => {
    const timestamp = new Date(row.created_at ?? 0).getTime()
    return Number.isFinite(timestamp) && timestamp >= sevenDaysAgo
  })
  const scored = recentAttempts.filter((row) => row.score !== null && row.score !== undefined)
  const averageScore = scored.length
    ? scored.reduce((sum, row) => sum + Number(row.score ?? 0), 0) / scored.length
    : 0
  const calibrated = scored.filter((row) => Number(row.confidence ?? 0) > 0)
  const confidenceGap = calibrated.length
    ? calibrated.reduce((sum, row) => sum + Math.abs(Number(row.confidence) / 4 - Number(row.score)), 0) / calibrated.length
    : 0
  const errorCounts = new Map()
  for (const row of recentAttempts) {
    const errorType = `${row.error_type ?? ''}`
    if (errorType) errorCounts.set(errorType, (errorCounts.get(errorType) ?? 0) + 1)
  }
  const todayKey = new Date().toISOString().slice(0, 10)
  const todaySessions = sessions.filter((session) => `${session.startedAt ?? session.createdAt ?? ''}`.slice(0, 10) === todayKey)
  return {
    activeSession: sessions.find((session) => session.status === 'active') ?? null,
    recentSessions: sessions.filter((session) => session.status !== 'active').slice(0, 8),
    stats: {
      todayMinutes: todaySessions.reduce((sum, session) => sum + session.durationMinutes, 0),
      completedSessions: sessions.filter((session) => session.status === 'completed').length,
      attemptCount: recentAttempts.length,
      averageScore: Math.round(averageScore * 100),
      confidenceGap: Math.round(confidenceGap * 100),
      hintRate: recentAttempts.length
        ? Math.round(recentAttempts.filter((row) => Number(row.used_hint) !== 0).length / recentAttempts.length * 100)
        : 0,
      weakErrors: [...errorCounts.entries()]
        .sort((left, right) => right[1] - left[1])
        .slice(0, 5)
        .map(([errorType, count]) => ({ errorType, count })),
    },
  }
}

export function createLearningRepository(ctx) {
  const { withConfiguredConn } = ctx

  return {
    async load_learning_overview() {
      return withConfiguredConn(loadLearningOverview)
    },

    async start_learning_session(payload) {
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          // 中文注释：单用户当前只保留一个可恢复会话，避免多个“进行中”入口互相竞争。
          await conn.query(
            `UPDATE learning_sessions
             SET status = 'abandoned', completed_at = CURRENT_TIMESTAMP
             WHERE status = 'active'`,
          )
          const [result] = await conn.execute(
            `INSERT INTO learning_sessions
             (method_id, method_version, source_type, source_id, source_title,
              goal, duration_minutes, status, current_step, steps_json, started_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, CURRENT_TIMESTAMP)`,
            [
              payload.methodId,
              payload.methodVersion,
              payload.sourceType,
              payload.sourceId,
              payload.sourceTitle,
              payload.goal,
              payload.durationMinutes,
              JSON.stringify(payload.steps),
            ],
          )
          const session = await loadLearningSession(conn, Number(result.insertId))
          await conn.commit()
          return { session, overview: await loadLearningOverview(conn) }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async advance_learning_session(payload) {
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const session = await loadLearningSession(conn, payload.sessionId)
          if (!session) throw new Error('学习会话不存在')
          if (session.status !== 'active') throw new Error('学习会话已经结束')
          const currentStep = session.steps[session.currentStep]
          if (!currentStep || currentStep.key !== payload.stepKey) throw new Error('学习步骤已经变化，请刷新后继续')
          await conn.execute(
            `INSERT INTO learning_attempts
             (session_id, step_key, action_type, object_type, object_id, response_text,
              score, confidence, used_hint, error_type, duration_ms, feedback_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              session.id,
              payload.stepKey,
              payload.actionType,
              session.sourceType,
              session.sourceId,
              payload.response,
              payload.score,
              payload.confidence || null,
              payload.usedHint ? 1 : 0,
              payload.errorType || null,
              payload.durationMs,
              JSON.stringify(payload.feedback),
            ],
          )
          await conn.execute(
            `UPDATE learning_sessions
             SET current_step = ?,
                 status = ?,
                 completed_at = CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE NULL END
             WHERE id = ?`,
            [payload.nextStep, payload.completed ? 'completed' : 'active', payload.completed ? 1 : 0, session.id],
          )
          const updated = await loadLearningSession(conn, session.id)
          await conn.commit()
          return { session: updated, overview: await loadLearningOverview(conn) }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async abandon_learning_session(payload) {
      return withConfiguredConn(async (conn) => {
        const [result] = await conn.execute(
          `UPDATE learning_sessions
           SET status = 'abandoned', completed_at = CURRENT_TIMESTAMP
           WHERE id = ? AND status = 'active'`,
          [payload.sessionId],
        )
        return {
          changed: Number(result.affectedRows ?? 0) > 0,
          overview: await loadLearningOverview(conn),
        }
      })
    },
  }
}
