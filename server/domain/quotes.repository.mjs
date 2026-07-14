import { mutationRequestAlreadyApplied, normalizeClientRequestId } from '../runtime/idempotency.mjs'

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
    sha256,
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
    async create_quote_group(payload) {
      const name = nonEmptyName(payload.name, '语录库名称')
      return withConfiguredConn(async (conn) => {
        await conn.execute('INSERT INTO quote_groups (name) VALUES (?)', [name])
        return {
          message: `已创建语录库：${name}`,
          data: await appData(payload.materialGroupId ?? null),
        }
      })
    },

    async rename_quote_group(payload) {
      const id = Number(payload.id)
      const name = nonEmptyName(payload.name, '语录库名称')
      return withConfiguredConn(async (conn) => {
        if (!(await quoteGroupExists(conn, id))) throw new Error('语录库不存在')
        await conn.execute('UPDATE quote_groups SET name = ? WHERE id = ?', [name, id])
        return {
          message: '语录库已重命名',
          data: await appData(payload.materialGroupId ?? null),
        }
      })
    },

    async delete_quote_group(payload, req) {
      const id = Number(payload.id)
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        await conn.beginTransaction()
        try {
          const [groupRows] = await conn.query(
            'SELECT id, name FROM quote_groups WHERE deleted_at IS NULL ORDER BY id FOR UPDATE',
          )
          if (groupRows.length <= 1) throw new Error('至少需要保留一个语录库')
          const group = groupRows.find((row) => Number(row.id) === id)
          if (!group) throw new Error('语录库不存在')
          const [result] = await conn.execute(
            'UPDATE quote_groups SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ? AND deleted_at IS NULL',
            [actor, id],
          )
          if (result.affectedRows === 0) throw new Error('语录库不存在')
          await writeOperationJournal(conn, {
            action: 'delete_quote_group',
            targetType: 'quote_group',
            actorLabel: actor,
            summary: `删除语录库：${group.name}`,
            before: { groupIds: [id], groups: [group] },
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

    async add_quotes(payload, req) {
      const groupId = Number(payload.groupId)
      const lines = parseLines(payload.rawText)
      const requestId = normalizeClientRequestId(payload.requestId)
      const requestHash = requestId
        ? sha256(JSON.stringify({ groupId, autoDeduplicate: Boolean(payload.autoDeduplicate), lines }))
        : ''
      if (!lines.length) throw new Error('没有可保存的语录')

      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        let message = ''
        let insertedIds = []
        await conn.beginTransaction()
        try {
          const [groupRows] = await conn.execute(
            'SELECT id FROM quote_groups WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
            [groupId],
          )
          if (!groupRows.length) throw new Error('语录库不存在')
          if (await mutationRequestAlreadyApplied(conn, { requestId, commandName: 'add_quotes', requestHash })) {
            await conn.commit()
            return { message: '保存请求已处理', data: await appData(payload.materialGroupId ?? null) }
          }

          let values = lines
          if (payload.autoDeduplicate) {
            const [existingRows] = await conn.execute(
              'SELECT value FROM quote_items WHERE group_id = ? AND deleted_at IS NULL',
              [groupId],
            )
            const seen = new Set(existingRows.map((row) => row.value))
            values = lines.filter((line) => {
              if (seen.has(line)) return false
              seen.add(line)
              return true
            })
          }
          if (!values.length) {
            await conn.commit()
            return { message: '没有新增语录，重复内容已跳过', data: await appData(payload.materialGroupId ?? null) }
          }

          const [result] = await conn.query('INSERT INTO quote_items (group_id, value, tags_json) VALUES ?', [
            values.map((value) => [groupId, value, JSON.stringify(extractTags(value))]),
          ])
          const firstId = Number(result.insertId ?? 0)
          insertedIds = firstId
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
          message = `已新增 ${values.length} 条语录`
        } catch (error) {
          await conn.rollback()
          throw error
        }

        return {
          message,
          data: await appData(payload.materialGroupId ?? null),
        }
      })
    },

    async update_quote(payload, req) {
      const id = Number(payload.id)
      const value = nonEmptyName(payload.value, '语录内容')
      const enabled = payload.enabled ? 1 : 0
      const weight = normalizedWeight(payload.weight ?? 1)
      const pinned = payload.pinned ? 1 : 0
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

    async record_quote_click(payload) {
      const id = Number(payload.id)
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error('语录不存在')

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

    async delete_quote(payload, req) {
      const id = Number(payload.id)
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
