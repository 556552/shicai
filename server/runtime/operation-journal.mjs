import { randomBytes } from 'node:crypto'
import { jsonText } from '../utils/json.mjs'
import { optionalLabel } from '../utils/names.mjs'
import {
  DATA_VERSION_RETENTION_DAYS,
  OPERATION_JOURNAL_JSON_MAX_BYTES,
  OPERATION_JOURNAL_RETENTION_DAYS,
} from './config.mjs'

const GOVERNANCE_CLEANUP_EVERY = 100
let journalWriteTick = 0
let versionWriteTick = 0

function boundedJournalJson(value, preserve) {
  const serialized = jsonText(value)
  // 缺省日志字段在数据库中保持 NULL，仅对实际 JSON 内容计算大小。
  if (serialized === null) return null
  const byteLength = Buffer.byteLength(serialized)
  if (preserve || byteLength <= OPERATION_JOURNAL_JSON_MAX_BYTES) return serialized
  return JSON.stringify({ truncated: true, byteLength, valueType: Array.isArray(value) ? 'array' : typeof value })
}

async function cleanupOperationJournal(conn) {
  journalWriteTick += 1
  if (journalWriteTick < GOVERNANCE_CLEANUP_EVERY) return
  journalWriteTick = 0
  await conn.execute(
    `DELETE FROM operation_journal
     WHERE created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)
       AND (reversible = 0 OR status <> 'active')
     LIMIT 500`,
    [OPERATION_JOURNAL_RETENTION_DAYS],
  )
}

async function cleanupDataVersions(conn, writeCount = 1) {
  const accumulatedWrites = versionWriteTick + Math.max(0, Number(writeCount) || 0)
  const cleanupRuns = Math.floor(accumulatedWrites / GOVERNANCE_CLEANUP_EVERY)
  versionWriteTick = accumulatedWrites % GOVERNANCE_CLEANUP_EVERY
  // 中文注释：批写跨过多少个清理阈值就执行多少次有界删除，保持与逐条写入相同的保留节奏。
  for (let index = 0; index < cleanupRuns; index += 1) {
    await conn.execute(
      `DELETE FROM data_versions
       WHERE created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)
       LIMIT 500`,
      [DATA_VERSION_RETENTION_DAYS],
    )
  }
}

function newOperationKey(action) {
  return `${action}-${Date.now().toString(36)}-${randomBytes(6).toString('hex')}`.slice(0, 80)
}

function operationSupportsUndo(action) {
  return [
    'add_items',
    'add_complex_items',
    'commit_import_session',
    'add_quotes',
    'delete_item',
    'batch_delete_items',
    'clear_group_items',
    'rollback_import_session',
    'delete_group',
    'delete_quote_group',
    'delete_quote',
    'delete_history',
    'clear_history',
    'delete_background_asset',
  ].includes(action)
}

function backupManifestStats(backup) {
  const groups = Array.isArray(backup?.groups) ? backup.groups : []
  return {
    version: backup?.version ?? null,
    groups: groups.length,
    items: groups.reduce((count, group) => count + (Array.isArray(group?.items) ? group.items.length : 0), 0),
    history: Array.isArray(backup?.history) ? backup.history.length : 0,
    quoteGroups: Array.isArray(backup?.quoteGroups) ? backup.quoteGroups.length : 0,
    backgroundAssets: Array.isArray(backup?.backgroundAssets) ? backup.backgroundAssets.length : 0,
    assetBytes: Number(backup?.assetBytes ?? 0) || 0,
  }
}

export async function writeOperationJournal(conn, entry) {
  const operationKey = entry.operationKey ?? newOperationKey(entry.action ?? 'operation')
  const action = `${entry.action ?? 'operation'}`.slice(0, 60)
  const reversible = typeof entry.reversible === 'boolean' ? entry.reversible : operationSupportsUndo(action)
  await conn.execute(
    `INSERT INTO operation_journal
      (operation_key, action, target_type, actor_label, reversible, status, summary, payload_json, before_json, after_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      operationKey,
      action,
      `${entry.targetType ?? 'system'}`.slice(0, 40),
      optionalLabel(entry.actorLabel),
      reversible ? 1 : 0,
      entry.status ?? 'active',
      optionalLabel(entry.summary),
      boundedJournalJson(entry.payload, false),
      boundedJournalJson(entry.before, reversible),
      boundedJournalJson(entry.after, reversible),
    ],
  )
  await cleanupOperationJournal(conn)
  return operationKey
}

export async function writeRestoreOperationJournal(conn, { actorLabel, backup, source }) {
  try {
    await writeOperationJournal(conn, {
      action: 'restore_backup',
      targetType: 'backup',
      actorLabel,
      reversible: false,
      summary: source === 'zip' ? '恢复 ZIP 备份' : '恢复 JSON 备份',
      payload: { source, ...backupManifestStats(backup) },
      after: { restoredAt: new Date().toISOString(), source, version: backup.version ?? null },
    })
  } catch (error) {
    console.warn('[operation-journal] 恢复备份日志写入失败：', error?.message ?? error)
  }
}

export async function writeDataVersion(conn, targetType, targetId, action, before, after, operationKey, actor, metadata = {}) {
  await conn.execute(
    `INSERT INTO data_versions
      (target_type, target_id, target_key, target_label, action, operation_key, actor_label, source_device, before_json, after_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      `${targetType}`.slice(0, 40),
      Number(targetId),
      `${metadata.targetKey ?? targetId}`.slice(0, 160),
      optionalLabel(metadata.targetLabel)?.slice(0, 160) ?? null,
      `${action}`.slice(0, 60),
      operationKey ?? null,
      optionalLabel(actor),
      `${metadata.sourceDevice ?? ''}`.trim().slice(0, 500) || null,
      jsonText(before),
      jsonText(after),
    ],
  )
  await cleanupDataVersions(conn)
}

export async function writeDataVersions(conn, entries) {
  const values = entries.map((entry) => [
    `${entry.targetType}`.slice(0, 40),
    Number(entry.targetId),
    `${entry.metadata?.targetKey ?? entry.targetId}`.slice(0, 160),
    optionalLabel(entry.metadata?.targetLabel)?.slice(0, 160) ?? null,
    `${entry.action}`.slice(0, 60),
    entry.operationKey ?? null,
    optionalLabel(entry.actor),
    `${entry.metadata?.sourceDevice ?? ''}`.trim().slice(0, 500) || null,
    jsonText(entry.before),
    jsonText(entry.after),
  ])
  for (let offset = 0; offset < values.length; offset += 100) {
    await conn.query(
      `INSERT INTO data_versions
        (target_type, target_id, target_key, target_label, action, operation_key, actor_label, source_device, before_json, after_json)
       VALUES ?`,
      [values.slice(offset, offset + 100)],
    )
  }
  await cleanupDataVersions(conn, values.length)
}
