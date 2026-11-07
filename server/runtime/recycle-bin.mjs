import { createHash } from 'node:crypto'
import { restoreMaterialGroupTree } from './material-hierarchy.mjs'
import { optionalLabel } from '../utils/names.mjs'
import { boundedPositiveInteger } from '../utils/numbers.mjs'
import { uniquePositiveIds } from './material-helpers.mjs'
import { syncQuoteGroupTags, syncQuoteItemsTags } from './tags.mjs'

export async function softDeleteRows(conn, table, ids, actor, extraWhere = '', extraParams = []) {
  const rowIds = uniquePositiveIds(ids)
  if (!rowIds.length) return 0
  const placeholders = rowIds.map(() => '?').join(',')
  const [result] = await conn.query(
    `UPDATE ${table}
     SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ?
     WHERE id IN (${placeholders}) AND deleted_at IS NULL ${extraWhere}`,
    [optionalLabel(actor), ...rowIds, ...extraParams],
  )
  return Number(result.affectedRows ?? 0)
}

export async function restoreRows(conn, table, ids, options = {}) {
  const rowIds = uniquePositiveIds(ids)
  if (!rowIds.length) return 0
  const [result] = await conn.query(
    `UPDATE ${table}
     SET deleted_at = NULL, deleted_by = NULL${options.incrementRevision ? ', revision = revision + 1' : ''}
     WHERE id IN (${rowIds.map(
       () => '?').join(',')}) AND deleted_at IS NOT NULL`,
    rowIds,
  )
  return Number(result.affectedRows ?? 0)
}

const RECYCLE_SOURCES = [
  { type: 'material_group', typeLabel: '素材库', alias: 'g', from: 'material_groups g', label: 'g.name', summary: "CONCAT((SELECT COUNT(*) FROM material_items i WHERE i.group_id = g.id), ' 条素材')" },
  { type: 'material_item', typeLabel: '素材', alias: 'i', from: 'material_items i LEFT JOIN material_groups g ON g.id = i.group_id', label: "COALESCE(i.title, SUBSTRING(i.value, 1, 80), '素材')", summary: 'g.name' },
  { type: 'quote_group', typeLabel: '语录库', alias: 'g', from: 'quote_groups g', label: 'g.name', summary: "CONCAT((SELECT COUNT(*) FROM quote_items i WHERE i.group_id = g.id), ' 条语录')" },
  { type: 'quote_item', typeLabel: '语录', alias: 'q', from: 'quote_items q LEFT JOIN quote_groups g ON g.id = q.group_id', label: 'SUBSTRING(q.value, 1, 80)', summary: 'g.name' },
  { type: 'history', typeLabel: '历史', alias: 'h', from: 'generation_history h LEFT JOIN material_groups g ON g.id = h.group_id', label: "COALESCE(h.source_label, g.name, '历史记录')", summary: "CONCAT(h.count_requested, ' 条 · ', DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s'))" },
  { type: 'background_asset', typeLabel: '背景图片', alias: 'b', from: 'background_assets b', label: "COALESCE(b.title, b.file_name, '背景图片')", summary: "CONCAT('背景图库 · ', COALESCE(b.motion_preset, 'soft'))" },
]

function recycleCursor(value, filterKey) {
  if (!value) return null
  try {
    const cursor = JSON.parse(Buffer.from(value, 'base64url').toString())
    if (cursor.filterKey !== filterKey || !RECYCLE_SOURCES.some((source) => source.type === cursor.targetType)
      || !Number.isSafeInteger(cursor.targetId) || cursor.targetId < 1
      || typeof cursor.deletedAt !== 'string' || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(cursor.deletedAt)) throw new Error()
    return cursor
  } catch { throw new Error('回收站分页位置已失效，请重新加载') }
}

export async function loadRecycleBin(conn, limitOrQuery = 80) {
  const query = typeof limitOrQuery === 'object' && limitOrQuery ? limitOrQuery : { limit: limitOrQuery }
  const paged = query.paged === true
  const limit = boundedPositiveInteger(query.limit, 80, 200)
  const searchTerm = String(query.searchTerm ?? '').trim().toLowerCase()
  const targetType = query.targetType || 'all'
  const filterKey = createHash('sha256').update(JSON.stringify([targetType, searchTerm])).digest('hex')
  const cursor = recycleCursor(query.cursor, filterKey)
  const sources = RECYCLE_SOURCES.filter((source) => targetType === 'all' || source.type === targetType)
  if (!sources.length) throw new Error('回收站目标类型不正确')
  const params = []
  // 每类只读取一页候选，再统一排序；稳定游标避免同秒批量删除及恢复造成翻页遗漏。
  const candidateLimit = limit + (paged ? 1 : 0)
  const branches = sources.map(({ type, typeLabel, alias, from, label, summary }) => {
    const deletedAt = `${alias}.deleted_at`
    const dateLabel = `DATE_FORMAT(${deletedAt}, '%Y-%m-%d %H:%i:%s')`
    const where = [`${deletedAt} IS NOT NULL`]
    if (cursor) {
      if (type < cursor.targetType) {
        where.push(`${deletedAt} < ?`)
        params.push(cursor.deletedAt)
      } else {
        where.push(`(${deletedAt} < ? OR (${deletedAt} = ?${type === cursor.targetType ? ` AND ${alias}.id < ?` : ''}))`)
        params.push(cursor.deletedAt, cursor.deletedAt)
        if (type === cursor.targetType) params.push(cursor.targetId)
      }
    }
    const typeSearchText = `${typeLabel} ${type}`
    if (searchTerm && !typeSearchText.includes(searchTerm)) {
      where.push(`LOWER(CONCAT('${typeSearchText} ', ${alias}.id, ' ', COALESCE(${label}, ''), ' ', COALESCE(${summary}, ''), ' ', COALESCE(${alias}.deleted_by, ''), ' ', ${dateLabel})) LIKE ? ESCAPE '='`)
      params.push(`%${searchTerm.replace(/[=%_]/g, (character) => `=${character}`)}%`)
    }
    return `SELECT * FROM (
      SELECT '${type}' AS target_type, ${alias}.id AS target_id, ${label} AS label,
        ${summary} AS summary, ${alias}.deleted_by, ${dateLabel} AS deleted_at
      FROM ${from} WHERE ${where.join(' AND ')}
      ORDER BY ${deletedAt} DESC, ${alias}.id DESC LIMIT ${candidateLimit}
    ) ${type}_entries`
  })
  const [rows] = await conn.query(`SELECT * FROM (${branches.join(' UNION ALL ')}) recycle_entries
    ORDER BY deleted_at DESC, target_type ASC, target_id DESC LIMIT ${candidateLimit}`, params)
  const hasMore = paged && rows.length > limit
  const items = rows.slice(0, limit).map((row) => ({
    targetType: row.target_type,
    targetId: Number(row.target_id),
    label: row.label ?? '',
    summary: row.summary ?? '',
    deletedBy: row.deleted_by ?? null,
    deletedAt: row.deleted_at,
  }))
  if (!paged) return items
  const last = items.at(-1)
  const nextCursor = hasMore && last ? Buffer.from(JSON.stringify({
    filterKey, deletedAt: last.deletedAt, targetType: last.targetType, targetId: last.targetId,
  })).toString('base64url') : null
  return { items, hasMore, nextCursor }
}

export async function restoreRecycleEntry(conn, targetType, targetId) {
  const id = Number(targetId)
  if (!id) throw new Error('回收站条目不存在')
  if (targetType === 'material_group') return restoreMaterialGroupTree(conn, id)
  if (targetType === 'material_item') {
    const [rows] = await conn.execute('SELECT group_id FROM material_items WHERE id = ?', [id])
    if (rows[0]?.group_id) await restoreMaterialGroupTree(conn, Number(rows[0].group_id))
    return restoreRows(conn, 'material_items', [id])
  }
  if (targetType === 'quote_group') {
    const restoredCount = await restoreRows(conn, 'quote_groups', [id])
    if (restoredCount) await syncQuoteGroupTags(conn, id)
    return restoredCount
  }
  if (targetType === 'quote_item') {
    const [rows] = await conn.execute('SELECT group_id FROM quote_items WHERE id = ?', [id])
    const groupId = Number(rows[0]?.group_id)
    const restoredGroupCount = groupId ? await restoreRows(conn, 'quote_groups', [groupId]) : 0
    const restoredCount = await restoreRows(conn, 'quote_items', [id], { incrementRevision: true })
    if (restoredCount) {
      if (restoredGroupCount) await syncQuoteGroupTags(conn, groupId)
      else await syncQuoteItemsTags(conn, [id])
    }
    return restoredCount
  }
  if (targetType === 'history') return restoreRows(conn, 'generation_history', [id])
  if (targetType === 'background_asset') return restoreRows(conn, 'background_assets', [id])
  throw new Error('不支持的回收站类型')
}