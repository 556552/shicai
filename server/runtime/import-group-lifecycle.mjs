import { materialLeafGroupSql } from './material-hierarchy.mjs'
const ACTIVE_IMPORT_SESSION_STATUSES = "('pending', 'preparing', 'queued', 'running', 'paused', 'failed')"

/** 目标库删除或归档后，未完成导入不能继续停在「等待中」。 */
export async function cancelImportSessionsForUnavailableGroup(conn, groupId, reason) {
  const ids = [...new Set((Array.isArray(groupId) ? groupId : [groupId]).map(Number).filter((id) => Number.isInteger(id) && id > 0))]
  if (!ids.length) return 0
  const targets = ids.map(() => '?').join(',')
  const message = `${reason}`.trim().slice(0, 500) || '目标素材库已不可用'
  const [sessionRows] = await conn.query(
    `SELECT id FROM import_sessions
     WHERE deleted_at IS NULL
       AND status IN ${ACTIVE_IMPORT_SESSION_STATUSES}
       AND (
         target_group_id IN (${targets})
         OR id IN (
           SELECT session_id FROM import_items
           WHERE target_group_id IN (${targets}) AND status NOT IN ('saved', 'skipped')
         )
       )`,
    [...ids, ...ids],
  )
  const sessionIds = [...new Set(sessionRows.map((row) => Number(row.id)).filter((value) => value > 0))]
  if (sessionIds.length) {
    const placeholders = sessionIds.map(() => '?').join(',')
    await conn.execute(
      `UPDATE import_sessions
       SET status = 'cancelled',
           cancel_requested = 1,
           error_message = ?,
           locked_by = NULL,
           locked_at = NULL,
           heartbeat_at = NULL,
           completed_at = CURRENT_TIMESTAMP
       WHERE id IN (${placeholders})
         AND status IN ${ACTIVE_IMPORT_SESSION_STATUSES}`,
      [message, ...sessionIds],
    )
    await conn.execute(
      `UPDATE import_items
       SET status = 'failed', error_message = ?
       WHERE status NOT IN ('saved', 'skipped')
         AND (target_group_id IN (${targets}) OR session_id IN (${placeholders}))`,
      [message, ...ids, ...sessionIds],
    )
    return sessionIds.length
  }
  const [itemResult] = await conn.execute(
    `UPDATE import_items
     SET status = 'failed', error_message = ?
     WHERE target_group_id IN (${targets}) AND status NOT IN ('saved', 'skipped')`,
    [message, ...ids],
  )
  return Number(itemResult?.affectedRows ?? 0) > 0 ? 1 : 0
}

/** 列表/启动时收口目标库已删除或归档、写路径没赶上的未完成导入。 */
export async function reconcileImportSessionsForUnavailableGroups(conn) {
  const [rows] = await conn.query(
    `SELECT
       s.id,
       s.target_group_id,
       g.id AS group_id,
       g.deleted_at AS group_deleted_at,
       g.archived AS group_archived
     FROM import_sessions s
     LEFT JOIN material_groups g ON g.id = s.target_group_id
     WHERE s.deleted_at IS NULL
       AND s.status IN ${ACTIVE_IMPORT_SESSION_STATUSES}
       AND (
         s.target_group_id IS NULL
         OR g.id IS NULL
         OR g.deleted_at IS NOT NULL
         OR NOT (${materialLeafGroupSql()})
       )`,
  )
  if (!rows.length) return 0
  let cancelled = 0
  const seenGroupIds = new Set()
  const orphanIds = []
  for (const row of rows) {
    const groupId = Number(row.target_group_id)
    if (!Number.isInteger(groupId) || groupId <= 0) {
      const sessionId = Number(row.id)
      if (Number.isInteger(sessionId) && sessionId > 0) orphanIds.push(sessionId)
      continue
    }
    if (seenGroupIds.has(groupId)) continue
    seenGroupIds.add(groupId)
    const reason = Number(row.group_archived) === 1 ? '目标素材库已归档' : '目标素材库已删除'
    cancelled += await cancelImportSessionsForUnavailableGroup(conn, groupId, reason)
  }
  if (orphanIds.length) {
    const message = '目标素材库已不可用'
    const placeholders = orphanIds.map(() => '?').join(',')
    await conn.execute(
      `UPDATE import_sessions
       SET status = 'cancelled',
           cancel_requested = 1,
           error_message = ?,
           locked_by = NULL,
           locked_at = NULL,
           heartbeat_at = NULL,
           completed_at = CURRENT_TIMESTAMP
       WHERE id IN (${placeholders})
         AND status IN ${ACTIVE_IMPORT_SESSION_STATUSES}`,
      [message, ...orphanIds],
    )
    await conn.execute(
      `UPDATE import_items
       SET status = 'failed', error_message = ?
       WHERE status NOT IN ('saved', 'skipped')
         AND session_id IN (${placeholders})`,
      [message, ...orphanIds],
    )
    cancelled += orphanIds.length
  }
  return cancelled
}