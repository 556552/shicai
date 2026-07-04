import { mkdir, readFile, readdir, stat, statfs, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { databaseHealth } from '../db/connection.mjs'
import { errorMessage } from '../utils/errors.mjs'
import { parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { backgroundUploadDir, materialUploadDir } from '../media/assets.mjs'
import { appendJsonLog } from './access.mjs'
import { withConfiguredConn } from './schema.mjs'
import {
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
} from './config.mjs'

const startedAt = new Date().toISOString()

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
      return {
        ok: true,
        fileCount: Number(rows[0]?.file_count ?? 0),
        totalBytes: Number(rows[0]?.total_bytes ?? 0),
      }
    })
  } catch (error) {
    return { ok: false, fileCount: 0, totalBytes: 0, message: errorMessage(error) }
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

// 中文注释：是什么：opsStatus 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 opsStatus 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function opsStatus() {
  const [database, disk, backup, backupFiles, restoreDrills, alertHistory, imageStorage, mediaConsistency, displayObservations] = await Promise.all([
    databaseHealth(),
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    diskHealth().catch((error) => ({ ok: false, message: errorMessage(error) })),
    readBackupStatus(),
    readBackupFiles(),
    readRestoreDrills(),
    readAlertHistory(),
    imageStorageStatus(),
    latestMediaConsistencyReport(),
    displayObservationStatus(),
  ])
  const status = {
    ok: Boolean(database.ok && disk.ok),
    service: 'random-token-studio',
    startedAt,
    time: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    database,
    disk,
    backup,
    backupFiles,
    restoreDrills,
    alertHistory,
    imageStorage,
    mediaConsistency,
    displayObservations,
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
  notifyOpsAlerts,
  opsStatus,
  runMediaConsistencyCheck,
  writeBackupStatus,
}
