import { restoreMaterialGroupTree } from './material-hierarchy.mjs'
import { parseJsonObject } from '../utils/json.mjs'
import { optionalLabel } from '../utils/names.mjs'
import { boundedPositiveInteger } from '../utils/numbers.mjs'
import { SQL_BATCH_SIZE, chunk } from '../utils/sql-batch.mjs'
import { uniquePositiveIds } from './material-helpers.mjs'
import { writeOperationJournal } from './operation-journal.mjs'
import { restoreRows, softDeleteRows } from './recycle-bin.mjs'
async function quoteGroupIdsForItems(conn, itemIds) {
  const groupIds = []
  for (const batch of chunk(uniquePositiveIds(itemIds), SQL_BATCH_SIZE)) {
    const [rows] = await conn.query(
      `SELECT DISTINCT group_id FROM quote_items
       WHERE id IN (${batch.map(() => '?').join(',')})`,
      batch,
    )
    groupIds.push(...rows.map((row) => Number(row.group_id)))
  }
  return uniquePositiveIds(groupIds)
}
// 中文注释：操作日志支持后端筛选，避免日志较多时前端只能过滤当前页。
export async function loadOperationJournal(conn, query = 30) {
  const options = typeof query === 'object' && query ? query : { limit: query }
  const safeLimit = boundedPositiveInteger(options.limit, 30, 200)
  const where = []
  const params = []
  const actorQuery = optionalLabel(options.actorQuery ?? options.actor_query)
  const targetType = optionalLabel(options.targetType ?? options.target_type)
  const action = optionalLabel(options.action)
  const status = optionalLabel(options.status)
  const reversible = typeof options.reversible === 'boolean' ? options.reversible : null
  const from = optionalLabel(options.from)
  const to = optionalLabel(options.to)
  if (actorQuery) {
    where.push('actor_label LIKE ?')
    params.push(`%${actorQuery}%`)
  }
  if (targetType && targetType !== 'all') {
    where.push('target_type = ?')
    params.push(targetType)
  }
  if (action && action !== 'all') {
    where.push('action = ?')
    params.push(action)
  }
  if (status && status !== 'all') {
    where.push('status = ?')
    params.push(status)
  }
  if (reversible !== null) {
    where.push('reversible = ?')
    params.push(reversible ? 1 : 0)
  }
  if (from) {
    where.push('created_at >= ?')
    params.push(from)
  }
  if (to) {
    where.push('created_at <= ?')
    params.push(to)
  }
  const [rows] = await conn.query(
    `SELECT id, operation_key, action, target_type, actor_label, reversible, status, summary,
       DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(undone_at, '%Y-%m-%d %H:%i:%s') AS undone_at
     FROM operation_journal
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY created_at DESC, id DESC
     LIMIT ${safeLimit}`,
    params,
  )
  return rows.map((row) => ({
    id: Number(row.id),
    operationKey: row.operation_key,
    action: row.action,
    targetType: row.target_type,
    actorLabel: row.actor_label,
    reversible: Number(row.reversible) !== 0,
    status: row.status,
    summary: row.summary,
    createdAt: row.created_at,
    undoneAt: row.undone_at,
  }))
}
export async function undoOperation(conn, operationId, actor, restoreBackupData, services = {}) {
  const [rows] = await conn.execute('SELECT * FROM operation_journal WHERE id = ? LIMIT 1', [operationId])
  const operation = rows[0]
  if (!operation) throw new Error('操作记录不存在')
  if (Number(operation.reversible) === 0) throw new Error('该操作不支持撤销')
  if (operation.status !== 'active') throw new Error('该操作已经处理过')
  const before = parseJsonObject(operation.before_json) ?? {}
  const after = parseJsonObject(operation.after_json) ?? {}
  if (operation.action === 'restore_backup') {
    if (!before.backup) throw new Error('恢复前快照缺失，无法回滚')
    const defaultGroupId = await restoreBackupData(conn, before.backup)
    await conn.execute(
      "UPDATE operation_journal SET status = 'undone', undone_at = CURRENT_TIMESTAMP WHERE id = ?",
      [operationId],
    )
    await writeOperationJournal(conn, {
      action: 'undo_restore_backup',
      targetType: 'backup',
      actorLabel: actor,
      reversible: false,
      summary: '已回滚备份恢复',
      payload: { operationId },
    })
    return { defaultGroupId, message: '已回滚备份恢复' }
  }
  await conn.beginTransaction()
  try {
    let message = '操作已撤销'
    if (['add_items', 'add_complex_items', 'commit_import_session'].includes(operation.action)) {
      const count = await softDeleteRows(conn, 'material_items', after.itemIds ?? [], actor)
      message = `已撤销新增素材 ${count} 条`
    } else if (operation.action === 'add_quotes') {
      const count = await softDeleteRows(conn, 'quote_items', after.itemIds ?? [], actor)
      message = `已撤销新增语录 ${count} 条`
    } else if (['delete_item', 'batch_delete_items', 'clear_group_items', 'rollback_import_session'].includes(operation.action)) {
      const count = await restoreRows(conn, 'material_items', before.itemIds ?? [])
      message = `已恢复素材 ${count} 条`
    } else if (operation.action === 'delete_group') {
      // 新日志只绑定明确的删除入口；缺失或多入口旧记录仍保留全部范围。
      const groupIds = uniquePositiveIds(before.groupIds ?? []), rootId = Array.isArray(before.groups) && before.groups.length === 1 ? Number(before.groups[0]?.id) : 0
      message = `已恢复素材库 ${await restoreMaterialGroupTree(conn, Number.isSafeInteger(rootId) && groupIds.includes(rootId) ? [rootId] : groupIds)} 个`
    } else if (operation.action === 'delete_quote_group') {
      const groupIds = before.groupIds ?? []
      const count = await restoreRows(conn, 'quote_groups', groupIds)
      if (count && services.syncQuoteGroupTags) {
        for (const groupId of groupIds) await services.syncQuoteGroupTags(conn, Number(groupId))
      }
      message = `已恢复语录库 ${count} 个`
    } else if (operation.action === 'delete_quote') {
      const itemIds = uniquePositiveIds(before.itemIds ?? [])
      const groupIds = await quoteGroupIdsForItems(conn, itemIds)
      const restoredGroupCount = await restoreRows(conn, 'quote_groups', groupIds)
      if (restoredGroupCount && services.syncQuoteGroupTags) {
        for (const groupId of groupIds) await services.syncQuoteGroupTags(conn, groupId)
      }
      const count = await restoreRows(conn, 'quote_items', itemIds, { incrementRevision: true })
      if (count && services.syncQuoteItemsTags) await services.syncQuoteItemsTags(conn, itemIds)
      message = `已恢复语录 ${count} 条`
    } else if (['delete_history', 'clear_history'].includes(operation.action)) {
      const count = await restoreRows(conn, 'generation_history', before.historyIds ?? [])
      message = `已恢复历史 ${count} 条`
    } else if (operation.action === 'delete_background_asset') {
      const count = await restoreRows(conn, 'background_assets', before.backgroundIds ?? [])
      message = `已恢复背景图片 ${count} 张`
    } else {
      throw new Error('该操作暂无撤销实现')
    }
    await conn.execute(
      "UPDATE operation_journal SET status = 'undone', undone_at = CURRENT_TIMESTAMP WHERE id = ?",
      [operationId],
    )
    await writeOperationJournal(conn, {
      action: `undo_${operation.action}`,
      targetType: operation.target_type,
      actorLabel: actor,
      reversible: false,
      summary: message,
      payload: { operationId },
    })
    await conn.commit()
    return { defaultGroupId: null, message }
  } catch (error) {
    await conn.rollback()
    throw error
  }
}
