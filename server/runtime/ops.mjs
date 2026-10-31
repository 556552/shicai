import { mkdir, readFile, readdir, stat, statfs, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { databaseHealth } from '../db/connection.mjs'
import { errorMessage } from '../utils/errors.mjs'
import { parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { backgroundUploadDir, materialUploadDir } from '../media/assets.mjs'
import { appendJsonLog, summarizeAccessFailures } from './access.mjs'
import { withConfiguredConn } from './schema.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import {
  APP_CURRENT_VERSION,
  APP_LATEST_VERSION,
  APP_RELEASE_ID,
  APP_RELEASE_SHA,
  APP_UPDATE_MANIFEST_URL,
  BACKUP_REMOTE_DEST,
  OPS_ALERT_MIN_INTERVAL_MS,
  OPS_ALERT_TIMEOUT_MS,
  OPS_ALERT_WEBHOOK_URL,
  OPS_BACKUP_MAX_AGE_HOURS,
  OPS_DISK_MAX_USED_PERCENT,
  OPS_DISK_MIN_FREE_BYTES,
  OPS_MEMORY_MAX_USED_PERCENT,
  OPS_MEMORY_MIN_FREE_BYTES,
  OPS_IMPORT_RETRY_ALERT_THRESHOLD,
  OPS_IMPORT_STAGING_MAX_BYTES,
  accessLogPath,
  alertStatePath,
  auditLogPath,
  backupDir,
  backupStatePath,
  dataDir,
  errorLogPath,
  logsDir,
  performanceMetricsLogPath,
  projectRoot,
  remoteBackupStatePath,
} from './config.mjs'
import { loadReleaseCenterCached } from './release-center.mjs'
import { performanceStatus } from './performance.mjs'
import { importStorageStatus } from './import-staging.mjs'

const startedAt = new Date().toISOString()
const IMAGE_STORAGE_STATUS_TTL_MS = 30_000
let imageStorageStatusCache = null

async function diskHealth() {
  await mkdir(dataDir, { recursive: true })
  const stats = await statfs(dataDir)
  return evaluateDiskHealth({
    freeBytes: Number(stats.bavail) * Number(stats.bsize),
    totalBytes: Number(stats.blocks) * Number(stats.bsize),
  })
}

export function evaluateDiskHealth({ freeBytes, totalBytes }, {
  minimumFreeBytes = OPS_DISK_MIN_FREE_BYTES,
  maximumUsedPercent = OPS_DISK_MAX_USED_PERCENT,
} = {}) {
  const usedPercent = totalBytes ? Math.round(((totalBytes - freeBytes) / totalBytes) * 100) : 0
  const messages = []
  if (freeBytes <= minimumFreeBytes) messages.push(`磁盘剩余空间低于 ${minimumFreeBytes} 字节`)
  if (usedPercent >= maximumUsedPercent) messages.push(`磁盘已用 ${usedPercent}%，达到 ${maximumUsedPercent}% 告警阈值`)
  return {
    ok: messages.length === 0,
    freeBytes,
    totalBytes,
    usedPercent,
    ...(messages.length ? { message: messages.join('；') } : {}),
  }
}

export async function memoryHealth({ platform = process.platform, readMemoryInfo = readFile, systemMemory = os } = {}) {
  if (platform === 'linux') {
    try {
      const info = await readMemoryInfo('/proc/meminfo', 'utf8')
      // Linux 的空闲页不含可回收缓存；可用量与总量必须来自同一次宿主机采样。
      const freeBytes = Number(info.match(/^MemAvailable:[ \t]+(\d+)[ \t]+kB[ \t]*$/m)?.[1]) * 1024
      const totalBytes = Number(info.match(/^MemTotal:[ \t]+(\d+)[ \t]+kB[ \t]*$/m)?.[1]) * 1024
      if (Number.isSafeInteger(freeBytes) && Number.isSafeInteger(totalBytes) && totalBytes > 0 && freeBytes >= 0 && freeBytes <= totalBytes) {
        return evaluateMemoryHealth({ freeBytes, totalBytes })
      }
    } catch {
      // procfs 不可读时整组回退，避免把宿主机可用量与另一范围的总量混用。
    }
  }
  return evaluateMemoryHealth({
    freeBytes: systemMemory.freemem(),
    totalBytes: systemMemory.totalmem(),
  })
}

export function evaluateMemoryHealth({ freeBytes, totalBytes }, {
  minimumFreeBytes = OPS_MEMORY_MIN_FREE_BYTES,
  maximumUsedPercent = OPS_MEMORY_MAX_USED_PERCENT,
} = {}) {
  const usedPercent = totalBytes ? Math.round(((totalBytes - freeBytes) / totalBytes) * 100) : 0
  const messages = []
  if (minimumFreeBytes > 0 && freeBytes <= minimumFreeBytes) messages.push(`内存剩余低于 ${minimumFreeBytes} 字节`)
  if (usedPercent >= maximumUsedPercent) messages.push(`内存已用 ${usedPercent}%，达到 ${maximumUsedPercent}% 告警阈值`)
  return {
    ok: messages.length === 0,
    freeBytes,
    totalBytes,
    usedPercent,
    ...(messages.length ? { message: messages.join('；') } : {}),
  }
}

async function readBackupStatus() {
  try {
    return JSON.parse(await readFile(backupStatePath, 'utf8'))
  } catch {
    return null
  }
}

async function readBackupFiles() {
  try {
    const names = await readdir(backupDir)
    const archives = await Promise.all(
      names
        .filter((name) => /^random_token_studio_full-.*\.tar\.gz$/.test(name))
        .map(async (name) => {
          const filePath = path.join(backupDir, name)
          const fileStat = await stat(filePath)
          return {
            name,
            path: filePath,
            sizeBytes: fileStat.size,
            modifiedAt: fileStat.mtime.toISOString(),
            hasChecksum: names.includes(`${name}.sha256`),
          }
        }),
    )
    return archives
      .sort((left, right) => Date.parse(right.modifiedAt) - Date.parse(left.modifiedAt))
      .slice(0, 20)
  } catch {
    return []
  }
}

function maskRemoteDestination(value) {
  const text = `${value ?? ''}`.trim()
  if (!text) return ''
  try {
    const url = new URL(text)
    const host = url.host || 'remote'
    const pathParts = url.pathname.split('/').filter(Boolean)
    const tail = pathParts.length ? `/${pathParts.at(-1)}` : ''
    return `${url.protocol}//${host}${tail}`
  } catch {
    const sanitized = text.replace(/\/\/[^/@\s]+@/, '//***@')
    const parts = sanitized.split(/[/:]/).filter(Boolean)
    return parts.length > 1 ? `${parts[0]}...${parts.at(-1)}` : '已配置'
  }
}

async function readRemoteBackupStatus() {
  const configured = Boolean(BACKUP_REMOTE_DEST)
  try {
    const raw = parseJsonObject(await readFile(remoteBackupStatePath, 'utf8')) ?? {}
    const successfulAt = raw.successfulAt ? `${raw.successfulAt}` : null
    const checkedAt = raw.checkedAt ? `${raw.checkedAt}` : successfulAt
    const successfulAtMs = successfulAt ? Date.parse(successfulAt) : NaN
    const lagHours = Number.isFinite(successfulAtMs)
      ? Math.max(0, Math.round(((Date.now() - successfulAtMs) / 36e5) * 10) / 10)
      : null
    return {
      enabled: configured || Boolean(raw.enabled),
      ok: Boolean(raw.ok ?? raw.successfulAt),
      provider: `${raw.provider ?? 'custom'}`.slice(0, 40),
      destination: maskRemoteDestination(raw.destination ?? BACKUP_REMOTE_DEST),
      successfulAt,
      checkedAt,
      lagHours,
      message: `${raw.message ?? (successfulAt ? '异地备份状态已上报' : '未找到异地备份成功记录')}`.slice(0, 240),
    }
  } catch {
    return {
      enabled: configured,
      ok: !configured,
      provider: configured ? 'custom' : 'none',
      destination: maskRemoteDestination(BACKUP_REMOTE_DEST),
      successfulAt: null,
      checkedAt: null,
      lagHours: null,
      message: configured ? '已配置异地备份目标，但尚未上报成功状态' : '未配置异地备份目标',
    }
  }
}

let packageInfoCache = null

async function readPackageInfo() {
  if (packageInfoCache) return packageInfoCache
  try {
    const raw = parseJsonObject(await readFile(path.join(projectRoot, 'package.json'), 'utf8')) ?? {}
    packageInfoCache = {
      name: `${raw.name ?? 'random-token-studio'}`,
      version: APP_CURRENT_VERSION || `${raw.version ?? '0.0.0'}`,
    }
  } catch {
    packageInfoCache = { name: 'random-token-studio', version: APP_CURRENT_VERSION || '0.0.0' }
  }
  return packageInfoCache
}

async function versionReport() {
  const pkg = await readPackageInfo()
  const center = await loadReleaseCenterCached({
    clientVersion: pkg.version,
    clientPlatform: 'server',
  })
  return {
    current: pkg.version,
    release: {
      id: APP_RELEASE_ID || null,
      sha: APP_RELEASE_SHA || null,
    },
    latestKnown: center.release?.version ?? null,
    upgradeAvailable: center.update.available,
    updateDetected: center.update.detected,
    deferredUntil: center.update.deferredUntil,
    channel: center.policy.channel,
    releaseNotesUrl: center.release?.notesUrl ?? null,
    checkedAt: center.check.checkedAt ?? new Date().toISOString(),
    message: center.update.message,
    compatibility: center.compatibility,
  }
}

async function migrationReport() {
  try {
    return await withConfiguredConn(async (conn) => {
      const [rows] = await conn.query('SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC')
      const applied = new Map(rows.map((row) => [Number(row.version), row]))
      const migrations = SCHEMA_MIGRATIONS.map((migration) => {
        const row = applied.get(Number(migration.version))
        return {
          version: migration.version,
          name: migration.name,
          status: row ? 'applied' : 'pending',
          appliedAt: row?.applied_at ? new Date(row.applied_at).toISOString() : null,
        }
      })
      const pending = migrations.filter((migration) => migration.status === 'pending')
      const latest = SCHEMA_MIGRATIONS.at(-1)
      const appliedVersions = [...applied.keys()].filter(Number.isFinite)
      return {
        ok: !pending.length,
        currentVersion: appliedVersions.length ? Math.max(...appliedVersions) : 0,
        latestVersion: latest?.version ?? 0,
        pendingCount: pending.length,
        appliedCount: migrations.length - pending.length,
        latestAppliedAt: rows.at(-1)?.applied_at ? new Date(rows.at(-1).applied_at).toISOString() : null,
        migrations,
      }
    })
  } catch (error) {
    return {
      ok: false,
      currentVersion: 0,
      latestVersion: SCHEMA_MIGRATIONS.at(-1)?.version ?? 0,
      pendingCount: 0,
      appliedCount: 0,
      latestAppliedAt: null,
      migrations: [],
      message: errorMessage(error),
    }
  }
}

async function importQueueReport() {
  try {
    return await withConfiguredConn(async (conn) => {
      const [rows] = await conn.query(
        `SELECT status, COUNT(*) AS count, MIN(updated_at) AS oldest_at
         FROM import_sessions
         WHERE deleted_at IS NULL
           AND status IN ('queued', 'running', 'failed')
         GROUP BY status`,
      )
      const counts = new Map(rows.map((row) => [row.status, Number(row.count ?? 0)]))
      const [staleRows] = await conn.execute(
        `SELECT COUNT(*) AS count
         FROM import_sessions
         WHERE deleted_at IS NULL
           AND status = 'running'
           AND COALESCE(heartbeat_at, locked_at, updated_at) < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? SECOND)`,
        [30 * 60],
      )
      const [failedRows] = await conn.query(
        `SELECT id, source_file_name, error_message, updated_at
         FROM import_sessions
         WHERE deleted_at IS NULL AND status = 'failed'
         ORDER BY updated_at DESC, id DESC
         LIMIT 5`,
      )
      const [retryRows] = await conn.execute(
        `SELECT COUNT(*) AS count, COALESCE(MAX(retry_count), 0) AS max_retry_count
         FROM import_sessions
         WHERE deleted_at IS NULL
           AND status IN ('queued', 'running')
           AND retry_count >= ?`,
        [OPS_IMPORT_RETRY_ALERT_THRESHOLD],
      )
      const queued = counts.get('queued') ?? 0
      const running = counts.get('running') ?? 0
      const failed = counts.get('failed') ?? 0
      const stale = Number(staleRows[0]?.count ?? 0)
      const retrying = Number(retryRows[0]?.count ?? 0)
      return {
        ok: failed === 0 && stale === 0,
        queued,
        running,
        failed,
        stale,
        retrying,
        maxRetryCount: Number(retryRows[0]?.max_retry_count ?? 0),
        oldestQueuedAt: rows.find((row) => row.status === 'queued')?.oldest_at ?? null,
        recentFailures: failedRows.map((row) => ({
          id: Number(row.id),
          sourceFileName: row.source_file_name ?? '',
          errorMessage: `${row.error_message ?? ''}`.slice(0, 500),
          updatedAt: row.updated_at ?? null,
        })),
      }
    })
  } catch (error) {
    return { ok: false, queued: 0, running: 0, failed: 0, stale: 0, retrying: 0, maxRetryCount: 0, oldestQueuedAt: null, recentFailures: [], message: errorMessage(error) }
  }
}

async function readRecentLogLines(filePath, limit = 80) {
  try {
    const content = await readFile(filePath, 'utf8')
    return content
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-Math.max(1, Math.min(200, Number(limit) || 80)))
      .map((line) => parseJsonObject(line) ?? line.slice(0, 1200))
  } catch {
    return []
  }
}

function sanitizedEnvironment() {
  return {
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    pid: process.pid,
    uptimeSeconds: Math.round(process.uptime()),
    memoryUsage: process.memoryUsage(),
    env: {
      backupDirConfigured: Boolean(process.env.BACKUP_DIR),
      remoteBackupConfigured: Boolean(BACKUP_REMOTE_DEST),
      accessReadOnlyDefault: /^(1|true|yes)$/i.test(process.env.ACCESS_READ_ONLY ?? ''),
      trustProxyHeaders: /^(1|true|yes)$/i.test(process.env.TRUST_PROXY_HEADERS ?? ''),
      latestVersionConfigured: Boolean(APP_LATEST_VERSION),
      updateManifestConfigured: Boolean(APP_UPDATE_MANIFEST_URL),
      opsAlertWebhookConfigured: Boolean(OPS_ALERT_WEBHOOK_URL),
    },
  }
}

async function readRestoreDrills() {
  try {
    const content = await readFile(path.join(backupDir, 'restore-drills.log'), 'utf8')
    return content
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-20)
      .reverse()
  } catch {
    return []
  }
}

async function readAlertHistory() {
  try {
    const content = await readFile(path.join(logsDir, 'ops-alert-history.log'), 'utf8')
    return content
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-20)
      .reverse()
      .map((line) => JSON.parse(line))
  } catch {
    return []
  }
}

async function imageStorageStatus() {
  if (imageStorageStatusCache && Date.now() - imageStorageStatusCache.cachedAt < IMAGE_STORAGE_STATUS_TTL_MS) {
    return imageStorageStatusCache.value
  }
  try {
    return await withConfiguredConn(async (conn) => {
      const [rows] = await conn.query(`
        SELECT COUNT(*) AS file_count, COALESCE(SUM(file_size), 0) AS total_bytes
        FROM (
          SELECT file_path, MAX(file_size) AS file_size FROM (
            SELECT file_path, file_size FROM material_assets
            UNION ALL
            SELECT thumbnail_path AS file_path, thumbnail_size AS file_size FROM material_assets WHERE thumbnail_path IS NOT NULL
            UNION ALL
            SELECT file_path, file_size FROM generation_history_assets
            UNION ALL
            SELECT thumbnail_path AS file_path, thumbnail_size AS file_size FROM generation_history_assets WHERE thumbnail_path IS NOT NULL
            UNION ALL
            SELECT file_path, file_size FROM background_assets
            UNION ALL
            SELECT thumbnail_path AS file_path, thumbnail_size AS file_size FROM background_assets WHERE thumbnail_path IS NOT NULL
          ) image_files
          GROUP BY file_path
        ) unique_files
      `)
      const value = {
        ok: true,
        fileCount: Number(rows[0]?.file_count ?? 0),
        totalBytes: Number(rows[0]?.total_bytes ?? 0),
        cachedAt: new Date().toISOString(),
      }
      imageStorageStatusCache = { cachedAt: Date.now(), value }
      return value
    })
  } catch (error) {
    const value = { ok: false, fileCount: 0, totalBytes: 0, message: errorMessage(error), cachedAt: new Date().toISOString() }
    imageStorageStatusCache = { cachedAt: Date.now(), value }
    return value
  }
}

async function scanDiskFiles(rootDir) {
  const files = []
  async function walk(dir) {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(fullPath)
      } else if (entry.isFile()) {
        const fileStat = await stat(fullPath).catch(() => null)
        if (!fileStat) continue
        files.push({
          path: path.relative(dataDir, fullPath).split(path.sep).join(path.posix.sep),
          sizeBytes: fileStat.size,
          modifiedAt: fileStat.mtime.toISOString(),
        })
      }
    }
  }
  await walk(rootDir)
  return files
}

async function runMediaConsistencyCheck(withConnection, withReadConnection = withConnection) {
  // 中文注释：磁盘遍历与哈希可能很慢，读完引用即归还连接，报告保存再单独借用。
  const [referenceRows] = await withReadConnection((conn) => conn.query(`
    SELECT file_path, MAX(file_size) AS file_size, MAX(content_hash) AS content_hash,
      MAX(hash_source_name) AS hash_source_name, COUNT(*) AS reference_count
    FROM (
      SELECT file_path, file_size, content_hash, NULL AS hash_source_name FROM material_assets
      UNION ALL
      SELECT thumbnail_path AS file_path, thumbnail_size AS file_size, NULL AS content_hash, NULL AS hash_source_name FROM material_assets WHERE thumbnail_path IS NOT NULL
      UNION ALL
      SELECT file_path, file_size, NULL AS content_hash, file_name AS hash_source_name FROM generation_history_assets
      UNION ALL
      SELECT thumbnail_path AS file_path, thumbnail_size AS file_size, NULL AS content_hash, NULL AS hash_source_name FROM generation_history_assets WHERE thumbnail_path IS NOT NULL
      UNION ALL
      SELECT file_path, file_size, content_hash, NULL AS hash_source_name FROM background_assets
      UNION ALL
      SELECT thumbnail_path AS file_path, thumbnail_size AS file_size, NULL AS content_hash, NULL AS hash_source_name FROM background_assets WHERE thumbnail_path IS NOT NULL
    ) refs
    GROUP BY file_path
  `))
  const references = new Map(
    referenceRows.map((row) => [
      row.file_path,
      {
        filePath: row.file_path,
        fileSize: Number(row.file_size ?? 0),
        contentHash: `${row.content_hash ?? ''}`.trim().toLowerCase(),
        contentHashPrefix: /^([a-f0-9]{24})-/i.exec(`${row.hash_source_name ?? ''}`)?.[1]?.toLowerCase() ?? '',
        referenceCount: Number(row.reference_count ?? 0),
      },
    ]),
  )
  const diskFiles = [
    ...(await scanDiskFiles(materialUploadDir)),
    ...(await scanDiskFiles(backgroundUploadDir)),
  ]
  const diskByPath = new Map(diskFiles.map((file) => [file.path, file]))
  const missingFiles = []
  const sizeMismatches = []
  const hashMismatches = []
  for (const reference of references.values()) {
    const diskFile = diskByPath.get(reference.filePath)
    if (!diskFile) {
      missingFiles.push(reference)
      continue
    }
    if (reference.fileSize && diskFile.sizeBytes !== reference.fileSize) {
      sizeMismatches.push({
        ...reference,
        diskSize: diskFile.sizeBytes,
      })
      continue
    }
    if (reference.contentHash || reference.contentHashPrefix) {
      const content = await readFile(path.join(dataDir, diskFile.path)).catch(() => null)
      const actualHash = content ? createHash('sha256').update(content).digest('hex') : ''
      if (
        (reference.contentHash && actualHash !== reference.contentHash)
        || (reference.contentHashPrefix && !actualHash.startsWith(reference.contentHashPrefix))
      ) {
        hashMismatches.push({
          ...reference,
          actualHash,
        })
      }
    }
  }
  const orphanFiles = diskFiles
    .filter((file) => !references.has(file.path))
    .map((file) => ({
      filePath: file.path,
      fileSize: file.sizeBytes,
      modifiedAt: file.modifiedAt,
    }))
  const status = missingFiles.length || orphanFiles.length || sizeMismatches.length || hashMismatches.length ? 'warning' : 'ok'
  const report = {
    status,
    referencedFileCount: references.size,
    checkedFileCount: diskFiles.length,
    missingCount: missingFiles.length,
    orphanCount: orphanFiles.length,
    sizeMismatchCount: sizeMismatches.length,
    hashMismatchCount: hashMismatches.length,
    missingFiles: missingFiles.slice(0, 200),
    orphanFiles: orphanFiles.slice(0, 200),
    sizeMismatches: sizeMismatches.slice(0, 200),
    hashMismatches: hashMismatches.slice(0, 200),
    checkedAt: new Date().toISOString(),
  }
  await withConnection((conn) => conn.execute(
    `INSERT INTO media_consistency_reports
      (status, referenced_file_count, checked_file_count, missing_count, orphan_count, report_json)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      report.status,
      report.referencedFileCount,
      report.checkedFileCount,
      report.missingCount,
      report.orphanCount,
      JSON.stringify(report),
    ],
  ))
  return report
}

async function latestMediaConsistencyReport() {
  try {
    return await withConfiguredConn(async (conn) => {
      const [rows] = await conn.query(`
        SELECT status, referenced_file_count, checked_file_count, missing_count, orphan_count, report_json,
          DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
        FROM media_consistency_reports
        ORDER BY id DESC
        LIMIT 1
      `)
      if (!rows.length) {
        return {
          ok: true,
          status: 'pending',
          referencedFileCount: 0,
          checkedFileCount: 0,
          missingCount: 0,
          orphanCount: 0,
          sizeMismatchCount: 0,
          hashMismatchCount: 0,
          createdAt: null,
        }
      }
      const parsed = parseJsonObject(rows[0].report_json) ?? {}
      return {
        ok: rows[0].status === 'ok',
        status: rows[0].status,
        referencedFileCount: Number(rows[0].referenced_file_count ?? 0),
        checkedFileCount: Number(rows[0].checked_file_count ?? 0),
        missingCount: Number(rows[0].missing_count ?? 0),
        orphanCount: Number(rows[0].orphan_count ?? 0),
        sizeMismatchCount: Number(parsed.sizeMismatchCount ?? 0),
        hashMismatchCount: Number(parsed.hashMismatchCount ?? 0),
        createdAt: rows[0].created_at,
        missingFiles: Array.isArray(parsed.missingFiles) ? parsed.missingFiles.slice(0, 20) : [],
        orphanFiles: Array.isArray(parsed.orphanFiles) ? parsed.orphanFiles.slice(0, 20) : [],
      }
    })
  } catch (error) {
    return { ok: false, status: 'error', message: errorMessage(error), referencedFileCount: 0, checkedFileCount: 0, missingCount: 0, orphanCount: 0 }
  }
}

async function displayObservationStatus() {
  try {
    return await withConfiguredConn(async (conn) => {
      const [[summary]] = await conn.query(`
        SELECT
          COUNT(*) AS total_count,
          SUM(event_type = 'feedback') AS feedback_count,
          SUM(event_type = 'expand') AS expand_count,
          SUM(quality_score < 75) AS low_quality_count,
          ROUND(AVG(quality_score)) AS average_score
        FROM display_observations
        WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
      `)
      const [riskRows] = await conn.query(`
        SELECT risk_flags_json
        FROM display_observations
        WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
        ORDER BY id DESC
        LIMIT 500
      `)
      const [recentRows] = await conn.query(`
        SELECT event_type, item_key, kind, preferred_mode, quality_score, risk_flags_json,
          DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
        FROM display_observations
        ORDER BY id DESC
        LIMIT 8
      `)
      const riskCounts = new Map()
      for (const row of riskRows) {
        for (const flag of parseJsonStringArray(row.risk_flags_json)) {
          riskCounts.set(flag, (riskCounts.get(flag) ?? 0) + 1)
        }
      }
      return {
        ok: true,
        totalCount: Number(summary.total_count ?? 0),
        feedbackCount: Number(summary.feedback_count ?? 0),
        expandCount: Number(summary.expand_count ?? 0),
        lowQualityCount: Number(summary.low_quality_count ?? 0),
        averageScore: Number(summary.average_score ?? 0),
        topRiskFlags: [...riskCounts.entries()]
          .sort((left, right) => right[1] - left[1])
          .slice(0, 6)
          .map(([flag, count]) => ({ flag, count })),
        recent: recentRows.map((row) => ({
          eventType: row.event_type,
          itemKey: row.item_key,
          kind: row.kind,
          preferredMode: row.preferred_mode,
          qualityScore: Number(row.quality_score ?? 0),
          riskFlags: parseJsonStringArray(row.risk_flags_json),
          createdAt: row.created_at,
        })),
      }
    })
  } catch (error) {
    return { ok: false, totalCount: 0, feedbackCount: 0, lowQualityCount: 0, averageScore: 0, topRiskFlags: [], recent: [], message: errorMessage(error) }
  }
}

function numberValue(value) {
  return Number(value ?? 0) || 0
}

function qualityIssue(severity, code, label, count, suggestion) {
  return {
    severity,
    code,
    label,
    count: numberValue(count),
    suggestion,
  }
}

async function latestMediaReportForDiagnostics(conn) {
  const [rows] = await conn.query(`
    SELECT status, referenced_file_count, checked_file_count, missing_count, orphan_count, report_json,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM media_consistency_reports
    ORDER BY id DESC
    LIMIT 1
  `)
  if (!rows.length) {
    return {
      status: 'pending',
      referencedFileCount: 0,
      checkedFileCount: 0,
      missingCount: 0,
      orphanCount: 0,
      sizeMismatchCount: 0,
      hashMismatchCount: 0,
      checkedAt: null,
    }
  }
  const parsed = parseJsonObject(rows[0].report_json) ?? {}
  return {
    status: rows[0].status,
    referencedFileCount: numberValue(rows[0].referenced_file_count),
    checkedFileCount: numberValue(rows[0].checked_file_count),
    missingCount: numberValue(rows[0].missing_count),
    orphanCount: numberValue(rows[0].orphan_count),
    sizeMismatchCount: numberValue(parsed.sizeMismatchCount),
    hashMismatchCount: numberValue(parsed.hashMismatchCount),
    checkedAt: rows[0].created_at,
    missingFiles: Array.isArray(parsed.missingFiles) ? parsed.missingFiles.slice(0, 20) : [],
    orphanFiles: Array.isArray(parsed.orphanFiles) ? parsed.orphanFiles.slice(0, 20) : [],
    sizeMismatches: Array.isArray(parsed.sizeMismatches) ? parsed.sizeMismatches.slice(0, 20) : [],
    hashMismatches: Array.isArray(parsed.hashMismatches) ? parsed.hashMismatches.slice(0, 20) : [],
  }
}

async function loadDuplicateMaterialReport(conn, limit = 40) {
  const safeLimit = Math.max(5, Math.min(100, Math.trunc(Number(limit) || 40)))
  const [materialRows] = await conn.query(`
    SELECT duplicate_key, COUNT(*) AS item_count, COUNT(DISTINCT group_id) AS group_count,
      MIN(value_preview) AS preview,
      GROUP_CONCAT(sample ORDER BY id SEPARATOR '\n') AS sample_text
    FROM (
      SELECT i.id, i.group_id,
        COALESCE(NULLIF(i.content_hash, ''), LOWER(TRIM(i.value))) AS duplicate_key,
        SUBSTRING(i.value, 1, 120) AS value_preview,
        CONCAT('#', i.id, ' · ', g.name, ' · ', COALESCE(NULLIF(i.title, ''), SUBSTRING(i.value, 1, 60))) AS sample
      FROM material_items i
      INNER JOIN material_groups g ON g.id = i.group_id
      WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL AND TRIM(COALESCE(i.value, '')) <> ''
    ) duplicate_source
    GROUP BY duplicate_key
    HAVING COUNT(*) > 1
    ORDER BY item_count DESC, group_count DESC
    LIMIT ${safeLimit}
  `)
  const [quoteRows] = await conn.query(`
    SELECT duplicate_key, COUNT(*) AS item_count, COUNT(DISTINCT group_id) AS group_count,
      MIN(value_preview) AS preview,
      GROUP_CONCAT(sample ORDER BY id SEPARATOR '\n') AS sample_text
    FROM (
      SELECT q.id, q.group_id, LOWER(TRIM(q.value)) AS duplicate_key,
        SUBSTRING(q.value, 1, 120) AS value_preview,
        CONCAT('#', q.id, ' · ', g.name, ' · ', SUBSTRING(q.value, 1, 70)) AS sample
      FROM quote_items q
      INNER JOIN quote_groups g ON g.id = q.group_id
      WHERE q.deleted_at IS NULL AND g.deleted_at IS NULL AND TRIM(COALESCE(q.value, '')) <> ''
    ) duplicate_source
    GROUP BY duplicate_key
    HAVING COUNT(*) > 1
    ORDER BY item_count DESC, group_count DESC
    LIMIT ${safeLimit}
  `)
  const groups = [
    ...materialRows.map((row) => ({
      source: 'material',
      duplicateKey: row.duplicate_key,
      itemCount: numberValue(row.item_count),
      groupCount: numberValue(row.group_count),
      preview: row.preview ?? '',
      samples: `${row.sample_text ?? ''}`.split('\n').filter(Boolean).slice(0, 8),
    })),
    ...quoteRows.map((row) => ({
      source: 'quote',
      duplicateKey: row.duplicate_key,
      itemCount: numberValue(row.item_count),
      groupCount: numberValue(row.group_count),
      preview: row.preview ?? '',
      samples: `${row.sample_text ?? ''}`.split('\n').filter(Boolean).slice(0, 8),
    })),
  ].sort((left, right) => right.itemCount - left.itemCount).slice(0, safeLimit)
  return {
    totalGroups: groups.length,
    duplicateItemCount: groups.reduce((total, group) => total + group.itemCount, 0),
    groups,
  }
}

async function loadDataQualityReport(conn) {
  const [[groupCounts]] = await conn.query(`
    SELECT
      COUNT(*) AS total_count,
      SUM(deleted_at IS NULL) AS active_count,
      SUM(deleted_at IS NULL AND archived = 1) AS archived_count,
      SUM(deleted_at IS NOT NULL) AS deleted_count
    FROM material_groups
  `)
  const [[materialCounts]] = await conn.query(`
    SELECT
      COUNT(*) AS active_count,
      SUM(i.enabled = 0) AS disabled_count,
      SUM(i.weight <= 0) AS zero_weight_count,
      SUM(TRIM(COALESCE(i.value, '')) = '' AND COALESCE(a.asset_count, 0) = 0) AS empty_count,
      SUM(i.import_session_id IS NOT NULL) AS imported_count
    FROM material_items i
    INNER JOIN material_groups g ON g.id = i.group_id
    LEFT JOIN (
      SELECT item_id, COUNT(*) AS asset_count
      FROM material_assets
      GROUP BY item_id
    ) a ON a.item_id = i.id
    WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL
  `)
  const [[quoteCounts]] = await conn.query(`
    SELECT
      COUNT(*) AS active_count,
      SUM(q.enabled = 0) AS disabled_count,
      SUM(q.weight <= 0) AS zero_weight_count,
      SUM(TRIM(COALESCE(q.value, '')) = '') AS empty_count
    FROM quote_items q
    INNER JOIN quote_groups g ON g.id = q.group_id
    WHERE q.deleted_at IS NULL AND g.deleted_at IS NULL
  `)
  const [[historyCounts]] = await conn.query(`
    SELECT
      COUNT(*) AS active_count,
      SUM(TRIM(COALESCE(result, '')) = '') AS empty_count,
      SUM(result_payload IS NOT NULL) AS media_result_count
    FROM generation_history
    WHERE deleted_at IS NULL
  `)
  const [[emptyGroupCounts]] = await conn.query(`
    SELECT COUNT(*) AS empty_count
    FROM (
      SELECT g.id, COUNT(i.id) AS item_count
      FROM material_groups g
      LEFT JOIN material_items i ON i.group_id = g.id AND i.deleted_at IS NULL
      WHERE g.deleted_at IS NULL AND g.archived = 0
      GROUP BY g.id
      HAVING COUNT(i.id) = 0
    ) empty_groups
  `)
  const [[recycleCounts]] = await conn.query(`
    SELECT
      (SELECT COUNT(*) FROM material_groups WHERE deleted_at IS NOT NULL) +
      (SELECT COUNT(*) FROM material_items WHERE deleted_at IS NOT NULL) +
      (SELECT COUNT(*) FROM quote_groups WHERE deleted_at IS NOT NULL) +
      (SELECT COUNT(*) FROM quote_items WHERE deleted_at IS NOT NULL) +
      (SELECT COUNT(*) FROM generation_history WHERE deleted_at IS NOT NULL) AS total_count
  `)
  const duplicates = await loadDuplicateMaterialReport(conn, 40)
  const media = await latestMediaReportForDiagnostics(conn)
  const accessFailures = summarizeAccessFailures()
  const issues = [
    qualityIssue('warning', 'empty_material', '空素材', materialCounts.empty_count, '批量删除或补全文字、图片内容'),
    qualityIssue('info', 'disabled_material', '已停用素材', materialCounts.disabled_count, '确认停用是否符合当前素材库策略'),
    qualityIssue('info', 'zero_weight_material', '零权重素材', materialCounts.zero_weight_count, '如需参与随机请批量调整权重'),
    qualityIssue('warning', 'empty_group', '空素材库', emptyGroupCounts.empty_count, '归档或合并长期空素材库'),
    qualityIssue('warning', 'empty_quote', '空语录', quoteCounts.empty_count, '清理空语录避免随机结果异常'),
    qualityIssue('warning', 'duplicate_content', '重复素材/语录', duplicates.totalGroups, '在重复检测报告中合并或删除重复项'),
    qualityIssue('critical', 'missing_media', '缺失媒体文件', media.missingCount, '从备份恢复文件，或删除失效媒体引用'),
    qualityIssue('warning', 'media_size_mismatch', '媒体大小异常', media.sizeMismatchCount, '重新上传文件或重新生成缩略图'),
    qualityIssue('critical', 'media_hash_mismatch', '媒体内容校验失败', media.hashMismatchCount, '从可信备份恢复或重新上传原文件'),
    qualityIssue('info', 'recycle_entries', '回收站条目', recycleCounts.total_count, '确认后恢复或保留，避免误删长期未处理'),
    qualityIssue('warning', 'access_failures', '访问失败记录', accessFailures.length, '检查是否有异常来源或密码输入错误'),
  ].filter((issue) => issue.count > 0)
  const penalty = issues.reduce((total, issue) => {
    if (issue.severity === 'critical') return total + 18
    if (issue.severity === 'warning') return total + 8
    return total + 3
  }, 0)
  return {
    score: Math.max(0, 100 - penalty),
    checkedAt: new Date().toISOString(),
    summary: {
      materialGroups: {
        total: numberValue(groupCounts.total_count),
        active: numberValue(groupCounts.active_count),
        archived: numberValue(groupCounts.archived_count),
        deleted: numberValue(groupCounts.deleted_count),
      },
      materialItems: {
        active: numberValue(materialCounts.active_count),
        disabled: numberValue(materialCounts.disabled_count),
        zeroWeight: numberValue(materialCounts.zero_weight_count),
        empty: numberValue(materialCounts.empty_count),
        imported: numberValue(materialCounts.imported_count),
      },
      quoteItems: {
        active: numberValue(quoteCounts.active_count),
        disabled: numberValue(quoteCounts.disabled_count),
        zeroWeight: numberValue(quoteCounts.zero_weight_count),
        empty: numberValue(quoteCounts.empty_count),
      },
      history: {
        active: numberValue(historyCounts.active_count),
        empty: numberValue(historyCounts.empty_count),
        mediaResults: numberValue(historyCounts.media_result_count),
      },
      recycleEntries: numberValue(recycleCounts.total_count),
    },
    issues,
  }
}

async function loadDataDiagnostics(conn, options = {}) {
  const quality = await loadDataQualityReport(conn)
  const duplicates = await loadDuplicateMaterialReport(conn, options.duplicateLimit)
  const media = await latestMediaReportForDiagnostics(conn)
  return {
    checkedAt: new Date().toISOString(),
    quality,
    duplicates,
    media,
    accessFailures: summarizeAccessFailures(),
  }
}

async function createDiagnosticBundle(conn, options = {}) {
  const diagnostics = await loadDataDiagnostics(conn, options)
  const status = await opsStatus()
  const content = {
    exportedAt: new Date().toISOString(),
    service: 'random-token-studio',
    version: status.version,
    environment: sanitizedEnvironment(),
    health: await publicHealthStatus(status),
    migration: status.migration,
    status,
    diagnostics,
    logs: {
      access: await readRecentLogLines(accessLogPath, 80),
      error: await readRecentLogLines(errorLogPath, 80),
      audit: await readRecentLogLines(auditLogPath, 80),
    },
  }
  return {
    fileName: `random-token-diagnostic-${new Date().toISOString().slice(0, 10)}.json`,
    mimeType: 'application/json',
    content: JSON.stringify(content, null, 2),
  }
}

async function writeBackupStatus(status) {
  await mkdir(dataDir, { recursive: true })
  await writeFile(backupStatePath, `${JSON.stringify(status, null, 2)}\n`)
}

/** 公开探活只报容量类告警，不把 backup_missing 等运维项算进 alertCount。 */
function buildPublicHealthAlerts(status) {
  const alerts = []
  if (status.disk && !status.disk.ok) {
    const usedPercent = Number(status.disk.usedPercent ?? 0)
    alerts.push({
      code: 'disk_low',
      level: 'warning',
      message: status.disk.message || `磁盘已用 ${usedPercent}%，达到告警阈值`,
    })
  }
  if (status.memory && !status.memory.ok) {
    const usedPercent = Number(status.memory.usedPercent ?? 0)
    alerts.push({
      code: 'memory_low',
      level: 'warning',
      message: status.memory.message || `内存已用 ${usedPercent}%，达到告警阈值`,
    })
  }
  if (status.remoteBackup?.enabled && !status.remoteBackup.ok) {
    alerts.push({
      code: 'remote_backup_unhealthy',
      level: 'warning',
      message: status.remoteBackup.message ?? '异地备份状态异常',
    })
  }
  return alerts
}

function buildOpsAlerts(status) {
  const alerts = []
  if (!status.database.ok) {
    alerts.push({ code: 'database_unhealthy', level: 'critical', message: status.database.message ?? '数据库连接异常' })
  }
  if (!status.disk.ok) {
    alerts.push({ code: 'disk_low', level: 'warning', message: status.disk.message ?? '磁盘空间不足' })
  }
  if (status.memory && !status.memory.ok) {
    alerts.push({ code: 'memory_low', level: 'warning', message: status.memory.message ?? '内存不足' })
  }
  if (!status.backup?.successfulAt) {
    alerts.push({ code: 'backup_missing', level: 'warning', message: '还没有成功备份记录' })
  } else {
    const backupAgeHours = (Date.now() - Date.parse(status.backup.successfulAt)) / 36e5
    if (Number.isFinite(backupAgeHours) && backupAgeHours > OPS_BACKUP_MAX_AGE_HOURS) {
      alerts.push({ code: 'backup_stale', level: 'warning', message: `最近备份已超过 ${OPS_BACKUP_MAX_AGE_HOURS} 小时` })
    }
  }
  if (status.mediaConsistency && status.mediaConsistency.status !== 'pending' && !status.mediaConsistency.ok) {
    alerts.push({
      code: 'media_inconsistent',
      level: 'warning',
      message: `媒体巡检异常：缺失 ${status.mediaConsistency.missingCount ?? 0}，孤儿 ${status.mediaConsistency.orphanCount ?? 0}`,
    })
  }
  if (status.remoteBackup?.enabled && !status.remoteBackup.ok) {
    alerts.push({ code: 'remote_backup_unhealthy', level: 'warning', message: status.remoteBackup.message ?? '异地备份状态异常' })
  }
  if (status.version?.upgradeAvailable) {
    alerts.push({ code: 'upgrade_available', level: 'info', message: `有新版本可升级：${status.version.latestKnown}` })
  }
  if (status.migration && !status.migration.ok) {
    alerts.push({ code: 'migration_pending', level: 'warning', message: `数据库迁移待处理：${status.migration.pendingCount ?? 0} 项` })
  }
  if (status.importQueue?.stale) {
    alerts.push({ code: 'import_queue_stale', level: 'critical', message: `导入队列有 ${status.importQueue.stale} 个心跳超时任务` })
  }
  if (status.importQueue?.failed) {
    alerts.push({ code: 'import_queue_failed', level: 'warning', message: `导入队列有 ${status.importQueue.failed} 个失败任务` })
  }
  if ((status.importQueue?.queued ?? 0) > 100) {
    alerts.push({ code: 'import_queue_backlog', level: 'warning', message: `导入队列积压 ${status.importQueue.queued} 个任务` })
  }
  if (status.importQueue?.retrying) {
    alerts.push({ code: 'import_queue_retrying', level: 'warning', message: `导入队列有 ${status.importQueue.retrying} 个任务连续重试，最高 ${status.importQueue.maxRetryCount ?? 0} 次` })
  }
  if (OPS_IMPORT_STAGING_MAX_BYTES && (status.importStorage?.stagingBytes ?? 0) >= OPS_IMPORT_STAGING_MAX_BYTES) {
    alerts.push({ code: 'import_staging_backlog', level: 'warning', message: `导入暂存文件已占用 ${status.importStorage.stagingBytes} 字节` })
  }
  for (const alert of status.performance?.alerts ?? []) alerts.push(alert)
  return alerts
}

async function notifyOpsAlerts(status) {
  if (!OPS_ALERT_WEBHOOK_URL || !status.alerts.length) return
  const key = status.alerts.map((alert) => alert.code).sort().join('|')
  const now = Date.now()
  const previous = await readFile(alertStatePath, 'utf8')
    .then((content) => JSON.parse(content))
    .catch(() => null)
  if (previous?.key === key && now - Number(previous.sentAtMs ?? 0) < OPS_ALERT_MIN_INTERVAL_MS) {
    return
  }

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), OPS_ALERT_TIMEOUT_MS)
  let response
  try {
    response = await fetch(OPS_ALERT_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        service: status.service,
        time: status.time,
        alerts: status.alerts,
      }),
      signal: controller.signal,
    })
  } catch {
    response = undefined
  } finally {
    clearTimeout(timeoutId)
    await response?.body?.cancel?.().catch(() => undefined)
  }
  await mkdir(dataDir, { recursive: true })
  await appendJsonLog(path.join(logsDir, 'ops-alert-history.log'), {
    time: new Date().toISOString(),
    ok: Boolean(response?.ok),
    statusCode: response?.status ?? 0,
    alerts: status.alerts.map((alert) => alert.code),
  })
  if (!response?.ok) return
  await writeFile(alertStatePath, `${JSON.stringify({ key, sentAtMs: now }, null, 2)}\n`).catch(() => undefined)
}

let cachedPublicHealth = null
let publicHealthPromise = null
const PUBLIC_HEALTH_CACHE_MS = 5000

async function cachedPublicHealthStatusSource() {
  const now = Date.now()
  if (cachedPublicHealth && now - cachedPublicHealth.createdAt < PUBLIC_HEALTH_CACHE_MS) return cachedPublicHealth.status
  publicHealthPromise ??= publicHealthStatusSource()
    .then((status) => {
      cachedPublicHealth = { createdAt: Date.now(), status }
      return status
    })
    .finally(() => { publicHealthPromise = null })
  return publicHealthPromise
}

async function publicHealthStatus(sourceStatus = null) {
  const status = sourceStatus ?? await cachedPublicHealthStatusSource()
  const alerts = buildPublicHealthAlerts(status)
  return {
    // Capacity warnings stay in checks/alerts; ok 仍只看 database + migration，避免代理探活误杀。
    ok: Boolean(status.database?.ok && status.migration?.ok),
    service: status.service,
    version: status.version?.current ?? '0.0.0',
    release: status.version?.release ?? { id: null, sha: null },
    time: status.time,
    uptimeSeconds: status.uptimeSeconds,
    checks: {
      database: {
        ok: Boolean(status.database?.ok),
        status: status.database?.ok ? 'ok' : 'error',
      },
      disk: {
        ok: Boolean(status.disk?.ok),
        status: status.disk?.ok ? 'ok' : 'warning',
        usedPercent: Number(status.disk?.usedPercent ?? 0),
      },
      memory: {
        ok: status.memory ? Boolean(status.memory.ok) : true,
        status: status.memory ? (status.memory.ok ? 'ok' : 'warning') : 'unknown',
        usedPercent: Number(status.memory?.usedPercent ?? 0),
      },
      backup: {
        ok: Boolean(status.backup?.successfulAt),
        status: status.backup?.successfulAt ? 'ok' : 'missing',
      },
      remoteBackup: {
        ok: Boolean(status.remoteBackup?.ok),
        status: status.remoteBackup?.enabled ? (status.remoteBackup.ok ? 'ok' : 'warning') : 'disabled',
      },
      migration: {
        ok: Boolean(status.migration?.ok),
        status: status.migration?.ok ? 'ok' : 'pending',
        currentVersion: status.migration?.currentVersion ?? 0,
        latestVersion: status.migration?.latestVersion ?? 0,
      },
    },
    alerts,
    alertCount: alerts.length,
  }
}

async function publicHealthStatusSource() {
  const [database, disk, memory, backup, remoteBackup, version, migration] = await Promise.all([
    databaseHealth().catch((error) => ({ ok: false, message: errorMessage(error) })),
    diskHealth().catch((error) => ({ ok: false, message: errorMessage(error) })),
    Promise.resolve(memoryHealth()).catch((error) => ({ ok: false, message: errorMessage(error) })),
    readBackupStatus(),
    readRemoteBackupStatus(),
    versionReport().catch(() => ({ current: '0.0.0' })),
    migrationReport().catch(() => ({ ok: false, currentVersion: 0, latestVersion: 0 })),
  ])
  return {
    ok: Boolean(database.ok && migration.ok),
    service: 'random-token-studio',
    time: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    version,
    migration,
    database,
    disk,
    memory,
    backup,
    remoteBackup,
    alerts: [],
  }
}

async function opsStatus() {
  const [database, disk, memory, backup, remoteBackup, backupFiles, restoreDrills, alertHistory, imageStorage, mediaConsistency, displayObservations, performance, version, migration, importQueue, importStorage] = await Promise.all([
    databaseHealth(),
    diskHealth().catch((error) => ({ ok: false, message: errorMessage(error) })),
    Promise.resolve().then(() => memoryHealth()).catch((error) => ({ ok: false, message: errorMessage(error) })),
    readBackupStatus(),
    readRemoteBackupStatus(),
    readBackupFiles(),
    readRestoreDrills(),
    readAlertHistory(),
    imageStorageStatus(),
    latestMediaConsistencyReport(),
    displayObservationStatus(),
    performanceStatus(),
    versionReport(),
    migrationReport(),
    importQueueReport(),
    importStorageStatus(),
  ])
  const status = {
    ok: Boolean(database.ok && disk.ok && memory.ok && (!remoteBackup.enabled || remoteBackup.ok) && migration.ok && importQueue.ok),
    service: 'random-token-studio',
    startedAt,
    time: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    version,
    migration,
    importQueue,
    importStorage,
    database,
    disk,
    memory,
    backup,
    remoteBackup,
    backupFiles,
    restoreDrills,
    alertHistory,
    imageStorage,
    mediaConsistency,
    displayObservations,
    performance,
    accessFailures: summarizeAccessFailures(),
    logs: {
      accessLogPath,
      errorLogPath,
      auditLogPath,
      performanceMetricsLogPath,
    },
  }
  return {
    ...status,
    alerts: buildOpsAlerts(status),
  }
}

export {
  buildOpsAlerts,
  buildPublicHealthAlerts,
  createDiagnosticBundle,
  loadDataDiagnostics,
  notifyOpsAlerts,
  opsStatus,
  publicHealthStatus,
  runMediaConsistencyCheck,
  writeBackupStatus,
}
