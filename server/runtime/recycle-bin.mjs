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

export async function loadRecycleBin(conn, limit = 80) {
  const safeLimit = boundedPositiveInteger(limit, 80, 200)
  const [rows] = await conn.query(
    `
    SELECT * FROM (
      SELECT * FROM (
        SELECT 'material_group' AS target_type, g.id AS target_id, g.name AS label,
          CONCAT(COUNT(i.id), ' 条素材') AS summary, g.deleted_by,
          DATE_FORMAT(g.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
        FROM material_groups g
        LEFT JOIN material_items i ON i.group_id = g.id
        WHERE g.deleted_at IS NOT NULL
        GROUP BY g.id, g.name, g.deleted_by, g.deleted_at
        ORDER BY g.deleted_at DESC
        LIMIT ${safeLimit}
      ) material_group_entries
      UNION ALL
      SELECT * FROM (
        SELECT 'material_item' AS target_type, i.id AS target_id,
          COALESCE(i.title, SUBSTRING(i.value, 1, 80), '素材') AS label,
          g.name AS summary, i.deleted_by,
          DATE_FORMAT(i.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
        FROM material_items i
        LEFT JOIN material_groups g ON g.id = i.group_id
        WHERE i.deleted_at IS NOT NULL
        ORDER BY i.deleted_at DESC
        LIMIT ${safeLimit}
      ) material_item_entries
      UNION ALL
      SELECT * FROM (
        SELECT 'quote_group' AS target_type, g.id AS target_id, g.name AS label,
          CONCAT(COUNT(i.id), ' 条语录') AS summary, g.deleted_by,
          DATE_FORMAT(g.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
        FROM quote_groups g
        LEFT JOIN quote_items i ON i.group_id = g.id
        WHERE g.deleted_at IS NOT NULL
        GROUP BY g.id, g.name, g.deleted_by, g.deleted_at
        ORDER BY g.deleted_at DESC
        LIMIT ${safeLimit}
      ) quote_group_entries
      UNION ALL
      SELECT * FROM (
        SELECT 'quote_item' AS target_type, q.id AS target_id, SUBSTRING(q.value, 1, 80) AS label,
          g.name AS summary, q.deleted_by,
          DATE_FORMAT(q.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
        FROM quote_items q
        LEFT JOIN quote_groups g ON g.id = q.group_id
        WHERE q.deleted_at IS NOT NULL
        ORDER BY q.deleted_at DESC
        LIMIT ${safeLimit}
      ) quote_item_entries
      UNION ALL
      SELECT * FROM (
        SELECT 'history' AS target_type, h.id AS target_id,
          COALESCE(h.source_label, g.name, '历史记录') AS label,
          CONCAT(h.count_requested, ' 条 · ', DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s')) AS summary,
          h.deleted_by,
          DATE_FORMAT(h.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
        FROM generation_history h
        LEFT JOIN material_groups g ON g.id = h.group_id
        WHERE h.deleted_at IS NOT NULL
        ORDER BY h.deleted_at DESC
        LIMIT ${safeLimit}
      ) history_entries
      UNION ALL
      SELECT * FROM (
        SELECT 'background_asset' AS target_type, b.id AS target_id,
          COALESCE(b.title, b.file_name, '背景图片') AS label,
          CONCAT('背景图库 · ', COALESCE(b.motion_preset, 'soft')) AS summary,
          b.deleted_by,
          DATE_FORMAT(b.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
        FROM background_assets b
        WHERE b.deleted_at IS NOT NULL
        ORDER BY b.deleted_at DESC
        LIMIT ${safeLimit}
      ) background_entries
    ) recycle_entries
    ORDER BY deleted_at DESC
    LIMIT ${safeLimit}
    `,
  )
  return rows.map((row) => ({
    targetType: row.target_type,
    targetId: Number(row.target_id),
    label: row.label ?? '',
    summary: row.summary ?? '',
    deletedBy: row.deleted_by ?? null,
    deletedAt: row.deleted_at,
  }))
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