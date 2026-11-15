import { lockMaterialContentGroups, materialLeafGroupSql } from '../runtime/material-hierarchy.mjs'
import { loadImportAssetPage, readImportAssetPage } from '../runtime/import-asset-page.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { link, unlink } from 'node:fs/promises'
import { normalizeClientRequestId } from '../runtime/idempotency.mjs'
import { BINARY_IMPORT_BATCH, BINARY_IMPORT_FILES, withImportQuotaLock } from '../runtime/import-binary.mjs'
import { IMPORT_CLEANUP_BATCH_SIZE } from '../runtime/config.mjs'
import { reconcileImportSessionsForUnavailableGroups } from '../runtime/import-group-lifecycle.mjs'
import { insertInitialMaterialSourceArtifacts, prepareMaterialSourceArtifact, sourceArtifactPreferredCanonicalText } from '../runtime/source-artifacts.mjs'
import { isTransactionInvalidatingError } from '../utils/errors.mjs'
import { finishPreparedImportBatch, importPreparedAssetKey, importPreparedFileIdentity, prepareImportAssetBatch } from '../runtime/import-prepared-assets.mjs'
import { materialAssetInsertValues, withAssetSourceMeta } from '../runtime/material-helpers.mjs'
import { chunk, SQL_BATCH_SIZE } from '../utils/sql-batch.mjs'

export function createImportsRepository(ctx, { prepareBatch = prepareImportAssetBatch, publishLink = link } = {}) {
  const {
    actorLabel,
    appData,
    boundedPositiveInteger,
    cleanupExpiredImportStaging,
    clearMediaRuntimeCaches,
    decodeImageUpload,
    errorMessage,
    groupExists,
    historyLikePattern,
    importCleanupBatchSize: configuredImportCleanupBatchSize = IMPORT_CLEANUP_BATCH_SIZE,
    importItemFromRow,
    importSessionFromRow,
    importSourceTags,
    importStagingRelativePath,
    importStorageStatus,
    importTextPreview,
    inspectImageFile,
    jsonText,
    loadImportAssets,
    loadImportSession,
    loadMaterialSnapshots,
    materialItemType,
    materialTitle,
    materialValue,
    normalizeImportCleanupStatuses,
    normalizeImportItemStatus,
    normalizeImportItemType,
    normalizeImportSourceType,
    normalizeImportStatus,
    normalizeSessionKey,
    normalizeTags,
    numberOrZero,
    optionalTitle,
    readFile,
    removeImportSessionStaging,
    removeImportStagingFiles,
    resolveImportStagingPath,
    sha256,
    softDeleteRows,
    stat,
    writeImportStagingFile,
    writeImportStagingFileFromPath,
    syncItemTagsBatch,
    withConfiguredConn,
    withConfiguredReadConn,
    writeImportAudit,
    writeOperationJournal,
  } = ctx
  const IMPORT_SESSION_LIST_ITEM_LIMIT = 24
  const IMPORT_ITEM_UPSERT_BATCH_SIZE = 40
  const importCleanupBatchSize = Math.min(
    1000,
    Math.max(1, Math.trunc(Number(configuredImportCleanupBatchSize) || IMPORT_CLEANUP_BATCH_SIZE)),
  )
  const IMPORT_ITEM_SUMMARY_COLUMNS = [
    'id', 'session_id', 'client_item_id', 'target_group_id', 'status', 'item_type', 'title',
    'text_preview', 'tags_json', 'source_meta_json', 'content_hash', 'perceptual_hash',
    'image_width', 'image_height', 'original_size', 'compressed_size', 'staging_file_path',
    'material_item_id', 'error_message', 'retry_count', 'sort_order',
  ]
  const importItemSummarySelect = (alias = '') => IMPORT_ITEM_SUMMARY_COLUMNS
    .map((column) => `${alias}${column}`)
    .join(', ')

  async function assertImportStagingFiles(assetRows) {
    const files = assetRows.flatMap((row) => [
      {
        path: row.staging_file_path,
        expectedSize: numberOrZero(row.file_size),
        label: row.file_name || row.client_item_id,
      },
      row.thumbnail_staging_file_path
        ? {
            path: row.thumbnail_staging_file_path,
            expectedSize: numberOrZero(row.thumbnail_size),
            label: `${row.file_name || row.client_item_id} 缩略图`,
          }
        : null,
    ].filter(Boolean))
    for (let start = 0; start < files.length; start += 32) {
      await Promise.all(files.slice(start, start + 32).map(async (file) => {
        let info
        try {
          info = await stat(resolveImportStagingPath(file.path))
        } catch {
          throw new Error(`导入暂存文件缺失：${file.label}`)
        }
        if (!info.isFile() || info.size <= 0) throw new Error(`导入暂存文件无效：${file.label}`)
        if (file.expectedSize && info.size !== file.expectedSize) {
          throw new Error(`导入暂存文件大小不一致：${file.label}`)
        }
      }))
    }
  }

  async function loadImportSessionReadiness(conn, current) {
    const [itemRows] = await conn.execute(
      `SELECT ${importItemSummarySelect('ii.')},
         (SELECT COUNT(*) FROM import_item_assets ia
          WHERE ia.session_id = ii.session_id AND ia.client_item_id = ii.client_item_id) AS asset_count
       FROM import_items ii
       WHERE ii.session_id = ?`,
      [current.id],
    )
    if (itemRows.length !== current.totalCount) {
      throw new Error(`导入任务准备不完整：应有 ${current.totalCount} 条，当前只有 ${itemRows.length} 条`)
    }
    for (const row of itemRows) {
      const item = importItemFromRow(row)
      if (item.itemType === 'text') continue
      const expectedImageCount = Math.max(1, numberOrZero(item.sourceMeta?.imageCount))
      const actualImageCount = numberOrZero(row.asset_count)
      if (actualImageCount < expectedImageCount) {
        throw new Error(`导入图片暂存不完整：${item.clientItemId} 应有 ${expectedImageCount} 张，当前 ${actualImageCount} 张`)
      }
    }
    const [assetRows] = await conn.execute(
      `SELECT client_item_id, file_name, file_size, staging_file_path,
              thumbnail_size, thumbnail_staging_file_path
       FROM import_item_assets
       WHERE session_id = ? ORDER BY id ASC`,
      [current.id],
    )
    return assetRows
  }

  const readinessFingerprint = (rows) => createHash('sha256').update(JSON.stringify(rows)).digest('hex')

  const prepareImportReadiness = async (sessionId, statuses) => {
    const rows = await (withConfiguredReadConn ?? withConfiguredConn)(async (conn) => {
      const [sessions] = await conn.execute('SELECT status, deleted_at FROM import_sessions WHERE id = ?', [sessionId])
      if (!sessions.length) throw new Error('导入任务不存在')
      if (sessions[0].deleted_at) throw new Error('导入任务已清理，无法重新入队')
      if (!statuses.includes(sessions[0].status)) return null
      const current = await loadImportSession(conn, sessionId)
      return loadImportSessionReadiness(conn, current)
    })
    if (!rows) return null
    // 文件系统检查不占写租约；入队事务持有父任务锁后重新核对相同元数据。
    await assertImportStagingFiles(rows)
    return readinessFingerprint(rows)
  }

  const assertPreparedReadiness = async (conn, current, prepared) => {
    const rows = await loadImportSessionReadiness(conn, current)
    if (!prepared || prepared !== readinessFingerprint(rows)) throw new Error('导入暂存信息已变化，请重试')
  }

  const importCommands = {
    async check_import_capacity(payload) {
      return importStorageStatus(numberOrZero(payload.estimatedBytes ?? payload.requiredBytes))
    },

    async list_import_sessions(payload) {
      const limit = boundedPositiveInteger(payload.limit, 30, 100)
      const searchTerm = `${payload.searchTerm ?? ''}`.trim().toLowerCase().slice(0, 120)
      return withConfiguredConn(async (conn) => {
        await reconcileImportSessionsForUnavailableGroups(conn)
        const params = []
        let searchSql = ''
        if (searchTerm) {
          const keyword = historyLikePattern(searchTerm)
          searchSql = ` AND (
            CAST(s.id AS CHAR) LIKE ? ESCAPE '\\\\'
            OR LOWER(s.session_key) LIKE ? ESCAPE '\\\\'
            OR LOWER(s.status) LIKE ? ESCAPE '\\\\'
            OR LOWER(COALESCE(s.source_file_name, '')) LIKE ? ESCAPE '\\\\'
            OR LOWER(COALESCE(s.source_file_hash, '')) LIKE ? ESCAPE '\\\\'
            OR LOWER(COALESCE(g.name, '')) LIKE ? ESCAPE '\\\\'
            OR EXISTS (
              SELECT 1
              FROM import_items ii
              WHERE ii.session_id = s.id
                AND (
                  LOWER(ii.client_item_id) LIKE ? ESCAPE '\\\\'
                  OR LOWER(ii.status) LIKE ? ESCAPE '\\\\'
                  OR LOWER(COALESCE(ii.title, '')) LIKE ? ESCAPE '\\\\'
                  OR LOWER(COALESCE(ii.text_content, ii.text_preview, '')) LIKE ? ESCAPE '\\\\'
                  OR LOWER(COALESCE(ii.source_meta_json, '')) LIKE ? ESCAPE '\\\\'
                  OR CAST(COALESCE(ii.material_item_id, 0) AS CHAR) LIKE ? ESCAPE '\\\\'
                )
            )
          )`
          params.push(keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword)
        }
        const [sessionRows] = await conn.query(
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
           WHERE s.deleted_at IS NULL
             ${searchSql}
           ORDER BY s.updated_at DESC, s.id DESC
           LIMIT ${limit}`,
          params,
        )
        const sessions = sessionRows.map(importSessionFromRow)
        if (!sessions.length) return []
        if (payload.includeItems === false) {
          return sessions.map((session) => ({
            ...session,
            items: [],
            itemsPartial: session.totalCount > 0,
            itemPreviewCount: 0,
          }))
        }
        const ids = sessions.map((session) => session.id)
        const itemsBySession = new Map()
        // 中文注释：窗口函数一次取回所有任务的前 N 条预览，避免任务列表产生 1+N 次数据库往返。
        const [itemRows] = await conn.query(
          `SELECT ranked_items.*
           FROM (
             SELECT
               ${importItemSummarySelect('ii.')},
               DATE_FORMAT(ii.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
               DATE_FORMAT(ii.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at,
               ROW_NUMBER() OVER (
                 PARTITION BY ii.session_id
                 ORDER BY
                   CASE
                     WHEN ii.status = 'failed' THEN 0
                     WHEN ii.status IN ('draft', 'rendered', 'compressed', 'uploaded') THEN 1
                     ELSE 2
                   END,
                   ii.sort_order ASC,
                   ii.id ASC
               ) AS preview_rank
             FROM import_items ii
             WHERE ii.session_id IN (${ids.map(() => '?').join(',')})
           ) ranked_items
           WHERE preview_rank <= ${IMPORT_SESSION_LIST_ITEM_LIMIT}
           ORDER BY session_id ASC, preview_rank ASC`,
          ids,
        )
        for (const row of itemRows) {
          const sessionId = Number(row.session_id)
          const items = itemsBySession.get(sessionId) ?? []
          items.push(importItemFromRow(row))
          itemsBySession.set(sessionId, items)
        }
        return sessions.map((session) => ({
          ...session,
          items: itemsBySession.get(session.id) ?? [],
          itemsPartial: session.totalCount > (itemsBySession.get(session.id)?.length ?? 0),
          itemPreviewCount: itemsBySession.get(session.id)?.length ?? 0,
        }))
      })
    },

    async load_import_session_detail(payload) {
      const sessionId = Number(payload.id ?? payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      return withConfiguredConn(async (conn) => {
        const session = await loadImportSession(conn, sessionId)
        const [rows] = await conn.execute(
          `SELECT
             ${importItemSummarySelect()},
             DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
             DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
           FROM import_items
           WHERE session_id = ?
           ORDER BY sort_order ASC, id ASC`,
          [sessionId],
        )
        return {
          ...session,
          items: rows.map((row) => importItemFromRow(row)),
          itemsPartial: false,
          itemPreviewCount: rows.length,
        }
      })
    },

    async create_import_session(payload) {
      const sessionKey = normalizeSessionKey(payload.sessionKey)
      const targetGroupId = Number(payload.targetGroupId)
      const sourceFileName = `${payload.sourceFileName ?? ''}`.trim().slice(0, 255) || null
      const sourceType = normalizeImportSourceType(payload.sourceType)
      const sourceFileSize = numberOrZero(payload.sourceFileSize)
      const sourceFileHash = `${payload.sourceFileHash ?? ''}`.trim().slice(0, 64)
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
        if (targetGroupId) {
          await lockMaterialContentGroups(conn, [targetGroupId])
          const [targets] = await conn.execute(`SELECT g.id FROM material_groups g WHERE g.id = ? AND ${materialLeafGroupSql()} FOR UPDATE`, [targetGroupId])
          if (!targets.length) throw new Error('目标素材库不存在')
        }
        if (targetGroupId && !(await groupExists(conn, targetGroupId))) throw new Error('目标素材库不存在')
        const expectedTotalCount = numberOrZero(payload.totalCount)
        const [existingRows] = await conn.execute('SELECT id FROM import_sessions WHERE session_key = ? LIMIT 1', [sessionKey])
        if (existingRows.length) {
          const existing = await loadImportSession(conn, Number(existingRows[0].id))
          if (
            existing.targetGroupId !== (targetGroupId || null) ||
            existing.sourceFileName !== (sourceFileName || '') ||
            existing.sourceType !== sourceType ||
            existing.sourceFileSize !== sourceFileSize ||
            existing.sourceFileHash !== sourceFileHash ||
            existing.totalCount !== expectedTotalCount
          ) {
            throw new Error('导入任务编号已被不同内容使用')
          }
          await conn.commit()
          return existing
        }
        const [insertResult] = await conn.execute(
          `INSERT IGNORE INTO import_sessions
            (session_key, target_group_id, status, source_type, source_file_name, source_file_size,
             source_file_hash, config_json, target_policy_json, total_count, estimated_bytes, checkpoint_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            sessionKey,
            targetGroupId || null,
            normalizeImportStatus(payload.status, 'pending'),
            sourceType,
            sourceFileName,
            sourceFileSize,
            sourceFileHash || null,
            jsonText(payload.config),
            jsonText(payload.targetPolicy),
            expectedTotalCount,
            numberOrZero(payload.estimatedBytes),
            jsonText(payload.checkpoint),
          ],
        )
        const [rows] = await conn.execute('SELECT id, status FROM import_sessions WHERE session_key = ? LIMIT 1', [sessionKey])
        const sessionId = Number(rows[0].id)
        if (!Number(insertResult.affectedRows ?? 0)) {
          const existing = await loadImportSession(conn, sessionId)
          if (
            existing.targetGroupId !== (targetGroupId || null) ||
            existing.sourceFileName !== (sourceFileName || '') ||
            existing.sourceType !== sourceType ||
            existing.sourceFileSize !== sourceFileSize ||
            existing.sourceFileHash !== sourceFileHash ||
            existing.totalCount !== expectedTotalCount
          ) {
            throw new Error('导入任务编号已被不同内容使用')
          }
          await conn.commit()
          return existing
        }
        await writeImportAudit(conn, sessionId, 'create', null, rows[0].status, payload)
        await conn.commit()
        return loadImportSession(conn, sessionId)
        } catch (error) { await conn.rollback(); throw error }
      })
    },

    async stage_import_item_asset(payload) {
      const sessionId = Number(payload.sessionId)
      const clientItemId = `${payload.clientItemId ?? ''}`.trim().slice(0, 120)
      const assetIndex = numberOrZero(payload.assetIndex)
      if (!sessionId || !clientItemId) throw new Error('导入明细不存在')
      const binaryFiles = payload[BINARY_IMPORT_FILES]
      let image
      if (binaryFiles?.filePath) {
        image = await inspectImageFile(binaryFiles.filePath, {
          fileName: payload.fileName,
          mimeType: payload.mimeType,
        })
        if (binaryFiles.thumbnailFilePath && payload.thumbnailMimeType) {
          const thumbnail = await inspectImageFile(binaryFiles.thumbnailFilePath, {
            fileName: `${payload.fileName} 缩略图`,
            mimeType: payload.thumbnailMimeType,
            maxBytes: 1024 * 1024,
          })
          if (thumbnail.fileSize < image.fileSize) image.thumbnail = thumbnail
        }
      } else {
        image = decodeImageUpload({
          fileName: payload.fileName,
          mimeType: payload.mimeType,
          dataBase64: payload.dataBase64,
          thumbnailMimeType: payload.thumbnailMimeType,
          thumbnailDataBase64: payload.thumbnailDataBase64,
        })
      }
      const imageSize = image.fileSize ?? image.buffer.length
      const thumbnailSize = image.thumbnail?.fileSize ?? image.thumbnail?.buffer?.length ?? 0
      const batch = payload[BINARY_IMPORT_BATCH]
      const stage = async () => {
        if (!batch?.skipCapacity) {
          const capacity = await importStorageStatus(imageSize + thumbnailSize, { skipUsageScan: true })
          if (!capacity.ok) throw new Error(capacity.warning)
        }
        const session = await (withConfiguredReadConn ?? withConfiguredConn)(async (conn) => {
          const current = await loadImportSession(conn, sessionId)
          if (!['pending', 'preparing', 'failed', 'paused'].includes(current.status)) {
            throw new Error('导入任务已经进入保存阶段，不能继续追加图片')
          }
          return current
        })
        const relativePath = importStagingRelativePath(session.sessionKey, clientItemId, assetIndex, image)
        const thumbnailRelativePath = image.thumbnail
          ? importStagingRelativePath(session.sessionKey, clientItemId, assetIndex, {
              hash: image.thumbnail.hash, mimeType: image.thumbnail.mimeType,
            }, 'thumb') : null
        const files = [
          { relative: relativePath, image, size: imageSize },
          ...(thumbnailRelativePath ? [{ relative: thumbnailRelativePath, image: image.thumbnail, size: thumbnailSize }] : []),
        ].map((entry) => ({ ...entry, target: resolveImportStagingPath(entry.relative),
          pending: `${resolveImportStagingPath(entry.relative)}.stage-pending-${randomUUID()}` }))
        let commitAttempted = false
        try {
          // 图片字节写入独立临时文件，不能占用唯一数据库写租约。
          for (const file of files) {
            if (file.image.sourcePath) await writeImportStagingFileFromPath(file.pending, file.image.sourcePath, file.size)
            else await writeImportStagingFile(file.pending, file.image.buffer)
          }
          return await withConfiguredConn(async (conn) => {
            let transaction = false
            const linked = []
            try {
              await conn.beginTransaction()
              transaction = true
              const [[locked]] = await conn.execute('SELECT status, session_key FROM import_sessions WHERE id = ? FOR UPDATE', [sessionId])
              if (!['pending', 'preparing', 'failed', 'paused'].includes(locked?.status) || locked.session_key !== session.sessionKey) {
                throw new Error('导入任务已经进入保存阶段，不能继续追加图片')
              }
              // SQLite 的 FOR UPDATE 不加锁，先取得写锁再发布文件，避免不同进程交错回滚。
              if (conn.driver === 'sqlite') await conn.execute('UPDATE import_sessions SET id = id WHERE id = ?', [sessionId])
              const [itemRows] = await conn.execute('SELECT id FROM import_items WHERE session_id = ? AND client_item_id = ? LIMIT 1', [sessionId, clientItemId])
              if (!itemRows.length) throw new Error('导入明细不存在')
              const itemId = Number(itemRows[0].id)
              // 同一会话的发布由行锁串行化；硬链接只创建不存在的内容寻址路径。
              for (const file of files) {
                try { await publishLink(file.pending, file.target); linked.push(file.target) } catch (error) {
                  if (['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV', 'EPERM'].includes(error?.code)) {
                    // 不支持硬链接的文件系统维持旧的原子复制路径；同会话仍由行锁保护。
                    const info = await stat(file.target).catch((reason) => { if (reason.code !== 'ENOENT') throw reason })
                    if (!info) { await writeImportStagingFileFromPath(file.target, file.pending, file.size); linked.push(file.target); continue }
                  } else if (error?.code !== 'EEXIST') throw error
                  const info = await stat(file.target)
                  if (!info.isFile() || info.size !== file.size) throw new Error('导入暂存文件内容冲突，请清理该任务后重试', { cause: error })
                }
              }
          await conn.execute(
            `INSERT INTO import_item_assets
              (session_id, item_id, client_item_id, asset_index, file_name, mime_type, file_size,
               content_hash, staging_file_path, thumbnail_staging_file_path, thumbnail_mime_type,
               thumbnail_size, image_width, image_height)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               item_id = VALUES(item_id),
               file_name = VALUES(file_name),
               mime_type = VALUES(mime_type),
               file_size = VALUES(file_size),
               content_hash = VALUES(content_hash),
               staging_file_path = VALUES(staging_file_path),
               thumbnail_staging_file_path = VALUES(thumbnail_staging_file_path),
               thumbnail_mime_type = VALUES(thumbnail_mime_type),
               thumbnail_size = VALUES(thumbnail_size),
               image_width = VALUES(image_width),
               image_height = VALUES(image_height)`,
            [
              sessionId,
              itemId,
              clientItemId,
              assetIndex,
              image.fileName,
              image.mimeType,
              imageSize,
              image.hash,
              relativePath,
              thumbnailRelativePath,
              image.thumbnail?.mimeType ?? null,
              thumbnailSize,
              numberOrZero(payload.imageWidth) || null,
              numberOrZero(payload.imageHeight) || null,
            ],
          )
          await conn.execute(
            `UPDATE import_items
             SET status = 'uploaded',
                 staging_file_path = COALESCE(staging_file_path, ?),
                 compressed_size = GREATEST(compressed_size, ?)
             WHERE id = ?`,
            [relativePath, imageSize, itemId],
          )
          await writeImportAudit(conn, sessionId, 'stage_asset', null, 'uploaded', {
            clientItemId, assetIndex, fileName: image.fileName, fileSize: imageSize,
          }, itemId)
              commitAttempted = true
              await conn.commit()
              return { clientItemId, assetIndex, fileName: image.fileName, mimeType: image.mimeType, fileSize: imageSize, contentHash: image.hash, stagingFilePath: relativePath }
            } catch (error) {
              // 提交结果不明时绝不删除可能已发布的文件；确定未提交时仍持行锁安全回收。
              if (transaction && !commitAttempted) {
                await Promise.allSettled(linked.map((file) => unlink(file)))
              }
              if (transaction) await conn.rollback().catch(() => undefined)
              throw error
            }
          })
        } finally {
          await Promise.allSettled(files.map((file) => unlink(file.pending)))
        }
      }
      // 批次已持有队列；旧单图调用也参与同一进程内的配额检查和写入串行化。
      return batch ? stage() : withImportQuotaLock(stage)
    },

    async get_import_item_asset(payload) {
      const sessionId = Number(payload.sessionId)
      const clientItemId = `${payload.clientItemId ?? ''}`.trim().slice(0, 120)
      if (!sessionId || !clientItemId) throw new Error('导入明细不存在')
      const page = await (withConfiguredReadConn ?? withConfiguredConn)(async (conn) => {
        await loadImportSession(conn, sessionId)
        return loadImportAssetPage(conn, sessionId, clientItemId, payload)
      })
      // 图片读取与 base64 编码均在租约外执行；预览可只取一张缩略图。
      return readImportAssetPage(page, payload.variant, { readFile, resolvePath: resolveImportStagingPath })
    },

    async cleanup_import_session_staging(payload) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      const result = await withConfiguredConn(async (conn) => {
        const current = await loadImportSession(conn, sessionId)
        // Cancelled sessions are resumable, so their staged files must remain intact.
        if (!['completed', 'rolled_back'].includes(current.status)) {
          throw new Error('导入任务尚未结束，暂存文件需要保留以便继续或重试')
        }
        await removeImportSessionStaging(conn, sessionId)
        await writeImportAudit(conn, sessionId, 'cleanup_staging', null, null, null)
        return { ok: true }
      })
      // 后台清理自己获取连接，不能嵌套占用 SQLite 的唯一写租约。
      await cleanupExpiredImportStaging()
      return result
    },

    async cleanup_import_sessions(payload) {
      const statuses = normalizeImportCleanupStatuses(payload.statuses)
      const olderThanDays = numberOrZero(payload.olderThanDays)
      const includeStaging = payload.includeStaging !== false
      const statusSql = `status IN (${statuses.map(() => '?').join(',')})`
      const ageSql = olderThanDays
        ? ' AND updated_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)'
        : ''
      const filterParams = [...statuses, ...(olderThanDays ? [olderThanDays] : [])]
      const withReadConn = withConfiguredReadConn ?? withConfiguredConn
      const [upperRows] = await withReadConn((conn) => conn.query(
        `SELECT COALESCE(MAX(id), 0) AS max_id
         FROM import_sessions
         WHERE deleted_at IS NULL AND ${statusSql}${ageSql}`,
        filterParams,
      ))
      const upperBound = Number(upperRows[0]?.max_id ?? 0)
      let cursor = 0
      let deletedCount = 0

      while (cursor < upperBound) {
        const batchResult = await withConfiguredConn(async (conn) => {
          await conn.beginTransaction()
          try {
            const [rows] = await conn.query(
              `SELECT id FROM import_sessions
               WHERE id > ? AND id <= ? AND deleted_at IS NULL
                 AND ${statusSql}${ageSql}
               ORDER BY id ASC
               LIMIT ${importCleanupBatchSize}
               FOR UPDATE`,
              [cursor, upperBound, ...filterParams],
            )
            if (!rows.length) {
              await conn.commit()
              return { cursor: upperBound, deletedSessionIds: [], stagingPaths: [] }
            }
            const nextCursor = Number(rows.at(-1)?.id ?? cursor)
            if (!Number.isSafeInteger(nextCursor) || nextCursor <= cursor) {
              throw new Error('导入任务清理游标未前进')
            }
            const sessionIds = rows.map((row) => Number(row.id)).filter((id) => Number.isSafeInteger(id) && id > 0)
            const [result] = await conn.query(
              `UPDATE import_sessions
               SET deleted_at = CURRENT_TIMESTAMP,
                   locked_by = NULL,
                   locked_at = NULL,
                   heartbeat_at = NULL
               WHERE id IN (${sessionIds.map(() => '?').join(',')})
                 AND deleted_at IS NULL AND ${statusSql}${ageSql}`,
              [...sessionIds, ...filterParams],
            )
            const deletedSessionIds = []
            if (Number(result.affectedRows ?? 0)) {
              // 中文注释：MySQL 批量 UPDATE 不返回逐行 ID；锁内回读只接纳本事务确实软删的任务。
              const [deletedRows] = await conn.query(
                `SELECT id FROM import_sessions
                 WHERE id IN (${sessionIds.map(() => '?').join(',')}) AND deleted_at IS NOT NULL`,
                sessionIds,
              )
              deletedSessionIds.push(...deletedRows.map((row) => Number(row.id)).filter(Boolean))
            }
            const stagingPaths = []
            if (includeStaging && deletedSessionIds.length) {
              const [assetRows] = await conn.query(
                `SELECT staging_file_path, thumbnail_staging_file_path
                 FROM import_item_assets
                 WHERE session_id IN (${deletedSessionIds.map(() => '?').join(',')})`,
                deletedSessionIds,
              )
              stagingPaths.push(...assetRows.flatMap((row) => [row.staging_file_path, row.thumbnail_staging_file_path]))
              await conn.query(
                `DELETE FROM import_item_assets
                 WHERE session_id IN (${deletedSessionIds.map(() => '?').join(',')})`,
                deletedSessionIds,
              )
            }
            for (const sessionId of deletedSessionIds) {
              await writeImportAudit(conn, sessionId, 'cleanup_session', null, null, {
                statuses,
                olderThanDays,
                includeStaging,
              })
            }
            await conn.commit()
            return { cursor: nextCursor, deletedSessionIds, stagingPaths }
          } catch (error) {
            await conn.rollback().catch(() => undefined)
            throw error
          }
        })
        cursor = batchResult.cursor
        deletedCount += batchResult.deletedSessionIds.length
        // 中文注释：每批先提交数据库状态再删盘；失败只留下可回收孤儿，也不会扩大下一批的锁持有时间。
        if (batchResult.stagingPaths.length) {
          await removeImportStagingFiles(batchResult.stagingPaths).catch((error) => {
            console.warn(`[import-cleanup] 暂存文件清理失败：${errorMessage?.(error) ?? error?.message ?? error}`)
          })
        }
      }
      return {
        deletedCount,
        message: deletedCount ? `已清理 ${deletedCount} 个导入任务` : '没有可清理的导入任务',
      }
    },

    async enqueue_import_session(payload) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      const prepared = await prepareImportReadiness(sessionId, ['pending', 'preparing', 'paused', 'failed', 'cancelled'])
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const [lockRows] = await conn.execute('SELECT status, deleted_at FROM import_sessions WHERE id = ? FOR UPDATE', [sessionId])
          if (!lockRows.length) throw new Error('导入任务不存在')
          if (lockRows[0].deleted_at) throw new Error('导入任务已清理，无法重新入队')
          const current = await loadImportSession(conn, sessionId)
          if (['queued', 'running', 'completed'].includes(current.status)) {
            await conn.commit()
            return current
          }
          if (!['pending', 'preparing', 'paused', 'failed', 'cancelled'].includes(current.status)) {
            throw new Error('导入任务状态已变化，请刷新后重试')
          }
          await assertPreparedReadiness(conn, current, prepared)
          const [result] = await conn.execute(
            `UPDATE import_sessions
             SET status = 'queued',
                 priority = ?,
                 pause_requested = 0,
                 cancel_requested = 0,
                 locked_by = NULL,
                 locked_at = NULL,
                 heartbeat_at = NULL,
                 error_message = NULL,
                 next_retry_at = NULL
             WHERE id = ? AND status = ?`,
            [numberOrZero(payload.priority), sessionId, current.status],
          )
          if (!Number(result.affectedRows ?? 0)) throw new Error('导入任务状态已变化，请刷新后重试')
          await writeImportAudit(conn, sessionId, 'enqueue', current.status, 'queued', payload)
          await conn.commit()
          return loadImportSession(conn, sessionId)
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async update_import_session_priority(payload) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      return withConfiguredConn(async (conn) => {
        const current = await loadImportSession(conn, sessionId)
        const priority = numberOrZero(payload.priority)
        if (['completed', 'rolled_back'].includes(current.status)) return current
        const [result] = await conn.execute(
          'UPDATE import_sessions SET priority = ? WHERE id = ? AND status = ?',
          [priority, sessionId, current.status],
        )
        if (!Number(result.affectedRows ?? 0)) return loadImportSession(conn, sessionId)
        await writeImportAudit(conn, sessionId, 'update_priority', current.status, current.status, { priority })
        return loadImportSession(conn, sessionId)
      })
    },

    async pause_import_session(payload) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      return withConfiguredConn(async (conn) => {
        const current = await loadImportSession(conn, sessionId)
        if (['completed', 'rolled_back', 'cancelled', 'paused'].includes(current.status)) return current
        const [result] = await conn.execute(
          `UPDATE import_sessions
           SET status = 'paused', pause_requested = 1,
               locked_by = NULL, locked_at = NULL, heartbeat_at = NULL
           WHERE id = ? AND status = ?`,
          [sessionId, current.status],
        )
        if (!Number(result.affectedRows ?? 0)) return loadImportSession(conn, sessionId)
        await writeImportAudit(conn, sessionId, 'pause', current.status, 'paused', payload)
        return loadImportSession(conn, sessionId)
      })
    },

    async cancel_import_session(payload) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      return withConfiguredConn(async (conn) => {
        const current = await loadImportSession(conn, sessionId)
        if (['completed', 'rolled_back', 'cancelled'].includes(current.status)) return current
        const [result] = await conn.execute(
          `UPDATE import_sessions
           SET status = 'cancelled',
               cancel_requested = 1,
               locked_by = NULL,
               locked_at = NULL,
               heartbeat_at = NULL,
               completed_at = CURRENT_TIMESTAMP
           WHERE id = ? AND status = ?`,
          [sessionId, current.status],
        )
        if (!Number(result.affectedRows ?? 0)) return loadImportSession(conn, sessionId)
        await writeImportAudit(conn, sessionId, 'cancel', current.status, 'cancelled', payload)
        return loadImportSession(conn, sessionId)
      })
    },

    async retry_failed_import_items(payload) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      const prepared = await prepareImportReadiness(sessionId, ['failed', 'paused', 'cancelled'])
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const [lockRows] = await conn.execute('SELECT status FROM import_sessions WHERE id = ? FOR UPDATE', [sessionId])
          if (!lockRows.length) throw new Error('导入任务不存在')
          const current = await loadImportSession(conn, sessionId)
          if (!['failed', 'paused', 'cancelled'].includes(current.status)) {
            throw new Error('当前导入任务不需要重试')
          }
          await assertPreparedReadiness(conn, current, prepared)
          const [itemResult] = await conn.execute(
            "UPDATE import_items SET status = CASE WHEN item_type = 'text' THEN 'draft' ELSE 'uploaded' END, error_message = NULL WHERE session_id = ? AND status = 'failed'",
            [sessionId],
          )
          if (!Number(itemResult.affectedRows ?? 0)) throw new Error('当前导入任务没有失败项')
          const [sessionResult] = await conn.execute(
            `UPDATE import_sessions
             SET status = 'queued',
                 failed_count = 0,
                 error_message = NULL,
                 pause_requested = 0,
                 cancel_requested = 0,
                 retry_count = retry_count + 1,
                 next_retry_at = NULL,
                 completed_at = NULL
             WHERE id = ? AND status = ?`,
            [sessionId, current.status],
          )
          if (!Number(sessionResult.affectedRows ?? 0)) throw new Error('导入任务状态已变化，请刷新后重试')
          await writeImportAudit(conn, sessionId, 'retry_failed', current.status, 'queued', payload)
          await conn.commit()
          return loadImportSession(conn, sessionId)
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async retry_import_item(payload) {
      const sessionId = Number(payload.sessionId)
      const itemId = Number(payload.itemId)
      if (!sessionId || !itemId) throw new Error('导入明细不存在')
      const prepared = await prepareImportReadiness(sessionId, ['failed', 'paused', 'cancelled'])
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const [lockRows] = await conn.execute('SELECT status FROM import_sessions WHERE id = ? FOR UPDATE', [sessionId])
          if (!lockRows.length) throw new Error('导入任务不存在')
          const current = await loadImportSession(conn, sessionId)
          if (!['failed', 'paused', 'cancelled'].includes(current.status)) {
            throw new Error('当前导入任务不需要重试')
          }
          await assertPreparedReadiness(conn, current, prepared)
          const [result] = await conn.execute(
            `UPDATE import_items
             SET status = CASE WHEN item_type = 'text' THEN 'draft' ELSE 'uploaded' END,
                 error_message = NULL
             WHERE session_id = ? AND id = ? AND status = 'failed'`,
            [sessionId, itemId],
          )
          if (!Number(result.affectedRows ?? 0)) throw new Error('该失败项已不存在或不需要重试')
          const [countRows] = await conn.execute(
            "SELECT COUNT(*) AS failed_count FROM import_items WHERE session_id = ? AND status = 'failed'",
            [sessionId],
          )
          const failedCount = Number(countRows[0]?.failed_count ?? 0)
          const [sessionResult] = await conn.execute(
            `UPDATE import_sessions
             SET status = 'queued',
                 failed_count = ?,
                 error_message = CASE WHEN ? = 0 THEN NULL ELSE error_message END,
                 pause_requested = 0,
                 cancel_requested = 0,
                 retry_count = retry_count + 1,
                 next_retry_at = NULL,
                 completed_at = NULL
             WHERE id = ? AND status = ?`,
            [failedCount, failedCount, sessionId, current.status],
          )
          if (!Number(sessionResult.affectedRows ?? 0)) throw new Error('导入任务状态已变化，请刷新后重试')
          await writeImportAudit(conn, sessionId, 'retry_item', current.status, 'queued', {
            ...payload,
            failedCount,
          })
          await conn.commit()
          return loadImportSession(conn, sessionId)
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async commit_import_session(payload, req, attempt = 0) {
      const sessionId = Number(payload.sessionId)
      const requestedClientIds = Array.isArray(payload.clientItemIds)
        ? payload.clientItemIds.map((id) => `${id}`.trim().slice(0, 120)).filter(Boolean)
        : []
      if (!sessionId) throw new Error('导入任务不存在')
      const requestedWorkerId = `${payload._queueWorkerId ?? ''}`.trim().slice(0, 80)
      if (!requestedWorkerId) throw new Error('导入保存只能由后台队列执行，请先将任务加入队列')
      const staged = await (withConfiguredReadConn ?? withConfiguredConn)(async (conn) => {
        const session = await loadImportSession(conn, sessionId)
        if (session.status !== 'running' || session.lockedBy !== requestedWorkerId) {
          const error = new Error('导入任务执行权已变化，当前批次已停止')
          error.code = 'IMPORT_QUEUE_LEASE_LOST'
          throw error
        }
        const params = [sessionId, ...requestedClientIds]
        const filter = requestedClientIds.length ? ` AND client_item_id IN (${requestedClientIds.map(() => '?').join(',')})` : ''
        const [rows] = await conn.query(`SELECT client_item_id FROM import_items
          WHERE session_id = ? AND status IN ('draft', 'rendered', 'compressed', 'uploaded')${filter}
          ORDER BY sort_order ASC, id ASC`, params)
        // 空数组被 loadImportAssets 解释为全部，必须在这里提前退出。
        return rows.length ? loadImportAssets(conn, sessionId, rows.map((row) => row.client_item_id)) : new Map()
      })
      const jobId = randomUUID()
      if (staged.size) {
        // start 与 commit 分别持久化；恢复时只删除确定从未提交的批次。
        await withConfiguredConn(async (conn) => {
          await conn.beginTransaction()
          try {
            const [[current]] = await conn.execute('SELECT status, locked_by FROM import_sessions WHERE id = ? FOR UPDATE', [sessionId])
            if (current?.status !== 'running' || current.locked_by !== requestedWorkerId) {
              const error = new Error('导入任务执行权已变化，当前批次已停止')
              error.code = 'IMPORT_QUEUE_LEASE_LOST'
              throw error
            }
            await writeImportAudit(conn, sessionId, `is:${jobId}`, null, null)
            await conn.commit()
          } catch (error) { await conn.rollback().catch(() => undefined); throw error }
        })
      }
      // 先登记可恢复的标记并逐张预写，整个文件读写过程不占数据库连接或事务。
      const preparedBatch = await prepareBatch(sessionId, jobId, staged, resolveImportStagingPath)
      const retainedPaths = []
      let commitAttempted = false
      let rollbackCertain = true
      let completed = false
      try {
        const response = await withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const session = await loadImportSession(conn, sessionId)
        const queueWorkerId = `${payload._queueWorkerId ?? ''}`.trim().slice(0, 80)
        if (!queueWorkerId) {
          throw new Error('导入保存只能由后台队列执行，请先将任务加入队列')
        }
        if (session.status !== 'running' || session.lockedBy !== queueWorkerId) {
          const error = new Error('导入任务执行权已变化，当前批次已停止')
          error.code = 'IMPORT_QUEUE_LEASE_LOST'
          throw error
        }
        const requestId = normalizeClientRequestId(
          payload.requestId ?? `${session.sessionKey}-commit`,
        )
        const defaultGroupId = Number(payload.defaultGroupId) || session.targetGroupId || null
        const params = [sessionId]
        const filter = requestedClientIds.length
          ? ` AND client_item_id IN (${requestedClientIds.map(
            () => '?').join(',')})`
          : ''
        params.push(...requestedClientIds)
        const [rows] = await conn.query(
          `SELECT ${importItemSummarySelect()}, text_content, source_artifact_json,
             DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
             DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
           FROM import_items
           WHERE session_id = ?
             AND status IN ('draft', 'rendered', 'compressed', 'uploaded')
             ${filter}
           ORDER BY sort_order ASC, id ASC`,
          params,
        )
        if (!rows.length) {
          return {
            message: '没有需要继续保存的导入项',
            savedItems: [],
            skippedItems: [],
            failedItems: [],
            savedCount: session.savedCount,
            skippedCount: session.skippedCount,
            failedCount: session.failedCount,
          }
        }

        const items = rows.map((row) => importItemFromRow(row, { includeTextContent: true }))
        const assetsByClientId = await loadImportAssets(
          conn,
          sessionId,
          items.map((item) => item.clientItemId),
        )
        // 内容寻址素材已按哈希验证；旧文件只复核元数据，防止同路径被替换或删除。
        for (const [clientId, assets] of assetsByClientId) {
          const prepared = preparedBatch.byClientId.get(clientId)
          if (prepared?.error) continue
          let unchanged = prepared && assets.length === prepared.assets.length
          for (let index = 0; unchanged && index < assets.length; index += 1) {
            const asset = assets[index]
            const saved = prepared.assets[index]
            try {
              unchanged = importPreparedAssetKey(asset) === saved.key
              // 有内容哈希的标准暂存文件已经逐字节校验；旧路径才需要核对磁盘身份。
              if (unchanged && !saved.imageContentVerified) {
                unchanged = importPreparedFileIdentity(await stat(resolveImportStagingPath(asset.stagingFilePath))) === saved.imageIdentity
              }
              if (unchanged && asset.thumbnailStagingFilePath && !saved.thumbnailContentVerified) {
                unchanged = importPreparedFileIdentity(await stat(resolveImportStagingPath(asset.thumbnailStagingFilePath))) === saved.thumbnailIdentity
              }
            } catch { unchanged = false }
          }
          if (!unchanged) {
            const error = new Error('导入暂存素材已变化，请重试当前批次')
            error.code = 'IMPORT_STAGE_CHANGED'
            throw error
          }
        }
        const targetGroupIds = [
          ...new Set(items.map((item) => item.targetGroupId || defaultGroupId).filter(Boolean)),
        ]
        if (targetGroupIds.length) {
          await lockMaterialContentGroups(conn, targetGroupIds)
          const [groupRows] = await conn.query(
            `SELECT g.id FROM material_groups g
             WHERE g.id IN (${targetGroupIds.map(() => '?').join(',')}) AND ${materialLeafGroupSql()} ORDER BY g.id FOR UPDATE`,
            targetGroupIds,
          )
          const existingGroupIds = new Set(groupRows.map((row) => Number(row.id)))
          const missingGroupId = targetGroupIds.find((groupId) => !existingGroupIds.has(Number(groupId)))
          if (missingGroupId) throw new Error(`目标素材库不存在：${missingGroupId}`)
        }

        const preparedItems = new Map()
        const incomingHashesByGroup = new Map()
        for (const item of items) {
          const targetGroupId = item.targetGroupId || defaultGroupId
          const stagedAssets = assetsByClientId.get(item.clientItemId) ?? []
          if (!targetGroupId || (item.itemType !== 'text' && !stagedAssets.length)) continue
          try {
            const imageDescriptors = stagedAssets.map((asset) => ({
              fileName: asset.fileName,
              hash: asset.contentHash || sha256(JSON.stringify({
                fileName: asset.fileName,
                fileSize: asset.fileSize,
                stagingFilePath: asset.stagingFilePath,
              })),
            }))
            const text = sourceArtifactPreferredCanonicalText(item.sourceArtifact, item.textContent ?? item.textPreview ?? '')
            if (!text && !imageDescriptors.length) continue
            const itemType = materialItemType(text, imageDescriptors.length)
            const title = materialTitle(item.title, text, imageDescriptors)
            const value = materialValue(text, imageDescriptors)
            const contentHash = sha256(JSON.stringify({ text, imageHashes: imageDescriptors.map((image) => image.hash) }))
            const sourceMeta = item.sourceMeta ?? {}
            const tags = normalizeTags([...(item.tags ?? []), ...importSourceTags(sourceMeta)], title, value)
            preparedItems.set(item.id, { contentHash, itemType, sourceMeta, tags, text, title, value })
            const hashes = incomingHashesByGroup.get(targetGroupId) ?? new Set()
            hashes.add(contentHash)
            incomingHashesByGroup.set(targetGroupId, hashes)
          } catch (error) {
            preparedItems.set(item.id, { error })
          }
        }

        const seenByGroup = new Map()
        for (const groupId of targetGroupIds) {
          const hashes = [...(incomingHashesByGroup.get(groupId) ?? [])]
          if (!hashes.length) {
            seenByGroup.set(groupId, new Set())
            continue
          }
          const [hashRows] = await conn.query(
            `SELECT content_hash FROM material_items
             WHERE group_id = ? AND content_hash IN (${hashes.map(() => '?').join(',')}) AND deleted_at IS NULL`,
            [groupId, ...hashes],
          )
          seenByGroup.set(groupId, new Set(hashRows.map((row) => row.content_hash)))
        }

        const savedItems = []
        const skippedItems = []
        const failedItems = []
        const pendingTagAssignments = []
        const pendingSourceArtifacts = []
        let pendingArtifactBytes = 0
        const flushSourceArtifacts = async () => {
          try { await insertInitialMaterialSourceArtifacts(conn, pendingSourceArtifacts) }
          catch (error) { error.importArtifactBatchFailed = true; throw error }
          pendingSourceArtifacts.length = 0
          pendingArtifactBytes = 0
        }
        const savedItemUpdates = []
        const skippedItemIds = []
        let committed = false
        try {
          const [leaseResult] = await conn.execute(
            `UPDATE import_sessions
             SET heartbeat_at = CURRENT_TIMESTAMP,
                 started_at = COALESCE(started_at, CURRENT_TIMESTAMP)
             WHERE id = ? AND status = 'running' AND locked_by = ?`,
            [sessionId, queueWorkerId],
          )
          let ownsLease = Number(leaseResult.affectedRows ?? 0) > 0
          if (!ownsLease) {
            const [leaseRows] = await conn.execute(
              "SELECT id FROM import_sessions WHERE id = ? AND status = 'running' AND locked_by = ? LIMIT 1",
              [sessionId, queueWorkerId],
            )
            ownsLease = leaseRows.length > 0
          }
          if (!ownsLease) {
            const error = new Error('导入任务执行权已变化，当前批次未执行')
            error.code = 'IMPORT_QUEUE_LEASE_LOST'
            throw error
          }
          // 会话行不能在整批图片落盘期间保持锁定，否则独立心跳会被长事务阻塞。
          await conn.beginTransaction()
          // 批量工件写入若遇到单项错误，回到素材创建前重放原逐项路径，保留部分成功与去重语义。
          await conn.query('SAVEPOINT import_artifact_batch')
          const addedHashes = []
          const originalRetainedPathCount = retainedPaths.length
          for (let artifactAttempt = 0; artifactAttempt < 2; artifactAttempt++) {
            try {
              for (const item of items) {
                const targetGroupId = item.targetGroupId || defaultGroupId
                const itemWrittenPaths = []
                let itemId = 0
                let createdMaterialItem = false
                try {
                  if (!targetGroupId) throw new Error('导入项缺少目标素材库')
                  const stagedAssets = assetsByClientId.get(item.clientItemId) ?? []
                  const needsImage = item.itemType !== 'text'
                  if (needsImage && !stagedAssets.length) throw new Error('图片暂存文件缺失，请重新导入该项')
                  const prepared = preparedItems.get(item.id)
                  if (prepared?.error) throw prepared.error
                  if (!prepared) {
                    skippedItemIds.push(item.id)
                    skippedItems.push({ clientItemId: item.clientItemId, status: 'skipped', targetGroupId })
                    continue
                  }
                  const { contentHash, itemType, sourceMeta, tags, text, title, value } = prepared
                  const seen = seenByGroup.get(targetGroupId) ?? new Set()
                  if (payload.autoDeduplicate !== false && seen.has(contentHash)) {
                    skippedItemIds.push(item.id)
                    skippedItems.push({ clientItemId: item.clientItemId, status: 'skipped', targetGroupId })
                    continue
                  }

                  const requestHash = requestId
                    ? sha256(JSON.stringify({ sessionId, targetGroupId, clientItemId: item.clientItemId, contentHash }))
                    : ''
                  try {
                    const [result] = await conn.execute(
                      `INSERT INTO material_items
                        (group_id, item_type, title, value, tags_json, enabled, weight, content_hash,
                         source_meta_json, import_session_id, client_request_id, client_request_hash, client_request_index)
                       VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?)`,
                      [
                        targetGroupId,
                        itemType,
                        title,
                        value,
                        JSON.stringify(tags),
                        contentHash,
                        jsonText({
                          ...sourceMeta,
                          importSessionId: sessionId,
                          importSessionKey: session.sessionKey,
                          sourceFileName: session.sourceFileName,
                        }),
                        sessionId,
                        requestId || null,
                        requestHash || null,
                        requestId ? item.sortOrder : null,
                      ],
                    )
                    itemId = Number(result.insertId)
                    createdMaterialItem = true
                  } catch (error) {
                    if (error?.code !== 'ER_DUP_ENTRY') throw error
                    const [existingRows] = await conn.execute(
                      `SELECT id
                       FROM material_items
                       WHERE client_request_id = ?
                         AND client_request_index = ?
                         AND client_request_hash = ?
                         AND import_session_id = ?
                         AND deleted_at IS NULL
                       LIMIT 1`,
                      [requestId, item.sortOrder, requestHash, sessionId],
                    )
                    itemId = Number(existingRows[0]?.id ?? 0)
                    if (!itemId) throw new Error('保存请求编号已被不同内容使用', { cause: error })
                  }

                  if (createdMaterialItem) {
                    const preparedImages = preparedBatch.byClientId.get(item.clientItemId)
                    if (preparedImages?.error) throw preparedImages.error
                    if (stagedAssets.length && (!preparedImages || stagedAssets.length !== preparedImages.assets.length ||
                        stagedAssets.some((asset, index) => importPreparedAssetKey(asset) !== preparedImages.assets[index].key))) {
                      const error = new Error('导入暂存素材已变化，请重试当前批次')
                      error.code = 'IMPORT_STAGE_CHANGED'
                      throw error
                    }
                    const assets = (preparedImages?.assets ?? []).map(({ asset }, index) =>
                      withAssetSourceMeta({ ...asset, itemId }, sourceMeta, index))
                    for (let offset = 0; offset < assets.length; offset += 100) {
                      await conn.query(`INSERT INTO material_assets
                        (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
                         source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
                        VALUES ?`, [assets.slice(offset, offset + 100).map(materialAssetInsertValues)])
                    }
                    itemWrittenPaths.push(...assets.flatMap((asset) => [asset.filePath, asset.thumbnailPath].filter(Boolean)))
                    // 新素材没有历史修订，直接写入首个修订，避免逐条查询最大版本。
                    const sourceEntry = { itemId, prepared: prepareMaterialSourceArtifact(item.sourceArtifact, text, assets) }
                    if (artifactAttempt) await insertInitialMaterialSourceArtifacts(conn, [sourceEntry])
                    else {
                      const bytes = Buffer.byteLength(sourceEntry.prepared.artifactJson)
                      if (pendingSourceArtifacts.length && pendingArtifactBytes + bytes > 4 * 1024 * 1024) await flushSourceArtifacts()
                      pendingSourceArtifacts.push(sourceEntry)
                      pendingArtifactBytes += bytes
                      if (pendingArtifactBytes >= 4 * 1024 * 1024) await flushSourceArtifacts()
                    }
                  }
                  retainedPaths.push(...itemWrittenPaths)
                  savedItemUpdates.push({ id: item.id, itemId, targetGroupId })
                  if (createdMaterialItem) {
                    pendingTagAssignments.push({ targetType: 'material', itemId, tags })
                  }
                  // 中文注释：只有素材和附件全部保存成功后才写入本轮去重集合，避免失败项污染后续导入判断。
                  if (!seen.has(contentHash)) addedHashes.push([targetGroupId, contentHash])
                  seen.add(contentHash)
                  seenByGroup.set(targetGroupId, seen)
                  savedItems.push({ clientItemId: item.clientItemId, materialItemId: itemId, status: 'saved', targetGroupId })
                } catch (error) {
                  if (isTransactionInvalidatingError(error) || error?.code === 'IMPORT_STAGE_CHANGED' || error?.importArtifactBatchFailed) {
                    savedItems.length = 0
                    skippedItems.length = 0
                    failedItems.length = 0
                    pendingTagAssignments.length = 0
                    throw error
                  }
                  const message = errorMessage(error)
                  if (itemId && createdMaterialItem) {
                    await conn.execute('DELETE FROM material_items WHERE id = ?', [itemId])
                  }
                  await conn.execute(
                    "UPDATE import_items SET status = 'failed', error_message = ?, retry_count = retry_count + 1 WHERE id = ?",
                    [message.slice(0, 2000), item.id],
                  )
                  failedItems.push({ clientItemId: item.clientItemId, status: 'failed', errorMessage: message })
                }
              }

              // 先逐项校验工件，成功项按已有条数和字节预算一起写入。
              if (!artifactAttempt) await flushSourceArtifacts()
            } catch (error) {
              if (artifactAttempt || !error?.importArtifactBatchFailed || isTransactionInvalidatingError(error)) throw error
              await conn.query('ROLLBACK TO SAVEPOINT import_artifact_batch')
              for (const entries of [savedItems, skippedItems, failedItems, pendingTagAssignments, pendingSourceArtifacts, savedItemUpdates, skippedItemIds]) entries.length = 0
              pendingArtifactBytes = 0
              retainedPaths.length = originalRetainedPathCount
              for (const [id, hash] of addedHashes) seenByGroup.get(id)?.delete(hash)
              addedHashes.length = 0
              continue
            }
            break
          }
          await conn.query('RELEASE SAVEPOINT import_artifact_batch')
          // 结果状态只在事务提交后可见，集中更新可减少每条素材一次数据库往返。
          for (const batch of chunk(savedItemUpdates, SQL_BATCH_SIZE)) {
            const cases = batch.map(() => 'WHEN ? THEN ?').join(' ')
            await conn.execute(
              `UPDATE import_items SET status = 'saved',
                 material_item_id = CASE id ${cases} ELSE material_item_id END,
                 target_group_id = CASE id ${cases} ELSE target_group_id END, error_message = NULL
               WHERE id IN (${batch.map(() => '?').join(',')})`,
              [...batch.flatMap((entry) => [entry.id, entry.itemId]),
                ...batch.flatMap((entry) => [entry.id, entry.targetGroupId]), ...batch.map((entry) => entry.id)],
            )
          }
          for (const batch of chunk(skippedItemIds, SQL_BATCH_SIZE)) {
            await conn.execute(
              `UPDATE import_items SET status = 'skipped', error_message = NULL WHERE id IN (${batch.map(() => '?').join(',')})`,
              batch,
            )
          }
          await syncItemTagsBatch(conn, pendingTagAssignments)
          const [countRows] = await conn.execute(
            `SELECT
               SUM(status = 'saved') AS saved_count,
               SUM(status = 'skipped') AS skipped_count,
               SUM(status = 'failed') AS failed_count,
               MAX(CASE WHEN status = 'failed' THEN error_message END) AS failure_message,
               SUM(status IN ('draft', 'rendered', 'compressed', 'uploaded')) AS processable_count,
               SUM(status NOT IN ('saved', 'skipped', 'rolled_back')) AS remaining_count
             FROM import_items
             WHERE session_id = ?`,
            [sessionId],
          )
          const savedCount = Number(countRows[0]?.saved_count ?? 0)
          const skippedCount = Number(countRows[0]?.skipped_count ?? 0)
          const failedCount = Number(countRows[0]?.failed_count ?? 0)
          const failureMessage = failedItems[0]?.errorMessage ?? countRows[0]?.failure_message ?? null
          const processableCount = Number(countRows[0]?.processable_count ?? 0)
          const remainingCount = Number(countRows[0]?.remaining_count ?? 0)
          const nextStatus = processableCount > 0 && !failedItems.length
            ? 'running'
            : failedCount > 0
              ? 'failed'
              : 'completed'
          const [sessionUpdateResult] = await conn.execute(
            `UPDATE import_sessions
             SET status = ?,
                 uploaded_count = GREATEST(uploaded_count, ?),
                 saved_count = ?,
                 skipped_count = ?,
                 failed_count = ?,
                 checkpoint_json = ?,
                 error_message = ?,
                 locked_by = CASE WHEN ? = 'running' THEN locked_by ELSE NULL END,
                 locked_at = CASE WHEN ? = 'running' THEN locked_at ELSE NULL END,
                 heartbeat_at = CASE WHEN ? = 'running' THEN heartbeat_at ELSE NULL END,
                 completed_at = CASE WHEN ? IN ('completed', 'failed') THEN CURRENT_TIMESTAMP ELSE completed_at END
             WHERE id = ? AND status = 'running' AND locked_by = ?`,
            [
              nextStatus,
              savedCount + skippedCount + failedCount,
              savedCount,
              skippedCount,
              failedCount,
              jsonText({ savedCount, skippedCount, failedCount, remainingCount }),
              failureMessage ? `${failureMessage}`.slice(0, 2000) : null,
              nextStatus,
              nextStatus,
              nextStatus,
              nextStatus,
              sessionId,
              queueWorkerId,
            ],
          )
          if (!Number(sessionUpdateResult.affectedRows ?? 0)) {
            const error = new Error('导入任务执行权已变化，当前批次已回滚')
            error.code = 'IMPORT_QUEUE_LEASE_LOST'
            throw error
          }
          if (staged.size) await writeImportAudit(conn, sessionId, `ic:${jobId}`, null, null, { retainedPaths })
          await writeImportAudit(conn, sessionId, 'commit', session.status, nextStatus, {
            requestedCount: items.length,
            savedCount: savedItems.length,
            skippedCount: skippedItems.length,
            failedCount: failedItems.length,
          })
          if (savedItems.length) {
            await writeOperationJournal(conn, {
              action: 'commit_import_session',
              targetType: 'material_item',
              actorLabel: actor,
              summary: `导入保存 ${savedItems.length} 条素材`,
              payload: { sessionId, sessionKey: session.sessionKey },
              after: { itemIds: savedItems.map((item) => item.materialItemId).filter(Boolean) },
            })
          }
          commitAttempted = true
          await conn.commit()
          committed = true
          completed = nextStatus === 'completed'
          if (savedItems.length) await Promise.resolve().then(() => clearMediaRuntimeCaches('material')).catch((error) => console.warn(`[import-session] 素材缓存清理失败：${errorMessage(error)}`))
          return {
            message: failedItems.length
              ? `已保存 ${savedItems.length} 条，跳过 ${skippedItems.length} 条，失败 ${failedItems.length} 条`
              : `已保存 ${savedItems.length} 条，跳过 ${skippedItems.length} 条`,
            savedItems,
            skippedItems,
            failedItems,
            savedCount,
            skippedCount,
            failedCount,
          }
        } catch (error) {
          if (!committed) rollbackCertain = await conn.rollback().then(() => true, () => false)
          throw error
        }
        })
        // 事务确定提交之后，只回收本批未引用的候选文件；清理不持有写租约。
        await finishPreparedImportBatch(preparedBatch, retainedPaths).catch((error) => console.warn(`[import-session] 预写回收失败：${errorMessage(error)}`))
        if (completed) {
          try {
            const paths = await withConfiguredConn(async (conn) => {
              const [[current]] = await conn.execute('SELECT status FROM import_sessions WHERE id = ?', [sessionId])
              if (current?.status !== 'completed') return []
              const [rows] = await conn.execute('SELECT staging_file_path, thumbnail_staging_file_path FROM import_item_assets WHERE session_id = ?', [sessionId])
              await conn.execute('DELETE FROM import_item_assets WHERE session_id = ?', [sessionId])
              return rows.flatMap((row) => [row.staging_file_path, row.thumbnail_staging_file_path])
            })
            await removeImportStagingFiles(paths)
          } catch (error) { console.warn(`[import-session] 暂存清理失败：${errorMessage(error)}`) }
        }
        return response
      } catch (error) {
        // 提交结果未知时绝不能清除文件，交给延迟回收按数据库引用确认。
        if (!commitAttempted && rollbackCertain) await finishPreparedImportBatch(preparedBatch).catch((cleanupError) => console.warn(`[import-session] 预写回收失败：${errorMessage(cleanupError)}`))
        if (error?.code === 'IMPORT_STAGE_CHANGED' && attempt < 2) {
          return createImportsRepository(ctx, { prepareBatch, publishLink }).commit_import_session(payload, req, attempt + 1)
        }
        throw error
      }
    },

    async upsert_import_items(payload) {
      const sessionId = Number(payload.sessionId)
      const items = Array.isArray(payload.items) ? payload.items : []
      if (!sessionId) throw new Error('导入任务不存在')
      if (!items.length) return { savedCount: 0 }
      return withConfiguredConn(async (conn) => {
        const session = await loadImportSession(conn, sessionId)
        if (!['pending', 'preparing'].includes(session.status)) {
          throw new Error('导入任务已经进入队列，不能覆盖导入明细')
        }
        await conn.beginTransaction()
        try {
          const [lockedSessionRows] = await conn.execute(
            'SELECT status FROM import_sessions WHERE id = ? FOR UPDATE',
            [sessionId],
          )
          if (!['pending', 'preparing'].includes(lockedSessionRows[0]?.status)) {
            throw new Error('导入任务已经进入队列，不能覆盖导入明细')
          }
          const values = items.map((item, index) => {
            const textContent = `${item.text ?? item.textPreview ?? ''}`
            const textPreview = importTextPreview(item.textPreview || textContent)
            return [
              sessionId,
              `${item.clientItemId ?? ''}`.trim().slice(0, 120) || `item-${index}`,
              Number(item.targetGroupId) || null,
              normalizeImportItemStatus(item.status),
              normalizeImportItemType(item.itemType),
              optionalTitle(item.title),
              textPreview || null,
              textContent || null,
              JSON.stringify(normalizeTags(item.tags)),
              jsonText(item.sourceMeta),
              jsonText(item.sourceArtifact),
              `${item.contentHash ?? ''}`.trim().slice(0, 64) || null,
              `${item.perceptualHash ?? ''}`.trim().slice(0, 80) || null,
              numberOrZero(item.imageWidth) || null,
              numberOrZero(item.imageHeight) || null,
              numberOrZero(item.originalSize),
              numberOrZero(item.compressedSize),
              `${item.stagingFilePath ?? ''}`.trim().slice(0, 512) || null,
              Number(item.materialItemId) || null,
              `${item.errorMessage ?? ''}`.trim().slice(0, 2000) || null,
              numberOrZero(item.retryCount),
              Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : index,
            ]
          })
          for (let start = 0; start < values.length; start += IMPORT_ITEM_UPSERT_BATCH_SIZE) {
            await conn.query(
              `INSERT INTO import_items
                (session_id, client_item_id, target_group_id, status, item_type, title, text_preview, text_content, tags_json,
                 source_meta_json, source_artifact_json, content_hash, perceptual_hash, image_width, image_height, original_size,
                 compressed_size, staging_file_path, material_item_id, error_message, retry_count, sort_order)
               VALUES ?
               ON DUPLICATE KEY UPDATE
                 target_group_id = VALUES(target_group_id),
                 status = VALUES(status),
                 item_type = VALUES(item_type),
                 title = VALUES(title),
                 text_preview = VALUES(text_preview),
                 text_content = VALUES(text_content),
                 tags_json = VALUES(tags_json),
                 source_meta_json = VALUES(source_meta_json),
                 source_artifact_json = VALUES(source_artifact_json),
                 content_hash = VALUES(content_hash),
                 perceptual_hash = VALUES(perceptual_hash),
                 image_width = VALUES(image_width),
                 image_height = VALUES(image_height),
                 original_size = VALUES(original_size),
                 compressed_size = VALUES(compressed_size),
                 staging_file_path = VALUES(staging_file_path),
                 material_item_id = VALUES(material_item_id),
                 error_message = VALUES(error_message),
                 retry_count = VALUES(retry_count),
                 sort_order = VALUES(sort_order)`,
              [values.slice(start, start + IMPORT_ITEM_UPSERT_BATCH_SIZE)],
            )
          }
          await writeImportAudit(conn, sessionId, 'upsert_items', null, null, { count: items.length })
          await conn.commit()
          return { savedCount: values.length }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async update_import_session(payload) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      return withConfiguredConn(async (conn) => {
        const current = await loadImportSession(conn, sessionId)
        const nextStatus = normalizeImportStatus(payload.status, current.status)
        if (!['pending', 'preparing'].includes(current.status)) return current
        if (!['pending', 'preparing', 'failed', 'cancelled'].includes(nextStatus)) {
          throw new Error('导入准备接口不能修改后台队列状态')
        }
        const [result] = await conn.execute(
          `UPDATE import_sessions
           SET status = ?,
               prepared_count = GREATEST(prepared_count, ?),
               uploaded_count = GREATEST(uploaded_count, ?),
               saved_count = GREATEST(saved_count, ?),
               skipped_count = GREATEST(skipped_count, ?),
               failed_count = GREATEST(failed_count, ?),
               checkpoint_json = ?,
               error_message = ?,
               started_at = CASE WHEN ? = 'running' AND started_at IS NULL THEN CURRENT_TIMESTAMP ELSE started_at END,
               completed_at = CASE WHEN ? IN ('completed', 'cancelled', 'failed', 'rolled_back') THEN CURRENT_TIMESTAMP ELSE completed_at END
           WHERE id = ? AND status = ?`,
          [
            nextStatus,
            numberOrZero(payload.preparedCount ?? current.preparedCount),
            numberOrZero(payload.uploadedCount ?? current.uploadedCount),
            numberOrZero(payload.savedCount ?? current.savedCount),
            numberOrZero(payload.skippedCount ?? current.skippedCount),
            numberOrZero(payload.failedCount ?? current.failedCount),
            payload.checkpoint === undefined ? jsonText(current.checkpoint) : jsonText(payload.checkpoint),
            `${payload.errorMessage ?? current.errorMessage ?? ''}`.trim().slice(0, 2000) || null,
            nextStatus,
            nextStatus,
            sessionId,
            current.status,
          ],
        )
        if (!Number(result.affectedRows ?? 0)) return loadImportSession(conn, sessionId)
        await writeImportAudit(conn, sessionId, 'update_session', current.status, nextStatus, payload)
        return loadImportSession(conn, sessionId)
      })
    },

    async update_import_items(payload) {
      const sessionId = Number(payload.sessionId)
      const items = Array.isArray(payload.items) ? payload.items : []
      if (!sessionId) throw new Error('导入任务不存在')
      if (!items.length) return { updatedCount: 0 }
      return withConfiguredConn(async (conn) => {
        await loadImportSession(conn, sessionId)
        await conn.beginTransaction()
        try {
          const rows = []
          for (const item of items) {
            const clientItemId = `${item.clientItemId ?? ''}`.trim().slice(0, 120)
            if (!clientItemId) continue
            rows.push({
              clientItemId,
              status: normalizeImportItemStatus(item.status),
              materialItemId: Number(item.materialItemId) || null,
              targetGroupId: Number(item.targetGroupId) || null,
              errorMessage: `${item.errorMessage ?? ''}`.trim().slice(0, 2000) || null,
              retryDelta: numberOrZero(item.retryDelta),
            })
          }
          let updatedCount = 0
          // 中文注释：按 client_item_id 做 CASE 批量写，语义与逐条 UPDATE + COALESCE(target_group_id) 一致。
          for (let start = 0; start < rows.length; start += IMPORT_ITEM_UPSERT_BATCH_SIZE) {
            const batch = rows.slice(start, start + IMPORT_ITEM_UPSERT_BATCH_SIZE)
            const cases = batch.map(() => 'WHEN ? THEN ?').join(' ')
            const targetCases = batch.map(() => 'WHEN ? THEN COALESCE(?, target_group_id)').join(' ')
            const ids = batch.map((row) => row.clientItemId)
            const [result] = await conn.execute(
              `UPDATE import_items
               SET status = CASE client_item_id ${cases} ELSE status END,
                   material_item_id = CASE client_item_id ${cases} ELSE material_item_id END,
                   target_group_id = CASE client_item_id ${targetCases} ELSE target_group_id END,
                   error_message = CASE client_item_id ${cases} ELSE error_message END,
                   retry_count = retry_count + CASE client_item_id ${cases} ELSE 0 END
               WHERE session_id = ? AND client_item_id IN (${ids.map(() => '?').join(',')})`,
              [
                ...batch.flatMap((row) => [row.clientItemId, row.status]),
                ...batch.flatMap((row) => [row.clientItemId, row.materialItemId]),
                ...batch.flatMap((row) => [row.clientItemId, row.targetGroupId]),
                ...batch.flatMap((row) => [row.clientItemId, row.errorMessage]),
                ...batch.flatMap((row) => [row.clientItemId, row.retryDelta]),
                sessionId,
                ...ids,
              ],
            )
            updatedCount += Number(result.affectedRows ?? 0)
          }
          await writeImportAudit(conn, sessionId, 'update_items', null, null, { count: updatedCount })
          await conn.commit()
          return { updatedCount }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async rollback_import_session(payload, req) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      const stagingPaths = []
      const rollbackResult = await withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        await conn.beginTransaction()
        try {
          const [lockRows] = await conn.execute(
            'SELECT id, deleted_at FROM import_sessions WHERE id = ? FOR UPDATE',
            [sessionId],
          )
          if (!lockRows.length || lockRows[0].deleted_at) throw new Error('导入任务不存在')
          const session = await loadImportSession(conn, sessionId)
          const [itemRows] = await conn.execute(
            'SELECT material_item_id FROM import_items WHERE session_id = ? AND material_item_id IS NOT NULL',
            [sessionId],
          )
          const [assetRows] = await conn.execute(
            'SELECT staging_file_path, thumbnail_staging_file_path FROM import_item_assets WHERE session_id = ?',
            [sessionId],
          )
          const ids = [...new Set(itemRows.map((row) => Number(row.material_item_id)).filter(Boolean))]
          let deletedCount = 0
          if (ids.length) {
            const before = await loadMaterialSnapshots(conn, ids)
            deletedCount = await softDeleteRows(conn, 'material_items', ids, actor)
            await writeOperationJournal(conn, {
              action: 'rollback_import_session',
              targetType: 'material_item',
              actorLabel: actor,
              summary: `撤回导入 ${deletedCount} 条素材`,
              payload: { sessionId, sessionKey: session.sessionKey },
              before: { itemIds: ids, items: before },
              after: { deletedAt: new Date().toISOString() },
            })
          }
          await conn.execute(
            "UPDATE import_items SET status = 'rolled_back' WHERE session_id = ? AND material_item_id IS NOT NULL",
            [sessionId],
          )
          await conn.execute(
            "UPDATE import_sessions SET status = 'rolled_back', completed_at = CURRENT_TIMESTAMP WHERE id = ?",
            [sessionId],
          )
          await conn.execute('DELETE FROM import_item_assets WHERE session_id = ?', [sessionId])
          await writeImportAudit(conn, sessionId, 'rollback', session.status, 'rolled_back', { deletedCount })
          await conn.commit()
          stagingPaths.push(...assetRows.flatMap((row) => [row.staging_file_path, row.thumbnail_staging_file_path]))
          return {
            deletedCount,
            targetGroupId: session.targetGroupId ?? null,
          }
        } catch (error) {
          await conn.rollback().catch(() => undefined)
          throw error
        }
      })
      // 中文注释：提交后删除物理文件；若清理失败，过期暂存清扫仍可回收，不回滚已确认的业务事务。
      if (stagingPaths.length) {
        await removeImportStagingFiles(stagingPaths).catch((error) => {
          console.warn(`[import-rollback] 暂存文件清理失败：${errorMessage?.(error) ?? error?.message ?? error}`)
        })
      }
      return {
        message: `已撤回 ${rollbackResult.deletedCount} 条导入素材`,
        data: await appData(rollbackResult.targetGroupId),
      }
    },
  }

  return {
    ...importCommands,
  }
}