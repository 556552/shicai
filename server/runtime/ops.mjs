import { mkdir, readFile, readdir, stat, statfs, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { databaseHealth } from '../db/connection.mjs'
import { errorMessage } from '../utils/errors.mjs'
import { parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { backgroundUploadDir, materialUploadDir } from '../media/assets.mjs'
import { appendJsonLog, summarizeAccessFailures } from './access.mjs'
import { withConfiguredConn } from './schema.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import {
  APP_LATEST_VERSION,
  APP_RELEASE_NOTES_URL,
  BACKUP_REMOTE_DEST,
  OPS_ALERT_MIN_INTERVAL_MS,
  OPS_ALERT_WEBHOOK_URL,
  OPS_BACKUP_MAX_AGE_HOURS,
  accessLogPath,
  alertStatePath,
  auditLogPath,
  backupDir,
  backupStatePath,
  dataDir,
  errorLogPath,
  logsDir,
  projectRoot,
  remoteBackupStatePath,
} from './config.mjs'

const startedAt = new Date().toISOString()
const IMAGE_STORAGE_STATUS_TTL_MS = 30_000
let imageStorageStatusCache = null

// 中文注释：是什么：diskHealth 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 diskHealth 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function diskHealth() {
  await mkdir(dataDir, { recursive: true })
  const stats = await statfs(dataDir)
  const freeBytes = Number(stats.bavail) * Number(stats.bsize)
  const totalBytes = Number(stats.blocks) * Number(stats.bsize)
  return {
    ok: freeBytes > 1024 * 1024 * 1024,
    freeBytes,
    totalBytes,
    usedPercent: totalBytes ? Math.round(((totalBytes - freeBytes) / totalBytes) * 100) : 0,
  }
}

// 中文注释：是什么：readBackupStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readBackupStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readBackupStatus() {
  try {
    return JSON.parse(await readFile(backupStatePath, 'utf8'))
  } catch {
    return null
  }
}

// 中文注释：是什么：readBackupFiles 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readBackupFiles 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readBackupFiles() {
  try {
    const names = await readdir(backupDir)
    const archives = await Promise.all(
      names
        // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .filter((name) => /^random_token_studio_full-.*\.tar\.gz$/.test(name))
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
      // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
      version: `${raw.version ?? '0.0.0'}`,
    }
  } catch {
    packageInfoCache = { name: 'random-token-studio', version: '0.0.0' }
  }
  return packageInfoCache
}

function compareVersions(left, right) {
  const leftParts = `${left ?? ''}`.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0)
  const rightParts = `${right ?? ''}`.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0)
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    const delta = (leftParts[index] ?? 0) - (rightParts[index] ?? 0)
    if (delta) return delta
  }
  return 0
}

async function versionReport() {
  const pkg = await readPackageInfo()
  const latestKnown = APP_LATEST_VERSION || null
  const upgradeAvailable = Boolean(latestKnown && compareVersions(pkg.version, latestKnown) < 0)
  return {
    current: pkg.version,
    latestKnown,
    upgradeAvailable,
    releaseNotesUrl: APP_RELEASE_NOTES_URL || null,
    checkedAt: new Date().toISOString(),
    message: upgradeAvailable ? `发现新版本 ${latestKnown}` : '当前没有配置新版本提示',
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
      opsAlertWebhookConfigured: Boolean(OPS_ALERT_WEBHOOK_URL),
    },
  }
}

// 中文注释：是什么：readRestoreDrills 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readRestoreDrills 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：readAlertHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readAlertHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readAlertHistory() {
  try {
    const content = await readFile(path.join(logsDir, 'ops-alert-history.log'), 'utf8')
    return content
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-20)
      .reverse()
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .map((line) => JSON.parse(line))
  } catch {
    return []
  }
}

// 中文注释：是什么：imageStorageStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 imageStorageStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function imageStorageStatus() {
  if (imageStorageStatusCache && Date.now() - imageStorageStatusCache.cachedAt < IMAGE_STORAGE_STATUS_TTL_MS) {
    return imageStorageStatusCache.value
  }
  try {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：统计查询需要已迁移的媒体表；用处：图片存储健康状态；目的：复用数据库基础层连接生命周期。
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

// 中文注释：是什么：scanDiskFiles 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scanDiskFiles 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function scanDiskFiles(rootDir) {
  const files = []
  // 中文注释：是什么：walk 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 walk 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  async function walk(dir) {
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(fullPath)
      } else if (entry.isFile()) {
        // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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

// 中文注释：是什么：runMediaConsistencyCheck 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 runMediaConsistencyCheck 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function runMediaConsistencyCheck(conn) {
  const [referenceRows] = await conn.query(`
    SELECT file_path, MAX(file_size) AS file_size, COUNT(*) AS reference_count
    FROM (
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
    ) refs
    GROUP BY file_path
  `)
  const references = new Map(
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    referenceRows.map((row) => [
      row.file_path,
      {
        filePath: row.file_path,
        fileSize: Number(row.file_size ?? 0),
        referenceCount: Number(row.reference_count ?? 0),
      },
    ]),
  )
  const diskFiles = [
    ...(await scanDiskFiles(materialUploadDir)),
    ...(await scanDiskFiles(backgroundUploadDir)),
  ]
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const diskByPath = new Map(diskFiles.map((file) => [file.path, file]))
  const missingFiles = []
  const sizeMismatches = []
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
    }
  }
  const orphanFiles = diskFiles
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .filter((file) => !references.has(file.path))
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((file) => ({
      filePath: file.path,
      fileSize: file.sizeBytes,
      modifiedAt: file.modifiedAt,
    }))
  const status = missingFiles.length || orphanFiles.length || sizeMismatches.length ? 'warning' : 'ok'
  const report = {
    status,
    referencedFileCount: references.size,
    checkedFileCount: diskFiles.length,
    missingCount: missingFiles.length,
    orphanCount: orphanFiles.length,
    sizeMismatchCount: sizeMismatches.length,
    missingFiles: missingFiles.slice(0, 200),
    orphanFiles: orphanFiles.slice(0, 200),
    sizeMismatches: sizeMismatches.slice(0, 200),
    checkedAt: new Date().toISOString(),
  }
  await conn.execute(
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
  )
  return report
}

// 中文注释：是什么：latestMediaConsistencyReport 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 latestMediaConsistencyReport 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function latestMediaConsistencyReport() {
  try {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：读取巡检报告前需要确保报告表已迁移；用处：运维状态汇总；目的：避免本函数直接处理连接和迁移。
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
        createdAt: rows[0].created_at,
        missingFiles: Array.isArray(parsed.missingFiles) ? parsed.missingFiles.slice(0, 20) : [],
        orphanFiles: Array.isArray(parsed.orphanFiles) ? parsed.orphanFiles.slice(0, 20) : [],
      }
    })
  } catch (error) {
    return { ok: false, status: 'error', message: errorMessage(error), referencedFileCount: 0, checkedFileCount: 0, missingCount: 0, orphanCount: 0 }
  }
}

// 中文注释：是什么：displayObservationStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayObservationStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function displayObservationStatus() {
  try {
    // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：展示观察状态依赖已迁移的观察表；用处：运维状态汇总；目的：集中复用数据库连接基础层。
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
          // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          .sort((left, right) => right[1] - left[1])
          .slice(0, 6)
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          .map(([flag, count]) => ({ flag, count })),
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
    checkedAt: rows[0].created_at,
    missingFiles: Array.isArray(parsed.missingFiles) ? parsed.missingFiles.slice(0, 20) : [],
    orphanFiles: Array.isArray(parsed.orphanFiles) ? parsed.orphanFiles.slice(0, 20) : [],
    sizeMismatches: Array.isArray(parsed.sizeMismatches) ? parsed.sizeMismatches.slice(0, 20) : [],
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

// 中文注释：是什么：writeBackupStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeBackupStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function writeBackupStatus(status) {
  await mkdir(dataDir, { recursive: true })
  await writeFile(backupStatePath, `${JSON.stringify(status, null, 2)}\n`)
}

// 中文注释：是什么：buildOpsAlerts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 buildOpsAlerts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function buildOpsAlerts(status) {
  const alerts = []
  if (!status.database.ok) {
    alerts.push({ code: 'database_unhealthy', level: 'critical', message: status.database.message ?? '数据库连接异常' })
  }
  if (!status.disk.ok) {
    alerts.push({ code: 'disk_low', level: 'warning', message: status.disk.message ?? '磁盘空间不足' })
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
  return alerts
}

// 中文注释：是什么：notifyOpsAlerts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 notifyOpsAlerts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function notifyOpsAlerts(status) {
  if (!OPS_ALERT_WEBHOOK_URL || !status.alerts.length) return
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const key = status.alerts.map((alert) => alert.code).sort().join('|')
  const now = Date.now()
  const previous = await readFile(alertStatePath, 'utf8')
    // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .then((content) => JSON.parse(content))
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch(() => null)
  if (previous?.key === key && now - Number(previous.sentAtMs ?? 0) < OPS_ALERT_MIN_INTERVAL_MS) {
    return
  }

  const response = await fetch(OPS_ALERT_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      service: status.service,
      time: status.time,
      alerts: status.alerts,
    }),
  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  }).catch(() => undefined)
  await mkdir(dataDir, { recursive: true })
  await appendJsonLog(path.join(logsDir, 'ops-alert-history.log'), {
    time: new Date().toISOString(),
    ok: Boolean(response?.ok),
    statusCode: response?.status ?? 0,
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    alerts: status.alerts.map((alert) => alert.code),
  })
  if (!response?.ok) return
  // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  await writeFile(alertStatePath, `${JSON.stringify({ key, sentAtMs: now }, null, 2)}\n`).catch(() => undefined)
}

async function publicHealthStatus(sourceStatus = null) {
  const status = sourceStatus ?? await publicHealthStatusSource()
  return {
    ok: Boolean(status.ok),
    service: status.service,
    version: status.version?.current ?? '0.0.0',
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
    alertCount: status.alerts?.length ?? 0,
  }
}

async function publicHealthStatusSource() {
  const [database, disk, version, migration] = await Promise.all([
    databaseHealth().catch((error) => ({ ok: false, message: errorMessage(error) })),
    diskHealth().catch((error) => ({ ok: false, message: errorMessage(error) })),
    versionReport().catch(() => ({ current: '0.0.0' })),
    migrationReport().catch(() => ({ ok: false, currentVersion: 0, latestVersion: 0 })),
  ])
  return {
    ok: Boolean(database.ok && disk.ok && migration.ok),
    service: 'random-token-studio',
    time: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    version,
    migration,
    database,
    disk,
    backup: null,
    remoteBackup: null,
    alerts: [],
  }
}

// 中文注释：是什么：opsStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 opsStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function opsStatus() {
  const [database, disk, backup, remoteBackup, backupFiles, restoreDrills, alertHistory, imageStorage, mediaConsistency, displayObservations, version, migration] = await Promise.all([
    databaseHealth(),
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    diskHealth().catch((error) => ({ ok: false, message: errorMessage(error) })),
    readBackupStatus(),
    readRemoteBackupStatus(),
    readBackupFiles(),
    readRestoreDrills(),
    readAlertHistory(),
    imageStorageStatus(),
    latestMediaConsistencyReport(),
    displayObservationStatus(),
    versionReport(),
    migrationReport(),
  ])
  const status = {
    ok: Boolean(database.ok && disk.ok && (!remoteBackup.enabled || remoteBackup.ok) && migration.ok),
    service: 'random-token-studio',
    startedAt,
    time: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    version,
    migration,
    database,
    disk,
    backup,
    remoteBackup,
    backupFiles,
    restoreDrills,
    alertHistory,
    imageStorage,
    mediaConsistency,
    displayObservations,
    accessFailures: summarizeAccessFailures(),
    logs: {
      accessLogPath,
      errorLogPath,
      auditLogPath,
    },
  }
  return {
    ...status,
    alerts: buildOpsAlerts(status),
  }
}

export {
  createDiagnosticBundle,
  loadDataDiagnostics,
  notifyOpsAlerts,
  opsStatus,
  publicHealthStatus,
  runMediaConsistencyCheck,
  writeBackupStatus,
}
