import { saveHistoryResultPayload } from '../runtime/history-sequence.mjs'
import {
  mutationRequestAlreadyApplied,
  mutationRequestHash,
  normalizeClientRequestId,
} from '../runtime/idempotency.mjs'
import { expectedRevision, revisionConflict } from '../runtime/revisions.mjs'

export function createHistoryRepository(ctx) {
  const {
    MAX_GENERATION_COUNT,
    actorLabel,
    appData,
    clearMediaRuntimeCaches,
    createHistoryMediaSnapshot,
    createMemoryPlanForHistory,
    historyWhereClause,
    loadHistoryPage,
    loadHistorySnapshots,
    loadSettings,
    mediaAssetFromRow,
    nonEmptyName,
    normalizeHistoryQuery,
    optionalLabel,
    softDeleteRows,
    syncRandomItemStats,
    withConfiguredConn,
    withConfiguredReadConn,
    writeOperationJournal,
  } = ctx
  const withReadConn = withConfiguredReadConn ?? withConfiguredConn

  const historyListCommands = {
    async load_history(payload) {
      return withReadConn((conn) => loadHistoryPage(conn, { ...payload, limit: payload?.limit ?? 200 }).then((page) => page.items))
    },

    async load_history_page(payload) {
      return withReadConn((conn) => loadHistoryPage(conn, payload))
    },
  }

  const generationCommands = {
    async save_generation_history(payload) {
      const countRequested = Number(payload.countRequested)
      if (!`${payload.result ?? ''}`.trim()) throw new Error('生成结果为空，无法保存历史')
      if (countRequested > MAX_GENERATION_COUNT) {
        throw new Error(`生成数量不能超过 ${MAX_GENERATION_COUNT} 条`)
      }

      const saved = await withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const [insertResult] = await conn.execute(
            `
            INSERT INTO generation_history
              (group_id, source_label, result_name, result_set, count_requested, allow_repeat, output_format, include_index, result, rule_snapshot, favorite)
            VALUES
              (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `,
            [
              payload.groupId ?? null,
              optionalLabel(payload.sourceLabel),
              optionalLabel(payload.resultName),
              payload.resultSet ? 1 : 0,
              countRequested,
              payload.allowRepeat ? 1 : 0,
              payload.outputFormat,
              payload.includeIndex ? 1 : 0,
              payload.result,
              payload.ruleSnapshot ? JSON.stringify(payload.ruleSnapshot) : null,
              payload.favorite ? 1 : 0,
            ],
          )
          const historyId = Number(insertResult.insertId)
          const resultPayload = await createHistoryMediaSnapshot(
            conn,
            historyId,
            payload.resultItemIds ?? [],
            payload.resultMeta,
          )
          if (resultPayload) {
            await saveHistoryResultPayload(conn, historyId, resultPayload)
          }
          await syncRandomItemStats(
            conn,
            historyId,
            payload.resultItemIds ?? [],
            payload.ruleSnapshot,
            payload.groupId ?? null,
          )
          const settings = await loadSettings(conn)
          if (settings.memoryEnabled && settings.memoryAutoAddHistory) {
            await createMemoryPlanForHistory(conn, historyId, settings)
          }
          await conn.commit()
          return { historyId, resultPayload }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
      if (saved.resultPayload) clearMediaRuntimeCaches('history')
      // 中文注释：保存后不再回刷整包 appData。全量聚合在真实库上可拖到数十秒，
      // 客户端结果已经上屏，历史列表走变更事件增量刷新即可。
      return {
        historyId: saved.historyId,
        resultPayload: saved.resultPayload ?? null,
      }
    },

    async save_preset(payload) {
      const name = nonEmptyName(payload.name, '预设名称')
      const countRequested = Math.min(
        MAX_GENERATION_COUNT,
        Math.max(1, Number(payload.countRequested) || 1),
      )
      const sourceScopeJson = payload.sourceScope ? JSON.stringify(payload.sourceScope) : null
      const presetId = await withConfiguredConn(async (conn) => {
        await conn.execute(
          `
          INSERT INTO generation_presets
            (name, count_requested, allow_repeat, output_format, output_template, include_index, source_scope_json, rule_snapshot_json)
          VALUES
            (?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            count_requested = VALUES(count_requested),
            allow_repeat = VALUES(allow_repeat),
            output_format = VALUES(output_format),
            output_template = VALUES(output_template),
            include_index = VALUES(include_index),
            source_scope_json = VALUES(source_scope_json),
            rule_snapshot_json = VALUES(rule_snapshot_json)
          `,
          [
            name,
            countRequested,
            payload.allowRepeat ? 1 : 0,
            payload.outputFormat || 'lines',
            payload.outputTemplate || '',
            payload.includeIndex ? 1 : 0,
            sourceScopeJson,
            payload.ruleSnapshot ? JSON.stringify(payload.ruleSnapshot) : null,
          ],
        )
        const [rows] = await conn.execute(
          'SELECT id FROM generation_presets WHERE name = ? ORDER BY id DESC LIMIT 1',
          [name],
        )
        return Number(rows[0]?.id) || null
      })
      return {
        message: `规则预设已保存：${name}`,
        presetId,
        data: await appData(payload.groupId ?? null),
      }
    },

    async delete_preset(payload) {
      const id = Number(payload.id)
      await withConfiguredConn(async (conn) => {
        const [result] = await conn.execute('DELETE FROM generation_presets WHERE id = ?', [id])
        if (result.affectedRows === 0) throw new Error('规则预设不存在')
      })
      return {
        message: '规则预设已删除',
        data: await appData(payload.groupId ?? null),
      }
    },
  }

  const historyDetailCommands = {
    async load_history_result(payload) {
      const id = Number(payload.id)
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.execute('SELECT result FROM generation_history WHERE id = ? AND deleted_at IS NULL', [id])
        if (!rows.length) throw new Error('历史记录不存在')
        return rows[0].result
      })
    },

    async load_history_detail(payload) {
      const id = Number(payload.id)
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.execute(
          'SELECT result, result_payload FROM generation_history WHERE id = ? AND deleted_at IS NULL',
          [id],
        )
        if (!rows.length) throw new Error('历史记录不存在')
        let resultPayload = null
        if (rows[0].result_payload) {
          try {
            resultPayload = JSON.parse(rows[0].result_payload)
          } catch {
            resultPayload = null
          }
        }
        const [assetRows] = await conn.execute(
          `SELECT id, source_item_id, file_name, file_path, mime_type, file_size,
             thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order
           FROM generation_history_assets
           WHERE history_id = ?
           ORDER BY source_item_id ASC, sort_order ASC, id ASC`,
          [id],
        )
        const assets = assetRows.map((row) => mediaAssetFromRow(row, 'history'))
        return {
          text: rows[0].result,
          payload: resultPayload,
          assets,
        }
      })
    },

    async toggle_history_favorite(payload) {
      const id = Number(payload.id)
      const favorite = payload.favorite ? 1 : 0
      const revision = expectedRevision(payload.expectedRevision)
      const requestId = normalizeClientRequestId(payload.requestId)
      const requestHash = requestId
        ? mutationRequestHash({ id, favorite, revision })
        : ''
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          if (await mutationRequestAlreadyApplied(conn, {
            requestId,
            commandName: 'toggle_history_favorite',
            requestHash,
          })) {
            const [currentRows] = await conn.execute(
              'SELECT revision FROM generation_history WHERE id = ? AND deleted_at IS NULL',
              [id],
            )
            await conn.commit()
            return {
              message: '历史收藏请求已处理',
              revision: Number(currentRows[0]?.revision) || undefined,
              data: await appData(payload.groupId ?? null),
            }
          }
          const [result] = await conn.execute(
            `UPDATE generation_history
             SET favorite = ?, revision = revision + 1
             WHERE id = ? AND deleted_at IS NULL${revision ? ' AND revision = ?' : ''}`,
            [favorite, id, ...(revision ? [revision] : [])],
          )
          if (!Number(result.affectedRows ?? 0)) {
            const [currentRows] = await conn.execute(
              'SELECT revision FROM generation_history WHERE id = ? AND deleted_at IS NULL',
              [id],
            )
            if (!currentRows.length) throw new Error('历史记录不存在')
            throw revisionConflict('历史记录', currentRows[0].revision)
          }
          const [currentRows] = await conn.execute(
            'SELECT revision FROM generation_history WHERE id = ? AND deleted_at IS NULL',
            [id],
          )
          await conn.commit()
          return {
            message: favorite ? '历史已收藏' : '历史已取消收藏',
            revision: Number(currentRows[0]?.revision) || undefined,
            data: await appData(payload.groupId ?? null),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },
  }

  const historyMutationCommands = {
    async delete_history(payload, req) {
      const id = Number(payload.id)
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const before = await loadHistorySnapshots(conn, [id])
        await conn.beginTransaction()
        try {
          const count = await softDeleteRows(conn, 'generation_history', [id], actor)
          if (!count) throw new Error('历史记录不存在')
          await writeOperationJournal(conn, {
            action: 'delete_history',
            targetType: 'history',
            actorLabel: actor,
            summary: '删除历史记录',
            before: { historyIds: [id], history: before },
            after: { deletedAt: new Date().toISOString() },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return { message: '已删除历史记录', data: await appData(payload.groupId ?? null) }
      })
    },

    async clear_history(payload, req) {
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const where = historyWhereClause(payload)
        // 中文注释：快照按主键游标分批读取，journal.before 仍是完整 { historyIds, history }，撤销形状不变。
        const historyIds = []
        let afterId = 0
        while (true) {
          const [historyRows] = await conn.query(`
            SELECT h.id
            FROM generation_history h
            LEFT JOIN material_groups g ON g.id = h.group_id
            ${where.sql} AND h.id > ?
            ORDER BY h.id ASC
            LIMIT 500
          `, [...where.params, afterId])
          if (!historyRows.length) break
          const batchIds = historyRows.map((row) => Number(row.id)).filter(Boolean)
          historyIds.push(...batchIds)
          afterId = batchIds.at(-1) ?? afterId
          if (historyRows.length < 500) break
        }
        const before = []
        for (let offset = 0; offset < historyIds.length; offset += 500) {
          before.push(...await loadHistorySnapshots(conn, historyIds.slice(offset, offset + 500)))
        }
        await conn.beginTransaction()
        try {
          await conn.query(`
            UPDATE generation_history h
            LEFT JOIN material_groups g ON g.id = h.group_id
            SET h.deleted_at = CURRENT_TIMESTAMP, h.deleted_by = ?
            ${where.sql}
          `, [actor, ...where.params])
          await writeOperationJournal(conn, {
            action: 'clear_history',
            targetType: 'history',
            actorLabel: actor,
            summary: `清空历史 ${historyIds.length} 条`,
            payload: normalizeHistoryQuery(payload),
            before: { historyIds, history: before },
            after: { deletedAt: new Date().toISOString() },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return { message: `已清空 ${historyIds.length} 条历史`, data: await appData(payload.groupId ?? null) }
      })
    },
  }

  return {
    ...historyListCommands,
    ...generationCommands,
    ...historyDetailCommands,
    ...historyMutationCommands,
  }
}
