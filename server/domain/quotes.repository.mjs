import {
  mutationRequestAlreadyApplied,
  mutationRequestHash,
  normalizeClientRequestId,
} from '../runtime/idempotency.mjs'
import { expectedRevision, revisionConflict } from '../runtime/revisions.mjs'
import { decodePageCursor, encodePageCursor, pageCursorSeek } from '../runtime/page-cursor.mjs'
import { SQL_BATCH_SIZE, chunk, loadAutoIncrementStep } from '../utils/sql-batch.mjs'
import { assertQuoteValueFits, quoteValueHex } from '../utils/quote-values.mjs'

const QUOTE_ORDER_BY = {
  created_desc: 'q.created_at DESC, q.id DESC',
  pinned_first: 'q.pinned DESC, q.updated_at DESC, q.id DESC',
  updated_desc: 'q.updated_at DESC, q.id DESC',
  weight_asc: 'q.weight ASC, q.updated_at DESC, q.id DESC',
  weight_desc: 'q.weight DESC, q.updated_at DESC, q.id DESC',
}

function quoteCursorColumns(sortMode, row = {}) {
  const columns = []
  if (sortMode === 'created_desc') columns.push({ expression: 'q.created_at', direction: 'desc', value: row.created_at })
  else if (sortMode === 'pinned_first') {
    columns.push({ expression: 'q.pinned', direction: 'desc', value: Number(row.pinned ?? 0) })
    columns.push({ expression: 'q.updated_at', direction: 'desc', value: row.updated_at })
  } else if (sortMode === 'weight_desc' || sortMode === 'weight_asc') {
    columns.push({ expression: 'q.weight', direction: sortMode === 'weight_asc' ? 'asc' : 'desc', value: Number(row.weight ?? 0) })
    columns.push({ expression: 'q.updated_at', direction: 'desc', value: row.updated_at })
  } else columns.push({ expression: 'q.updated_at', direction: 'desc', value: row.updated_at })
  columns.push({ expression: 'q.id', direction: 'desc', value: Number(row.id) })
  return columns
}

async function pickWeightedQuote(conn, groupId, payload) {
  const recentIds = payload.mode === 'random' ? (payload.recentIds ?? []) : []
  const fraction = payload.mode === 'daily'
    ? stableFraction(`${payload.dayKey}:${groupId}`)
    : Math.random()
  const selectCandidate = async (excludedIds) => {
    const exclusions = excludedIds.length ? ` AND q.id NOT IN (${excludedIds.map(() => '?').join(',')})` : ''
    // 窗口只累计编号和权重，命中后再取正文，避免物化整库长文本。
    const [rows] = await conn.query(
      `SELECT ${quoteSelect} FROM quote_items q
       INNER JOIN (SELECT ranked.id FROM (
         SELECT q.id,
           SUM(q.weight) OVER (ORDER BY q.id ASC) AS cumulative_weight,
           SUM(q.weight) OVER () AS total_weight
         FROM quote_items q
         INNER JOIN quote_groups g ON g.id = q.group_id
         WHERE q.group_id = ? AND q.enabled = 1 AND q.weight > 0
           AND q.deleted_at IS NULL AND g.deleted_at IS NULL${exclusions}
       ) ranked
       WHERE ranked.cumulative_weight > ranked.total_weight * ?
       ORDER BY ranked.id ASC LIMIT 1) picked ON picked.id = q.id`,
      [groupId, ...excludedIds, fraction],
    )
    return rows[0] ? quoteRow(rows[0]) : null
  }
  return await selectCandidate(recentIds) ?? (recentIds.length ? selectCandidate([]) : null)
}

function uniqueQuoteValues(values) {
  return [...new Set(values)]
}

async function excludeExistingQuoteValues(conn, groupId, values) {
  const existingHexValues = new Set()
  for (const batch of chunk(values, SQL_BATCH_SIZE)) {
    const valueHexes = batch.map(quoteValueHex)
    const [rows] = await conn.execute(
      `SELECT DISTINCT HEX(q.value) AS value_hex
       FROM quote_items q
       WHERE q.group_id = ? AND q.deleted_at IS NULL
         AND HEX(q.value) IN (${valueHexes.map(() => '?').join(',')})`,
      [groupId, ...valueHexes],
    )
    for (const row of rows) existingHexValues.add(`${row.value_hex ?? ''}`.toUpperCase())
  }
  return values.filter((value) => !existingHexValues.has(quoteValueHex(value)))
}

async function insertQuoteEntries(conn, groupId, entries) {
  const insertedIds = []
  const autoIncrementStep = entries.length > 1 ? await loadAutoIncrementStep(conn) : 1
  for (const batch of chunk(entries, SQL_BATCH_SIZE)) {
    const [result] = await conn.query(
      'INSERT INTO quote_items (group_id, value, tags_json, enabled, weight, pinned) VALUES ?',
      [batch.map((entry) => [
        groupId,
        entry.value,
        JSON.stringify(entry.tags),
        entry.enabled,
        entry.weight,
        entry.pinned,
      ])],
    )
    const firstId = Number(result.insertId ?? 0)
    const affectedRows = Number(result.affectedRows ?? 0)
    if (!firstId || affectedRows !== batch.length) throw new Error('无法确认新增语录的写入结果')
    insertedIds.push(...Array.from({ length: affectedRows }, (_item, index) => firstId + index * autoIncrementStep))
  }
  return insertedIds
}

function quoteRow(row) {
  let tags = []
  try {
    const parsed = JSON.parse(row.tags_json ?? '[]')
    if (Array.isArray(parsed)) tags = parsed.map((tag) => `${tag}`.trim()).filter(Boolean)
  } catch {
    tags = []
  }
  return {
    id: Number(row.id),
    revision: Math.max(1, Number(row.revision) || 1),
    groupId: Number(row.group_id),
    value: row.value,
    tags,
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    pinned: Number(row.pinned ?? 0) !== 0,
    clickCount: Number(row.click_count ?? 0),
    lastClickedAt: row.last_clicked_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function stableFraction(value) {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) / 4294967296
}

const quoteSelect = `
  q.id, q.revision, q.group_id, q.value, q.tags_json, q.enabled, q.weight, q.pinned, q.click_count,
  DATE_FORMAT(q.last_clicked_at, '%Y-%m-%d %H:%i:%s') AS last_clicked_at,
  DATE_FORMAT(q.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
  DATE_FORMAT(q.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at`

export function createQuotesRepository(ctx) {
  const {
    actorLabel,
    appData,
    extractTags,
    historyLikePattern,
    loadQuoteSnapshots,
    nonEmptyName,
    normalizeTags,
    normalizedWeight,
    parseLines,
    quoteGroupExists,
    quoteGroupId,
    saveQuoteSpotlightPreference,
    sha256,
    softDeleteRows,
    sourceDeviceLabel,
    syncItemTags,
    syncItemTagsBatch,
    withConfiguredConn,
    withConfiguredReadConn,
    writeDataVersion,
    writeDataVersions,
    writeOperationJournal,
  } = ctx
  const withReadConn = withConfiguredReadConn ?? withConfiguredConn

  const updatedQuoteTags = (snapshot, nextValue) => {
    const oldExtracted = new Set(extractTags(snapshot?.value ?? ''))
    return normalizeTags([
      ...(snapshot?.tags ?? []).filter((tag) => !oldExtracted.has(tag)),
      ...extractTags(nextValue),
    ])
  }

  const quoteEntriesFromPayload = (payload) => {
    const structuredItems = Array.isArray(payload.items) ? payload.items : []
    if (structuredItems.length) {
      return structuredItems.map((item) => {
        const value = `${item.value ?? ''}`
        if (!value.trim()) throw new Error('语录内容不能为空')
        return {
          value,
          tags: normalizeTags([...(item.tags ?? []), ...extractTags(value)]),
          enabled: item.enabled === false ? 0 : 1,
          weight: normalizedWeight(item.weight ?? 1),
          pinned: item.pinned ? 1 : 0,
        }
      })
    }
    return parseLines(payload.rawText).map((value) => ({
      value,
      tags: extractTags(value),
      enabled: 1,
      weight: 1,
      pinned: 0,
    }))
  }

  const quoteCommands = {
    async export_quote_group(payload) {
      const groupId = Number(payload.groupId)
      return withReadConn(async (conn) => {
        if (payload.format === 'json') {
          const [rows] = await conn.query(
            `SELECT g.id AS export_group_id, g.name AS export_group_name, ${quoteSelect}
             FROM quote_groups g
             LEFT JOIN quote_items q ON q.group_id = g.id AND q.deleted_at IS NULL
             WHERE g.id = ? AND g.deleted_at IS NULL
             ORDER BY q.created_at ASC, q.id ASC`,
            [groupId],
          )
          if (!rows.length) throw new Error('语录库不存在')
          const items = rows.filter((row) => row.id !== null && row.id !== undefined).map(quoteRow)
          return {
            content: JSON.stringify({
              version: 1,
              format: 'shicai.quote-library',
              exportedAt: new Date().toISOString(),
              group: {
                id: Number(rows[0].export_group_id),
                name: rows[0].export_group_name,
                itemCount: items.length,
              },
              items,
            }, null, 2),
            total: items.length,
          }
        }
        if (!(await quoteGroupExists(conn, groupId))) throw new Error('语录库不存在')
        const [rows] = await conn.query(
          `SELECT q.value FROM quote_items q
           INNER JOIN quote_groups g ON g.id = q.group_id
           WHERE q.group_id = ? AND q.deleted_at IS NULL AND g.deleted_at IS NULL
           ORDER BY q.created_at ASC, q.id ASC`,
          [groupId],
        )
        return { content: rows.map((row) => row.value).join('\n'), total: rows.length }
      })
    },

    async load_quote_page(payload) {
      const groupId = Number(payload.groupId)
      const conditions = ['q.deleted_at IS NULL', 'g.deleted_at IS NULL', 'q.group_id = ?']
      const params = [groupId]
      if (payload.statusFilter === 'enabled') conditions.push('q.enabled = 1')
      if (payload.statusFilter === 'disabled') conditions.push('q.enabled = 0')
      if (payload.statusFilter === 'pinned') conditions.push('q.pinned = 1')
      if (payload.tagFilter) {
        conditions.push(`EXISTS (
          SELECT 1 FROM item_tags it
          INNER JOIN tags t ON t.id = it.tag_id
          WHERE it.target_type = 'quote' AND it.item_id = q.id AND t.name = ?
        )`)
        params.push(payload.tagFilter)
      }
      if (payload.searchTerm) {
        conditions.push(`(LOWER(q.value) LIKE ? ESCAPE '\\\\' OR EXISTS (
          SELECT 1 FROM item_tags it
          INNER JOIN tags t ON t.id = it.tag_id
          WHERE it.target_type = 'quote' AND it.item_id = q.id AND LOWER(t.name) LIKE ? ESCAPE '\\\\'
        ))`)
        params.push(historyLikePattern(payload.searchTerm), historyLikePattern(payload.searchTerm.replace(/^#/, '')))
      }
      const where = `WHERE ${conditions.join(' AND ')}`
      const limit = Number(payload.limit)
      const offset = Number(payload.offset)
      return withReadConn(async (conn) => {
        if (!(await quoteGroupExists(conn, groupId))) throw new Error('语录库不存在')
        const sortMode = payload.sortMode in QUOTE_ORDER_BY ? payload.sortMode : 'updated_desc'
        const cursorColumns = quoteCursorColumns(sortMode)
        const cursor = decodePageCursor(payload.cursor, { kind: 'quotes', sortMode, valueCount: cursorColumns.length })
        const total = cursor
          ? cursor.total
          : Number((await conn.query(
              `SELECT COUNT(*) AS count FROM quote_items q INNER JOIN quote_groups g ON g.id = q.group_id ${where}`,
              params,
            ))[0][0]?.count ?? 0)
        const seek = cursor ? pageCursorSeek(cursorColumns, cursor.values) : { sql: '', params: [] }
        const currentOffset = cursor?.offset ?? offset
        const [rows] = await conn.query(
          `SELECT ${quoteSelect}
           FROM quote_items q
           INNER JOIN quote_groups g ON g.id = q.group_id
           ${where} ${seek.sql}
           ORDER BY ${QUOTE_ORDER_BY[sortMode]}
           LIMIT ${limit + 1}${cursor ? '' : ` OFFSET ${offset}`}`,
          [...params, ...seek.params],
        )
        let summary = { groupTotal: 0, enabledCount: 0, totalWeight: 0, pinnedCount: 0, tags: [] }
        if (currentOffset === 0) {
          const [summaryRows] = await conn.query(
            `SELECT COUNT(*) AS group_total,
                    COALESCE(SUM(CASE WHEN q.enabled = 1 THEN 1 ELSE 0 END), 0) AS enabled_count,
                    COALESCE(SUM(CASE WHEN q.enabled = 1 THEN q.weight ELSE 0 END), 0) AS total_weight,
                    COALESCE(SUM(CASE WHEN q.pinned = 1 THEN 1 ELSE 0 END), 0) AS pinned_count
             FROM quote_items q
             INNER JOIN quote_groups g ON g.id = q.group_id
             WHERE q.group_id = ? AND q.deleted_at IS NULL AND g.deleted_at IS NULL`,
            [groupId],
          )
          const [tagRows] = await conn.query(
            `SELECT DISTINCT t.name FROM item_tags it
             INNER JOIN tags t ON t.id = it.tag_id
             INNER JOIN quote_items q ON q.id = it.item_id AND q.deleted_at IS NULL
             INNER JOIN quote_groups g ON g.id = q.group_id AND g.deleted_at IS NULL
             WHERE it.target_type = 'quote' AND q.group_id = ?
             ORDER BY t.name ASC`,
            [groupId],
          )
          summary = {
            groupTotal: Number(summaryRows[0]?.group_total ?? 0),
            enabledCount: Number(summaryRows[0]?.enabled_count ?? 0),
            totalWeight: Number(summaryRows[0]?.total_weight ?? 0),
            pinnedCount: Number(summaryRows[0]?.pinned_count ?? 0),
            tags: tagRows.map((row) => `${row.name}`),
          }
        }
        const hasMore = rows.length > limit
        const pageRows = rows.slice(0, limit)
        const lastRow = pageRows.at(-1)
        const nextCursor = hasMore && lastRow
          ? encodePageCursor({
              kind: 'quotes',
              sortMode,
              values: quoteCursorColumns(sortMode, lastRow).map((column) => column.value),
              offset: currentOffset + pageRows.length,
              total,
            })
          : null
        return {
          items: pageRows.map(quoteRow),
          total,
          limit,
          offset: currentOffset,
          hasMore,
          ...(nextCursor ? { nextCursor } : {}),
          ...summary,
        }
      })
    },

    async pick_quote_spotlight(payload) {
      const groupId = Number(payload.groupId)
      return withConfiguredConn(async (conn) => {
        if (!(await quoteGroupExists(conn, groupId))) throw new Error('语录库不存在')
        if (payload.mode === 'fixed' && payload.fixedQuoteId) {
          const [fixedRows] = await conn.query(
            `SELECT ${quoteSelect} FROM quote_items q
             INNER JOIN quote_groups g ON g.id = q.group_id
             WHERE q.id = ? AND q.group_id = ? AND q.enabled = 1
               AND q.deleted_at IS NULL AND g.deleted_at IS NULL LIMIT 1`,
            [payload.fixedQuoteId, groupId],
          )
          return fixedRows[0] ? quoteRow(fixedRows[0]) : null
        }
        if (payload.mode === 'fixed') return null
        const selected = await pickWeightedQuote(conn, groupId, payload)
        if (selected) return selected
        // 中文注释：当前语录库没有可用条目时回退到任一有启用语录的库，避免顶栏长期停在空占位。
        const [fallbackRows] = await conn.query(
          `SELECT q.group_id
           FROM quote_items q
           INNER JOIN quote_groups g ON g.id = q.group_id
           WHERE q.group_id <> ?
             AND q.enabled = 1 AND q.weight > 0
             AND q.deleted_at IS NULL AND g.deleted_at IS NULL
           GROUP BY q.group_id
           HAVING SUM(q.weight) > 0
           ORDER BY q.group_id ASC
           LIMIT 1`,
          [groupId],
        )
        const fallbackGroupId = Number(fallbackRows[0]?.group_id)
        if (!Number.isSafeInteger(fallbackGroupId) || fallbackGroupId <= 0) return null
        return pickWeightedQuote(conn, fallbackGroupId, payload)
      })
    },

    async save_quote_spotlight_preference(payload) {
      return withConfiguredConn((conn) => saveQuoteSpotlightPreference(conn, payload.preference))
    },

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
      const entries = quoteEntriesFromPayload(payload)
      const requestId = normalizeClientRequestId(payload.requestId)
      const requestHash = requestId
        ? sha256(JSON.stringify({ groupId, autoDeduplicate: Boolean(payload.autoDeduplicate), entries }))
        : ''
      if (!entries.length) throw new Error('没有可保存的语录')
      for (const entry of entries) assertQuoteValueFits(entry.value)

      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        let message
        let insertedIds
        let insertedValues
        await conn.beginTransaction()
        try {
          const [groupRows] = await conn.execute(
            'SELECT id FROM quote_groups WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
            [groupId],
          )
          if (!groupRows.length) throw new Error('语录库不存在')
          if (await mutationRequestAlreadyApplied(conn, { requestId, commandName: 'add_quotes', requestHash })) {
            await conn.commit()
            return {
              message: '保存请求已处理',
              insertedIds: [],
              insertedValues: [],
              data: await appData(payload.materialGroupId ?? null),
            }
          }

          let savedEntries = entries
          if (payload.autoDeduplicate) {
            const seen = new Set()
            const uniqueEntries = entries.filter((entry) => {
              if (seen.has(entry.value)) return false
              seen.add(entry.value)
              return true
            })
            const values = await excludeExistingQuoteValues(conn, groupId, uniqueQuoteValues(
              uniqueEntries.map((entry) => entry.value),
            ))
            const valuesToInsert = new Set(values)
            savedEntries = uniqueEntries.filter((entry) => valuesToInsert.has(entry.value))
          }
          if (!savedEntries.length) {
            await conn.commit()
            return {
              message: '没有新增语录，重复内容已跳过',
              insertedIds: [],
              insertedValues: [],
              data: await appData(payload.materialGroupId ?? null),
            }
          }

          insertedIds = await insertQuoteEntries(conn, groupId, savedEntries)
          insertedValues = savedEntries.map((entry) => entry.value)
          await syncItemTagsBatch(conn, insertedIds.map((itemId, index) => ({
            targetType: 'quote',
            itemId,
            tags: savedEntries[index].tags,
          })))
          const insertedQuotes = await loadQuoteSnapshots(conn, insertedIds)
          const versionEntries = insertedQuotes.map((quote) => ({
            targetType: 'quote_item', targetId: quote.id, action: 'add_quotes', before: null, after: quote,
            operationKey: null, actor,
            metadata: {
              sourceDevice: sourceDeviceLabel(req, payload),
              targetKey: quote.id,
              targetLabel: quote.value.slice(0, 80),
            },
          }))
          if (writeDataVersions) await writeDataVersions(conn, versionEntries)
          else {
            for (const entry of versionEntries) {
              await writeDataVersion(conn, entry.targetType, entry.targetId, entry.action, entry.before, entry.after, null, actor, entry.metadata)
            }
          }
          await writeOperationJournal(conn, {
            action: 'add_quotes',
            targetType: 'quote_item',
            actorLabel: actor,
            summary: `新增 ${savedEntries.length} 条语录`,
            payload: { groupId },
            after: { itemIds: insertedIds },
          })
          await conn.commit()
          message = `已新增 ${savedEntries.length} 条语录`
        } catch (error) {
          await conn.rollback()
          throw error
        }

        return {
          message,
          insertedIds,
          insertedValues,
          data: await appData(payload.materialGroupId ?? null),
        }
      })
    },

    async update_quote(payload, req) {
      const id = Number(payload.id)
      const hasExplicitTags = payload.tags !== undefined
      const rawValue = `${payload.value ?? ''}`
      const value = hasExplicitTags ? rawValue : nonEmptyName(rawValue, '语录内容')
      if (!value.trim()) throw new Error('语录内容不能为空')
      assertQuoteValueFits(value)
      const enabled = payload.enabled ? 1 : 0
      const weight = normalizedWeight(payload.weight ?? 1)
      const pinned = payload.pinned ? 1 : 0
      const explicitTags = !hasExplicitTags
        ? undefined
        : normalizeTags([...(Array.isArray(payload.tags) ? payload.tags : []), ...extractTags(value)])
      const revision = expectedRevision(payload.expectedRevision)
      const requestId = normalizeClientRequestId(payload.requestId)
      const requestHash = requestId
        ? mutationRequestHash({
            id,
            value,
            enabled,
            weight,
            pinned,
            revision,
            ...(explicitTags === undefined ? {} : { tags: explicitTags }),
          })
        : ''
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        await conn.beginTransaction()
        try {
          await quoteGroupId(conn, id, { forUpdate: true })
          const before = await loadQuoteSnapshots(conn, [id])
          if (await mutationRequestAlreadyApplied(conn, {
            requestId,
            commandName: 'update_quote',
            requestHash,
          })) {
            await conn.commit()
            return {
              message: '语录更新请求已处理',
              revision: before[0]?.revision,
              data: await appData(payload.materialGroupId ?? null),
            }
          }
          const nextTags = explicitTags ?? updatedQuoteTags(before[0], value)
          const [result] = await conn.execute(
            `UPDATE quote_items
             SET value = ?, tags_json = ?, enabled = ?, weight = ?, pinned = ?, revision = revision + 1
             WHERE id = ? AND deleted_at IS NULL${revision ? ' AND revision = ?' : ''}`,
            [value, JSON.stringify(nextTags), enabled, weight, pinned, id, ...(revision ? [revision] : [])],
          )
          if (!Number(result.affectedRows ?? 0)) {
            const [currentRows] = await conn.execute(
              'SELECT revision FROM quote_items WHERE id = ? AND deleted_at IS NULL',
              [id],
            )
            if (!currentRows.length) throw new Error('语录不存在')
            throw revisionConflict('语录', currentRows[0].revision)
          }
          await syncItemTags(conn, 'quote', id, nextTags)
          const after = await loadQuoteSnapshots(conn, [id])
          await writeDataVersion(conn, 'quote_item', id, 'update_quote', before[0] ?? null, after[0] ?? null, null, actor, {
            sourceDevice: sourceDeviceLabel(req, payload),
            targetKey: id,
            targetLabel: after[0]?.value?.slice(0, 80),
          })
          await conn.commit()
          return {
            message: '语录已更新',
            revision: after[0]?.revision,
            data: await appData(payload.materialGroupId ?? null),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async record_quote_click(payload) {
      const id = Number(payload.id)
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error('语录不存在')

      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          await quoteGroupId(conn, id, { forUpdate: true })
          const [result] = await conn.execute(
            `UPDATE quote_items
             SET click_count = click_count + 1,
                 last_clicked_at = CURRENT_TIMESTAMP
             WHERE id = ? AND deleted_at IS NULL`,
            [id],
          )
          if (!Number(result.affectedRows ?? 0)) throw new Error('语录不存在')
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
          await conn.commit()
          return {
            id: Number(row.id),
            clickCount: Number(row.click_count ?? 0),
            lastClickedAt: row.last_clicked_at ?? null,
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async delete_quote(payload, req) {
      const id = Number(payload.id)
      const revision = expectedRevision(payload.expectedRevision)
      const requestId = normalizeClientRequestId(payload.requestId)
      const requestHash = requestId ? mutationRequestHash({ id, revision }) : ''
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        await conn.beginTransaction()
        try {
          if (await mutationRequestAlreadyApplied(conn, {
            requestId,
            commandName: 'delete_quote',
            requestHash,
          })) {
            await conn.commit()
            return {
              message: '语录删除请求已处理',
              data: await appData(payload.materialGroupId ?? null),
            }
          }
          await quoteGroupId(conn, id, { forUpdate: true })
          const before = await loadQuoteSnapshots(conn, [id])
          const count = await softDeleteRows(
            conn,
            'quote_items',
            [id],
            actor,
            revision ? 'AND revision = ?' : '',
            revision ? [revision] : [],
          )
          if (!count) {
            const [currentRows] = await conn.execute(
              'SELECT revision FROM quote_items WHERE id = ? AND deleted_at IS NULL',
              [id],
            )
            if (!currentRows.length) throw new Error('语录不存在')
            throw revisionConflict('语录', currentRows[0].revision)
          }
          await writeDataVersion(conn, 'quote_item', id, 'delete_quote', before[0] ?? null, { deleted: true }, null, actor, {
            sourceDevice: sourceDeviceLabel(req, payload),
            targetKey: id,
            targetLabel: before[0]?.value?.slice(0, 80),
          })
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
