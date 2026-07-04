export function createMaterialsRepository(ctx) {
  const {
    DEFAULT_SETTINGS,
    MAX_COMPLEX_MATERIAL_ITEMS,
    MAX_IMAGES_PER_MATERIAL,
    actorLabel,
    appData,
    assetStoredPaths,
    boundedPositiveInteger,
    clearMediaRuntimeCaches,
    decodeImageUpload,
    extractTags,
    groupExists,
    itemGroupId,
    jsonText,
    loadItemsForGroups,
    loadMaterialItem,
    loadMaterialPage,
    loadMaterialSnapshots,
    loadOperationJournal,
    loadRecycleBin,
    loadSettings,
    materialAssetInsertValues,
    materialItemType,
    materialTitle,
    materialTitleFromNames,
    materialValue,
    mediaAssetFromRow,
    mergedTagsJson,
    nonEmptyName,
    normalizeClientRequestId,
    normalizeGroupDisplayConfig,
    normalizedWeight,
    parseJsonObject,
    parseLines,
    removeMaterialFiles,
    removeUnreferencedMaterialFiles,
    restoreRecycleEntry,
    runMediaConsistencyCheck,
    saveMaterialAsset,
    saveSettingsToDb,
    sha256,
    softDeleteRows,
    syncItemTags,
    syncMaterialGroupTags,
    undoOperation,
    uniquePositiveIds,
    withAssetSourceMeta,
    withConfiguredConn,
    writeDataVersion,
    writeOperationJournal,
  } = ctx

  const opsCommands = {
    // 中文注释：是什么：load_recycle_bin 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_recycle_bin 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async load_recycle_bin(payload) {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn((conn) => loadRecycleBin(conn, payload.limit))
    },

    // 中文注释：是什么：restore_recycle_entry 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restore_recycle_entry 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async restore_recycle_entry(payload, req) {
      const targetType = `${payload.targetType ?? ''}`.trim()
      const targetId = Number(payload.targetId)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        await conn.beginTransaction()
        try {
          const restoredCount = await restoreRecycleEntry(conn, targetType, targetId)
          if (!restoredCount) throw new Error('回收站条目不存在或已恢复')
          await writeOperationJournal(conn, {
            action: 'restore_recycle_entry',
            targetType,
            actorLabel: actor,
            reversible: false,
            summary: `恢复回收站条目：${targetType}#${targetId}`,
            payload: { targetType, targetId },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: '已从回收站恢复',
          data: await appData(payload.groupId ?? null),
        }
      })
    },

    // 中文注释：是什么：load_operation_journal 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_operation_journal 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async load_operation_journal(payload) {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn((conn) => loadOperationJournal(conn, payload.limit))
    },

    // 中文注释：是什么：undo_operation 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 undo_operation 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async undo_operation(payload, req) {
      const operationId = Number(payload.operationId)
      if (!operationId) throw new Error('操作记录不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const result = await undoOperation(conn, operationId, actorLabel(req, payload))
        return {
          message: result.message,
          data: await appData(payload.groupId ?? result.defaultGroupId ?? null),
        }
      })
    },

    // 中文注释：是什么：load_material_versions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_material_versions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async load_material_versions(payload) {
      const targetType = `${payload.targetType ?? 'material_item'}`.trim().slice(0, 40)
      const targetId = Number(payload.targetId)
      const limit = boundedPositiveInteger(payload.limit, 30, 80)
      if (!targetId) throw new Error('版本记录目标不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.execute(
          `SELECT id, target_type, target_id, action, operation_key, actor_label, before_json, after_json,
             DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
           FROM data_versions
           WHERE target_type = ? AND target_id = ?
           ORDER BY created_at DESC, id DESC
           LIMIT ${limit}`,
          [targetType, targetId],
        )
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        return rows.map((row) => ({
          id: Number(row.id),
          targetType: row.target_type,
          targetId: Number(row.target_id),
          action: row.action,
          operationKey: row.operation_key,
          actorLabel: row.actor_label,
          before: parseJsonObject(row.before_json),
          after: parseJsonObject(row.after_json),
          createdAt: row.created_at,
        }))
      })
    },

    // 中文注释：是什么：run_media_consistency_check 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 run_media_consistency_check 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async run_media_consistency_check(payload, req) {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const report = await runMediaConsistencyCheck(conn)
        await writeOperationJournal(conn, {
          action: 'run_media_consistency_check',
          targetType: 'media',
          actorLabel: actorLabel(req, payload),
          reversible: false,
          summary: `媒体巡检：缺失 ${report.missingCount}，孤儿 ${report.orphanCount}`,
          after: report,
        })
        return report
      })
    },
  }

  const materialGroupCommands = {
    // 中文注释：是什么：create_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async create_group(payload) {
      const name = nonEmptyName(payload.name, '素材库名称')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const [result] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', [name])
        return {
          message: `已创建素材库：${name}`,
          data: await appData(Number(result.insertId)),
        }
      })
    },

    // 中文注释：是什么：rename_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rename_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async rename_group(payload) {
      const id = Number(payload.id)
      const name = nonEmptyName(payload.name, '素材库名称')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        if (!(await groupExists(conn, id))) throw new Error('素材库不存在')
        await conn.execute('UPDATE material_groups SET name = ? WHERE id = ?', [name, id])
        return {
          message: '素材库已重命名',
          data: await appData(id),
        }
      })
    },

    // 中文注释：是什么：save_group_display_config 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_group_display_config 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async save_group_display_config(payload) {
      const id = Number(payload.id)
      const displayConfig = normalizeGroupDisplayConfig(payload.displayConfig)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        if (!(await groupExists(conn, id))) throw new Error('素材库不存在')
        await conn.execute('UPDATE material_groups SET display_config_json = ? WHERE id = ?', [
          JSON.stringify(displayConfig),
          id,
        ])
        return {
          message: '素材库展示配置已保存',
          data: await appData(id),
        }
      })
    },

    // 中文注释：是什么：record_display_observation 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 record_display_observation 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async record_display_observation(payload) {
      const eventType = `${payload.eventType ?? ''}`.trim().slice(0, 40) || 'unknown'
      const itemKey = `${payload.itemKey ?? ''}`.trim().slice(0, 160) || null
      const kind = `${payload.kind ?? ''}`.trim().slice(0, 40) || null
      const preferredMode = `${payload.preferredMode ?? ''}`.trim().slice(0, 40) || null
      const layoutHint = `${payload.layoutHint ?? ''}`.trim().slice(0, 40) || null
      const qualityScore = Number.isFinite(Number(payload.qualityScore)) ? Math.round(Number(payload.qualityScore)) : null
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        await conn.execute(
          `INSERT INTO display_observations
            (event_type, item_key, kind, preferred_mode, layout_hint, quality_score, risk_flags_json, rules_json, diagnostics_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            eventType,
            itemKey,
            kind,
            preferredMode,
            layoutHint,
            qualityScore,
            JSON.stringify(Array.isArray(payload.riskFlags) ? payload.riskFlags.slice(0, 40) : []),
            JSON.stringify(Array.isArray(payload.rules) ? payload.rules.slice(0, 40) : []),
            JSON.stringify(payload.diagnostics && typeof payload.diagnostics === 'object' ? payload.diagnostics : {}),
          ],
        )
        return { ok: true }
      })
    },

    // 中文注释：是什么：delete_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async delete_group(payload, req) {
      const id = Number(payload.id)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const [countRows] = await conn.query('SELECT COUNT(*) AS count FROM material_groups WHERE deleted_at IS NULL')
        if (Number(countRows[0]?.count ?? 0) <= 1) throw new Error('至少需要保留一个素材库')
        const [fallbackRows] = await conn.execute(
          'SELECT id FROM material_groups WHERE id <> ? AND deleted_at IS NULL ORDER BY id LIMIT 1',
          [id],
        )
        const fallbackGroupId = fallbackRows[0]?.id ? Number(fallbackRows[0].id) : null
        const [groupRows] = await conn.execute(
          'SELECT id, name FROM material_groups WHERE id = ? AND deleted_at IS NULL',
          [id],
        )
        if (!groupRows.length) throw new Error('素材库不存在')
        await conn.beginTransaction()
        try {
          const [result] = await conn.execute(
            'UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ? AND deleted_at IS NULL',
            [actor, id],
          )
          if (result.affectedRows === 0) throw new Error('素材库不存在')
          // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          const settings = await loadSettings(conn).catch(() => DEFAULT_SETTINGS)
          if (Number(settings.defaultGroupId) === id) {
            await saveSettingsToDb(conn, {
              ...settings,
              defaultGroupId: fallbackGroupId,
            })
          }
          await writeOperationJournal(conn, {
            action: 'delete_group',
            targetType: 'material_group',
            actorLabel: actor,
            summary: `删除素材库：${groupRows[0].name}`,
            before: { groupIds: [id], groups: groupRows },
            after: { deletedAt: new Date().toISOString() },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: '素材库已移入回收站',
          data: await appData(fallbackGroupId),
        }
      })
    },
  }

  const materialCommands = {
    // 中文注释：是什么：add_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async add_items(payload, req) {
      const groupId = Number(payload.groupId)
      const lines = parseLines(payload.rawText)
      if (!lines.length) throw new Error('没有可保存的素材')

      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        if (!(await groupExists(conn, groupId))) throw new Error('素材库不存在')

        let values = lines
        if (payload.autoDeduplicate) {
          const [existingRows] = await conn.execute(
            "SELECT value FROM material_items WHERE group_id = ? AND item_type = 'text' AND deleted_at IS NULL",
            [groupId],
          )
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          const seen = new Set(existingRows.map((row) => row.value))
          const seenInInput = new Set()
          // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          values = lines.filter((line) => {
            if (seen.has(line) || seenInInput.has(line)) return false
            seen.add(line)
            seenInInput.add(line)
            return true
          })
        }

        if (!values.length) {
          return {
            message: '没有新增素材，重复内容已跳过',
            data: await appData(groupId),
          }
        }

        let insertedIds = []
        await conn.beginTransaction()
        try {
          const [result] = await conn.query(
            "INSERT INTO material_items (group_id, item_type, title, value, tags_json, content_hash) VALUES ?",
            // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            [values.map((value) => [groupId, 'text', null, value, JSON.stringify(extractTags(value)), null])],
          )
          const firstId = Number(result.insertId ?? 0)
          insertedIds = firstId
            // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            ? Array.from({ length: Number(result.affectedRows ?? values.length) }, (_item, index) => firstId + index)
            : []
          await conn.query(
            "UPDATE material_items SET content_hash = SHA2(CONCAT('text:', value), 256) WHERE group_id = ? AND item_type = 'text' AND deleted_at IS NULL AND (content_hash IS NULL OR content_hash = '')",
            [groupId],
          )
          await syncMaterialGroupTags(conn, groupId)
          await writeOperationJournal(conn, {
            action: 'add_items',
            targetType: 'material_item',
            actorLabel: actor,
            summary: `新增 ${values.length} 条素材`,
            payload: { groupId },
            after: { itemIds: insertedIds },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }

        return {
          message: `已新增 ${values.length} 条素材`,
          data: await appData(groupId),
        }
      })
    },

    // 中文注释：是什么：add_complex_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_complex_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async add_complex_items(payload, req) {
      const groupId = Number(payload.groupId)
      const entries = Array.isArray(payload.entries) ? payload.entries : []
      const requestId = normalizeClientRequestId(payload.requestId)
      if (!entries.length) throw new Error('没有可保存的复杂素材')
      if (entries.length > MAX_COMPLEX_MATERIAL_ITEMS) {
        throw new Error(`一次最多保存 ${MAX_COMPLEX_MATERIAL_ITEMS} 条复杂素材`)
      }

      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        if (!(await groupExists(conn, groupId))) throw new Error('素材库不存在')
        const [existingRows] = await conn.execute(
          'SELECT content_hash FROM material_items WHERE group_id = ? AND content_hash IS NOT NULL AND deleted_at IS NULL',
          [groupId],
        )
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const seen = new Set(existingRows.map((row) => row.content_hash))
        const normalizedEntries = []
        const requestEntries = []
        const duplicateTitles = []

        for (const [requestIndex, entry] of entries.entries()) {
          const text = `${entry?.text ?? ''}`.trim()
          const images = Array.isArray(entry?.images) ? entry.images.map(decodeImageUpload) : []
          if (!text && !images.length) continue
          if (images.length > MAX_IMAGES_PER_MATERIAL) {
            throw new Error(`单条素材最多保存 ${MAX_IMAGES_PER_MATERIAL} 张图片`)
          }

          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          const imageHashes = images.map((image) => image.hash)
          const itemType = materialItemType(text, images.length)
          const title = materialTitle(entry?.title, text, images)
          const value = materialValue(text, images)
          const sourceMeta = entry?.sourceMeta && typeof entry.sourceMeta === 'object' && !Array.isArray(entry.sourceMeta)
            ? entry.sourceMeta
            : null
          const contentHash = sha256(
            JSON.stringify({
              text,
              imageHashes,
            }),
          )
          const tagsJson = mergedTagsJson(entry?.tags, title, value)
          requestEntries.push({
            requestIndex,
            itemType,
            title,
            value,
            tagsJson,
            contentHash,
            imageHashes,
            sourceMeta,
          })
          if (payload.autoDeduplicate && seen.has(contentHash)) {
            duplicateTitles.push(title ?? value.slice(0, 40) ?? '复杂素材')
            continue
          }
          seen.add(contentHash)
          normalizedEntries.push({
            requestIndex,
            itemType,
            title,
            value,
            tagsJson,
            contentHash,
            sourceMeta,
            images,
          })
        }

        const requestHash = requestId
          ? sha256(JSON.stringify({ groupId, autoDeduplicate: Boolean(payload.autoDeduplicate), entries: requestEntries }))
          : ''
        if (requestId) {
          const [requestRows] = await conn.execute(
            `SELECT id, client_request_hash
             FROM material_items
             WHERE group_id = ? AND client_request_id = ?
             ORDER BY client_request_index ASC, id ASC`,
            [groupId, requestId],
          )
          if (requestRows.length) {
            // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            if (requestRows.some((row) => row.client_request_hash !== requestHash)) {
              throw new Error('保存请求编号已被不同内容使用')
            }
            return {
              message: `已保存 ${requestRows.length} 条素材`,
              data: await appData(groupId),
            }
          }
        }

        if (!normalizedEntries.length) {
          return {
            message: duplicateTitles.length ? `没有新增素材，跳过重复 ${duplicateTitles.length} 条` : '没有可保存的素材',
            data: await appData(groupId),
          }
        }

        await conn.beginTransaction()
        const writtenPaths = []
        let committed = false
        try {
          const insertedIds = []
          for (const entry of normalizedEntries) {
            const [result] = await conn.execute(
              `INSERT INTO material_items
                (group_id, item_type, title, value, tags_json, enabled, weight, content_hash,
                 source_meta_json, client_request_id, client_request_hash, client_request_index)
               VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?)`,
              [
                groupId,
                entry.itemType,
                entry.title,
                entry.value,
                entry.tagsJson,
                entry.contentHash,
                jsonText(entry.sourceMeta),
                requestId || null,
                requestHash || null,
                requestId ? entry.requestIndex : null,
              ],
            )
            const itemId = Number(result.insertId)
            insertedIds.push(itemId)

            const assets = []
            for (const [index, image] of entry.images.entries()) {
              const asset = withAssetSourceMeta(await saveMaterialAsset(itemId, image, index), entry.sourceMeta, index)
              writtenPaths.push(...assetStoredPaths(asset))
              assets.push(asset)
            }
            if (assets.length) {
              await conn.query(
                `INSERT INTO material_assets
                  (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
                   source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
                 VALUES ?`,
                [assets.map(materialAssetInsertValues)],
              )
            }
          }
          await writeOperationJournal(conn, {
            action: 'add_complex_items',
            targetType: 'material_item',
            actorLabel: actor,
            summary: `新增 ${insertedIds.length} 条复杂素材`,
            payload: { groupId, requestId: requestId || null },
            after: { itemIds: insertedIds },
          })
          await syncMaterialGroupTags(conn, groupId)
          await conn.commit()
          committed = true
          clearMediaRuntimeCaches('material')
          return {
            message: duplicateTitles.length
              ? `已新增 ${insertedIds.length} 条复杂素材，跳过重复 ${duplicateTitles.length} 条`
              : `已新增 ${insertedIds.length} 条复杂素材`,
            data: await appData(groupId),
          }
        } catch (error) {
          if (!committed) {
            // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            await conn.rollback().catch(() => {})
            await removeMaterialFiles(writtenPaths)
          }
          throw error
        }
      })
    },

    // 中文注释：是什么：get_material_detail 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 get_material_detail 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async get_material_detail(payload) {
      const id = Number(payload.id)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const item = await loadMaterialItem(conn, id)
        if (!item) throw new Error('素材不存在')
        const [rows] = await conn.execute(
          `SELECT id, item_id, file_name, file_path, mime_type, file_size, content_hash, source_meta_json,
             thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order
           FROM material_assets
           WHERE item_id = ?
           ORDER BY sort_order ASC, id ASC`,
          [id],
        )
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const assets = rows.map((row) => mediaAssetFromRow(row, 'material'))
        return { item, assets }
      })
    },

    // 中文注释：是什么：update_complex_item 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_complex_item 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async update_complex_item(payload, req) {
      const id = Number(payload.id)
      const text = `${payload.text ?? ''}`.trim()
      const enabled = payload.enabled ? 1 : 0
      const weight = normalizedWeight(payload.weight ?? 1)
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const keepAssetIds = [...new Set((payload.keepAssetIds ?? []).map(Number).filter((value) => value > 0))]
      const newImages = Array.isArray(payload.newImages)
        ? payload.newImages.map(decodeImageUpload)
        : []

      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const groupId = await itemGroupId(conn, id)
        const before = await loadMaterialSnapshots(conn, [id])
        const [existingAssets] = await conn.execute(
          `SELECT id, file_name, file_path, mime_type, file_size, content_hash,
             thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order
           FROM material_assets
           WHERE item_id = ?
           ORDER BY sort_order ASC, id ASC`,
          [id],
        )
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const existingById = new Map(existingAssets.map((asset) => [Number(asset.id), asset]))
        // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        if (keepAssetIds.some((assetId) => !existingById.has(assetId))) {
          throw new Error('素材图片已发生变化，请重新打开后再保存')
        }
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const keptAssets = keepAssetIds.map((assetId) => existingById.get(assetId))
        if (keptAssets.length + newImages.length > MAX_IMAGES_PER_MATERIAL) {
          throw new Error(`单条素材最多保存 ${MAX_IMAGES_PER_MATERIAL} 张图片`)
        }
        if (!text && !keptAssets.length && !newImages.length) {
          throw new Error('素材必须包含文本或图片')
        }

        const imageNames = [
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          ...keptAssets.map((asset) => asset.file_name),
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          ...newImages.map((image) => image.fileName),
        ]
        const imageHashes = [
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          ...keptAssets.map((asset) => asset.content_hash).filter(Boolean),
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          ...newImages.map((image) => image.hash),
        ]
        const contentHash = sha256(JSON.stringify({ text, imageHashes }))
        if (payload.autoDeduplicate !== false) {
          const [duplicates] = await conn.execute(
            'SELECT id FROM material_items WHERE group_id = ? AND content_hash = ? AND id <> ? AND deleted_at IS NULL LIMIT 1',
            [groupId, contentHash, id],
          )
          if (duplicates.length) throw new Error('当前素材库已存在相同内容')
        }

        const itemType = materialItemType(text, imageNames.length)
        const title = materialTitleFromNames(payload.title, text, imageNames)
        const value = text || imageNames.join('\n')
        const removedAssets = existingAssets.filter(
          // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          (asset) => !keepAssetIds.includes(Number(asset.id)),
        )
        const writtenPaths = []

        await conn.beginTransaction()
        try {
          let sortOrder = 0
          for (const asset of keptAssets) {
            await conn.execute(
              'UPDATE material_assets SET sort_order = ? WHERE id = ? AND item_id = ?',
              [sortOrder, asset.id, id],
            )
            sortOrder += 1
          }

          for (const image of newImages) {
            const asset = await saveMaterialAsset(id, image, sortOrder)
            writtenPaths.push(...assetStoredPaths(asset))
            await conn.execute(
              `INSERT INTO material_assets
                (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
                 source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              materialAssetInsertValues(asset),
            )
            sortOrder += 1
          }

          if (removedAssets.length) {
            // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            const placeholders = removedAssets.map(() => '?').join(',')
            await conn.query(
              `DELETE FROM material_assets WHERE item_id = ? AND id IN (${placeholders})`,
              // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
              [id, ...removedAssets.map((asset) => Number(asset.id))],
            )
          }
          await conn.execute(
            `UPDATE material_items
             SET item_type = ?, title = ?, value = ?, tags_json = ?, enabled = ?, weight = ?, content_hash = ?
             WHERE id = ? AND deleted_at IS NULL`,
            [itemType, title, value, JSON.stringify(extractTags(title, value)), enabled, weight, contentHash, id],
          )
          await syncItemTags(conn, 'material', id, extractTags(title, value))
          const after = await loadMaterialSnapshots(conn, [id])
          await writeDataVersion(conn, 'material_item', id, 'update_complex_item', before[0] ?? null, after[0] ?? null, null, actor)
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          await removeMaterialFiles(writtenPaths)
          throw error
        }

        await removeUnreferencedMaterialFiles(conn, removedAssets.flatMap(assetStoredPaths))
        clearMediaRuntimeCaches('material')
        return {
          message: '复杂素材已更新',
          data: await appData(groupId),
        }
      })
    },

    // 中文注释：是什么：load_items_for_groups 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_items_for_groups 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async load_items_for_groups(payload) {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn((conn) => loadItemsForGroups(conn, payload.groupIds))
    },

    // 中文注释：是什么：load_material_page 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_material_page 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async load_material_page(payload) {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn((conn) => loadMaterialPage(conn, payload))
    },
  }

  const materialMutationCommands = {
    // 中文注释：是什么：update_item 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_item 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async update_item(payload, req) {
      const id = Number(payload.id)
      const value = nonEmptyName(payload.value, '素材内容')
      const enabled = payload.enabled ? 1 : 0
      const weight = normalizedWeight(payload.weight ?? 1)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const groupId = await itemGroupId(conn, id)
        const before = await loadMaterialSnapshots(conn, [id])
        await conn.beginTransaction()
        try {
          await conn.execute(
            "UPDATE material_items SET value = ?, tags_json = ?, enabled = ?, weight = ?, content_hash = CASE WHEN item_type = 'text' THEN SHA2(CONCAT('text:', ?), 256) ELSE content_hash END WHERE id = ? AND deleted_at IS NULL",
            [value, JSON.stringify(extractTags(value)), enabled, weight, value, id],
          )
          await syncItemTags(conn, 'material', id, extractTags(value))
          const after = await loadMaterialSnapshots(conn, [id])
          await writeDataVersion(conn, 'material_item', id, 'update_item', before[0] ?? null, after[0] ?? null, null, actor)
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: '素材已更新',
          data: await appData(groupId),
        }
      })
    },

    // 中文注释：是什么：delete_item 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_item 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async delete_item(payload, req) {
      const id = Number(payload.id)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const groupId = await itemGroupId(conn, id)
        const before = await loadMaterialSnapshots(conn, [id])
        await conn.beginTransaction()
        try {
          const count = await softDeleteRows(conn, 'material_items', [id], actor)
          if (!count) throw new Error('素材不存在')
          await writeOperationJournal(conn, {
            action: 'delete_item',
            targetType: 'material_item',
            actorLabel: actor,
            summary: '删除素材',
            before: { itemIds: [id], items: before },
            after: { deletedAt: new Date().toISOString() },
          })
          await writeDataVersion(conn, 'material_item', id, 'delete_item', before[0] ?? null, { deleted: true }, null, actor)
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: '素材已移入回收站',
          data: await appData(groupId),
        }
      })
    },

    // 中文注释：是什么：batch_update_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 batch_update_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async batch_update_items(payload) {
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const ids = [...new Set((payload.ids ?? []).map(Number).filter((id) => id > 0))]
      if (!ids.length) throw new Error('请先选择素材')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const placeholders = ids.map(() => '?').join(',')
        const groupId = Number(payload.groupId)
        const hasGroupId = Number.isFinite(groupId) && groupId > 0
        const [result] = await conn.query(
          `UPDATE material_items SET enabled = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL${hasGroupId ? ' AND group_id = ?' : ''}`,
          hasGroupId
            ? [payload.enabled ? 1 : 0, ...ids, groupId]
            : [payload.enabled ? 1 : 0, ...ids],
        )
        return {
          message: `已${payload.enabled ? '启用' : '停用'} ${Number(result.affectedRows ?? 0)} 条素材`,
          data: await appData(payload.groupId ?? null),
        }
      })
    },

    // 中文注释：是什么：batch_delete_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 batch_delete_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async batch_delete_items(payload, req) {
      const ids = uniquePositiveIds(payload.ids)
      if (!ids.length) throw new Error('请先选择素材')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const placeholders = ids.map(() => '?').join(',')
        const groupId = Number(payload.groupId)
        const hasGroupId = Number.isFinite(groupId) && groupId > 0
        const before = await loadMaterialSnapshots(conn, ids)
        await conn.beginTransaction()
        try {
          const [result] = await conn.query(
            `UPDATE material_items
             SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ?
             WHERE id IN (${placeholders}) AND deleted_at IS NULL${hasGroupId ? ' AND group_id = ?' : ''}`,
            hasGroupId ? [actor, ...ids, groupId] : [actor, ...ids],
          )
          const deletedIds = before
            // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            .filter((item) => ids.includes(item.id) && (!hasGroupId || item.groupId === groupId))
            // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            .map((item) => item.id)
          await writeOperationJournal(conn, {
            action: 'batch_delete_items',
            targetType: 'material_item',
            actorLabel: actor,
            summary: `批量删除 ${Number(result.affectedRows ?? 0)} 条素材`,
            before: { itemIds: deletedIds, items: before },
            after: { deletedAt: new Date().toISOString() },
          })
          await conn.commit()
          return {
            message: `已移入回收站 ${Number(result.affectedRows ?? 0)} 条素材`,
            data: await appData(payload.groupId ?? null),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    // 中文注释：是什么：move_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 move_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async move_items(payload) {
      const ids = uniquePositiveIds(payload.ids)
      const targetGroupId = Number(payload.targetGroupId)
      if (!ids.length) throw new Error('请先选择素材')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        if (!(await groupExists(conn, targetGroupId))) throw new Error('目标素材库不存在')
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const placeholders = ids.map(() => '?').join(',')
        const groupId = Number(payload.groupId)
        const hasGroupId = Number.isFinite(groupId) && groupId > 0
        const [result] = await conn.query(
          `UPDATE material_items SET group_id = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL${hasGroupId ? ' AND group_id = ?' : ''}`,
          hasGroupId ? [targetGroupId, ...ids, groupId] : [targetGroupId, ...ids],
        )
        return {
          message: `已移动 ${Number(result.affectedRows ?? 0)} 条素材`,
          data: await appData(payload.groupId ?? null),
        }
      })
    },

    // 中文注释：是什么：clear_group_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clear_group_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async clear_group_items(payload, req) {
      const groupId = Number(payload.groupId)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        if (!(await groupExists(conn, groupId))) throw new Error('素材库不存在')
        const [itemRows] = await conn.execute(
          'SELECT id FROM material_items WHERE group_id = ? AND deleted_at IS NULL ORDER BY id ASC',
          [groupId],
        )
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const itemIds = itemRows.map((row) => Number(row.id)).filter(Boolean)
        const before = await loadMaterialSnapshots(conn, itemIds)
        await conn.beginTransaction()
        try {
          const count = await softDeleteRows(conn, 'material_items', itemIds, actor)
          await writeOperationJournal(conn, {
            action: 'clear_group_items',
            targetType: 'material_item',
            actorLabel: actor,
            summary: `清空素材库 ${count} 条素材`,
            payload: { groupId },
            before: { itemIds, items: before },
            after: { deletedAt: new Date().toISOString() },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: '素材已移入回收站',
          data: await appData(groupId),
        }
      })
    },
  }

  return {
    ...opsCommands,
    ...materialGroupCommands,
    ...materialCommands,
    ...materialMutationCommands,
  }
}
