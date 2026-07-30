import { createHash, randomUUID } from 'node:crypto'
import { hostname } from 'node:os'
import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { AUTOMATION_TASK_KINDS } from '../../shared/automationCommandSchemas.mjs'
import { loadSettings } from '../db/settings.mjs'
import { errorMessage } from '../utils/errors.mjs'
import { isPathInside } from '../utils/paths.mjs'
import { dispatchMemoryWebPush } from './memory-notifications.mjs'
import { memoryPauseSql } from './memory-helpers.mjs'
import {
  AUTOMATION_IMPORT_MAX_FILE_BYTES,
  AUTOMATION_IMPORT_MAX_FILES,
  AUTOMATION_RETRY_BASE_MS,
  AUTOMATION_RETRY_MAX_MS,
  AUTOMATION_RUN_HISTORY_DAYS,
  AUTOMATION_STALE_MS,
  automationImportRoots,
} from './config.mjs'
import { createManagedBackup } from './managed-backups.mjs'
import { withConfiguredConn } from './schema.mjs'

const AUTOMATION_TASK_ORDER = [...AUTOMATION_TASK_KINDS]
const EVENT_TASK_KIND = 'post_import_rules'
const DIRECTORY_IMPORT_EXTENSIONS = new Set(['.txt', '.md', '.csv', '.json'])
const AUTOMATION_WORKER_ID = `automation-${hostname()}-${process.pid}-${randomUUID().slice(0, 8)}`.slice(0, 120)
const DEFAULT_TASKS = {
  generate: { enabled: false, intervalMinutes: 1440, maxRetries: 3, generationCount: 1, generationTargetGroupId: null, generationAllowRepeat: false },
  backup: {
    enabled: false,
    intervalMinutes: 1440,
    maxRetries: 3,
    backupRetentionCount: 10,
    backupIncludeMedia: true,
    backupPreviewBeforeRestore: true,
  },
  history_cleanup: { enabled: false, intervalMinutes: 10080, maxRetries: 3, historyRetentionDays: 90 },
  media_check: { enabled: false, intervalMinutes: 1440, maxRetries: 3 },
  memory_reminder: { enabled: false, intervalMinutes: 5, maxRetries: 3 },
  directory_import: { enabled: false, intervalMinutes: 15, maxRetries: 3, directoryPath: '', directoryTargetGroupId: null },
  post_import_rules: { enabled: false, intervalMinutes: 0, maxRetries: 3 },
}
let schedulerRunning = false

function boundedInteger(value, fallback, min, max) {
  const number = Math.floor(Number(value))
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback
}

function positiveId(value) {
  const id = Math.floor(Number(value))
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

function validDateText(value) {
  if (!value || !Number.isFinite(Date.parse(`${value}`))) return null
  return `${value}`
}

function sqlDateText(conn, value) {
  const text = validDateText(value)
  if (!text) return null
  const date = new Date(text)
  const part = (number) => `${number}`.padStart(2, '0')
  const utc = conn.driver === 'sqlite'
  return utc
    ? `${date.getUTCFullYear()}-${part(date.getUTCMonth() + 1)}-${part(date.getUTCDate())} ${part(date.getUTCHours())}:${part(date.getUTCMinutes())}:${part(date.getUTCSeconds())}`
    : `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())} ${part(date.getHours())}:${part(date.getMinutes())}:${part(date.getSeconds())}`
}

function parseConfig(value) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function taskStatus(value) {
  return ['idle', 'queued', 'running', 'retrying', 'success', 'error'].includes(value) ? value : 'idle'
}

export function normalizeAutomationTaskConfig(kind, value = {}) {
  const safeKind = AUTOMATION_TASK_KINDS.has(kind) ? kind : 'generate'
  const defaults = DEFAULT_TASKS[safeKind]
  const source = parseConfig(value)
  const eventDriven = safeKind === EVENT_TASK_KIND
  return {
    kind: safeKind,
    enabled: Boolean(source.enabled),
    intervalMinutes: eventDriven
      ? 0
      : boundedInteger(source.intervalMinutes, defaults.intervalMinutes, 1, 43200),
    maxRetries: boundedInteger(source.maxRetries, defaults.maxRetries, 0, 10),
    nextRunAt: eventDriven ? null : validDateText(source.nextRunAt),
    lastRunAt: validDateText(source.lastRunAt),
    lastStatus: taskStatus(source.lastStatus),
    lastMessage: `${source.lastMessage ?? ''}`.slice(0, 500),
    historyRetentionDays: safeKind === 'history_cleanup'
      ? boundedInteger(source.historyRetentionDays, defaults.historyRetentionDays, 1, 3650)
      : undefined,
    directoryPath: safeKind === 'directory_import' ? `${source.directoryPath ?? ''}`.trim().slice(0, 1000) : undefined,
    directoryTargetGroupId: safeKind === 'directory_import' ? positiveId(source.directoryTargetGroupId) : undefined,
    generationCount: safeKind === 'generate'
      ? boundedInteger(source.generationCount, defaults.generationCount, 1, 10000)
      : undefined,
    generationTargetGroupId: safeKind === 'generate' ? positiveId(source.generationTargetGroupId) : undefined,
    generationAllowRepeat: safeKind === 'generate' ? Boolean(source.generationAllowRepeat) : undefined,
    backupRetentionCount: safeKind === 'backup'
      ? boundedInteger(source.backupRetentionCount, defaults.backupRetentionCount, 1, 100)
      : undefined,
    backupIncludeMedia: safeKind === 'backup' ? source.backupIncludeMedia !== false : undefined,
    backupPreviewBeforeRestore: safeKind === 'backup' ? source.backupPreviewBeforeRestore !== false : undefined,
  }
}

function persistedTaskConfig(task) {
  return Object.fromEntries(Object.entries({
    historyRetentionDays: task.historyRetentionDays,
    directoryPath: task.directoryPath,
    directoryTargetGroupId: task.directoryTargetGroupId,
    generationCount: task.generationCount,
    generationTargetGroupId: task.generationTargetGroupId,
    generationAllowRepeat: task.generationAllowRepeat,
    backupRetentionCount: task.backupRetentionCount,
    backupIncludeMedia: task.backupIncludeMedia,
    backupPreviewBeforeRestore: task.backupPreviewBeforeRestore,
  }).filter(([, value]) => value !== undefined))
}

function runRecordFromRow(row) {
  return {
    id: Number(row.id),
    taskKind: `${row.task_kind}`,
    triggerSource: `${row.trigger_source}`,
    attempt: Number(row.attempt ?? 1),
    status: `${row.status}`,
    startedAt: row.started_at ?? null,
    completedAt: row.completed_at ?? null,
    message: `${row.message ?? ''}`,
  }
}

function taskFromRow(kind, row, recentRuns = []) {
  if (!row) return { ...normalizeAutomationTaskConfig(kind, DEFAULT_TASKS[kind]), retryCount: 0, nextRetryAt: null, recentRuns }
  const config = normalizeAutomationTaskConfig(kind, {
    ...parseConfig(row.config_json),
    enabled: Boolean(row.enabled),
    intervalMinutes: row.interval_minutes,
    maxRetries: row.max_retries,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at,
    lastStatus: row.last_status,
    lastMessage: row.last_message,
  })
  return {
    ...config,
    retryCount: Number(row.retry_count ?? 0),
    nextRetryAt: row.next_retry_at ?? null,
    recentRuns,
  }
}

async function automationStateWithConn(conn) {
  const [rows] = await conn.query(
    `SELECT kind, enabled, interval_minutes, max_retries,
       DATE_FORMAT(next_run_at, '%Y-%m-%d %H:%i:%s') AS next_run_at,
       DATE_FORMAT(next_retry_at, '%Y-%m-%d %H:%i:%s') AS next_retry_at,
       DATE_FORMAT(last_run_at, '%Y-%m-%d %H:%i:%s') AS last_run_at,
       last_status, last_message, retry_count, config_json
     FROM automation_tasks`,
  )
  const [runRows] = rows.length
    ? await conn.query(
      `SELECT id, task_kind, trigger_source, attempt, status,
         DATE_FORMAT(started_at, '%Y-%m-%d %H:%i:%s') AS started_at,
         DATE_FORMAT(completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at,
         message
       FROM automation_run_logs
       ORDER BY started_at DESC, id DESC
       LIMIT 70`,
    )
    : [[]]
  const rowsByKind = new Map(rows.map((row) => [`${row.kind}`, row]))
  const runsByKind = new Map()
  for (const row of runRows) {
    const kind = `${row.task_kind}`
    const runs = runsByKind.get(kind) ?? []
    if (runs.length < 10) runs.push(runRecordFromRow(row))
    runsByKind.set(kind, runs)
  }
  return {
    initialized: rows.length > 0,
    version: 1,
    tasks: Object.fromEntries(AUTOMATION_TASK_ORDER.map((kind) => [
      kind,
      taskFromRow(kind, rowsByKind.get(kind), runsByKind.get(kind) ?? []),
    ])),
  }
}

export function loadAutomationState() {
  return withConfiguredConn(automationStateWithConn)
}

async function currentCompletedImportId(conn) {
  const [rows] = await conn.query(
    "SELECT COALESCE(MAX(id), 0) AS id FROM import_sessions WHERE status = 'completed' AND saved_count > 0 AND deleted_at IS NULL",
  )
  return Number(rows[0]?.id ?? 0)
}

async function insertTaskIfMissing(conn, kind, input) {
  const task = normalizeAutomationTaskConfig(kind, input)
  const lastEventId = kind === EVENT_TASK_KIND && task.enabled ? await currentCompletedImportId(conn) : null
  await conn.execute(
    `INSERT IGNORE INTO automation_tasks
      (kind, enabled, interval_minutes, max_retries, next_run_at, last_run_at, last_status,
       last_message, retry_count, last_event_id, config_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      kind,
      task.enabled ? 1 : 0,
      task.intervalMinutes,
      task.maxRetries,
      sqlDateText(conn, task.nextRunAt),
      sqlDateText(conn, task.lastRunAt),
      task.lastStatus === 'running' ? 'idle' : task.lastStatus,
      task.lastMessage,
      lastEventId,
      JSON.stringify(persistedTaskConfig(task)),
    ],
  )
  if (task.enabled && kind !== EVENT_TASK_KIND && !task.nextRunAt) {
    await conn.execute(
      `UPDATE automation_tasks
       SET next_run_at = DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? MINUTE)
       WHERE kind = ? AND enabled = 1 AND next_run_at IS NULL`,
      [task.intervalMinutes, kind],
    )
  }
}

export function initializeAutomationState(state = {}) {
  return withConfiguredConn(async (conn) => {
    const tasks = parseConfig(state.tasks)
    await conn.beginTransaction()
    try {
      for (const kind of AUTOMATION_TASK_ORDER) {
        await insertTaskIfMissing(conn, kind, tasks[kind] ?? DEFAULT_TASKS[kind])
      }
      await conn.commit()
    } catch (error) {
      await conn.rollback()
      throw error
    }
    return automationStateWithConn(conn)
  })
}

export function updateAutomationTask(kind, patch = {}) {
  return withConfiguredConn(async (conn) => {
    await conn.beginTransaction()
    try {
      await insertTaskIfMissing(conn, kind, DEFAULT_TASKS[kind])
      const [rows] = await conn.execute(
        `SELECT kind, enabled, interval_minutes, max_retries, next_run_at, last_run_at,
           last_status, last_message, retry_count, config_json
         FROM automation_tasks WHERE kind = ? FOR UPDATE`,
        [kind],
      )
      const current = taskFromRow(kind, rows[0])
      const next = normalizeAutomationTaskConfig(kind, { ...current, ...parseConfig(patch) })
      const enabledChanged = current.enabled !== next.enabled
      const intervalChanged = current.intervalMinutes !== next.intervalMinutes
      let lastEventId = null
      if (kind === EVENT_TASK_KIND && next.enabled && enabledChanged) lastEventId = await currentCompletedImportId(conn)
      await conn.execute(
        `UPDATE automation_tasks
         SET enabled = ?,
             interval_minutes = ?,
             max_retries = ?,
             config_json = ?,
             next_retry_at = CASE WHEN ? = 0 THEN NULL ELSE next_retry_at END,
             retry_count = CASE WHEN ? = 0 THEN 0 ELSE retry_count END,
             pending_event = CASE WHEN ? = 0 THEN 0 ELSE pending_event END,
             last_event_id = CASE WHEN ? IS NULL THEN last_event_id ELSE ? END,
             last_status = CASE
               WHEN last_status = 'running' THEN last_status
               WHEN ? = 0 THEN 'idle'
               ELSE last_status
             END,
             last_message = CASE WHEN ? = 0 AND last_status <> 'running' THEN '' ELSE last_message END
         WHERE kind = ?`,
        [
          next.enabled ? 1 : 0,
          next.intervalMinutes,
          next.maxRetries,
          JSON.stringify(persistedTaskConfig(next)),
          next.enabled ? 1 : 0,
          next.enabled ? 1 : 0,
          next.enabled ? 1 : 0,
          lastEventId,
          lastEventId,
          next.enabled ? 1 : 0,
          next.enabled ? 1 : 0,
          kind,
        ],
      )
      if (kind === EVENT_TASK_KIND) {
        await conn.execute('UPDATE automation_tasks SET next_run_at = NULL WHERE kind = ?', [kind])
      } else if (!next.enabled) {
        await conn.execute('UPDATE automation_tasks SET next_run_at = NULL WHERE kind = ? AND last_status <> ?', [kind, 'running'])
      } else if (enabledChanged || intervalChanged || !current.nextRunAt) {
        await conn.execute(
          `UPDATE automation_tasks
           SET next_run_at = DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? MINUTE)
           WHERE kind = ? AND last_status <> 'running'`,
          [next.intervalMinutes, kind],
        )
      }
      await conn.commit()
    } catch (error) {
      await conn.rollback()
      throw error
    }
    return automationStateWithConn(conn)
  })
}

export function enqueueAutomationTask(kind) {
  return withConfiguredConn(async (conn) => {
    await conn.beginTransaction()
    try {
      await insertTaskIfMissing(conn, kind, DEFAULT_TASKS[kind])
      const [rows] = await conn.execute('SELECT last_status FROM automation_tasks WHERE kind = ? FOR UPDATE', [kind])
      const alreadyRunning = rows[0]?.last_status === 'running'
      if (!alreadyRunning) {
        await conn.execute(
          `UPDATE automation_tasks
           SET last_status = 'queued',
               last_message = '已加入服务端执行队列',
               next_run_at = CURRENT_TIMESTAMP,
               next_retry_at = NULL,
               retry_count = 0,
               queued_trigger = 'manual',
               pending_event = CASE WHEN kind = ? THEN 1 ELSE pending_event END
           WHERE kind = ?`,
          [EVENT_TASK_KIND, kind],
        )
      }
      await conn.commit()
      return {
        message: alreadyRunning ? '任务正在服务端执行' : '任务已加入服务端执行队列',
        state: await automationStateWithConn(conn),
      }
    } catch (error) {
      await conn.rollback()
      throw error
    }
  })
}

export function automationRetryDelayMs(retryCount) {
  return Math.min(AUTOMATION_RETRY_MAX_MS, AUTOMATION_RETRY_BASE_MS * (2 ** Math.max(0, retryCount - 1)))
}

async function queueCompletedImportEvent() {
  return withConfiguredConn(async (conn) => {
    await conn.beginTransaction()
    try {
      const [rows] = await conn.execute(
        'SELECT enabled, last_status, last_event_id FROM automation_tasks WHERE kind = ? FOR UPDATE',
        [EVENT_TASK_KIND],
      )
      const task = rows[0]
      if (!task?.enabled) {
        await conn.commit()
        return
      }
      const completedId = await currentCompletedImportId(conn)
      if (completedId <= Number(task.last_event_id ?? 0)) {
        await conn.commit()
        return
      }
      await conn.execute(
        `UPDATE automation_tasks
         SET last_event_id = ?,
             pending_event = 1,
             last_status = CASE WHEN last_status IN ('running', 'retrying') THEN last_status ELSE 'queued' END,
             last_message = CASE WHEN last_status IN ('running', 'retrying') THEN last_message ELSE '检测到新的导入完成事件' END,
             next_run_at = CASE WHEN last_status IN ('running', 'retrying') THEN next_run_at ELSE CURRENT_TIMESTAMP END,
             queued_trigger = CASE WHEN last_status IN ('running', 'retrying') THEN queued_trigger ELSE 'event' END
         WHERE kind = ?`,
        [completedId, EVENT_TASK_KIND],
      )
      await conn.commit()
    } catch (error) {
      await conn.rollback()
      throw error
    }
  })
}

async function recoverStaleAutomationTasks() {
  return withConfiguredConn(async (conn) => {
    await conn.beginTransaction()
    try {
      const [rows] = await conn.query(
        `SELECT kind, enabled, interval_minutes, max_retries, retry_count, locked_by
         FROM automation_tasks
         WHERE last_status = 'running'
           AND locked_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? SECOND)
         FOR UPDATE`,
        [Math.floor(AUTOMATION_STALE_MS / 1000)],
      )
      for (const row of rows) {
        const retryCount = Number(row.retry_count ?? 0) + 1
        const retryable = retryCount <= Number(row.max_retries ?? 0)
        await conn.execute(
          `UPDATE automation_run_logs
           SET status = 'error', completed_at = CURRENT_TIMESTAMP, message = '服务端执行租约超时，已回收'
           WHERE task_kind = ? AND status = 'running'`,
          [row.kind],
        )
        if (retryable) {
          await conn.execute(
            `UPDATE automation_tasks
             SET last_status = 'retrying', last_message = '执行租约超时，等待重试',
                 retry_count = ?, next_retry_at = CURRENT_TIMESTAMP, locked_by = NULL, locked_at = NULL
             WHERE kind = ? AND locked_by = ?`,
            [retryCount, row.kind, row.locked_by],
          )
        } else {
          await conn.execute(
            `UPDATE automation_tasks
             SET last_status = 'error', last_message = '执行租约超时，已达到最大重试次数',
                 retry_count = ?, next_retry_at = NULL,
                 next_run_at = CASE
                   WHEN enabled = 1 AND kind <> ? THEN DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? MINUTE)
                   ELSE NULL
                 END,
                 locked_by = NULL, locked_at = NULL
             WHERE kind = ? AND locked_by = ?`,
            [retryCount, EVENT_TASK_KIND, Number(row.interval_minutes), row.kind, row.locked_by],
          )
        }
      }
      await conn.commit()
    } catch (error) {
      await conn.rollback()
      throw error
    }
  })
}

async function claimAutomationTask() {
  return withConfiguredConn(async (conn) => {
    await conn.beginTransaction()
    try {
      const lockSuffix = conn.driver === 'sqlite' ? '' : ' FOR UPDATE'
      const [rows] = await conn.query(
        `SELECT kind, enabled, interval_minutes, max_retries, retry_count, last_status,
           queued_trigger, pending_event, config_json
         FROM automation_tasks
         WHERE locked_by IS NULL
           AND (
             (last_status = 'queued' AND next_run_at <= CURRENT_TIMESTAMP)
             OR (last_status = 'retrying' AND next_retry_at <= CURRENT_TIMESTAMP)
             OR (
               enabled = 1 AND kind <> ? AND last_status IN ('idle', 'success', 'error')
               AND next_run_at <= CURRENT_TIMESTAMP
             )
             OR (enabled = 1 AND kind = ? AND pending_event = 1)
           )
         ORDER BY
           CASE last_status WHEN 'queued' THEN 0 WHEN 'retrying' THEN 1 ELSE 2 END,
           COALESCE(next_retry_at, next_run_at, updated_at) ASC
         LIMIT 1${lockSuffix}`,
        [EVENT_TASK_KIND, EVENT_TASK_KIND],
      )
      const row = rows[0]
      if (!row) {
        await conn.commit()
        return null
      }
      const triggerSource = row.last_status === 'retrying'
        ? 'retry'
        : row.queued_trigger || (row.kind === EVENT_TASK_KIND ? 'event' : 'scheduled')
      const attempt = Number(row.retry_count ?? 0) + 1
      const [runResult] = await conn.execute(
        `INSERT INTO automation_run_logs (task_kind, trigger_source, attempt, status)
         VALUES (?, ?, ?, 'running')`,
        [row.kind, triggerSource, attempt],
      )
      await conn.execute(
        `UPDATE automation_tasks
         SET last_status = 'running', last_message = '正在服务端执行',
             last_run_at = CURRENT_TIMESTAMP, locked_by = ?, locked_at = CURRENT_TIMESTAMP,
             queued_trigger = NULL, pending_event = CASE WHEN kind = ? THEN 0 ELSE pending_event END
         WHERE kind = ? AND locked_by IS NULL`,
        [AUTOMATION_WORKER_ID, EVENT_TASK_KIND, row.kind],
      )
      await conn.commit()
      return {
        kind: `${row.kind}`,
        enabledAtClaim: Boolean(row.enabled),
        intervalMinutes: Number(row.interval_minutes),
        maxRetries: Number(row.max_retries),
        retryCount: Number(row.retry_count ?? 0),
        triggerSource,
        runId: Number(runResult.insertId),
        config: normalizeAutomationTaskConfig(`${row.kind}`, {
          ...parseConfig(row.config_json),
          enabled: Boolean(row.enabled),
          intervalMinutes: row.interval_minutes,
          maxRetries: row.max_retries,
        }),
      }
    } catch (error) {
      await conn.rollback()
      throw error
    }
  })
}

async function finishAutomationTask(job, result, failure) {
  return withConfiguredConn(async (conn) => {
    await conn.beginTransaction()
    try {
      const [rows] = await conn.execute(
        'SELECT enabled, pending_event, retry_count, max_retries, interval_minutes FROM automation_tasks WHERE kind = ? AND locked_by = ? FOR UPDATE',
        [job.kind, AUTOMATION_WORKER_ID],
      )
      const task = rows[0]
      if (!task) {
        await conn.commit()
        return
      }
      const message = `${failure ? errorMessage(failure) : result?.message || '自动化任务已完成'}`.slice(0, 1000)
      await conn.execute(
        `UPDATE automation_run_logs
         SET status = ?, completed_at = CURRENT_TIMESTAMP, message = ?, details_json = ?
         WHERE id = ?`,
        [failure ? 'error' : 'success', message, result?.details ? JSON.stringify(result.details) : null, job.runId],
      )
      if (!failure) {
        const pendingEvent = job.kind === EVENT_TASK_KIND && Boolean(task.enabled) && Boolean(task.pending_event)
        await conn.execute(
          `UPDATE automation_tasks
           SET last_status = ?,
               last_message = ?,
               retry_count = 0,
               next_retry_at = NULL,
               next_run_at = CASE
                 WHEN ? = 1 THEN CURRENT_TIMESTAMP
                 WHEN enabled = 1 AND kind <> ? THEN DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? MINUTE)
                 ELSE NULL
               END,
               queued_trigger = CASE WHEN ? = 1 THEN 'event' ELSE NULL END,
               locked_by = NULL,
               locked_at = NULL
           WHERE kind = ? AND locked_by = ?`,
          [
            pendingEvent ? 'queued' : 'success',
            pendingEvent ? '检测到后续导入完成事件，已继续排队' : message.slice(0, 500),
            pendingEvent ? 1 : 0,
            EVENT_TASK_KIND,
            Number(task.interval_minutes),
            pendingEvent ? 1 : 0,
            job.kind,
            AUTOMATION_WORKER_ID,
          ],
        )
      } else {
        const retryCount = Number(task.retry_count ?? 0) + 1
        const stillEnabled = Boolean(task.enabled)
        const manualDisabledTask = job.triggerSource === 'manual' && !job.enabledAtClaim
        const retryable = retryCount <= Number(task.max_retries ?? 0) && (stillEnabled || manualDisabledTask)
        if (retryable) {
          const retrySeconds = Math.max(1, Math.ceil(automationRetryDelayMs(retryCount) / 1000))
          await conn.execute(
            `UPDATE automation_tasks
             SET last_status = 'retrying', last_message = ?, retry_count = ?,
                 next_retry_at = DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? SECOND),
                 locked_by = NULL, locked_at = NULL
             WHERE kind = ? AND locked_by = ?`,
            [`${message}；将在后台进行第 ${retryCount} 次重试`.slice(0, 500), retryCount, retrySeconds, job.kind, AUTOMATION_WORKER_ID],
          )
        } else {
          await conn.execute(
            `UPDATE automation_tasks
             SET last_status = 'error', last_message = ?, retry_count = ?, next_retry_at = NULL,
                 next_run_at = CASE
                   WHEN enabled = 1 AND kind <> ? THEN DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? MINUTE)
                   ELSE NULL
                 END,
                 locked_by = NULL, locked_at = NULL
             WHERE kind = ? AND locked_by = ?`,
            [message.slice(0, 500), retryCount, EVENT_TASK_KIND, Number(task.interval_minutes), job.kind, AUTOMATION_WORKER_ID],
          )
        }
      }
      await conn.execute(
        `DELETE FROM automation_run_logs
         WHERE completed_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)`,
        [AUTOMATION_RUN_HISTORY_DAYS],
      )
      await conn.commit()
    } catch (error) {
      await conn.rollback()
      throw error
    }
  })
}

function dateKeyBefore(days) {
  const date = new Date()
  date.setUTCHours(0, 0, 0, 0)
  date.setUTCDate(date.getUTCDate() - days)
  return date.toISOString().slice(0, 10)
}

async function executeGenerateTask(job, commands) {
  const config = job.config
  const groupId = config.generationTargetGroupId ?? null
  const rule = {
    count: config.generationCount,
    allowRepeat: config.generationAllowRepeat,
    weightMode: 'item',
    filters: {},
    fairness: { mode: 'off', enabled: false },
  }
  const generated = await commands.generate_random_selection({ groupId, rule, previous: {} })
  const selections = Array.isArray(generated.selections) ? generated.selections : []
  if (!selections.length) throw new Error('没有生成可保存的结果')
  const resultGroupIds = [...new Set(selections.map((item) => positiveId(item.groupId)).filter(Boolean))]
  const historyGroupId = groupId ?? (resultGroupIds.length === 1 ? resultGroupIds[0] : null)
  const values = selections.map((item) => `${item.value ?? ''}`)
  await commands.save_generation_history({
    groupId: historyGroupId,
    sourceLabel: historyGroupId ? null : '服务端定时生成',
    resultName: `定时生成 ${values.length} 条`,
    countRequested: values.length,
    allowRepeat: config.generationAllowRepeat,
    outputFormat: 'lines',
    includeIndex: false,
    result: values.join('\n'),
    resultItemIds: selections.map((item) => positiveId(item.id)).filter(Boolean),
    resultMeta: generated.meta ?? {},
    ruleSnapshot: { version: 1, groupId: historyGroupId, count: values.length, allowRepeat: config.generationAllowRepeat, source: 'automation' },
  })
  return { message: `已在服务端定时生成并保存 ${values.length} 条结果`, details: { count: values.length, groupId: historyGroupId } }
}

async function executeBackupTask(job, services) {
  return createManagedBackup(services, job.config)
}

async function executeMemoryReminderTask(services) {
  const result = await services.withConfiguredConn(async (conn) => {
    const settings = await loadSettings(conn)
    const pause = memoryPauseSql(settings)
    const [rows] = await conn.query(
      `SELECT COUNT(DISTINCT r.plan_id) AS count
       FROM memory_reviews r
       INNER JOIN memory_plans p ON p.id = r.plan_id
       INNER JOIN generation_history h ON h.id = r.history_id
       WHERE r.status IN ('pending', 'postponed')
         AND p.enabled = 1
         AND h.deleted_at IS NULL
         AND COALESCE(r.postponed_until, r.due_at) <= CURRENT_TIMESTAMP
         ${pause.sql}`,
      pause.params,
    )
    const dueCount = Number(rows[0]?.count ?? 0)
    const push = await dispatchMemoryWebPush(conn, settings, dueCount)
    return { dueCount, push }
  })
  const pushMessage = result.push.delivered
    ? `，已推送到 ${result.push.delivered} 台设备`
    : result.push.failed
      ? `，${result.push.failed} 台设备推送失败`
      : ''
  return {
    message: result.dueCount
      ? `服务端检查完成：有 ${result.dueCount} 条复习到期${pushMessage}`
      : '服务端检查完成：暂无到期复习',
    details: result,
  }
}

function importedTextFromFile(filePath, content) {
  if (path.extname(filePath).toLowerCase() !== '.json') return content
  const parsed = JSON.parse(content)
  if (!Array.isArray(parsed)) throw new Error('JSON 自动导入文件必须是数组')
  return parsed
    .map((item) => typeof item === 'string' ? item : item?.value ?? item?.text ?? item?.title ?? '')
    .map((item) => `${item}`.trim())
    .filter(Boolean)
    .join('\n')
}

async function importedFileAlreadyCompleted(fileKey, services) {
  return services.withConfiguredConn(async (conn) => {
    const [rows] = await conn.execute(
      "SELECT file_key FROM automation_import_files WHERE file_key = ? AND status = 'success' LIMIT 1",
      [fileKey],
    )
    return rows.length > 0
  })
}

async function recordImportFile(file, status, message, services) {
  return services.withConfiguredConn((conn) => conn.execute(
    `INSERT INTO automation_import_files
      (file_key, task_kind, file_path, file_size, modified_at, status, message, imported_at)
     VALUES (?, 'directory_import', ?, ?, ?, ?, ?, CASE WHEN ? = 'success' THEN CURRENT_TIMESTAMP ELSE NULL END)
     ON DUPLICATE KEY UPDATE
       file_path = VALUES(file_path),
       file_size = VALUES(file_size),
       modified_at = VALUES(modified_at),
       status = VALUES(status),
       message = VALUES(message),
       imported_at = CASE WHEN VALUES(status) = 'success' THEN CURRENT_TIMESTAMP ELSE imported_at END`,
    [file.key, file.path, file.size, file.modifiedAt, status, `${message}`.slice(0, 500), status],
  ))
}

async function executeDirectoryImportTask(job, commands, services) {
  if (!job.config.directoryPath) throw new Error('尚未配置自动导入目录')
  const directoryPath = await realpath(job.config.directoryPath)
  const allowedRoots = await Promise.all(automationImportRoots.map(async (root) => realpath(root).catch(() => path.resolve(root))))
  if (!allowedRoots.some((root) => isPathInside(root, directoryPath))) {
    throw new Error(`自动导入目录不在允许范围内，请配置 AUTOMATION_IMPORT_ALLOWED_ROOTS：${directoryPath}`)
  }
  const directoryStat = await stat(directoryPath)
  if (!directoryStat.isDirectory()) throw new Error('自动导入路径不是目录')
  const settings = await services.withConfiguredConn((conn) => loadSettings(conn))
  const targetGroupId = job.config.directoryTargetGroupId ?? positiveId(settings.defaultGroupId)
  if (!targetGroupId) throw new Error('自动导入缺少目标素材库')
  const entries = (await readdir(directoryPath, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && DIRECTORY_IMPORT_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
    .sort((left, right) => left.name.localeCompare(right.name, 'zh-Hans-CN'))
    .slice(0, AUTOMATION_IMPORT_MAX_FILES)
  let importedCount = 0
  let skippedCount = 0
  for (const entry of entries) {
    const filePath = await realpath(path.join(directoryPath, entry.name))
    if (!isPathInside(directoryPath, filePath)) continue
    const fileStat = await stat(filePath)
    if (fileStat.size > AUTOMATION_IMPORT_MAX_FILE_BYTES) {
      throw new Error(`自动导入文件超过 ${AUTOMATION_IMPORT_MAX_FILE_BYTES} 字节：${entry.name}`)
    }
    const fileKey = createHash('sha256')
      .update(`${filePath}\0${fileStat.size}\0${fileStat.mtimeMs}`)
      .digest('hex')
    if (await importedFileAlreadyCompleted(fileKey, services)) {
      skippedCount += 1
      continue
    }
    const file = { key: fileKey, path: filePath, size: fileStat.size, modifiedAt: fileStat.mtime.toISOString() }
    await recordImportFile(file, 'running', '正在导入', services)
    try {
      const rawText = importedTextFromFile(filePath, await readFile(filePath, 'utf8'))
      await commands.add_items({
        groupId: targetGroupId,
        rawText,
        autoDeduplicate: true,
        requestId: `automation-dir-${fileKey.slice(0, 32)}`,
      })
      await recordImportFile(file, 'success', '导入完成', services)
      importedCount += 1
    } catch (error) {
      await recordImportFile(file, 'error', errorMessage(error), services)
      throw error
    }
  }
  return {
    message: `目录自动导入完成：新增文件 ${importedCount}，已处理跳过 ${skippedCount}`,
    details: { importedCount, skippedCount, targetGroupId },
  }
}

async function executeAutomationTask(job, commands, services) {
  if (job.kind === 'generate') return executeGenerateTask(job, commands)
  if (job.kind === 'backup') return executeBackupTask(job, services)
  if (job.kind === 'history_cleanup') {
    const beforeDate = dateKeyBefore(job.config.historyRetentionDays)
    await commands.clear_history({
      groupId: null,
      groupFilter: 'all',
      searchTerm: '',
      date: '',
      favoriteOnly: false,
      sortMode: 'oldest',
      beforeDate,
      offset: 0,
      limit: 500,
    })
    return { message: `已在服务端清理 ${beforeDate} 前的历史记录`, details: { beforeDate } }
  }
  if (job.kind === 'media_check') {
    const report = await commands.run_media_consistency_check({})
    return { message: `服务端媒体巡检完成：缺失 ${report.missingCount}，孤儿 ${report.orphanCount}`, details: report }
  }
  if (job.kind === 'memory_reminder') return executeMemoryReminderTask(services)
  if (job.kind === 'directory_import') return executeDirectoryImportTask(job, commands, services)
  if (job.kind === EVENT_TASK_KIND) {
    const result = await commands.apply_auto_tag_rules({ groupId: null })
    return { message: result.message || '已在服务端执行导入后自动规则' }
  }
  throw new Error(`不支持的自动化任务：${job.kind}`)
}

export async function runAutomationSchedulerOnce(commands, services) {
  if (schedulerRunning) return false
  schedulerRunning = true
  try {
    await queueCompletedImportEvent()
    await recoverStaleAutomationTasks()
    const job = await claimAutomationTask()
    if (!job) return false
    try {
      const result = await executeAutomationTask(job, commands, services)
      await finishAutomationTask(job, result, null)
    } catch (error) {
      await finishAutomationTask(job, null, error)
    }
    return true
  } finally {
    schedulerRunning = false
  }
}
