function parseJson(value, fallback) {
  try {
    const parsed = JSON.parse(value ?? '')
    return parsed ?? fallback
  } catch {
    return fallback
  }
}

const MAX_LEARNING_SOURCE_CHARS = 50_000

function boundedLearningSource(value) {
  const content = `${value ?? ''}`
  if (content.length <= MAX_LEARNING_SOURCE_CHARS) return { content, truncated: false }
  return {
    content: `${content.slice(0, MAX_LEARNING_SOURCE_CHARS)}\n\n…（原始内容较长，已截取）`,
    truncated: true,
  }
}

const LEARNER_OBSERVATION_HALF_LIFE_DAYS = 30

function learnerRecommendation({ masteryScore, confidenceGap, hintRate }) {
  if (masteryScore === null) return '下一轮先记录一次完成结果，系统再据此安排练习强度。'
  if (masteryScore < 60) return '缩小范围，先完成一次无提示回忆，再对照来源修正。'
  if (confidenceGap >= 25) return '作答前先预测正确率，重点校准“很确定但答错”的内容。'
  if (hintRate >= 40) return '下一轮逐级减少提示，直到可以独立完成。'
  return '当前表现较稳定，继续通过延迟复习和变式任务确认迁移。'
}

function buildLearnerSkillStates(rows) {
  const groups = new Map()
  const now = Date.now()
  for (const row of rows) {
    const sourceType = `${row.source_type ?? 'manual'}`
    const sourceId = row.source_id === null || row.source_id === undefined ? null : Number(row.source_id)
    const sourceTitle = `${row.source_title ?? ''}`.trim() || '未命名学习内容'
    const key = `${sourceType}:${sourceId ?? sourceTitle.toLocaleLowerCase()}`
    const current = groups.get(key) ?? {
      sourceType,
      sourceId,
      sourceTitle,
      observations: [],
      errors: new Map(),
      lastPracticedAt: null,
    }
    const createdAt = row.created_at ?? null
    const timestamp = new Date(createdAt ?? 0).getTime()
    const ageDays = Number.isFinite(timestamp) ? Math.max(0, (now - timestamp) / 86_400_000) : 0
    const weight = Math.pow(0.5, ageDays / LEARNER_OBSERVATION_HALF_LIFE_DAYS)
    const score = row.score === null || row.score === undefined ? null : Number(row.score)
    current.observations.push({
      confidence: Number(row.confidence ?? 0),
      score: Number.isFinite(score) ? score : null,
      usedHint: Number(row.used_hint ?? 0) !== 0,
      weight,
    })
    const errorType = `${row.error_type ?? ''}`
    if (errorType) current.errors.set(errorType, (current.errors.get(errorType) ?? 0) + 1)
    if (!current.lastPracticedAt || new Date(createdAt ?? 0) > new Date(current.lastPracticedAt)) {
      current.lastPracticedAt = createdAt
    }
    groups.set(key, current)
  }

  return [...groups.values()].map((group) => {
    const scored = group.observations.filter((observation) => observation.score !== null)
    const totalWeight = scored.reduce((sum, observation) => sum + observation.weight, 0)
    const averageScore = totalWeight
      ? scored.reduce((sum, observation) => sum + observation.score * observation.weight, 0) / totalWeight
      : 0
    const calibrated = scored.filter((observation) => observation.confidence > 0)
    const confidenceGap = calibrated.length
      ? calibrated.reduce((sum, observation) =>
        sum + Math.abs(observation.confidence / 4 - observation.score), 0) / calibrated.length
      : 0
    const hintRate = group.observations.length
      ? group.observations.filter((observation) => observation.usedHint).length / group.observations.length
      : 0
    const masteryScore = totalWeight
      ? Math.round(Math.max(0, Math.min(1, averageScore - hintRate * 0.1)) * 100)
      : null
    const state = {
      sourceType: group.sourceType,
      sourceId: group.sourceId,
      sourceTitle: group.sourceTitle,
      attemptCount: group.observations.length,
      masteryScore,
      confidenceGap: Math.round(confidenceGap * 100),
      hintRate: Math.round(hintRate * 100),
      dominantError: [...group.errors.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] ?? '',
      lastPracticedAt: group.lastPracticedAt,
    }
    return { ...state, recommendation: learnerRecommendation(state) }
  }).sort((left, right) =>
    (left.masteryScore ?? Number.POSITIVE_INFINITY) - (right.masteryScore ?? Number.POSITIVE_INFINITY)
    || new Date(right.lastPracticedAt ?? 0).getTime() - new Date(left.lastPracticedAt ?? 0).getTime())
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
    nextReviewAt: row.next_review_at ?? null,
    reviewIntervalDays: row.review_interval_days === null || row.review_interval_days === undefined
      ? null
      : Number(row.review_interval_days),
    reviewedBySessionId: row.reviewed_by_session_id === null || row.reviewed_by_session_id === undefined
      ? null
      : Number(row.reviewed_by_session_id),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  }
}

async function loadLearningSession(conn, sessionId, lock = false) {
  // 步骤推进必须读取锁定后的最新会话，避免多个客户端把同一步重复计入学习统计。
  const lockingRead = lock && conn.driver === 'mysql' ? ' FOR UPDATE' : ''
  const [rows] = await conn.execute(
    `SELECT id, method_id, method_version, source_type, source_id, source_title,
       goal, duration_minutes, status, current_step, steps_json,
       started_at, completed_at, next_review_at, review_interval_days,
       reviewed_by_session_id, created_at, updated_at
     FROM learning_sessions
     WHERE id = ?
     LIMIT 1${lockingRead}`,
    [sessionId],
  )
  return learningSessionFromRow(rows[0])
}

async function loadLearningSource(conn, sessionId) {
  const session = await loadLearningSession(conn, sessionId)
  if (!session) throw new Error('学习会话不存在')
  if (!session.sourceId || session.sourceType === 'manual') throw new Error('这次学习没有关联原始素材')

  let row = null
  if (session.sourceType === 'material' || session.sourceType === 'reading') {
    const [rows] = await conn.execute(
      `SELECT value AS content
       FROM material_items
       WHERE id = ? AND deleted_at IS NULL
       LIMIT 1`,
      [session.sourceId],
    )
    row = rows[0] ?? null
  } else if (session.sourceType === 'history') {
    const [rows] = await conn.execute(
      `SELECT result AS content
       FROM generation_history
       WHERE id = ? AND deleted_at IS NULL
       LIMIT 1`,
      [session.sourceId],
    )
    row = rows[0] ?? null
  } else if (session.sourceType === 'memory') {
    const [rows] = await conn.execute(
      `SELECT front, answer, hint, explanation
       FROM memory_cards
       WHERE id = ?
       LIMIT 1`,
      [session.sourceId],
    )
    const card = rows[0] ?? null
    if (card) {
      // 中文注释：记忆卡片按学习语义组合，避免把内部快照结构暴露给学习界面。
      row = {
        content: [
          `题目\n${card.front ?? ''}`,
          `答案\n${card.answer ?? ''}`,
          card.hint ? `提示\n${card.hint}` : '',
          card.explanation ? `解释\n${card.explanation}` : '',
        ].filter(Boolean).join('\n\n'),
      }
    }
  }
  if (!row) throw new Error('原始素材已不存在')
  return {
    sourceType: session.sourceType,
    sourceId: session.sourceId,
    title: session.sourceTitle,
    ...boundedLearningSource(row.content),
  }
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
  const [dueRows] = await conn.query(
    `SELECT id, method_id, method_version, source_type, source_id, source_title,
       goal, duration_minutes, status, current_step, steps_json,
       started_at, completed_at, next_review_at, review_interval_days,
       reviewed_by_session_id, created_at, updated_at
     FROM learning_sessions
     WHERE status = 'completed'
       AND next_review_at IS NOT NULL
       AND next_review_at <= CURRENT_TIMESTAMP
       AND reviewed_by_session_id IS NULL
     ORDER BY next_review_at, id
     LIMIT 20`,
  )
  // 未来计划独立于到期列表和最近会话窗口，避免完成学习后显示为零或最多 30 项。
  const [[upcomingReviews]] = await conn.query(
    `SELECT COUNT(*) AS review_count FROM learning_sessions
     WHERE status = 'completed'
       AND next_review_at > CURRENT_TIMESTAMP
       AND reviewed_by_session_id IS NULL`,
  )
  const [attemptRows] = await conn.query(
    `SELECT a.score, a.confidence, a.used_hint, a.error_type, a.duration_ms, a.created_at,
       s.source_type, s.source_id, s.source_title
     FROM learning_attempts a
     INNER JOIN learning_sessions s ON s.id = a.session_id
     ORDER BY a.id DESC
     LIMIT 500`,
  )
  // 列表窗口只服务展示；七日统计由数据库聚合全部记录，不能随 30/500 条预览上限截断。
  const [[attemptStats]] = await conn.query(
    `SELECT COUNT(*) AS attempt_count, AVG(score) AS average_score,
       AVG(CASE WHEN confidence > 0 THEN ABS(confidence / 4.0 - score) END) AS confidence_gap,
       COALESCE(SUM(used_hint <> 0), 0) AS hint_count,
       COALESCE(SUM(CASE WHEN created_at >= CURDATE() AND created_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY)
         THEN duration_ms ELSE 0 END), 0) AS today_duration_ms
     FROM learning_attempts WHERE created_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 7 DAY)`,
  )
  const [[sessionStats]] = await conn.query(
    `SELECT COUNT(*) AS completed_count FROM learning_sessions
     WHERE status = 'completed'
       AND COALESCE(completed_at, started_at, created_at) >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 7 DAY)`,
  )
  const [errorRows] = await conn.query(
    `SELECT error_type, COUNT(*) AS error_count FROM learning_attempts
     WHERE created_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 7 DAY) AND error_type <> ''
     GROUP BY error_type ORDER BY error_count DESC, error_type ASC LIMIT 5`,
  )
  const attemptCount = Number(attemptStats?.attempt_count ?? 0)
  return {
    activeSession: sessions.find((session) => session.status === 'active') ?? null,
    dueReviews: dueRows.map(learningSessionFromRow),
    upcomingReviewCount: Number(upcomingReviews?.review_count ?? 0),
    skillStates: buildLearnerSkillStates(attemptRows),
    recentSessions: sessions.filter((session) => session.status !== 'active').slice(0, 8),
    stats: {
      todayMinutes: Math.round(Number(attemptStats?.today_duration_ms ?? 0) / 60_000),
      completedSessions: Number(sessionStats?.completed_count ?? 0),
      attemptCount,
      averageScore: Math.round(Number(attemptStats?.average_score ?? 0) * 100),
      confidenceGap: Math.round(Number(attemptStats?.confidence_gap ?? 0) * 100),
      hintRate: attemptCount ? Math.round(Number(attemptStats?.hint_count ?? 0) / attemptCount * 100) : 0,
      weakErrors: errorRows.map((row) => ({ errorType: row.error_type, count: Number(row.error_count) })),
    },
  }
}

export function createLearningRepository(ctx) {
  const { withConfiguredConn } = ctx

  return {
    async load_learning_overview() {
      return withConfiguredConn(loadLearningOverview)
    },

    async load_learning_source(payload) {
      return withConfiguredConn((conn) => loadLearningSource(conn, payload.sessionId))
    },

    async start_learning_session(payload) {
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          // 中文注释：单用户当前只保留一个可恢复会话，避免多个“进行中”入口互相竞争。
          const [activeRows] = await conn.query("SELECT id FROM learning_sessions WHERE status = 'active'")
          for (const active of activeRows) {
            // 中文注释：中断尚未完成的复习时释放原计划，避免“开始过”被误当成“复习完成”。
            await conn.execute(
              'UPDATE learning_sessions SET reviewed_by_session_id = NULL WHERE reviewed_by_session_id = ?',
              [Number(active.id)],
            )
          }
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
          const sessionId = Number(result.insertId)
          if (payload.reviewSessionId) {
            const [reviewResult] = await conn.execute(
              `UPDATE learning_sessions
               SET reviewed_by_session_id = ?
               WHERE id = ?
                 AND status = 'completed'
                 AND reviewed_by_session_id IS NULL`,
              [sessionId, payload.reviewSessionId],
            )
            if (!Number(reviewResult.affectedRows ?? 0)) throw new Error('这项复习已经完成或不存在')
          }
          const session = await loadLearningSession(conn, sessionId)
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
          const session = await loadLearningSession(conn, payload.sessionId, true)
          if (!session) throw new Error('学习会话不存在')
          if (session.status !== 'active') throw new Error('学习会话已经结束')
          const currentStep = session.steps[session.currentStep]
          // 自定义方法可复用步骤 key，同时校验客户端预期序号，旧页面不能重复推进。
          if (!currentStep || currentStep.key !== payload.stepKey || payload.nextStep !== session.currentStep + 1) {
            throw new Error('学习步骤已经变化，请刷新后继续')
          }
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
          if (payload.completed) {
            const [performanceRows] = await conn.execute(
              `SELECT AVG(score) AS average_score,
                 AVG(ABS(confidence / 4.0 - score)) AS confidence_gap
               FROM learning_attempts
               WHERE session_id = ? AND score IS NOT NULL`,
              [session.id],
            )
            // 无评分或信心是缺少观察值，不能当作零分或完全校准。
            const averageScore = performanceRows[0]?.average_score == null ? NaN : Number(performanceRows[0].average_score)
            const confidenceGap = Number(performanceRows[0]?.confidence_gap ?? Number.NaN)
            const intervalDays = !Number.isFinite(averageScore)
              ? 2
              : averageScore >= 0.9 && confidenceGap <= 0.2
                ? 14
                : averageScore >= 0.8
                  ? 7
                  : averageScore >= 0.6
                    ? 3
                    : 1
            await conn.execute(
              `UPDATE learning_sessions
               SET review_interval_days = ?,
                   next_review_at = DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? DAY)
               WHERE id = ?`,
              [intervalDays, intervalDays, session.id],
            )
          }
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
        await conn.beginTransaction()
        try {
          const [result] = await conn.execute(
            `UPDATE learning_sessions
             SET status = 'abandoned', completed_at = CURRENT_TIMESTAMP
             WHERE id = ? AND status = 'active'`,
            [payload.sessionId],
          )
          const changed = Number(result.affectedRows ?? 0) > 0
          if (changed) {
            await conn.execute(
              'UPDATE learning_sessions SET reviewed_by_session_id = NULL WHERE reviewed_by_session_id = ?',
              [payload.sessionId],
            )
          }
          await conn.commit()
          return {
            changed,
            overview: await loadLearningOverview(conn),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },
  }
}
