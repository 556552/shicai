import os from 'node:os'
import { errorMessage } from '../utils/errors.mjs'
import {
  WEBHOOK_DELIVERY_BATCH_LIMIT,
  WEBHOOK_DELIVERY_MAX_ATTEMPTS,
  WEBHOOK_DELIVERY_RETENTION_DAYS,
  WEBHOOK_DELIVERY_RETRY_BASE_MS,
  WEBHOOK_DELIVERY_RETRY_MAX_MS,
  WEBHOOK_DELIVERY_STALE_MS,
} from './config.mjs'
import {
  createOpenWebhookDelivery,
  loadOpenCapabilitySettings,
  sendOpenWebhookDelivery,
  webhookAllowed,
} from './open-capabilities.mjs'
import { withConfiguredConn, withConfiguredReadConn } from './schema.mjs'

const WEBHOOK_CONTROL_COMMANDS = new Set([
  'load_open_capabilities',
  'load_webhook_deliveries',
  'retry_webhook_delivery',
  'save_open_capabilities',
  'test_open_webhook',
])
const workerHost = os.hostname().replace(/[^A-Za-z0-9_.-]/g, '_')
const webhookWorkerId = `webhook-${workerHost}-${process.pid}`.slice(0, 120)
let webhookDeliveryRunning = false
let lastCleanupAt = 0

function databaseTimestamp(value = Date.now()) {
  return new Date(value).toISOString().slice(0, 19).replace('T', ' ')
}

function publicTimestamp(value) {
  const text = `${value ?? ''}`.trim()
  if (!text) return null
  const timestamp = Date.parse(text.includes('T') ? text : `${text.replace(' ', 'T')}Z`)
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : text
}

function limitedError(error) {
  return errorMessage(error).slice(0, 2000) || 'Webhook 投递失败'
}

export function webhookRetryDelayMs(attempt, options = {}) {
  const baseMs = options.baseMs ?? WEBHOOK_DELIVERY_RETRY_BASE_MS
  const maxMs = options.maxMs ?? WEBHOOK_DELIVERY_RETRY_MAX_MS
  const exponent = Math.max(0, Math.min(30, Number(attempt) - 1))
  return Math.min(maxMs, baseMs * (2 ** exponent))
}

export function webhookDeliveryFailurePolicy({ attempt, maxAttempts, response, error }, options = {}) {
  const status = Number(response?.status ?? 0)
  const permanentError = Boolean(error?.webhookPermanent)
    || /(?:不允许重定向|本机或内网|主机不在允许列表|仅支持 HTTP\/HTTPS|不能包含用户名或密码)/.test(limitedError(error))
  const retryableStatus = !status || status === 408 || status === 425 || status === 429 || status >= 500
  const retryable = !permanentError && retryableStatus && attempt < maxAttempts
  return {
    retryable,
    deadLetter: !retryable,
    delayMs: retryable ? webhookRetryDelayMs(attempt, options) : 0,
  }
}

export async function enqueueOpenWebhook(command, payload) {
  if (WEBHOOK_CONTROL_COMMANDS.has(command)) return { ok: true, skipped: true }
  const settings = await loadOpenCapabilitySettings()
  if (!settings.webhook.enabled || !settings.webhook.url || !webhookAllowed(settings.webhook.events, command)) {
    return { ok: true, skipped: true }
  }
  const delivery = createOpenWebhookDelivery(settings, command, payload)
  await withConfiguredConn((conn) => conn.execute(
    `INSERT INTO webhook_deliveries
      (event_id, event_name, target_url, body_json, signature_version, signature, status,
       attempt_count, max_attempts, next_attempt_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, CURRENT_TIMESTAMP)`,
    [
      delivery.eventId,
      delivery.event,
      delivery.targetUrl,
      delivery.body,
      delivery.signatureVersion,
      delivery.signature || null,
      WEBHOOK_DELIVERY_MAX_ATTEMPTS,
    ],
  ))
  return { ok: true, queued: true, eventId: delivery.eventId }
}

export async function enqueueOpenWebhookAfterCommit(command, payload, options = {}) {
  const enqueue = options.enqueue ?? enqueueOpenWebhook
  try {
    return await enqueue(command, payload)
  } catch (error) {
    const message = limitedError(error)
    const enqueueError = new Error(`Webhook 事件入队失败（${command}）：${message}`, { cause: error })
    enqueueError.code = 'WEBHOOK_ENQUEUE_FAILED'
    try {
      if (typeof options.onError === 'function') await options.onError(enqueueError)
      else console.error(`[webhook-enqueue] command=${command} requestId=${payload?.requestId ?? ''} error=${message}`)
    } catch (reportError) {
      console.error(`[webhook-enqueue] 失败日志写入异常：${limitedError(reportError)}；原始错误：${message}`)
    }
    return { ok: false, queued: false, error: message }
  }
}

async function recoverStaleWebhookDeliveries(conn) {
  const staleSeconds = Math.max(1, Math.ceil(WEBHOOK_DELIVERY_STALE_MS / 1000))
  await conn.execute(
    `UPDATE webhook_delivery_attempts
     SET outcome = 'interrupted',
         completed_at = CURRENT_TIMESTAMP,
         error_message = '投递进程中断，已由租约恢复'
     WHERE outcome = 'processing'
       AND event_id IN (
         SELECT event_id FROM webhook_deliveries
         WHERE status = 'processing'
           AND locked_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? SECOND)
       )`,
    [staleSeconds],
  )
  await conn.execute(
    `UPDATE webhook_deliveries
     SET status = CASE WHEN attempt_count >= max_attempts THEN 'dead_letter' ELSE 'retry' END,
         next_attempt_at = CASE WHEN attempt_count >= max_attempts THEN NULL ELSE CURRENT_TIMESTAMP END,
         locked_by = NULL,
         locked_at = NULL,
         last_error = CASE
           WHEN attempt_count >= max_attempts THEN '上一次投递进程中断且已达到最大投递次数'
           ELSE '上一次投递进程中断，已恢复重试'
         END,
         dead_lettered_at = CASE WHEN attempt_count >= max_attempts THEN CURRENT_TIMESTAMP ELSE dead_lettered_at END
     WHERE status = 'processing'
       AND locked_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? SECOND)`,
    [staleSeconds],
  )
}

async function claimWebhookDelivery(options = {}) {
  const withConnection = options.withConfiguredConn ?? withConfiguredConn
  const withReadConnection = options.withConfiguredReadConn
    ?? (options.withConfiguredConn ? options.withConfiguredConn : withConfiguredReadConn)
  const staleSeconds = Math.max(1, Math.ceil(WEBHOOK_DELIVERY_STALE_MS / 1000))
  const [[ready]] = await withReadConnection((conn) => conn.query(
    `SELECT EXISTS(
       SELECT 1 FROM webhook_deliveries
       WHERE (status IN ('pending', 'retry') AND next_attempt_at <= CURRENT_TIMESTAMP)
          OR (status = 'processing' AND locked_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? SECOND))
       LIMIT 1
     ) AS ready`,
    [staleSeconds],
  ))
  if (!Number(ready?.ready ?? 0)) return null
  return withConnection(async (conn) => {
    await conn.beginTransaction()
    try {
      await recoverStaleWebhookDeliveries(conn)
      const [rows] = await conn.query(
        `SELECT event_id, event_name, target_url, body_json, signature_version, signature,
                attempt_count, max_attempts
         FROM webhook_deliveries
         WHERE status IN ('pending', 'retry')
           AND next_attempt_at <= CURRENT_TIMESTAMP
         ORDER BY next_attempt_at ASC, created_at ASC, event_id ASC
         LIMIT 1
         FOR UPDATE`,
      )
      const row = rows[0]
      if (!row) {
        await conn.commit()
        return null
      }
      const attempt = Number(row.attempt_count ?? 0) + 1
      const [claimResult] = await conn.execute(
        `UPDATE webhook_deliveries
         SET status = 'processing',
             attempt_count = ?,
             locked_by = ?,
             locked_at = CURRENT_TIMESTAMP
         WHERE event_id = ?
           AND status IN ('pending', 'retry')`,
        [attempt, webhookWorkerId, row.event_id],
      )
      if (!Number(claimResult.affectedRows ?? 0)) {
        await conn.commit()
        return null
      }
      const [attemptResult] = await conn.execute(
        `INSERT INTO webhook_delivery_attempts
          (event_id, attempt_number, outcome, started_at)
         VALUES (?, ?, 'processing', CURRENT_TIMESTAMP)`,
        [row.event_id, attempt],
      )
      await conn.commit()
      return {
        eventId: `${row.event_id}`,
        event: `${row.event_name}`,
        targetUrl: `${row.target_url}`,
        body: `${row.body_json}`,
        signatureVersion: `${row.signature_version}`,
        signature: `${row.signature ?? ''}`,
        attempt,
        maxAttempts: Number(row.max_attempts),
        attemptLogId: Number(attemptResult.insertId),
      }
    } catch (error) {
      await conn.rollback().catch(() => undefined)
      throw error
    }
  })
}

async function finishWebhookDelivery(delivery, result, options = {}) {
  const withConnection = options.withConfiguredConn ?? withConfiguredConn
  return withConnection(async (conn) => {
    await conn.beginTransaction()
    try {
      const durationMs = Math.max(0, Math.floor(result.durationMs ?? 0))
      const status = Number(result.response?.status ?? 0) || null
      if (result.response?.ok) {
        await conn.execute(
          `UPDATE webhook_deliveries
           SET status = 'delivered',
               next_attempt_at = NULL,
               locked_by = NULL,
               locked_at = NULL,
               last_http_status = ?,
               last_error = '',
               delivered_at = CURRENT_TIMESTAMP
           WHERE event_id = ? AND status = 'processing' AND locked_by = ?`,
          [status, delivery.eventId, webhookWorkerId],
        )
        await conn.execute(
          `UPDATE webhook_delivery_attempts
           SET outcome = 'delivered',
               completed_at = CURRENT_TIMESTAMP,
               http_status = ?,
               duration_ms = ?
           WHERE id = ? AND outcome = 'processing'`,
          [status, durationMs, delivery.attemptLogId],
        )
        await conn.commit()
        return { delivered: true }
      }

      const policy = webhookDeliveryFailurePolicy({
        attempt: delivery.attempt,
        maxAttempts: delivery.maxAttempts,
        response: result.response,
        error: result.error,
      })
      const message = result.error
        ? limitedError(result.error)
        : `Webhook 返回 ${status ?? '未知状态'}`
      const nextAttemptAt = policy.retryable
        ? databaseTimestamp(Date.now() + policy.delayMs)
        : null
      await conn.execute(
        `UPDATE webhook_deliveries
         SET status = ?,
             next_attempt_at = ?,
             locked_by = NULL,
             locked_at = NULL,
             last_http_status = ?,
             last_error = ?,
             dead_lettered_at = ?
         WHERE event_id = ? AND status = 'processing' AND locked_by = ?`,
        [
          policy.retryable ? 'retry' : 'dead_letter',
          nextAttemptAt,
          status,
          message,
          policy.deadLetter ? databaseTimestamp() : null,
          delivery.eventId,
          webhookWorkerId,
        ],
      )
      await conn.execute(
        `UPDATE webhook_delivery_attempts
         SET outcome = ?,
             completed_at = CURRENT_TIMESTAMP,
             http_status = ?,
             duration_ms = ?,
             error_message = ?,
             next_attempt_at = ?
         WHERE id = ? AND outcome = 'processing'`,
        [
          policy.retryable ? 'retry' : 'dead_letter',
          status,
          durationMs,
          message,
          nextAttemptAt,
          delivery.attemptLogId,
        ],
      )
      await conn.commit()
      return { delivered: false, ...policy, message, nextAttemptAt }
    } catch (error) {
      await conn.rollback().catch(() => undefined)
      throw error
    }
  })
}

async function deliverClaimedWebhook(delivery, options = {}) {
  const startedAt = Date.now()
  try {
    const response = await sendOpenWebhookDelivery(delivery, {
      ...options,
      attempt: delivery.attempt,
    })
    return finishWebhookDelivery(delivery, {
      response,
      durationMs: Date.now() - startedAt,
    }, options)
  } catch (error) {
    return finishWebhookDelivery(delivery, {
      error,
      durationMs: Date.now() - startedAt,
    }, options)
  }
}

async function cleanupWebhookDeliveryLogs(options = {}) {
  if (Date.now() - lastCleanupAt < 24 * 60 * 60 * 1000) return
  const withConnection = options.withConfiguredConn ?? withConfiguredConn
  await withConnection((conn) => conn.execute(
    `DELETE FROM webhook_deliveries
     WHERE status = 'delivered'
       AND delivered_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)`,
    [WEBHOOK_DELIVERY_RETENTION_DAYS],
  ))
  lastCleanupAt = Date.now()
}

export async function runWebhookDeliveryOnce(options = {}) {
  if (webhookDeliveryRunning) return 0
  webhookDeliveryRunning = true
  let processed = 0
  try {
    await cleanupWebhookDeliveryLogs(options)
    while (processed < WEBHOOK_DELIVERY_BATCH_LIMIT) {
      const delivery = await claimWebhookDelivery(options)
      if (!delivery) break
      await deliverClaimedWebhook(delivery, options)
      processed += 1
    }
    return processed
  } finally {
    webhookDeliveryRunning = false
  }
}

function deliveryLogFromRow(row, attempts) {
  return {
    eventId: `${row.event_id}`,
    event: `${row.event_name}`,
    targetUrl: `${row.target_url}`,
    signatureVersion: `${row.signature_version}`,
    status: `${row.status}`,
    attemptCount: Number(row.attempt_count ?? 0),
    maxAttempts: Number(row.max_attempts ?? 0),
    nextAttemptAt: publicTimestamp(row.next_attempt_at),
    lastHttpStatus: row.last_http_status === null ? null : Number(row.last_http_status),
    lastError: `${row.last_error ?? ''}`,
    createdAt: publicTimestamp(row.created_at),
    deliveredAt: publicTimestamp(row.delivered_at),
    deadLetteredAt: publicTimestamp(row.dead_lettered_at),
    attempts: attempts.map((attempt) => ({
      attempt: Number(attempt.attempt_number),
      outcome: `${attempt.outcome}`,
      httpStatus: attempt.http_status === null ? null : Number(attempt.http_status),
      durationMs: attempt.duration_ms === null ? null : Number(attempt.duration_ms),
      error: `${attempt.error_message ?? ''}`,
      startedAt: publicTimestamp(attempt.started_at),
      completedAt: publicTimestamp(attempt.completed_at),
      nextAttemptAt: publicTimestamp(attempt.next_attempt_at),
    })),
  }
}

export async function loadWebhookDeliveries({ status = '', limit = 50 } = {}) {
  return withConfiguredConn(async (conn) => {
    const params = status ? [status, limit] : [limit]
    const [rows] = await conn.execute(
      `SELECT event_id, event_name, target_url, signature_version, status, attempt_count,
              max_attempts, next_attempt_at, last_http_status, last_error, created_at,
              delivered_at, dead_lettered_at
       FROM webhook_deliveries
       ${status ? 'WHERE status = ?' : ''}
       ORDER BY created_at DESC, event_id DESC
       LIMIT ?`,
      params,
    )
    const eventIds = rows.map((row) => `${row.event_id}`)
    const attemptsByEvent = new Map(eventIds.map((eventId) => [eventId, []]))
    if (eventIds.length) {
      const placeholders = eventIds.map(() => '?').join(', ')
      const [attemptRows] = await conn.query(
        `SELECT event_id, attempt_number, outcome, http_status, duration_ms, error_message,
                started_at, completed_at, next_attempt_at
         FROM webhook_delivery_attempts
         WHERE event_id IN (${placeholders})
         ORDER BY id ASC`,
        eventIds,
      )
      for (const attempt of attemptRows) attemptsByEvent.get(`${attempt.event_id}`)?.push(attempt)
    }
    const [summaryRows] = await conn.query(
      `SELECT status, COUNT(*) AS count
       FROM webhook_deliveries
       GROUP BY status`,
    )
    return {
      deliveries: rows.map((row) => deliveryLogFromRow(row, attemptsByEvent.get(`${row.event_id}`) ?? [])),
      summary: Object.fromEntries(summaryRows.map((row) => [`${row.status}`, Number(row.count)])),
    }
  })
}

export async function retryWebhookDelivery(eventId) {
  const [result] = await withConfiguredConn((conn) => conn.execute(
    `UPDATE webhook_deliveries
     SET status = 'retry',
         max_attempts = attempt_count + ?,
         next_attempt_at = CURRENT_TIMESTAMP,
         locked_by = NULL,
         locked_at = NULL,
         last_error = '已手动重新投递',
         dead_lettered_at = NULL
     WHERE event_id = ? AND status = 'dead_letter'`,
    [WEBHOOK_DELIVERY_MAX_ATTEMPTS, eventId],
  ))
  if (!Number(result.affectedRows ?? 0)) throw new Error('Webhook 死信不存在或当前不可重投')
  return {
    eventId,
    message: 'Webhook 死信已重新加入投递队列',
  }
}
