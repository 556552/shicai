export function createMemoryRepository(ctx) {
  const {
    MAX_MYSQL_UNSIGNED_INT,
    MEMORY_ALGORITHM_VERSION,
    adaptiveMemoryOutcome,
    appData,
    backfillMemoryPlans,
    incrementMemoryCounter,
    mapMemoryReview,
    memoryRatingLabel,
    memoryReviewSelectSql,
    normalizeMemoryCounter,
    normalizeMemoryDifficulty,
    normalizeMemoryElapsedDays,
    normalizeMemoryRating,
    normalizeMemoryStabilityDays,
    normalizeMemoryStatus,
    withConfiguredConn,
  } = ctx

  const memoryCommands = {
    // 中文注释：是什么：backfill_memory_plans 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backfill_memory_plans 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async backfill_memory_plans(payload) {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const count = await backfillMemoryPlans(conn)
        return {
          message: count ? `已将 ${count} 条旧历史加入记忆计划` : '没有需要补建的旧历史',
          data: await appData(payload.groupId ?? null),
        }
      })
    },

    // 中文注释：是什么：update_memory_review_status 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_memory_review_status 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async update_memory_review_status(payload) {
      const id = Number(payload.id)
      const status = normalizeMemoryStatus(payload.status)
      const postponedUntil = `${payload.postponedUntil ?? ''}`.trim() || null
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        if (status === 'reviewed') {
          await conn.execute(
            "UPDATE memory_reviews SET status = 'reviewed', reviewed_at = NOW(), postponed_until = NULL WHERE id = ?",
            [id],
          )
        } else if (status === 'skipped') {
          await conn.execute(
            "UPDATE memory_reviews SET status = 'skipped', reviewed_at = NULL, postponed_until = NULL WHERE id = ?",
            [id],
          )
        } else if (status === 'postponed') {
          await conn.execute(
            "UPDATE memory_reviews SET status = 'postponed', reviewed_at = NULL, postponed_until = COALESCE(?, DATE_ADD(NOW(), INTERVAL 2 HOUR)) WHERE id = ?",
            [postponedUntil, id],
          )
        } else {
          await conn.execute(
            "UPDATE memory_reviews SET status = 'pending', reviewed_at = NULL, postponed_until = NULL WHERE id = ?",
            [id],
          )
        }

        return {
          message:
            status === 'reviewed'
              ? '已完成本次复习'
              : status === 'skipped'
                ? '已跳过本次复习'
                : status === 'postponed'
                  ? '已推迟到稍后复习'
                  : '已恢复为待复习',
          data: await appData(payload.groupId ?? null),
        }
      })
    },

    // 中文注释：是什么：rate_memory_review 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rate_memory_review 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async rate_memory_review(payload) {
      const id = Number(payload.id)
      const rating = normalizeMemoryRating(payload.rating)
      const requestId = `${payload.requestId ?? ''}`.trim()
      if (!requestId || requestId.length > 64) throw new Error('复习请求编号不正确')

      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const [existingLogs] = await conn.execute(
            'SELECT id FROM memory_review_logs WHERE request_id = ?',
            [requestId],
          )
          if (existingLogs.length) {
            await conn.commit()
            return {
              message: '本次复习已经记录',
              data: await appData(payload.groupId ?? null),
            }
          }

          const [rows] = await conn.execute(
            `SELECT
               r.id, r.plan_id, r.history_id, r.stage, r.status,
               p.state, p.difficulty, p.stability_days, p.desired_retention,
               p.review_count, p.lapse_count,
               DATE_FORMAT(p.due_at, '%Y-%m-%d %H:%i:%s') AS previous_due_at,
               GREATEST(0, TIMESTAMPDIFF(SECOND, COALESCE(p.last_reviewed_at, p.created_at), NOW())) / 86400 AS elapsed_days
             FROM memory_reviews r
             INNER JOIN memory_plans p ON p.id = r.plan_id
             WHERE r.id = ? AND p.enabled = 1
             FOR UPDATE`,
            [id],
          )
          const row = rows[0]
          if (!row) throw new Error('复习任务不存在')
          if (!['pending', 'postponed'].includes(row.status)) throw new Error('该复习任务已经处理')

          const outcome = adaptiveMemoryOutcome(row, rating)
          const [[stageRow]] = await conn.execute(
            'SELECT COALESCE(MAX(stage), 0) AS max_stage FROM memory_reviews WHERE plan_id = ?',
            [row.plan_id],
          )
          const nextStage = Math.min(
            MAX_MYSQL_UNSIGNED_INT,
            Math.max(
              incrementMemoryCounter(stageRow?.max_stage),
              incrementMemoryCounter(row.stage),
              incrementMemoryCounter(outcome.reviewCount),
            ),
          )

          await conn.execute(
            "UPDATE memory_reviews SET status = 'superseded', postponed_until = NULL WHERE plan_id = ? AND id <> ? AND status IN ('pending', 'postponed')",
            [row.plan_id, id],
          )
          await conn.execute(
            "UPDATE memory_reviews SET status = 'reviewed', reviewed_at = NOW(), postponed_until = NULL WHERE id = ?",
            [id],
          )
          const [nextResult] = await conn.execute(
            `INSERT INTO memory_reviews
               (plan_id, history_id, stage, interval_minutes, interval_label, due_at)
             VALUES (?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
            [
              row.plan_id,
              row.history_id,
              nextStage,
              outcome.intervalMinutes,
              outcome.intervalLabel,
              outcome.intervalMinutes,
            ],
          )
          await conn.execute(
            `UPDATE memory_plans SET
               state = ?, difficulty = ?, stability_days = ?, review_count = ?, lapse_count = ?,
               last_reviewed_at = NOW(), due_at = DATE_ADD(NOW(), INTERVAL ? MINUTE),
               algorithm_version = ?
             WHERE id = ?`,
            [
              outcome.state,
              outcome.difficulty,
              outcome.stabilityDays,
              outcome.reviewCount,
              outcome.lapseCount,
              outcome.intervalMinutes,
              MEMORY_ALGORITHM_VERSION,
              row.plan_id,
            ],
          )
          await conn.execute(
            `INSERT INTO memory_review_logs
               (request_id, plan_id, review_id, next_review_id, history_id, rating, elapsed_days,
                previous_state, previous_difficulty, previous_stability_days,
                previous_review_count, previous_lapse_count, previous_due_at,
                next_state, next_difficulty, next_stability_days, next_due_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
            [
              requestId,
              row.plan_id,
              id,
              nextResult.insertId,
              row.history_id,
              rating,
              normalizeMemoryElapsedDays(row.elapsed_days),
              row.state,
              normalizeMemoryDifficulty(row.difficulty),
              normalizeMemoryStabilityDays(row.stability_days),
              normalizeMemoryCounter(row.review_count),
              normalizeMemoryCounter(row.lapse_count),
              row.previous_due_at,
              outcome.state,
              outcome.difficulty,
              outcome.stabilityDays,
              outcome.intervalMinutes,
            ],
          )
          await conn.commit()
          return {
            message: `已记录“${memoryRatingLabel(rating)}”，下次复习：${outcome.intervalLabel}后`,
            data: await appData(payload.groupId ?? null),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    // 中文注释：是什么：undo_last_memory_review 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 undo_last_memory_review 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async undo_last_memory_review(payload) {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const [rows] = await conn.query(`
            SELECT * FROM memory_review_logs
            WHERE undone = 0
            ORDER BY reviewed_at DESC, id DESC
            LIMIT 1 FOR UPDATE
          `)
          const log = rows[0]
          if (!log) throw new Error('没有可以撤销的记忆反馈')

          if (log.next_review_id) {
            await conn.execute(
              "DELETE FROM memory_reviews WHERE id = ? AND status IN ('pending', 'postponed')",
              [log.next_review_id],
            )
          }
          await conn.execute(
            `UPDATE memory_plans SET
               state = ?, difficulty = ?, stability_days = ?, review_count = ?, lapse_count = ?,
               last_reviewed_at = (
                 SELECT MAX(reviewed_at) FROM memory_review_logs
                 WHERE plan_id = ? AND undone = 0 AND id <> ?
               ),
               due_at = ?
             WHERE id = ?`,
            [
              log.previous_state,
              log.previous_difficulty,
              log.previous_stability_days,
              log.previous_review_count,
              log.previous_lapse_count,
              log.plan_id,
              log.id,
              log.previous_due_at,
              log.plan_id,
            ],
          )
          await conn.execute(
            "UPDATE memory_reviews SET status = 'pending', reviewed_at = NULL, postponed_until = NULL WHERE id = ?",
            [log.review_id],
          )
          await conn.execute('UPDATE memory_review_logs SET undone = 1 WHERE id = ?', [log.id])
          await conn.commit()
          return {
            message: `已撤销“${memoryRatingLabel(log.rating)}”反馈`,
            data: await appData(payload.groupId ?? null),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    // 中文注释：是什么：load_memory_timeline 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_memory_timeline 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async load_memory_timeline(payload) {
      const historyId = Number(payload.historyId)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.query(
          memoryReviewSelectSql(
            'AND r.history_id = ?',
            'ORDER BY r.stage ASC',
          ),
          [historyId],
        )
        return rows.map(mapMemoryReview)
      })
    },
  }

  return {
    ...memoryCommands,
  }
}
