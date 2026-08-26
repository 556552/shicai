const ACTIVE_IMPORT_SESSION_STATUSES = "('pending', 'preparing', 'queued', 'running', 'paused', 'failed')"

/** 目标库删除或归档后，未完成导入不能继续停在「等待中」。 */
export async function cancelImportSessionsForUnavailableGroup(conn, groupId, reason) {
  const id = Number(groupId)
  if (!Number.isInteger(id) || id <= 0) return 0
  const message = `${reason}`.trim().slice(0, 500) || '目标素材库已不可用'
  const [sessionRows] = await conn.query(
    `SELECT id FROM import_sessions
     WHERE deleted_at IS NULL
       AND status IN ${ACTIVE_IMPORT_SESSION_STATUSES}
       AND (
         target_group_id = ?
         OR id IN (
           SELECT session_id FROM import_items
           WHERE target_group_id = ? AND status NOT IN ('saved', 'skipped')
         )
       )`,
    [id, id],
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
         AND (target_group_id = ? OR session_id IN (${placeholders}))`,
      [message, id, ...sessionIds],
    )
    return sessionIds.length
  }
  const [itemResult] = await conn.execute(
    `UPDATE import_items
     SET status = 'failed', error_message = ?
     WHERE target_group_id = ? AND status NOT IN ('saved', 'skipped')`,
    [message, id],
  )
  return Number(itemResult?.affectedRows ?? 0) > 0 ? 1 : 0
}
