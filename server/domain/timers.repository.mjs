import {
  mutationRequestAlreadyApplied,
  mutationRequestHash,
  normalizeClientRequestId,
} from '../runtime/idempotency.mjs'
import { expectedRevision, revisionConflict } from '../runtime/revisions.mjs'

const TIMER_SELECT = `
  id, revision, client_session_id, name, note, status, timer_mode, completion_policy, target_duration_ms,
  accumulated_ms, running_since_ms, paused_since_ms, started_at_ms, ended_at_ms,
  context_module, context_label, created_at_ms, updated_at_ms`

function timerRow(row) {
  if (!row) return null
  return {
    id: Number(row.id),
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
  }
}

async function loadRuntime(conn, forUpdate = false) {
  const [rows] = await conn.query(
    `SELECT active_session_id, notifications_enabled, sound_enabled, haptics_enabled
     FROM timer_runtime WHERE id = 1${forUpdate ? ' FOR UPDATE' : ''}`,
  )
  return rows[0] ?? { active_session_id: null, notifications_enabled: 0, sound_enabled: 0, haptics_enabled: 0 }
}

async function loadSession(conn, id, forUpdate = false) {
  const [rows] = await conn.execute(
    `SELECT ${TIMER_SELECT} FROM timer_sessions WHERE id = ? AND deleted_at_ms IS NULL LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [id],
  )
  return rows[0] ?? null
}

async function loadTimerState(conn) {
  const runtime = await loadRuntime(conn)
  const active = runtime.active_session_id ? await loadSession(conn, runtime.active_session_id) : null
  const [recentRows] = await conn.query(
    `SELECT ${TIMER_SELECT} FROM timer_sessions
     WHERE deleted_at_ms IS NULL AND status IN ('completed', 'cancelled')
     ORDER BY ended_at_ms DESC, id DESC LIMIT 8`,
  )
  return {
    serverNowMs: Date.now(),
    activeSession: timerRow(active),
    preferences: {
      notificationsEnabled: Number(runtime.notifications_enabled) !== 0,
      soundEnabled: Number(runtime.sound_enabled) !== 0,
      hapticsEnabled: Number(runtime.haptics_enabled) !== 0,
    },
    recentRecords: recentRows.map(timerRow),
  }
}

function assertRevision(row, value) {
  const expected = expectedRevision(value)
  if (expected !== null && expected !== Number(row.revision)) throw revisionConflict('计时记录', row.revision)
}

function activeElapsed(row, now) {
  return Math.max(0, Number(row.accumulated_ms) || 0)
    + (row.status === 'running' && row.running_since_ms !== null ? Math.max(0, now - Number(row.running_since_ms)) : 0)
}

async function recordMutation(conn, commandName, payload) {
  const requestId = normalizeClientRequestId(payload.requestId)
  return mutationRequestAlreadyApplied(conn, {
    requestId,
    commandName,
    requestHash: mutationRequestHash({ ...payload, requestId: undefined }),
  })
}

async function mutateActive(ctx, commandName, payload, handler) {
  return ctx.withConfiguredConn(async (conn) => {
    await conn.beginTransaction()
    try {
      if (await recordMutation(conn, commandName, payload)) {
        await conn.commit()
        return loadTimerState(conn)
      }
      const runtime = await loadRuntime(conn, true)
      if (Number(runtime.active_session_id) !== Number(payload.id)) throw new Error('计时器状态已变化，请刷新后重试')
      const row = await loadSession(conn, payload.id, true)
      if (!row) throw new Error('计时记录不存在')
      assertRevision(row, payload.expectedRevision)
      await handler(conn, row, Date.now())
      await conn.commit()
      return loadTimerState(conn)
    } catch (error) {
      await conn.rollback()
      throw error
    }
  })
}

export function createTimersRepository(ctx) {
  const withReadConn = ctx.withConfiguredReadConn ?? ctx.withConfiguredConn
  return {
    async load_timer_state() {
      return withReadConn(loadTimerState)
    },

    async list_timer_records(payload) {
      return withReadConn(async (conn) => {
        const conditions = ["deleted_at_ms IS NULL", "status IN ('completed', 'cancelled')"]
        const params = []
        if (payload.status !== 'all') {
          conditions.push('status = ?')
          params.push(payload.status)
        }
        if (payload.mode && payload.mode !== 'all') {
          conditions.push('timer_mode = ?')
          params.push(payload.mode)
        }
        if (payload.search) {
          conditions.push(`(LOWER(name) LIKE ? ESCAPE '\\\\' OR LOWER(note) LIKE ? ESCAPE '\\\\')`)
          const term = `%${payload.search.toLowerCase().replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
          params.push(term, term)
        }
        const where = conditions.join(' AND ')
        const limit = Math.min(100, Math.max(1, Math.trunc(Number(payload.limit) || 50)))
        const offset = Math.min(100_000, Math.max(0, Math.trunc(Number(payload.offset) || 0)))
        const [summaryRows] = await conn.execute(
          `SELECT COUNT(*) AS total, COALESCE(SUM(accumulated_ms), 0) AS total_duration_ms,
           COALESCE(SUM(status = 'completed'), 0) AS completed_count,
           COALESCE(SUM(status = 'cancelled'), 0) AS cancelled_count,
           COALESCE(SUM(timer_mode = 'countdown'), 0) AS countdown_count,
           COALESCE(SUM(timer_mode = 'countup'), 0) AS countup_count,
           COALESCE(SUM(timer_mode = 'open_ended'), 0) AS open_ended_count
           FROM timer_sessions WHERE ${where}`,
          params,
        )
        // MySQL 9 的原生预处理在部分 LIMIT/OFFSET 参数组合上会返回 1210；数值已在命令边界和这里双重限界，可安全内联。
        const [rows] = await conn.execute(
          `SELECT ${TIMER_SELECT} FROM timer_sessions WHERE ${where}
           ORDER BY ended_at_ms DESC, id DESC LIMIT ${limit} OFFSET ${offset}`,
          params,
        )
        const summaryRow = summaryRows[0] ?? {}
        const total = Number(summaryRow.total ?? 0)
        return {
          items: rows.map(timerRow),
          total,
          limit,
          offset,
          hasMore: offset + rows.length < total,
          summary: {
            totalDurationMs: Number(summaryRow.total_duration_ms ?? 0),
            completedCount: Number(summaryRow.completed_count ?? 0),
            cancelledCount: Number(summaryRow.cancelled_count ?? 0),
            countdownCount: Number(summaryRow.countdown_count ?? 0),
            countupCount: Number(summaryRow.countup_count ?? 0),
            openEndedCount: Number(summaryRow.open_ended_count ?? 0),
          },
        }
      })
    },

    async start_timer(payload) {
      return ctx.withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          if (await recordMutation(conn, 'start_timer', payload)) {
            await conn.commit()
            return loadTimerState(conn)
          }
          const runtime = await loadRuntime(conn, true)
          if (runtime.active_session_id) {
            const current = await loadSession(conn, runtime.active_session_id, true)
            if (current?.status === 'running' || current?.status === 'paused') {
              const error = new Error('已有正在进行的计时，请先完成或取消')
              error.statusCode = 409
              error.code = 'TIMER_ALREADY_ACTIVE'
              throw error
            }
            // 中断的恢复可能留下失效指针，在同一事务中自愈后再开始。
            await conn.execute('UPDATE timer_runtime SET active_session_id = NULL, updated_at_ms = ? WHERE id = 1', [Date.now()])
          }
          const [existingRows] = await conn.execute(
            `SELECT id FROM timer_sessions WHERE client_session_id = ? LIMIT 1 FOR UPDATE`,
            [payload.clientSessionId],
          )
          if (existingRows[0]) {
            await conn.commit()
            return loadTimerState(conn)
          }
          const now = Date.now()
          const startedAt = Math.min(now, Math.max(now - 30 * 24 * 60 * 60 * 1_000, Number(payload.startedAtMs) || now))
          const [result] = await conn.execute(
            `INSERT INTO timer_sessions
             (client_session_id, name, note, status, timer_mode, completion_policy, target_duration_ms, accumulated_ms, running_since_ms,
              started_at_ms, context_module, context_label, created_at_ms, updated_at_ms)
             VALUES (?, ?, '', 'running', ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
            [payload.clientSessionId, payload.name, payload.mode, payload.completionPolicy, payload.targetDurationMs, startedAt, startedAt,
              payload.contextModule, payload.contextLabel, now, now],
          )
          await conn.execute('UPDATE timer_runtime SET active_session_id = ?, updated_at_ms = ? WHERE id = 1', [Number(result.insertId), now])
          await conn.commit()
          return loadTimerState(conn)
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async pause_timer(payload) {
      return mutateActive(ctx, 'pause_timer', payload, async (conn, row, now) => {
        if (row.status !== 'running') throw new Error('计时器当前不在运行')
        await conn.execute(
          `UPDATE timer_sessions SET status = 'paused', accumulated_ms = ?, running_since_ms = NULL,
           paused_since_ms = ?, revision = revision + 1, updated_at_ms = ? WHERE id = ?`,
          [activeElapsed(row, now), now, now, payload.id],
        )
      })
    },

    async resume_timer(payload) {
      return mutateActive(ctx, 'resume_timer', payload, async (conn, row, now) => {
        if (row.status !== 'paused') throw new Error('计时器当前未暂停')
        await conn.execute(
          `UPDATE timer_sessions SET status = 'running', running_since_ms = ?, paused_since_ms = NULL,
           revision = revision + 1, updated_at_ms = ? WHERE id = ?`,
          [now, now, payload.id],
        )
      })
    },

    async finish_timer(payload) {
      return mutateActive(ctx, 'finish_timer', payload, async (conn, row, now) => {
        const elapsed = activeElapsed(row, now)
        // 自动完成的倒计时以目标值入账，避免后台标签页的低频刷新制造虚假超时。
        const recordedElapsed = row.timer_mode === 'countdown' && row.completion_policy === 'auto_finish'
          ? Math.min(elapsed, Number(row.target_duration_ms) || elapsed)
          : elapsed
        await conn.execute(
          `UPDATE timer_sessions SET status = 'completed', name = ?, note = ?, accumulated_ms = ?,
           running_since_ms = NULL, paused_since_ms = NULL, ended_at_ms = ?, revision = revision + 1,
           updated_at_ms = ? WHERE id = ?`,
          [payload.name || row.name, payload.note ?? row.note ?? '', recordedElapsed, now, now, payload.id],
        )
        await conn.execute('UPDATE timer_runtime SET active_session_id = NULL, updated_at_ms = ? WHERE id = 1', [now])
      })
    },

    async discard_timer(payload) {
      return mutateActive(ctx, 'discard_timer', payload, async (conn, row, now) => {
        await conn.execute(
          `UPDATE timer_sessions SET status = 'cancelled', accumulated_ms = ?, running_since_ms = NULL,
           paused_since_ms = NULL, ended_at_ms = ?, revision = revision + 1, updated_at_ms = ? WHERE id = ?`,
          [activeElapsed(row, now), now, now, payload.id],
        )
        await conn.execute('UPDATE timer_runtime SET active_session_id = NULL, updated_at_ms = ? WHERE id = 1', [now])
      })
    },

    async update_timer_record(payload) {
      return ctx.withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          if (await recordMutation(conn, 'update_timer_record', payload)) {
            await conn.commit()
            return loadTimerState(conn)
          }
          const row = await loadSession(conn, payload.id, true)
          if (!row) throw new Error('计时记录不存在')
          assertRevision(row, payload.expectedRevision)
          const name = payload.name === undefined ? row.name : payload.name || '未命名计时'
          const note = payload.note === undefined ? row.note ?? '' : payload.note
          await conn.execute(
            'UPDATE timer_sessions SET name = ?, note = ?, revision = revision + 1, updated_at_ms = ? WHERE id = ?',
            [name, note, Date.now(), payload.id],
          )
          await conn.commit()
          return loadTimerState(conn)
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async delete_timer_record(payload) {
      return ctx.withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          if (await recordMutation(conn, 'delete_timer_record', payload)) {
            await conn.commit()
            return loadTimerState(conn)
          }
          const row = await loadSession(conn, payload.id, true)
          if (!row) throw new Error('计时记录不存在')
          if (row.status === 'running' || row.status === 'paused') throw new Error('正在进行的计时不能删除')
          assertRevision(row, payload.expectedRevision)
          await conn.execute(
            'UPDATE timer_sessions SET deleted_at_ms = ?, revision = revision + 1, updated_at_ms = ? WHERE id = ?',
            [Date.now(), Date.now(), payload.id],
          )
          await conn.commit()
          return loadTimerState(conn)
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async save_timer_preferences(payload) {
      return ctx.withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          if (!(await recordMutation(conn, 'save_timer_preferences', payload))) {
            const runtime = await loadRuntime(conn, true)
            await conn.execute(
              `UPDATE timer_runtime SET notifications_enabled = ?, sound_enabled = ?, haptics_enabled = ?,
               updated_at_ms = ? WHERE id = 1`,
              [
                payload.notificationsEnabled === undefined ? runtime.notifications_enabled : payload.notificationsEnabled ? 1 : 0,
                payload.soundEnabled === undefined ? runtime.sound_enabled : payload.soundEnabled ? 1 : 0,
                payload.hapticsEnabled === undefined ? runtime.haptics_enabled : payload.hapticsEnabled ? 1 : 0,
                Date.now(),
              ],
            )
          }
          await conn.commit()
          return loadTimerState(conn)
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },
  }
}
