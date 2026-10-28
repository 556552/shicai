import { copyFile, lstat, mkdir, readFile, readdir, rename, rm, stat, statfs, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { errorMessage } from '../utils/errors.mjs'
import { jsonText, parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { formatBytes } from '../utils/numbers.mjs'
import { isPathInside, safePathSegment } from '../utils/paths.mjs'
import { MAX_IMAGE_BYTES, imageExtension, materialUploadDir, sha256 } from '../media/assets.mjs'
import { insertMaterialAssetsFromImageIterable } from './material-helpers.mjs'
import { parseSourceArtifactJson } from './source-artifacts.mjs'
import { syncItemTags } from './tags.mjs'
import { withConfiguredConn } from './schema.mjs'
import { cleanupPreparedImports } from './import-prepared-cleanup.mjs'
import {
  IMPORT_DISK_WATERMARK_BYTES,
  IMPORT_LIBRARY_QUOTA_BYTES,
  IMPORT_STAGING_TTL_MS,
  dataDir,
  importStagingDir,
  mimeTypes,
} from './config.mjs'

const IMPORT_TEXT_PREVIEW_CHARS = 1200
let importAssetRepairRunning = false

function normalizeImportStatus(value, fallback = 'pending') {
  const status = `${value ?? ''}`.trim()
  return [
    'pending',
    'preparing',
    'queued',
    'running',
    'paused',
    'cancelled',
    'failed',
    'completed',
    'rolled_back',
  ].includes(status) ? status : fallback
}

function normalizeImportItemStatus(value, fallback = 'draft') {
  const status = `${value ?? ''}`.trim()
  return [
    'draft',
    'rendered',
    'compressed',
    'uploaded',
    'saved',
    'skipped',
    'failed',
    'rolled_back',
  ].includes(status) ? status : fallback
}

function normalizeImportCleanupStatuses(value) {
  const allowed = new Set(['completed', 'cancelled', 'failed', 'rolled_back'])
  const statuses = Array.isArray(value)
    ? value.map((item) => `${item ?? ''}`.trim()).filter((item) => allowed.has(item))
    : []
  return statuses.length ? [...new Set(statuses)] : ['completed', 'cancelled', 'rolled_back']
}

function normalizeSessionKey(value) {
  const key = `${value ?? ''}`.trim().slice(0, 80)
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(key)) throw new Error('导入任务编号无效')
  return key
}

function normalizeImportSourceType(value) {
  const sourceType = `${value ?? 'document'}`.trim().slice(0, 24)
  return sourceType || 'document'
}

function normalizeImportItemType(value) {
  const itemType = `${value ?? 'text'}`.trim().slice(0, 24)
  return itemType || 'text'
}

function importTextPreview(text) {
  return `${text ?? ''}`.trim().slice(0, IMPORT_TEXT_PREVIEW_CHARS)
}

function importSessionFromRow(row) {
  return {
    id: Number(row.id),
    sessionKey: row.session_key,
    targetGroupId: row.target_group_id ? Number(row.target_group_id) : null,
    targetGroupName: row.target_group_name ?? null,
    status: row.status,
    sourceType: row.source_type,
    sourceFileName: row.source_file_name ?? '',
    sourceFileSize: Number(row.source_file_size ?? 0),
    sourceFileHash: row.source_file_hash ?? '',
    config: parseJsonObject(row.config_json),
    targetPolicy: parseJsonObject(row.target_policy_json),
    priority: Number(row.priority ?? 0),
    lockedBy: row.locked_by ?? null,
    lockedAt: row.locked_at ?? null,
    heartbeatAt: row.heartbeat_at ?? null,
    nextRetryAt: row.next_retry_at ?? null,
    retryCount: Number(row.retry_count ?? 0),
    totalCount: Number(row.total_count ?? 0),
    preparedCount: Number(row.prepared_count ?? 0),
    uploadedCount: Number(row.uploaded_count ?? 0),
    savedCount: Number(row.saved_count ?? 0),
    skippedCount: Number(row.skipped_count ?? 0),
    failedCount: Number(row.failed_count ?? 0),
    estimatedBytes: Number(row.estimated_bytes ?? 0),
    checkpoint: parseJsonObject(row.checkpoint_json),
    errorMessage: row.error_message ?? '',
    startedAt: row.started_at ?? null,
    completedAt: row.completed_at ?? null,
    deletedAt: row.deleted_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function importItemFromRow(row, options = {}) {
  const item = {
    id: Number(row.id),
    sessionId: Number(row.session_id),
    clientItemId: row.client_item_id,
    targetGroupId: row.target_group_id ? Number(row.target_group_id) : null,
    status: row.status,
    itemType: row.item_type,
    title: row.title ?? '',
    textPreview: row.text_preview ?? importTextPreview(row.text_content),
    tags: parseJsonStringArray(row.tags_json),
    sourceMeta: parseJsonObject(row.source_meta_json),
    contentHash: row.content_hash ?? '',
    perceptualHash: row.perceptual_hash ?? '',
    imageWidth: row.image_width ? Number(row.image_width) : null,
    imageHeight: row.image_height ? Number(row.image_height) : null,
    originalSize: Number(row.original_size ?? 0),
    compressedSize: Number(row.compressed_size ?? 0),
    stagingFilePath: row.staging_file_path ?? '',
    materialItemId: row.material_item_id ? Number(row.material_item_id) : null,
    errorMessage: row.error_message ?? '',
    retryCount: Number(row.retry_count ?? 0),
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
  if (options.includeTextContent) {
    item.textContent = row.text_content ?? row.text_preview ?? ''
    item.sourceArtifact = parseSourceArtifactJson(row.source_artifact_json)
  }
  return item
}

async function loadImportSession(conn, sessionId) {
  const [rows] = await conn.execute(
    `SELECT
       s.*,
       g.name AS target_group_name,
       DATE_FORMAT(s.started_at, '%Y-%m-%d %H:%i:%s') AS started_at,
       DATE_FORMAT(s.completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at,
       DATE_FORMAT(s.locked_at, '%Y-%m-%d %H:%i:%s') AS locked_at,
       DATE_FORMAT(s.heartbeat_at, '%Y-%m-%d %H:%i:%s') AS heartbeat_at,
       DATE_FORMAT(s.next_retry_at, '%Y-%m-%d %H:%i:%s') AS next_retry_at,
       DATE_FORMAT(s.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at,
       DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM import_sessions s
     LEFT JOIN material_groups g ON g.id = s.target_group_id
     WHERE s.id = ?
     LIMIT 1`,
    [sessionId],
  )
  if (!rows.length) throw new Error('导入任务不存在')
  return importSessionFromRow(rows[0])
}

async function writeImportAudit(conn, sessionId, action, fromStatus, toStatus, payload = null, itemId = null) {
  await conn.execute(
    `INSERT INTO import_audit_logs
      (session_id, item_id, actor_label, action, from_status, to_status, payload_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      sessionId,
      itemId,
      'system',
      `${action ?? 'update'}`.slice(0, 40),
      fromStatus || null,
      toStatus || null,
      jsonText(payload),
    ],
  )
}

async function loadImportAssets(conn, sessionId, clientItemIds = []) {
  const ids = clientItemIds.map((id) => `${id}`.trim()).filter(Boolean)
  const params = [sessionId]
  const filter = ids.length ? ` AND client_item_id IN (${ids.map(
    () => '?').join(',')})` : ''
  params.push(...ids)
  const [rows] = await conn.query(
    `SELECT *
     FROM import_item_assets
     WHERE session_id = ?${filter}
     ORDER BY client_item_id ASC, asset_index ASC, id ASC`,
    params,
  )
  const assetsByClientId = new Map()
  for (const row of rows) {
    const list = assetsByClientId.get(row.client_item_id) ?? []
    list.push({
      id: Number(row.id),
      fileName: row.file_name,
      mimeType: row.mime_type,
      fileSize: Number(row.file_size ?? 0),
      contentHash: row.content_hash ?? '',
      stagingFilePath: row.staging_file_path,
      thumbnailStagingFilePath: row.thumbnail_staging_file_path ?? '',
      thumbnailMimeType: row.thumbnail_mime_type ?? '',
      thumbnailSize: Number(row.thumbnail_size ?? 0),
      sortOrder: Number(row.asset_index ?? 0),
    })
    assetsByClientId.set(row.client_item_id, list)
  }
  return assetsByClientId
}

async function stagedAssetToMaterialImage(asset) {
  const buffer = await readFile(resolveImportStagingPath(asset.stagingFilePath))
  if (!buffer.length) throw new Error(`暂存图片为空：${asset.fileName}`)
  if (buffer.length > MAX_IMAGE_BYTES) throw new Error(`图片超过 10MB：${asset.fileName}`)
  return {
    fileName: asset.fileName,
    mimeType: asset.mimeType,
    buffer,
    hash: asset.contentHash || sha256(buffer),
    thumbnail: asset.thumbnailStagingFilePath
      ? {
          mimeType: asset.thumbnailMimeType,
          buffer: await readFile(resolveImportStagingPath(asset.thumbnailStagingFilePath)),
          hash: '',
        }
      : null,
  }
}

// Repair interrupted imports that created material rows before asset rows were committed.
async function restoreMissingImportMaterialAssets(conn, limit = 50) {
  const [rows] = await conn.query(
    `SELECT
       mi.id AS material_item_id,
       mi.import_session_id,
       mi.client_request_index,
       mi.value AS material_value,
       mi.tags_json AS material_tags_json,
       mi.source_meta_json AS material_source_meta_json,
       ii.id AS import_item_id,
       ii.client_item_id,
       ii.status AS import_item_status,
       ii.staging_file_path AS import_staging_file_path,
       ii.original_size AS import_original_size,
       ii.compressed_size AS import_compressed_size,
       ii.content_hash AS import_content_hash,
       ii.tags_json AS import_tags_json,
       ii.source_meta_json AS import_source_meta_json
     FROM material_items mi
     INNER JOIN import_sessions s ON s.id = mi.import_session_id
     INNER JOIN import_items ii
       ON ii.session_id = mi.import_session_id
      AND ii.sort_order = mi.client_request_index
     WHERE mi.deleted_at IS NULL
       AND mi.item_type IN ('image', 'gallery', 'mixed')
       AND mi.import_session_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM material_assets ma WHERE ma.item_id = mi.id)
       AND (
         ii.staging_file_path IS NOT NULL
         OR EXISTS (
         SELECT 1
         FROM import_item_assets ia
         WHERE ia.session_id = ii.session_id
           AND ia.client_item_id = ii.client_item_id
         )
       )
     ORDER BY mi.id ASC
     LIMIT ${Math.max(1, Math.min(200, Number(limit) || 50))}`,
  )
  const repaired = []
  for (const row of rows) {
    const materialItemId = Number(row.material_item_id)
    const sessionId = Number(row.import_session_id)
    const clientItemId = row.client_item_id
    const assetsByClientId = await loadImportAssets(conn, sessionId, [clientItemId])
    const stagedAssets = assetsByClientId.get(clientItemId) ?? []
    if (!stagedAssets.length && row.import_staging_file_path) {
      const fallbackFileName =
        `${row.material_value ?? ''}`.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ||
        path.basename(row.import_staging_file_path)
      stagedAssets.push({
        fileName: fallbackFileName,
        mimeType: mimeTypes.get(path.extname(row.import_staging_file_path).toLowerCase()) ?? 'image/webp',
        fileSize: Number(row.import_compressed_size || row.import_original_size || 0),
        contentHash: row.import_content_hash ?? '',
        stagingFilePath: row.import_staging_file_path,
        thumbnailStagingFilePath: '',
        thumbnailMimeType: '',
        thumbnailSize: 0,
        sortOrder: 0,
      })
    }
    if (!stagedAssets.length) continue
    async function* stagedImages() {
      for (const asset of stagedAssets) yield stagedAssetToMaterialImage(asset)
    }
    const sourceMeta =
      parseJsonObject(row.material_source_meta_json) ??
      parseJsonObject(row.import_source_meta_json) ??
      {}
    const { assets } = await insertMaterialAssetsFromImageIterable(conn, materialItemId, stagedImages(), sourceMeta)
    const tags = parseJsonStringArray(row.material_tags_json).length
      ? parseJsonStringArray(row.material_tags_json)
      : parseJsonStringArray(row.import_tags_json)
    await syncItemTags(conn, 'material', materialItemId, tags)
    await conn.execute(
      `UPDATE import_items
       SET status = 'saved',
           material_item_id = ?,
           error_message = NULL
       WHERE id = ?`,
      [materialItemId, Number(row.import_item_id)],
    )
    repaired.push({ sessionId, clientItemId, materialItemId, assetCount: assets.length })
  }
  if (!repaired.length) return repaired
  const sessionIds = [...new Set(repaired.map((item) => item.sessionId))]
  for (const sessionId of sessionIds) {
    const [countRows] = await conn.execute(
      `SELECT
         SUM(status = 'saved') AS saved_count,
         SUM(status = 'skipped') AS skipped_count,
         SUM(status = 'failed') AS failed_count,
         SUM(status IN ('draft', 'rendered', 'compressed', 'uploaded')) AS processable_count,
         SUM(status NOT IN ('saved', 'skipped', 'rolled_back')) AS remaining_count
       FROM import_items
       WHERE session_id = ?`,
      [sessionId],
    )
    const savedCount = Number(countRows[0]?.saved_count ?? 0)
    const skippedCount = Number(countRows[0]?.skipped_count ?? 0)
    const failedCount = Number(countRows[0]?.failed_count ?? 0)
    const processableCount = Number(countRows[0]?.processable_count ?? 0)
    const remainingCount = Number(countRows[0]?.remaining_count ?? 0)
    const status = processableCount > 0 ? 'queued' : failedCount ? 'failed' : 'completed'
    await conn.execute(
      `UPDATE import_sessions
       SET status = ?,
           saved_count = ?,
           skipped_count = ?,
           failed_count = ?,
           checkpoint_json = ?,
           error_message = CASE WHEN ? = 0 THEN NULL ELSE error_message END,
           locked_by = NULL,
           locked_at = NULL,
           heartbeat_at = NULL,
           completed_at = CASE WHEN ? IN ('completed', 'failed') THEN COALESCE(completed_at, CURRENT_TIMESTAMP) ELSE NULL END
       WHERE id = ?`,
      [
        status,
        savedCount,
        skippedCount,
        failedCount,
        jsonText({ savedCount, skippedCount, failedCount, remainingCount, repairedAssetCount: repaired.filter((item) => item.sessionId === sessionId).length }),
        failedCount,
        status,
        sessionId,
      ],
    )
    await writeImportAudit(conn, sessionId, 'repair_assets', null, status, {
      repaired: repaired.filter((item) => item.sessionId === sessionId),
    })
  }
  return repaired
}

async function repairMissingImportMaterialAssetsOnce() {
  if (importAssetRepairRunning) return
  importAssetRepairRunning = true
  try {
    await withConfiguredConn(async (conn) => {
      const repaired = await restoreMissingImportMaterialAssets(conn)
      if (repaired.length) {
        console.log(`[import-repair] restored ${repaired.reduce(
          (sum, item) => sum + item.assetCount, 0)} asset(s) for ${repaired.length} material item(s)`)
      }
    })
  } catch (error) {
    console.error(`[import-repair] ${errorMessage(error)}`)
  } finally {
    importAssetRepairRunning = false
  }
}

function resolveImportStagingPath(filePath) {
  const base = path.resolve(importStagingDir)
  const resolved = path.resolve(dataDir, filePath)
  if (!isPathInside(base, resolved)) {
    throw new Error('导入暂存路径无效')
  }
  return resolved
}

function importStagingRelativePath(sessionKey, clientItemId, assetIndex, image, variant = '') {
  const safeSession = safePathSegment(sessionKey, 'session', 80)
  const safeItem = safePathSegment(clientItemId, 'item', 120)
  const suffix = variant ? `-${variant}` : ''
  const fileName = `${safeItem}-${assetIndex}-${image.hash.slice(0, 24)}${suffix}${imageExtension(image.mimeType)}`
  return path.posix.join('uploads', 'import-staging', safeSession, fileName)
}

async function removeImportStagingFiles(filePaths) {
  await Promise.allSettled(
    [...new Set(filePaths.filter(Boolean))].map((filePath) => unlink(resolveImportStagingPath(filePath))),
  )
}

async function removeImportSessionStaging(conn, sessionId) {
  const [rows] = await conn.execute(
    'SELECT staging_file_path, thumbnail_staging_file_path FROM import_item_assets WHERE session_id = ?',
    [sessionId],
  )
  await removeImportStagingFiles(rows.flatMap((row) => [row.staging_file_path, row.thumbnail_staging_file_path]))
  await conn.execute('DELETE FROM import_item_assets WHERE session_id = ?', [sessionId])
}

async function cleanupExpiredImportStaging() {
  try {
    await mkdir(importStagingDir, { recursive: true })
    const protectedSessionDirs = await withConfiguredConn(async (conn) => {
      const [rows] = await conn.query(
        `SELECT session_key
         FROM import_sessions
         WHERE deleted_at IS NULL
           AND status NOT IN ('completed', 'rolled_back')`,
      )
      return new Set(rows.map((row) => safePathSegment(row.session_key, 'session', 80)))
    })
    const entries = await readdir(importStagingDir, { withFileTypes: true })
    const deadline = Date.now() - IMPORT_STAGING_TTL_MS
    // 活跃会话也回收超时的独立预写文件；发布前文件被清理会安全失败并可重试。
    await Promise.allSettled(entries.filter((entry) => entry.isDirectory() && protectedSessionDirs.has(entry.name))
      .map((entry) => cleanupPendingImportStaging(path.join(importStagingDir, entry.name), deadline, entry.name, withConfiguredConn)))
    await Promise.allSettled(
      entries
        .filter((entry) => entry.isDirectory() && !protectedSessionDirs.has(entry.name))
        .map(async (entry) => {
          const fullPath = path.join(importStagingDir, entry.name)
          const newestMtimeMs = await newestPathMtimeMs(fullPath)
          if (newestMtimeMs < deadline) await rm(fullPath, { recursive: true, force: true })
        }),
    )
  } catch {
    // 暂存目录清理是后台维护动作，失败不阻断用户保存。
  }
  // 未确认提交的预写目录按持久凭证及引用回收；此时没有占用上面的连接。
  await cleanupPreparedImports({ withConnection: withConfiguredConn }).catch((error) => {
    console.warn(`[import-prepared] 后台清理失败：${errorMessage(error)}`)
  })
}

async function cleanupPendingImportStaging(directory, deadline, sessionKey, withConnection) {
  const entries = await readdir(directory, { withFileTypes: true })
  for (const entry of entries) {
    const match = entry.name.match(/^(.*)\.stage-pending-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(\.tmp-\d+-\d+-[a-f0-9]+)?$/i)
    if (!entry.isFile() || !match) continue
    const pending = path.join(directory, entry.name)
    const info = await lstat(pending).catch((error) => { if (error.code !== 'ENOENT') throw error })
    if (!info?.isFile() || info.mtimeMs >= deadline) continue
    // 半写的临时文件尚未发布，无需查询引用。
    if (match[2]) { await unlink(pending).catch((error) => { if (error.code !== 'ENOENT') throw error }); continue }
    const published = path.join(directory, match[1])
    const relative = path.posix.join('uploads', 'import-staging', sessionKey, match[1])
    await withConnection(async (conn) => {
      await conn.beginTransaction()
      try {
        const [[session]] = await conn.execute('SELECT id FROM import_sessions WHERE session_key = ? FOR UPDATE', [sessionKey])
        if (!session) { await conn.rollback(); return }
        if (conn.driver === 'sqlite') await conn.execute('UPDATE import_sessions SET id = id WHERE id = ?', [session.id])
        const [items] = await conn.execute('SELECT id FROM import_items WHERE staging_file_path = ? LIMIT 1', [relative])
        const [assets] = await conn.execute('SELECT id FROM import_item_assets WHERE staging_file_path = ? OR thumbnail_staging_file_path = ? LIMIT 1', [relative, relative])
        const candidate = await lstat(pending).catch((error) => { if (error.code !== 'ENOENT') throw error })
        const target = await lstat(published).catch((error) => { if (error.code !== 'ENOENT') throw error })
        // 只删除与本预写文件同一 inode 的未引用目标；锁住会话，避免与提交交错。
        if (!items.length && !assets.length && candidate?.isFile() && target?.isFile() &&
            candidate.dev === target.dev && candidate.ino === target.ino) await unlink(published).catch((error) => { if (error.code !== 'ENOENT') throw error })
        await unlink(pending).catch((error) => { if (error.code !== 'ENOENT') throw error })
        await conn.commit()
      } catch (error) { await conn.rollback().catch(() => undefined); throw error }
    })
  }
}

async function newestPathMtimeMs(targetPath) {
  const info = await stat(targetPath)
  if (!info.isDirectory()) return info.mtimeMs
  const children = await readdir(targetPath, { withFileTypes: true })
  const childTimes = await Promise.all(children.map((entry) => newestPathMtimeMs(path.join(targetPath, entry.name))))
  return Math.max(info.mtimeMs, ...childTimes)
}

async function directorySize(dir) {
  let entries
  try { entries = await readdir(dir, { withFileTypes: true }) } catch (error) {
    // 目录不存在不占空间；其他错误不能当成零用量放行配额。
    if (error?.code === 'ENOENT') return 0
    throw error
  }
  let total = 0
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) total += await directorySize(fullPath)
    else if (entry.isFile()) {
      try { total += (await stat(fullPath)).size } catch (error) {
        // 并发删除只跳过当前文件，继续统计其余条目。
        if (error?.code !== 'ENOENT') throw error
      }
    }
  }
  return total
}

async function importStorageStatus(requiredBytes = 0, options = {}) {
  await mkdir(dataDir, { recursive: true })
  const stats = await statfs(dataDir)
  const freeBytes = Number(stats.bavail) * Number(stats.bsize)
  const totalBytes = Number(stats.blocks) * Number(stats.bsize)
  // Per-image staging only needs the expensive recursive scan when a library quota is active.
  const scanUsage = !options.skipUsageScan || Boolean(IMPORT_LIBRARY_QUOTA_BYTES)
  const materialBytes = scanUsage ? await directorySize(materialUploadDir) : 0
  const stagingBytes = scanUsage ? await directorySize(importStagingDir) : 0
  const required = Math.ceil(Number(requiredBytes) || 0)
  const diskOk = freeBytes - required > IMPORT_DISK_WATERMARK_BYTES
  const quotaOk = !IMPORT_LIBRARY_QUOTA_BYTES || materialBytes + stagingBytes + required <= IMPORT_LIBRARY_QUOTA_BYTES
  const ok = diskOk && quotaOk
  const warning = !diskOk
    ? `磁盘剩余空间不足，预计需要 ${formatBytes(required)}，需保留 ${formatBytes(IMPORT_DISK_WATERMARK_BYTES)} 安全水位`
    : quotaOk
      ? ''
      : `素材库配额不足，当前素材 ${formatBytes(materialBytes)}、暂存 ${formatBytes(stagingBytes)}，本次预计 ${formatBytes(required)}，配额 ${formatBytes(IMPORT_LIBRARY_QUOTA_BYTES)}`
  return {
    ok,
    freeBytes,
    totalBytes,
    materialBytes,
    stagingBytes,
    requiredBytes: required,
    watermarkBytes: IMPORT_DISK_WATERMARK_BYTES,
    quotaBytes: IMPORT_LIBRARY_QUOTA_BYTES,
    warning,
  }
}

async function writeImportStagingFile(targetPath, content) {
  await mkdir(path.dirname(targetPath), { recursive: true })
  try {
    const existing = await readFile(targetPath)
    if (existing.equals(content)) return
    throw new Error('导入暂存文件内容冲突，请清理该任务后重试')
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  const temporaryPath = `${targetPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  try {
    await writeFile(temporaryPath, content)
    await rename(temporaryPath, targetPath)
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined)
    throw error
  }
}

async function writeImportStagingFileFromPath(targetPath, sourcePath, expectedSize) {
  await mkdir(path.dirname(targetPath), { recursive: true })
  try {
    const existing = await stat(targetPath)
    if (existing.isFile() && existing.size === expectedSize) return
    throw new Error('导入暂存文件内容冲突，请清理该任务后重试')
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  const temporaryPath = `${targetPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  try {
    await copyFile(sourcePath, temporaryPath)
    await rename(temporaryPath, targetPath)
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined)
    throw error
  }
}

export {
  cleanupExpiredImportStaging,
  cleanupPendingImportStaging,
  directorySize,
  importItemFromRow,
  importSessionFromRow,
  importStagingRelativePath,
  importStorageStatus,
  importTextPreview,
  loadImportAssets,
  loadImportSession,
  normalizeImportCleanupStatuses,
  normalizeImportItemStatus,
  normalizeImportItemType,
  normalizeImportSourceType,
  normalizeImportStatus,
  normalizeSessionKey,
  removeImportSessionStaging,
  removeImportStagingFiles,
  repairMissingImportMaterialAssetsOnce,
  resolveImportStagingPath,
  restoreMissingImportMaterialAssets,
  stagedAssetToMaterialImage,
  writeImportStagingFile,
  writeImportStagingFileFromPath,
  writeImportAudit,
}
