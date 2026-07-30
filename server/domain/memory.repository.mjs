export function createMemoryRepository(ctx) {
  const {
    MAX_MYSQL_UNSIGNED_INT,
    MEMORY_ALGORITHM_VERSION,
    adaptiveMemoryOutcome,
    appData,
    backfillMemoryPlans,
    incrementMemoryCounter,
    loadSettings,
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

  async function boostHistoryMaterialWeights(conn, historyId) {
    const [rows] = await conn.execute(
      'SELECT result_payload FROM generation_history WHERE id = ? AND deleted_at IS NULL',
      [historyId],
    )
    const itemIds = new Set()
    try {
      const payloadJson = JSON.parse(rows[0]?.result_payload ?? '')
      for (const id of Array.isArray(payloadJson?.sequence) ? payloadJson.sequence : []) {
        const itemId = Number(id)
        if (Number.isFinite(itemId) && itemId > 0) itemIds.add(itemId)
      }
    } catch {
      return 0
    }
    const ids = [...itemIds].slice(0, 200)
    if (!ids.length) return 0
    const placeholders = ids.map(() => '?').join(',')
    const [result] = await conn.execute(
      `UPDATE material_items
       SET weight = LEAST(10, GREATEST(weight, 1) * 1.15 + 0.1),
           revision = revision + 1
       WHERE id IN (${placeholders}) AND enabled = 1 AND deleted_at IS NULL`,
      ids,
    )
    return Number(result.affectedRows ?? 0)
  }

  const memoryCommands = {
    async backfill_memory_plans(payload) {
      return withConfiguredConn(async (conn) => {
        const count = await backfillMemoryPlans(conn)
        return {
          message: count ? `已将 ${count} 条旧历史加入记忆计划` : '没有需要补建的旧历史',
          data: await appData(payload.groupId ?? null),
        }
      })
    },

    async update_memory_review_status(payload) {
      const id = Number(payload.id)
      const status = normalizeMemoryStatus(payload.status)
      const postponedUntil = `${payload.postponedUntil ?? ''}`.trim() || null
      return withConfiguredConn(async (conn) => {
        let result
        if (status === 'reviewed') {
          const [updateResult] = await conn.execute(
            "UPDATE memory_reviews SET status = 'reviewed', reviewed_at = NOW(), postponed_until = NULL WHERE id = ?",
            [id],
          )
          result = updateResult
        } else if (status === 'skipped') {
          const [updateResult] = await conn.execute(
            "UPDATE memory_reviews SET status = 'skipped', reviewed_at = NULL, postponed_until = NULL WHERE id = ?",
            [id],
          )
          result = updateResult
        } else if (status === 'postponed') {
          const [updateResult] = await conn.execute(
            "UPDATE memory_reviews SET status = 'postponed', reviewed_at = NULL, postponed_until = COALESCE(?, DATE_ADD(NOW(), INTERVAL 2 HOUR)) WHERE id = ?",
            [postponedUntil, id],
          )
          result = updateResult
        } else {
          const [updateResult] = await conn.execute(
            "UPDATE memory_reviews SET status = 'pending', reviewed_at = NULL, postponed_until = NULL WHERE id = ?",
            [id],
          )
          result = updateResult
        }
        if (!Number(result?.affectedRows ?? 0)) throw new Error('复习记录不存在')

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

    async rate_memory_review(payload) {
      const id = Number(payload.id)
      const rating = normalizeMemoryRating(payload.rating)
      const requestId = `${payload.requestId ?? ''}`.trim()
      if (!requestId || requestId.length > 64) throw new Error('复习请求编号不正确')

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
          const settings = await loadSettings(conn)
          const dailyLimit = Number(settings.memoryMaxDailyReviews ?? 0)
          if (dailyLimit > 0) {
            const [[todayRow]] = await conn.execute(
              `SELECT COUNT(*) AS count
               FROM memory_review_logs
               WHERE undone = 0 AND DATE(reviewed_at) = CURDATE()`,
            )
            if (Number(todayRow?.count ?? 0) >= dailyLimit) {
              throw new Error(`今日复习已达到上限 ${dailyLimit} 条`)
            }
          }

          const [rows] = await conn.execute(
            `SELECT
               r.id, r.plan_id, r.history_id, r.stage, r.status,
               p.state, p.difficulty, p.stability_days, p.desired_retention,
               p.algorithm_version,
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
              outcome.algorithmVersion ?? MEMORY_ALGORITHM_VERSION,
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
          const boostedItems = rating === 'again' || outcome.lapseCount >= 3
            ? await boostHistoryMaterialWeights(conn, row.history_id)
            : 0
          await conn.commit()
          return {
            message: `已记录“${memoryRatingLabel(rating)}”，下次复习：${outcome.intervalLabel}后${boostedItems ? `，已提高 ${boostedItems} 个素材抽取概率` : ''}`,
            data: await appData(payload.groupId ?? null),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async undo_last_memory_review(payload) {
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

    async update_memory_plan_note(payload) {
      const planId = Number(payload.planId)
      const note = `${payload.note ?? ''}`.trim().slice(0, 2000)
      if (!Number.isFinite(planId) || planId <= 0) throw new Error('复习计划不存在')
      return withConfiguredConn(async (conn) => {
        const [result] = await conn.execute(
          `UPDATE memory_plans
           SET note = ?
           WHERE id = ?
             AND EXISTS (
               SELECT 1 FROM generation_history h
               WHERE h.id = memory_plans.history_id AND h.deleted_at IS NULL
             )`,
          [note, planId],
        )
        if (!result.affectedRows) {
          const [rows] = await conn.execute(
            `SELECT p.id
             FROM memory_plans p
             INNER JOIN generation_history h ON h.id = p.history_id
             WHERE p.id = ? AND h.deleted_at IS NULL`,
            [planId],
          )
          if (!rows.length) throw new Error('复习计划不存在')
        }
        return {
          message: note ? '已保存复习备注' : '已清空复习备注',
          data: await appData(payload.groupId ?? null),
        }
      })
    },

    async batch_handle_memory_leeches(payload) {
      const action = `${payload.action ?? ''}`.trim()
      const postponedUntil = `${payload.postponedUntil ?? ''}`.trim() || null
      if (!['postpone', 'reset'].includes(action)) throw new Error('难记项处理方式不正确')
      return withConfiguredConn(async (conn) => {
        if (action === 'postpone') {
          const effectivePostponedUntil = postponedUntil
            || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ')
          const [result] = await conn.execute(
            `UPDATE memory_reviews
             SET status = 'postponed',
                 reviewed_at = NULL,
                 postponed_until = ?
             WHERE status IN ('pending', 'postponed')
               AND EXISTS (
                 SELECT 1 FROM memory_plans p
                 WHERE p.id = memory_reviews.plan_id AND p.enabled = 1 AND p.lapse_count >= 5
               )
               AND EXISTS (
                 SELECT 1 FROM generation_history h
                 WHERE h.id = memory_reviews.history_id AND h.deleted_at IS NULL
               )`,
            [effectivePostponedUntil],
          )
          return {
            message: result.affectedRows ? `已推迟 ${result.affectedRows} 个难记复习节点` : '没有需要推迟的难记项',
            data: await appData(payload.groupId ?? null),
          }
        }

        const [result] = await conn.execute(
          `UPDATE memory_plans
           SET lapse_count = 0,
               state = 'review',
               difficulty = LEAST(difficulty, 5.5),
               stability_days = GREATEST(stability_days, 1)
           WHERE enabled = 1
             AND lapse_count >= 5
             AND EXISTS (
               SELECT 1 FROM generation_history h
               WHERE h.id = memory_plans.history_id AND h.deleted_at IS NULL
             )`,
        )
        return {
          message: result.affectedRows ? `已重置 ${result.affectedRows} 个难记项` : '没有需要重置的难记项',
          data: await appData(payload.groupId ?? null),
        }
      })
    },

    async adjust_memory_weights(payload) {
      return withConfiguredConn(async (conn) => {
        const [result] = await conn.execute(`
          UPDATE memory_plans
          SET difficulty = LEAST(
                10,
                GREATEST(
                  1,
                  4
                    + LEAST(lapse_count, 12) * 0.55
                    + CASE
                      WHEN review_count = 0 THEN 0
                      ELSE lapse_count * 1.0 / review_count
                    END * 2
                    - LEAST(GREATEST(review_count - lapse_count, 0), 20) * 0.04
                )
              ),
              stability_days = GREATEST(
                0.15,
                LEAST(
                  365,
                  stability_days * CASE
                    WHEN lapse_count >= 5 THEN 0.85
                    WHEN lapse_count >= 3 THEN 0.92
                    WHEN lapse_count = 0 AND review_count >= 3 THEN 1.08
                    ELSE 1
                  END
                )
              )
          WHERE enabled = 1
            AND EXISTS (
              SELECT 1 FROM generation_history h
              WHERE h.id = memory_plans.history_id AND h.deleted_at IS NULL
            )
        `)
        const [leechRows] = await conn.query(`
          SELECT h.result_payload
          FROM memory_plans p
          INNER JOIN generation_history h ON h.id = p.history_id
          WHERE p.enabled = 1
            AND h.deleted_at IS NULL
            AND p.lapse_count >= 3
            AND h.result_payload IS NOT NULL
          ORDER BY p.lapse_count DESC, p.updated_at DESC
          LIMIT 500
        `)
        const itemIds = new Set()
        for (const row of leechRows) {
          try {
            const payloadJson = JSON.parse(row.result_payload)
            for (const id of Array.isArray(payloadJson?.sequence) ? payloadJson.sequence : []) {
              const itemId = Number(id)
              if (Number.isFinite(itemId) && itemId > 0) itemIds.add(itemId)
            }
          } catch {
            // 旧历史可能没有结构化结果快照，跳过即可。
          }
        }
        let boostedItems = 0
        const ids = [...itemIds].slice(0, 500)
        while (ids.length) {
          const chunk = ids.splice(0, 100)
          const placeholders = chunk.map(() => '?').join(',')
          const [boostResult] = await conn.execute(
            `UPDATE material_items
             SET weight = LEAST(10, GREATEST(weight, 1) * 1.15 + 0.1),
                 revision = revision + 1
             WHERE id IN (${placeholders}) AND enabled = 1 AND deleted_at IS NULL`,
            chunk,
          )
          boostedItems += Number(boostResult.affectedRows ?? 0)
        }
        return {
          message: result.affectedRows || boostedItems
            ? `已重算 ${result.affectedRows} 个记忆计划，并提升 ${boostedItems} 个难记素材的抽取概率`
            : '没有需要调整的记忆计划',
          data: await appData(payload.groupId ?? null),
        }
      })
    },

    async export_memory_reviews() {
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.query(`
          SELECT
            DATE_FORMAT(l.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at,
            COALESCE(g.name, h.source_label, '未分组') AS group_name,
            COALESCE(h.result_name, h.source_label, '生成历史') AS source_name,
            l.rating,
            l.previous_state,
            l.next_state,
            l.previous_lapse_count,
            p.lapse_count,
            DATE_FORMAT(l.next_due_at, '%Y-%m-%d %H:%i:%s') AS next_due_at,
            l.next_difficulty,
            l.next_stability_days,
            COALESCE(p.note, '') AS note,
            CASE
              WHEN CHAR_LENGTH(h.result) > 160 THEN CONCAT(SUBSTRING(h.result, 1, 160), '...')
              ELSE h.result
            END AS preview
          FROM memory_review_logs l
          INNER JOIN memory_plans p ON p.id = l.plan_id
          INNER JOIN generation_history h ON h.id = l.history_id
          LEFT JOIN material_groups g ON g.id = h.group_id
          WHERE l.undone = 0 AND h.deleted_at IS NULL
          ORDER BY l.reviewed_at DESC, l.id DESC
        `)
        const header = ['复习时间', '素材库', '来源', '评分', '上次阶段', '下次阶段', '之前忘记次数', '当前忘记次数', '下次复习', '难度', '稳定性天数', '备注', '内容预览']
        const body = rows.map((row) => [
          row.reviewed_at,
          row.group_name,
          row.source_name,
          memoryRatingLabel(row.rating),
          row.previous_state,
          row.next_state,
          row.previous_lapse_count,
          row.lapse_count,
          row.next_due_at,
          Number(row.next_difficulty ?? 0).toFixed(2),
          Number(row.next_stability_days ?? 0).toFixed(2),
          row.note,
          row.preview,
        ])
        const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '')
        return {
          fileName: `memory-reviews-${stamp}.csv`,
          mimeType: 'text/csv;charset=utf-8',
          content: `\uFEFF${[header, ...body].map((line) => line.map(csvCell).join(',')).join('\n')}`,
        }
      })
    },

    async load_memory_timeline(payload) {
      const historyId = Number(payload.historyId)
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

function csvCell(value) {
  const text = spreadsheetSafeCell(`${value ?? ''}`.replace(/\r?\n/g, ' '))
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function spreadsheetSafeCell(value) {
  return /^[\t ]*[=+\-@]/.test(value) ? `'${value}` : value
}
