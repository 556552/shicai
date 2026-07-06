export function createHistoryRepository(ctx) {
  const {
    MAX_GENERATION_COUNT,
    actorLabel,
    appData,
    clearMediaRuntimeCaches,
    createHistoryMediaSnapshot,
    createMemoryPlanForHistory,
    historyWhereClause,
    loadHistory,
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
    writeOperationJournal,
  } = ctx

  const historyListCommands = {
    // 中文注释：是什么：load_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async load_history(payload) {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn((conn) => loadHistory(conn, payload))
    },

    // 中文注释：是什么：load_history_page 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history_page 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async load_history_page(payload) {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn((conn) => loadHistoryPage(conn, payload))
    },
  }

  const generationCommands = {
    // 中文注释：是什么：save_generation_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_generation_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async save_generation_history(payload) {
      const countRequested = Number(payload.countRequested)
      if (!`${payload.result ?? ''}`.trim()) throw new Error('生成结果为空，无法保存历史')
      if (countRequested > MAX_GENERATION_COUNT) {
        throw new Error(`生成数量不能超过 ${MAX_GENERATION_COUNT} 条`)
      }

      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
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
            await conn.execute(
              'UPDATE generation_history SET result_payload = ? WHERE id = ?',
              [resultPayload, historyId],
            )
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
            await createMemoryPlanForHistory(
              conn,
              historyId,
              settings.memoryDesiredRetention,
            )
          }
          await conn.commit()
          if (resultPayload) clearMediaRuntimeCaches('history')
          return {
            historyId,
            data: await appData(payload.groupId ?? null),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    // 中文注释：是什么：save_preset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_preset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async save_preset(payload) {
      const name = nonEmptyName(payload.name, '预设名称')
      const countRequested = Math.min(
        MAX_GENERATION_COUNT,
        Math.max(1, Number(payload.countRequested) || 1),
      )
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        await conn.execute(
          `
          INSERT INTO generation_presets
            (name, count_requested, allow_repeat, output_format, output_template, include_index)
          VALUES
            (?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            count_requested = VALUES(count_requested),
            allow_repeat = VALUES(allow_repeat),
            output_format = VALUES(output_format),
            output_template = VALUES(output_template),
            include_index = VALUES(include_index)
          `,
          [
            name,
            countRequested,
            payload.allowRepeat ? 1 : 0,
            payload.outputFormat || 'lines',
            payload.outputTemplate || '',
            payload.includeIndex ? 1 : 0,
          ],
        )
        return {
          message: `规则预设已保存：${name}`,
          data: await appData(payload.groupId ?? null),
        }
      })
    },

    // 中文注释：是什么：delete_preset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_preset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async delete_preset(payload) {
      const id = Number(payload.id)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const [result] = await conn.execute('DELETE FROM generation_presets WHERE id = ?', [id])
        if (result.affectedRows === 0) throw new Error('规则预设不存在')
        return {
          message: '规则预设已删除',
          data: await appData(payload.groupId ?? null),
        }
      })
    },
  }

  const historyDetailCommands = {
    // 中文注释：是什么：load_history_result 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history_result 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async load_history_result(payload) {
      const id = Number(payload.id)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.execute('SELECT result FROM generation_history WHERE id = ? AND deleted_at IS NULL', [id])
        if (!rows.length) throw new Error('历史记录不存在')
        return rows[0].result
      })
    },

    // 中文注释：是什么：load_history_detail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_history_detail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async load_history_detail(payload) {
      const id = Number(payload.id)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const assets = assetRows.map((row) => mediaAssetFromRow(row, 'history'))
        return {
          text: rows[0].result,
          payload: resultPayload,
          assets,
        }
      })
    },

    // 中文注释：是什么：toggle_history_favorite 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toggle_history_favorite 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async toggle_history_favorite(payload) {
      const id = Number(payload.id)
      const favorite = payload.favorite ? 1 : 0
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const [result] = await conn.execute(
          'UPDATE generation_history SET favorite = ? WHERE id = ? AND deleted_at IS NULL',
          [favorite, id],
        )
        if (result.affectedRows === 0) throw new Error('历史记录不存在')
        return {
          message: favorite ? '历史已收藏' : '历史已取消收藏',
          data: await appData(payload.groupId ?? null),
        }
      })
    },
  }

  const historyMutationCommands = {
    // 中文注释：是什么：delete_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async delete_history(payload, req) {
      const id = Number(payload.id)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
        return appData(payload.groupId ?? null)
      })
    },

    // 中文注释：是什么：clear_history 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clear_history 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async clear_history(payload, req) {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const where = historyWhereClause(payload)
        const [historyRows] = await conn.query(`
          SELECT h.id
          FROM generation_history h
          LEFT JOIN material_groups g ON g.id = h.group_id
          ${where.sql}
        `, where.params)
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const historyIds = historyRows.map((row) => Number(row.id)).filter(Boolean)
        const before = await loadHistorySnapshots(conn, historyIds)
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
        return appData(payload.groupId ?? null)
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
