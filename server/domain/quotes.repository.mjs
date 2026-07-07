export function createQuotesRepository(ctx) {
  const {
    actorLabel,
    appData,
    extractTags,
    loadQuoteSnapshots,
    nonEmptyName,
    normalizeTags,
    normalizedWeight,
    parseLines,
    quoteGroupExists,
    quoteGroupId,
    softDeleteRows,
    syncItemTags,
    syncQuoteGroupTags,
    withConfiguredConn,
    writeDataVersion,
    writeOperationJournal,
  } = ctx

  const updatedQuoteTags = (snapshot, nextValue) => {
    const oldExtracted = new Set(extractTags(snapshot?.value ?? ''))
    return normalizeTags([
      ...(snapshot?.tags ?? []).filter((tag) => !oldExtracted.has(tag)),
      ...extractTags(nextValue),
    ])
  }

  const quoteCommands = {
    // 中文注释：是什么：create_quote_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_quote_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async create_quote_group(payload) {
      const name = nonEmptyName(payload.name, '语录库名称')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        await conn.execute('INSERT INTO quote_groups (name) VALUES (?)', [name])
        return {
          message: `已创建语录库：${name}`,
          data: await appData(payload.materialGroupId ?? null),
        }
      })
    },

    // 中文注释：是什么：rename_quote_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rename_quote_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async rename_quote_group(payload) {
      const id = Number(payload.id)
      const name = nonEmptyName(payload.name, '语录库名称')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        if (!(await quoteGroupExists(conn, id))) throw new Error('语录库不存在')
        await conn.execute('UPDATE quote_groups SET name = ? WHERE id = ?', [name, id])
        return {
          message: '语录库已重命名',
          data: await appData(payload.materialGroupId ?? null),
        }
      })
    },

    // 中文注释：是什么：delete_quote_group 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_quote_group 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async delete_quote_group(payload, req) {
      const id = Number(payload.id)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const [countRows] = await conn.query('SELECT COUNT(*) AS count FROM quote_groups WHERE deleted_at IS NULL')
        if (Number(countRows[0]?.count ?? 0) <= 1) throw new Error('至少需要保留一个语录库')
        const [groupRows] = await conn.execute(
          'SELECT id, name FROM quote_groups WHERE id = ? AND deleted_at IS NULL',
          [id],
        )
        if (!groupRows.length) throw new Error('语录库不存在')
        await conn.beginTransaction()
        try {
          const [result] = await conn.execute(
            'UPDATE quote_groups SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ? AND deleted_at IS NULL',
            [actor, id],
          )
          if (result.affectedRows === 0) throw new Error('语录库不存在')
          await writeOperationJournal(conn, {
            action: 'delete_quote_group',
            targetType: 'quote_group',
            actorLabel: actor,
            summary: `删除语录库：${groupRows[0].name}`,
            before: { groupIds: [id], groups: groupRows },
            after: { deletedAt: new Date().toISOString() },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: '语录库已移入回收站',
          data: await appData(payload.materialGroupId ?? null),
        }
      })
    },

    // 中文注释：是什么：add_quotes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 add_quotes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async add_quotes(payload, req) {
      const groupId = Number(payload.groupId)
      const lines = parseLines(payload.rawText)
      if (!lines.length) throw new Error('没有可保存的语录')

      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        if (!(await quoteGroupExists(conn, groupId))) throw new Error('语录库不存在')

        let values = lines
        if (payload.autoDeduplicate) {
          const [existingRows] = await conn.execute(
            'SELECT value FROM quote_items WHERE group_id = ? AND deleted_at IS NULL',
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
            message: '没有新增语录，重复内容已跳过',
            data: await appData(payload.materialGroupId ?? null),
          }
        }

        let insertedIds = []
        await conn.beginTransaction()
        try {
          const [result] = await conn.query('INSERT INTO quote_items (group_id, value, tags_json) VALUES ?', [
            // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            values.map((value) => [groupId, value, JSON.stringify(extractTags(value))]),
          ])
          const firstId = Number(result.insertId ?? 0)
          insertedIds = firstId
            // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
            ? Array.from({ length: Number(result.affectedRows ?? values.length) }, (_item, index) => firstId + index)
            : []
          await syncQuoteGroupTags(conn, groupId)
          await writeOperationJournal(conn, {
            action: 'add_quotes',
            targetType: 'quote_item',
            actorLabel: actor,
            summary: `新增 ${values.length} 条语录`,
            payload: { groupId },
            after: { itemIds: insertedIds },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }

        return {
          message: `已新增 ${values.length} 条语录`,
          data: await appData(payload.materialGroupId ?? null),
        }
      })
    },

    // 中文注释：是什么：update_quote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_quote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async update_quote(payload, req) {
      const id = Number(payload.id)
      const value = nonEmptyName(payload.value, '语录内容')
      const enabled = payload.enabled ? 1 : 0
      const weight = normalizedWeight(payload.weight ?? 1)
      const pinned = payload.pinned ? 1 : 0
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        await quoteGroupId(conn, id)
        const before = await loadQuoteSnapshots(conn, [id])
        await conn.beginTransaction()
        try {
          const nextTags = updatedQuoteTags(before[0], value)
          await conn.execute(
            'UPDATE quote_items SET value = ?, tags_json = ?, enabled = ?, weight = ?, pinned = ? WHERE id = ? AND deleted_at IS NULL',
            [value, JSON.stringify(nextTags), enabled, weight, pinned, id],
          )
          await syncItemTags(conn, 'quote', id, nextTags)
          const after = await loadQuoteSnapshots(conn, [id])
          await writeDataVersion(conn, 'quote_item', id, 'update_quote', before[0] ?? null, after[0] ?? null, null, actor)
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: '语录已更新',
          data: await appData(payload.materialGroupId ?? null),
        }
      })
    },

    // 中文注释：是什么：record_quote_click 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 record_quote_click 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async record_quote_click(payload) {
      const id = Number(payload.id)
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error('语录不存在')

      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        await quoteGroupId(conn, id)
        await conn.execute(
          `UPDATE quote_items
           SET click_count = click_count + 1,
               last_clicked_at = CURRENT_TIMESTAMP
           WHERE id = ? AND deleted_at IS NULL`,
          [id],
        )
        const [rows] = await conn.execute(
          `SELECT
             id,
             click_count,
             DATE_FORMAT(last_clicked_at, '%Y-%m-%d %H:%i:%s') AS last_clicked_at
           FROM quote_items
           WHERE id = ? AND deleted_at IS NULL`,
          [id],
        )
        const row = rows[0]
        if (!row) throw new Error('语录不存在')
        return {
          id: Number(row.id),
          clickCount: Number(row.click_count ?? 0),
          lastClickedAt: row.last_clicked_at ?? null,
        }
      })
    },

    // 中文注释：是什么：delete_quote 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_quote 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async delete_quote(payload, req) {
      const id = Number(payload.id)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        await quoteGroupId(conn, id)
        const before = await loadQuoteSnapshots(conn, [id])
        await conn.beginTransaction()
        try {
          const count = await softDeleteRows(conn, 'quote_items', [id], actor)
          if (!count) throw new Error('语录不存在')
          await writeOperationJournal(conn, {
            action: 'delete_quote',
            targetType: 'quote_item',
            actorLabel: actor,
            summary: '删除语录',
            before: { itemIds: [id], items: before },
            after: { deletedAt: new Date().toISOString() },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: '语录已移入回收站',
          data: await appData(payload.materialGroupId ?? null),
        }
      })
    },
  }

  return {
    ...quoteCommands,
  }
}
