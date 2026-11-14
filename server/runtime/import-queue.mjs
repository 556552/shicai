import os from 'node:os'
import { errorMessage } from '../utils/errors.mjs'
import { boundedPositiveInteger, readNumberEnv } from '../utils/numbers.mjs'
import { withConfiguredConn } from './schema.mjs'
import { loadImportSession } from './import-staging.mjs'

let importQueueRunning = false
const IMPORT_QUEUE_STALE_SECONDS = 30 * 60
const IMPORT_QUEUE_BATCH_LIMIT = readNumberEnv('RTS_IMPORT_QUEUE_BATCH_LIMIT', 80, { integer: true, min: 1, max: 1000 })
const IMPORT_QUEUE_BATCH_MAX_BYTES = readNumberEnv('RTS_IMPORT_QUEUE_BATCH_MAX_BYTES', 48 * 1024 * 1024, { integer: true, min: 1024 * 1024, max: 1024 * 1024 * 1024 })
const IMPORT_QUEUE_HEARTBEAT_MS = readNumberEnv('RTS_IMPORT_QUEUE_HEARTBEAT_MS', 10_000, { integer: true, min: 1000, max: 60_000 })
const IMPORT_QUEUE_MAX_RETRIES = readNumberEnv('RTS_IMPORT_QUEUE_MAX_RETRIES', 5, { integer: true, min: 0, max: 20 })
const IMPORT_QUEUE_RETRY_BASE_MS = readNumberEnv('RTS_IMPORT_QUEUE_RETRY_BASE_MS', 5000, { integer: true, min: 1000, max: 10 * 60_000 })
const IMPORT_QUEUE_RETRY_MAX_MS = readNumberEnv('RTS_IMPORT_QUEUE_RETRY_MAX_MS', 10 * 60_000, { integer: true, min: 1000, max: 60 * 60_000 })
let knownImportFailuresRecovered = false
let lastStaleImportRecoveryAt = 0
const importQueueWorkerHost = os.hostname().replace(/[^A-Za-z0-9_.-]/g, '_')
const importQueueWorkerId = `lan-${importQueueWorkerHost}-${process.pid}`.slice(0, 80)
const transientImportErrorCodes = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'EPIPE',
  'ETIMEDOUT',
  'PROTOCOL_CONNECTION_LOST',
  'ER_LOCK_DEADLOCK',
  'ER_LOCK_WAIT_TIMEOUT',
  'SQLITE_BUSY',
  'SQLITE_LOCKED',
])

function importWorkerLockPid(lockLabel) {
  const label = `${lockLabel ?? ''}`.trim()
  const legacyMatch = /^lan-(\d+)$/.exec(label)
  if (legacyMatch) return Number(legacyMatch[1])
  const hostMatch = /^lan-(.*)-(\d+)$/.exec(label)
  if (!hostMatch || hostMatch[1] !== importQueueWorkerHost) return 0
  return Number(hostMatch[2])
}

function processIsRunning(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

function isDeadLocalImportWorker(lockLabel) {
  const pid = importWorkerLockPid(lockLabel)
  return Boolean(pid && pid !== process.pid && !processIsRunning(pid))
}

function shouldRecoverImportWorker(lockLabel, currentWorkerId = importQueueWorkerId) {
  return lockLabel === currentWorkerId || isDeadLocalImportWorker(lockLabel)
}

async function completeImportSessionIfIdle(conn, sessionId, workerId = '') {
  const lockFilter = workerId ? ' AND s.locked_by = ?' : ''
  const params = workerId ? [sessionId, workerId] : [sessionId]
  const [result] = await conn.execute(
    `UPDATE import_sessions s
     SET status = CASE
           WHEN EXISTS (
             SELECT 1 FROM import_items failed
             WHERE failed.session_id = s.id AND failed.status = 'failed'
           ) THEN 'failed'
           ELSE 'completed'
         END,
         failed_count = (
           SELECT COUNT(*) FROM import_items failed
           WHERE failed.session_id = s.id AND failed.status = 'failed'
         ),
         error_message = CASE
           WHEN EXISTS (
             SELECT 1 FROM import_items failed
             WHERE failed.session_id = s.id AND failed.status = 'failed'
           ) THEN COALESCE(error_message, '部分导入项失败，可在任务报告中单独重试')
           ELSE NULL
         END,
         locked_by = NULL,
         locked_at = NULL,
         heartbeat_at = NULL,
         completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP)
     WHERE s.id = ?
       AND s.status = 'running'
       ${lockFilter}
       AND NOT EXISTS (
         SELECT 1
         FROM import_items ii
         WHERE ii.session_id = s.id
           AND ii.status IN ('draft', 'rendered', 'compressed', 'uploaded')
       )`,
    params,
  )
  return Number(result.affectedRows ?? 0) > 0
}

function importQueueFailurePolicy(error, retryCount = 0) {
  const code = `${error?.code ?? error?.cause?.code ?? ''}`.trim().toUpperCase()
  const message = errorMessage(error)
  const transient = transientImportErrorCodes.has(code) || /(?:连接中断|连接超时|数据库暂时不可用|deadlock|lock wait timeout|database is locked|socket hang up)/i.test(message)
  const nextRetryCount = Math.max(0, Number(retryCount) || 0) + 1
  const retryable = transient && nextRetryCount <= IMPORT_QUEUE_MAX_RETRIES
  const delayMs = retryable
    ? Math.min(IMPORT_QUEUE_RETRY_MAX_MS, IMPORT_QUEUE_RETRY_BASE_MS * (2 ** Math.max(0, nextRetryCount - 1)))
    : 0
  return { retryable, nextRetryCount, delayMs, code, message }
}

async function failRunningImportSession(conn, sessionId, error, workerId = '') {
  const message = errorMessage(error).slice(0, 2000) || '后台导入队列执行失败'
  const lockFilter = workerId ? ' AND locked_by = ?' : ''
  const lockParams = workerId ? [workerId] : []
  const [rows] = await conn.execute(
    `SELECT retry_count FROM import_sessions WHERE id = ? AND status = 'running'${lockFilter} LIMIT 1`,
    [sessionId, ...lockParams],
  )
  if (!rows.length) return { retryable: false, ignored: true }
  const policy = importQueueFailurePolicy(error, rows[0]?.retry_count)
  const nextRetryAt = policy.retryable
    ? new Date(Date.now() + policy.delayMs).toISOString().slice(0, 19).replace('T', ' ')
    : null
  await conn.execute(
    `UPDATE import_sessions
     SET status = ?,
         error_message = ?,
         locked_by = NULL,
         locked_at = NULL,
         heartbeat_at = NULL,
         next_retry_at = ?,
         completed_at = CASE WHEN ? = 'failed' THEN CURRENT_TIMESTAMP ELSE NULL END,
         retry_count = ?
     WHERE id = ? AND status = 'running'${lockFilter}`,
    [policy.retryable ? 'queued' : 'failed', message, nextRetryAt, policy.retryable ? 'queued' : 'failed', policy.nextRetryCount, sessionId, ...lockParams],
  )
  return { ...policy, nextRetryAt }
}

async function heartbeatImportSession(sessionId, workerId) {
  return withConfiguredConn(async (conn) => {
    const [result] = await conn.execute(
      "UPDATE import_sessions SET heartbeat_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'running' AND locked_by = ?",
      [sessionId, workerId],
    )
    return Number(result.affectedRows ?? 0) > 0
  })
}

async function withImportHeartbeat(session, task) {
  let heartbeatRunning = false
  const beat = async () => {
    if (heartbeatRunning) return
    heartbeatRunning = true
    try {
      await heartbeatImportSession(session.id, session.workerId)
    } catch (error) {
      console.warn(`[import-queue] 心跳更新失败：${errorMessage(error)}`)
    } finally {
      heartbeatRunning = false
    }
  }
  await beat()
  const timer = setInterval(() => void beat(), IMPORT_QUEUE_HEARTBEAT_MS)
  timer.unref?.()
  try {
    return await task()
  } finally {
    clearInterval(timer)
  }
}

async function claimQueuedImportSession() {
  return withConfiguredConn(async (conn) => {
    const workerId = importQueueWorkerId
    await recoverImportQueueIfDue(conn)
    const [rows] = await conn.execute(
      `SELECT id, session_key, target_group_id
       FROM import_sessions
       WHERE status = 'queued'
         AND deleted_at IS NULL
         AND pause_requested = 0
         AND cancel_requested = 0
         AND (next_retry_at IS NULL OR next_retry_at <= CURRENT_TIMESTAMP)
       ORDER BY priority DESC, updated_at ASC, id ASC
       LIMIT 1`,
    )
    const row = rows[0]
    if (!row) return null
    const [result] = await conn.execute(
      `UPDATE import_sessions
       SET status = 'running',
           locked_by = ?,
           locked_at = CURRENT_TIMESTAMP,
           heartbeat_at = CURRENT_TIMESTAMP,
           started_at = COALESCE(started_at, CURRENT_TIMESTAMP)
       WHERE id = ? AND status = 'queued' AND deleted_at IS NULL
         AND pause_requested = 0 AND cancel_requested = 0
         AND (next_retry_at IS NULL OR next_retry_at <= CURRENT_TIMESTAMP)`,
      [workerId, row.id],
    )
    if (!Number(result.affectedRows ?? 0)) return null
    return {
      id: Number(row.id),
      sessionKey: row.session_key,
      targetGroupId: row.target_group_id ? Number(row.target_group_id) : null,
      workerId,
    }
  })
}

async function recoverImportQueueIfDue(conn, now = Date.now()) {
  if (!knownImportFailuresRecovered) {
    await recoverKnownImportFailures(conn)
    knownImportFailuresRecovered = true
  }
  // 中文注释：故障恢复是低频维护，不应成为每次队列 claim 的固定成本。
  if (now - lastStaleImportRecoveryAt < 60_000) return
  await recoverStaleImportSessions(conn)
  lastStaleImportRecoveryAt = now
}

async function recoverKnownImportFailures(conn) {
  const [rows] = await conn.execute(
    `SELECT s.id
     FROM import_sessions s
     WHERE s.status = 'failed'
       AND s.deleted_at IS NULL
       AND s.error_message LIKE ?
       AND EXISTS (
         SELECT 1 FROM import_items ii
         WHERE ii.session_id = s.id
           AND ii.status IN ('draft', 'rendered', 'compressed', 'uploaded')
       )
       AND NOT EXISTS (
         SELECT 1 FROM import_audit_logs al
         WHERE al.session_id = s.id
           AND al.action = 'auto_recover_known_failure'
       )`,
    ['%normalizeClientRequestId is not a function%'],
  )
  let recoveredCount = 0
  for (const row of rows) {
    const sessionId = Number(row.id)
    if (!sessionId) continue
    await conn.beginTransaction()
    try {
      const [result] = await conn.execute(
        `UPDATE import_sessions
         SET status = 'queued',
             error_message = '检测到旧版本导入错误，升级后已自动恢复排队',
             locked_by = NULL,
             locked_at = NULL,
             heartbeat_at = NULL,
             next_retry_at = NULL,
             completed_at = NULL,
             pause_requested = 0,
             cancel_requested = 0
         WHERE id = ? AND status = 'failed'`,
        [sessionId],
      )
      if (Number(result.affectedRows ?? 0)) {
        await conn.execute(
          `INSERT INTO import_audit_logs
            (session_id, actor_label, action, from_status, to_status, payload_json)
           VALUES (?, 'import-queue', 'auto_recover_known_failure', 'failed', 'queued', ?)`,
          [sessionId, JSON.stringify({ reason: 'normalizeClientRequestId dependency missing' })],
        )
        recoveredCount += 1
      }
      await conn.commit()
    } catch (error) {
      await conn.rollback().catch(() => undefined)
      throw error
    }
  }
  return recoveredCount
}

async function recoverStaleImportSessions(conn) {
  await conn.execute(
    `UPDATE import_sessions
     SET status = CASE WHEN retry_count < ? THEN 'queued' ELSE 'failed' END,
         locked_by = NULL,
         locked_at = NULL,
         heartbeat_at = NULL,
         error_message = CASE
           WHEN retry_count < ? THEN '导入队列心跳超时，已自动恢复排队'
           ELSE '导入队列心跳超时，已达到最大重试次数'
         END,
         next_retry_at = NULL,
         completed_at = CASE WHEN retry_count < ? THEN NULL ELSE CURRENT_TIMESTAMP END,
         retry_count = retry_count + 1
     WHERE status = 'running'
       AND COALESCE(heartbeat_at, locked_at, updated_at) < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? SECOND)`,
    [IMPORT_QUEUE_MAX_RETRIES, IMPORT_QUEUE_MAX_RETRIES, IMPORT_QUEUE_MAX_RETRIES, IMPORT_QUEUE_STALE_SECONDS],
  )
  const [rows] = await conn.query(
    `SELECT id, locked_by
     FROM import_sessions
     WHERE status = 'running'
       AND locked_by LIKE 'lan-%'
       AND pause_requested = 0
       AND cancel_requested = 0`,
  )
  const staleLocalIds = rows
    .filter((row) => shouldRecoverImportWorker(row.locked_by))
    .map((row) => Number(row.id))
    .filter(Boolean)
  if (!staleLocalIds.length) return
  await conn.query(
    `UPDATE import_sessions
     SET status = CASE WHEN retry_count < ? THEN 'queued' ELSE 'failed' END,
         locked_by = NULL,
         locked_at = NULL,
         heartbeat_at = NULL,
         error_message = CASE
           WHEN retry_count < ? THEN '导入队列执行中断，已自动恢复排队'
           ELSE '导入队列执行中断，已达到最大重试次数'
         END,
         next_retry_at = NULL,
         completed_at = CASE WHEN retry_count < ? THEN NULL ELSE CURRENT_TIMESTAMP END,
         retry_count = retry_count + 1
     WHERE id IN (${staleLocalIds.map(
       () => '?').join(',')})
       AND status = 'running'`,
    [IMPORT_QUEUE_MAX_RETRIES, IMPORT_QUEUE_MAX_RETRIES, IMPORT_QUEUE_MAX_RETRIES, ...staleLocalIds],
  )
}

async function nextQueuedImportBatch(sessionId, workerId, limit = 80) {
  return withConfiguredConn(async (conn) => {
    const batchLimit = boundedPositiveInteger(limit, IMPORT_QUEUE_BATCH_LIMIT, 1000)
    const session = await loadImportSession(conn, sessionId)
    if (session.status !== 'running' || session.lockedBy !== workerId) return null
    const [controlRows] = await conn.execute(
      'SELECT pause_requested, cancel_requested FROM import_sessions WHERE id = ? LIMIT 1',
      [sessionId],
    )
    const controls = controlRows[0] ?? {}
    // SELECT 之后其他实例可能已接管或撤销控制请求，状态写入必须再次核对租约与控制位。
    if (Number(controls.cancel_requested ?? 0)) {
      await conn.execute(
        `UPDATE import_sessions SET status = 'cancelled', locked_by = NULL, locked_at = NULL,
           heartbeat_at = NULL, completed_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'running' AND locked_by = ? AND cancel_requested <> 0`,
        [sessionId, workerId],
      )
      return null
    }
    if (Number(controls.pause_requested ?? 0)) {
      await conn.execute(
        `UPDATE import_sessions SET status = 'paused', locked_by = NULL, locked_at = NULL, heartbeat_at = NULL
         WHERE id = ? AND status = 'running' AND locked_by = ? AND pause_requested <> 0 AND cancel_requested = 0`,
        [sessionId, workerId],
      )
      return null
    }
    const [heartbeatResult] = await conn.execute(
      "UPDATE import_sessions SET heartbeat_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'running' AND locked_by = ?",
      [sessionId, workerId],
    )
    if (!Number(heartbeatResult.affectedRows ?? 0)) {
      const [leaseRows] = await conn.execute(
        "SELECT id FROM import_sessions WHERE id = ? AND status = 'running' AND locked_by = ? LIMIT 1",
        [sessionId, workerId],
      )
      if (!leaseRows.length) return null
    }
    const [rows] = await conn.execute(
      `SELECT ii.client_item_id,
              ii.compressed_size,
              1024
                + OCTET_LENGTH(COALESCE(ii.item_type, ''))
                + OCTET_LENGTH(COALESCE(ii.title, ''))
                + OCTET_LENGTH(COALESCE(ii.text_preview, ''))
                + OCTET_LENGTH(COALESCE(ii.text_content, ''))
                + OCTET_LENGTH(COALESCE(ii.tags_json, ''))
                + OCTET_LENGTH(COALESCE(ii.source_meta_json, ''))
                + OCTET_LENGTH(COALESCE(ii.source_artifact_json, ''))
                + OCTET_LENGTH(COALESCE(ii.staging_file_path, ''))
                + OCTET_LENGTH(COALESCE(ii.error_message, '')) AS payload_bytes,
              (SELECT COALESCE(SUM(ia.file_size), 0)
                      + COALESCE(SUM(ia.thumbnail_size), 0)
               FROM import_item_assets ia
               WHERE ia.session_id = ii.session_id
                 AND ia.client_item_id = ii.client_item_id) AS asset_bytes
       FROM import_items ii
       WHERE ii.session_id = ?
         AND ii.status IN ('draft', 'rendered', 'compressed', 'uploaded')
       ORDER BY ii.sort_order ASC, ii.id ASC
       LIMIT ${batchLimit}`,
      [sessionId],
    )
    if (!rows.length) await completeImportSessionIfIdle(conn, sessionId, workerId)
    return {
      session,
      clientItemIds: importBatchClientIds(rows),
    }
  })
}

function importBatchClientIds(rows, maxBytes = IMPORT_QUEUE_BATCH_MAX_BYTES) {
  const clientItemIds = []
  let batchBytes = 0
  for (const row of rows) {
    // 压缩正文和附件会同时留在内存里，预算必须相加，不能只取较大的一个。
    const itemBytes = Math.max(0, Number(row.payload_bytes ?? 0))
      + Math.max(0, Number(row.compressed_size ?? 0))
      + Math.max(0, Number(row.asset_bytes ?? 0))
    if (!Number.isSafeInteger(itemBytes) || itemBytes > maxBytes) {
      const error = new Error(`导入条目 ${row.client_item_id ?? ''} 超过单批字节预算，请缩小正文、源工件或图片后重试`)
      error.code = 'IMPORT_ITEM_BATCH_TOO_LARGE'
      throw error
    }
    if (clientItemIds.length && batchBytes + itemBytes > maxBytes) break
    clientItemIds.push(row.client_item_id)
    batchBytes += itemBytes
  }
  return clientItemIds
}

async function commitQueuedImportSession(session, commands) {
  return withImportHeartbeat(session, async () => {
    while (true) {
      const batch = await nextQueuedImportBatch(session.id, session.workerId, IMPORT_QUEUE_BATCH_LIMIT)
      if (!batch?.clientItemIds.length) return
      const result = await commands.commit_import_session({
        sessionId: session.id,
        clientItemIds: batch.clientItemIds,
        defaultGroupId: batch.session.targetGroupId,
        requestId: `${batch.session.sessionKey}-commit`,
        autoDeduplicate: true,
        _queueWorkerId: session.workerId,
      })
      if (result.failedItems?.length) return
    }
  })
}

async function runImportQueueOnce(commands) {
  if (importQueueRunning) return false
  importQueueRunning = true
  let session = null
  try {
    session = await claimQueuedImportSession()
    if (!session) return false
    await commitQueuedImportSession(session, commands)
    return true
  } catch (error) {
    if (session?.id) {
      await withConfiguredConn((conn) => failRunningImportSession(conn, session.id, error, session.workerId)).catch((statusError) => {
        console.error(`[import-queue] 无法记录失败状态：${errorMessage(statusError)}`)
      })
    }
    console.error(`[import-queue] ${errorMessage(error)}`)
    return Boolean(session)
  } finally {
    importQueueRunning = false
  }
}

export {
  claimQueuedImportSession,
  completeImportSessionIfIdle,
  failRunningImportSession,
  heartbeatImportSession,
  importBatchClientIds,
  importQueueFailurePolicy,
  recoverKnownImportFailures,
  recoverStaleImportSessions,
  shouldRecoverImportWorker,
  runImportQueueOnce,
}
