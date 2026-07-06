import os from 'node:os'
import { errorMessage } from '../utils/errors.mjs'
import { boundedPositiveInteger, readNumberEnv } from '../utils/numbers.mjs'
import { withConfiguredConn } from './schema.mjs'
import { loadImportSession } from './import-staging.mjs'

let importQueueRunning = false
const IMPORT_QUEUE_STALE_SECONDS = 30 * 60
const IMPORT_QUEUE_BATCH_LIMIT = readNumberEnv('RTS_IMPORT_QUEUE_BATCH_LIMIT', 80, { integer: true, min: 1, max: 1000 })
const importQueueWorkerHost = os.hostname().replace(/[^A-Za-z0-9_.-]/g, '_')
const importQueueWorkerId = `lan-${importQueueWorkerHost}-${process.pid}`.slice(0, 80)

// 中文注释：是什么：importWorkerLockPid 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importWorkerLockPid 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function importWorkerLockPid(lockLabel) {
  const label = `${lockLabel ?? ''}`.trim()
  const legacyMatch = /^lan-(\d+)$/.exec(label)
  if (legacyMatch) return Number(legacyMatch[1])
  const hostMatch = /^lan-(.*)-(\d+)$/.exec(label)
  if (!hostMatch || hostMatch[1] !== importQueueWorkerHost) return 0
  return Number(hostMatch[2])
}

// 中文注释：是什么：processIsRunning 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 processIsRunning 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function processIsRunning(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

// 中文注释：是什么：isDeadLocalImportWorker 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isDeadLocalImportWorker 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isDeadLocalImportWorker(lockLabel) {
  const pid = importWorkerLockPid(lockLabel)
  return Boolean(pid && pid !== process.pid && !processIsRunning(pid))
}

// 中文注释：是什么：claimQueuedImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 claimQueuedImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function claimQueuedImportSession() {
  // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return withConfiguredConn(async (conn) => {
    const workerId = importQueueWorkerId
    await recoverStaleImportSessions(conn)
    const [rows] = await conn.execute(
      `SELECT id, session_key, target_group_id
       FROM import_sessions
       WHERE status = 'queued'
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
       WHERE id = ? AND status = 'queued'`,
      [workerId, row.id],
    )
    if (!Number(result.affectedRows ?? 0)) return null
    return {
      id: Number(row.id),
      sessionKey: row.session_key,
      targetGroupId: row.target_group_id ? Number(row.target_group_id) : null,
    }
  })
}

// 中文注释：是什么：recoverStaleImportSessions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 recoverStaleImportSessions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function recoverStaleImportSessions(conn) {
  await conn.execute(
    `UPDATE import_sessions
     SET status = 'queued',
         locked_by = NULL,
         locked_at = NULL,
         heartbeat_at = NULL,
         error_message = '导入队列心跳超时，已自动恢复排队',
         retry_count = retry_count + 1
     WHERE status = 'running'
       AND (
         (heartbeat_at IS NOT NULL AND heartbeat_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? SECOND))
         OR (heartbeat_at IS NULL AND locked_at IS NOT NULL AND locked_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? SECOND))
       )`,
    [IMPORT_QUEUE_STALE_SECONDS, IMPORT_QUEUE_STALE_SECONDS],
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
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((row) => isDeadLocalImportWorker(row.locked_by))
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((row) => Number(row.id))
    .filter(Boolean)
  if (!staleLocalIds.length) return
  await conn.query(
    `UPDATE import_sessions
     SET status = 'queued',
         locked_by = NULL,
         locked_at = NULL,
         heartbeat_at = NULL,
         error_message = '导入队列进程已重启，已自动恢复排队',
         retry_count = retry_count + 1
     WHERE id IN (${staleLocalIds.map(
       /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
       () => '?').join(',')})
       AND status = 'running'`,
    staleLocalIds,
  )
}

// 中文注释：是什么：nextQueuedImportBatch 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 nextQueuedImportBatch 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function nextQueuedImportBatch(sessionId, limit = 80) {
  // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return withConfiguredConn(async (conn) => {
    const batchLimit = boundedPositiveInteger(limit, IMPORT_QUEUE_BATCH_LIMIT, 200)
    const session = await loadImportSession(conn, sessionId)
    const [controlRows] = await conn.execute(
      'SELECT pause_requested, cancel_requested FROM import_sessions WHERE id = ? LIMIT 1',
      [sessionId],
    )
    const controls = controlRows[0] ?? {}
    if (Number(controls.cancel_requested ?? 0)) {
      await conn.execute(
        "UPDATE import_sessions SET status = 'cancelled', locked_by = NULL, locked_at = NULL, completed_at = CURRENT_TIMESTAMP WHERE id = ?",
        [sessionId],
      )
      return null
    }
    if (Number(controls.pause_requested ?? 0)) {
      await conn.execute(
        "UPDATE import_sessions SET status = 'paused', locked_by = NULL, locked_at = NULL WHERE id = ?",
        [sessionId],
      )
      return null
    }
    await conn.execute('UPDATE import_sessions SET heartbeat_at = CURRENT_TIMESTAMP WHERE id = ?', [sessionId])
    const [rows] = await conn.execute(
      `SELECT client_item_id
       FROM import_items
       WHERE session_id = ?
         AND status NOT IN ('saved', 'skipped', 'rolled_back')
       ORDER BY sort_order ASC, id ASC
       LIMIT ${batchLimit}`,
      [sessionId],
    )
    return {
      session,
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      clientItemIds: rows.map((row) => row.client_item_id),
    }
  })
}

// 中文注释：是什么：commitQueuedImportSession 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 commitQueuedImportSession 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function commitQueuedImportSession(session, commands) {
  while (true) {
    const batch = await nextQueuedImportBatch(session.id, IMPORT_QUEUE_BATCH_LIMIT)
    if (!batch?.clientItemIds.length) return
    const result = await commands.commit_import_session({
      sessionId: session.id,
      clientItemIds: batch.clientItemIds,
      defaultGroupId: batch.session.targetGroupId,
      requestId: `${batch.session.sessionKey}-commit`,
      autoDeduplicate: true,
    })
    if (result.failedItems?.length) return
  }
}

// 中文注释：是什么：runImportQueueOnce 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 runImportQueueOnce 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function runImportQueueOnce(commands) {
  if (importQueueRunning) return
  importQueueRunning = true
  try {
    const session = await claimQueuedImportSession()
    if (!session) return
    await commitQueuedImportSession(session, commands)
  } catch (error) {
    console.error(`[import-queue] ${errorMessage(error)}`)
  } finally {
    importQueueRunning = false
  }
}

export {
  claimQueuedImportSession,
  recoverStaleImportSessions,
  runImportQueueOnce,
}
