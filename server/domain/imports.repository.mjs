export function createImportsRepository(ctx) {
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
    importItemFromRow,
    importSessionFromRow,
    importSourceTags,
    importStagingRelativePath,
    importStorageStatus,
    importTextPreview,
    insertMaterialAssetsFromImages,
    jsonText,
    loadImportAssets,
    loadImportSession,
    loadMaterialSnapshots,
    materialItemType,
    materialTitle,
    materialValue,
    mkdir,
    normalizeClientRequestId,
    normalizeImportCleanupStatuses,
    normalizeImportItemStatus,
    normalizeImportItemType,
    normalizeImportSourceType,
    normalizeImportStatus,
    normalizeSessionKey,
    normalizeTags,
    numberOrZero,
    optionalTitle,
    path,
    readFile,
    removeImportSessionStaging,
    removeImportStagingFiles,
    removeMaterialFiles,
    resolveImportStagingPath,
    sha256,
    softDeleteRows,
    stagedAssetToMaterialImage,
    syncItemTags,
    syncMaterialGroupTags,
    withConfiguredConn,
    writeFile,
    writeImportAudit,
    writeOperationJournal,
  } = ctx
  const IMPORT_SESSION_LIST_ITEM_LIMIT = 24

  const importCommands = {
    // 中文注释：是什么：check_import_capacity 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 check_import_capacity 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async check_import_capacity(payload) {
      return importStorageStatus(numberOrZero(payload.estimatedBytes ?? payload.requiredBytes))
    },

    // 中文注释：是什么：list_import_sessions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 list_import_sessions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async list_import_sessions(payload) {
      const limit = boundedPositiveInteger(payload.limit, 30, 100)
      const searchTerm = `${payload.searchTerm ?? ''}`.trim().toLowerCase().slice(0, 120)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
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
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const ids = sessions.map((session) => session.id)
        const itemsBySession = new Map()
        for (const sessionId of ids) {
          const [itemRows] = await conn.execute(
            `SELECT
               *,
               DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
               DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
             FROM import_items
             WHERE session_id = ?
             ORDER BY
               CASE
                 WHEN status = 'failed' THEN 0
                 WHEN status IN ('draft', 'rendered', 'compressed', 'uploaded') THEN 1
                 ELSE 2
               END,
               sort_order ASC,
               id ASC
             LIMIT ?`,
            [sessionId, IMPORT_SESSION_LIST_ITEM_LIMIT],
          )
          itemsBySession.set(sessionId, itemRows.map(importItemFromRow))
        }
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
             *,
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

    // 中文注释：是什么：create_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async create_import_session(payload) {
      const sessionKey = normalizeSessionKey(payload.sessionKey)
      const targetGroupId = Number(payload.targetGroupId)
      const sourceFileName = `${payload.sourceFileName ?? ''}`.trim().slice(0, 255) || null
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        if (targetGroupId && !(await groupExists(conn, targetGroupId))) throw new Error('目标素材库不存在')
        await conn.execute(
          `INSERT INTO import_sessions
            (session_key, target_group_id, status, source_type, source_file_name, source_file_size,
             source_file_hash, config_json, target_policy_json, total_count, estimated_bytes, checkpoint_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             target_group_id = VALUES(target_group_id),
             status = VALUES(status),
             source_type = VALUES(source_type),
             source_file_name = VALUES(source_file_name),
             source_file_size = VALUES(source_file_size),
             source_file_hash = VALUES(source_file_hash),
             config_json = VALUES(config_json),
             target_policy_json = VALUES(target_policy_json),
             total_count = VALUES(total_count),
             estimated_bytes = VALUES(estimated_bytes),
             checkpoint_json = VALUES(checkpoint_json),
             locked_by = NULL,
             locked_at = NULL,
             heartbeat_at = NULL,
             pause_requested = 0,
             cancel_requested = 0,
             next_retry_at = NULL,
             retry_count = 0,
             prepared_count = 0,
             uploaded_count = 0,
             saved_count = 0,
             skipped_count = 0,
             failed_count = 0,
             error_message = NULL,
             started_at = NULL,
             completed_at = NULL,
             deleted_at = NULL`,
          [
            sessionKey,
            targetGroupId || null,
            normalizeImportStatus(payload.status, 'pending'),
            normalizeImportSourceType(payload.sourceType),
            sourceFileName,
            numberOrZero(payload.sourceFileSize),
            `${payload.sourceFileHash ?? ''}`.trim().slice(0, 64) || null,
            jsonText(payload.config),
            jsonText(payload.targetPolicy),
            numberOrZero(payload.totalCount),
            numberOrZero(payload.estimatedBytes),
            jsonText(payload.checkpoint),
          ],
        )
        const [rows] = await conn.execute('SELECT id, status FROM import_sessions WHERE session_key = ? LIMIT 1', [sessionKey])
        const sessionId = Number(rows[0].id)
        await removeImportSessionStaging(conn, sessionId)
        await conn.execute('DELETE FROM import_items WHERE session_id = ?', [sessionId])
        await writeImportAudit(conn, sessionId, 'create', null, rows[0].status, payload)
        return loadImportSession(conn, sessionId)
      })
    },

    // 中文注释：是什么：stage_import_item_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 stage_import_item_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async stage_import_item_asset(payload) {
      const sessionId = Number(payload.sessionId)
      const clientItemId = `${payload.clientItemId ?? ''}`.trim().slice(0, 120)
      const assetIndex = numberOrZero(payload.assetIndex)
      if (!sessionId || !clientItemId) throw new Error('导入明细不存在')
      const image = decodeImageUpload({
        fileName: payload.fileName,
        mimeType: payload.mimeType,
        dataBase64: payload.dataBase64,
        thumbnailMimeType: payload.thumbnailMimeType,
        thumbnailDataBase64: payload.thumbnailDataBase64,
      })
      const capacity = await importStorageStatus(image.buffer.length + (image.thumbnail?.buffer.length ?? 0))
      if (!capacity.ok) throw new Error(capacity.warning)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const session = await loadImportSession(conn, sessionId)
        const [itemRows] = await conn.execute(
          'SELECT id FROM import_items WHERE session_id = ? AND client_item_id = ? LIMIT 1',
          [sessionId, clientItemId],
        )
        if (!itemRows.length) throw new Error('导入明细不存在')
        const itemId = Number(itemRows[0].id)
        const relativePath = importStagingRelativePath(session.sessionKey, clientItemId, assetIndex, image)
        const thumbnailRelativePath = image.thumbnail
          ? importStagingRelativePath(session.sessionKey, clientItemId, assetIndex, {
              hash: image.thumbnail.hash,
              mimeType: image.thumbnail.mimeType,
            }, 'thumb')
          : null
        const absolutePath = resolveImportStagingPath(relativePath)
        const writtenPaths = [relativePath, thumbnailRelativePath].filter(Boolean)
        let committed = false
        try {
          await mkdir(path.dirname(absolutePath), { recursive: true })
          await writeFile(absolutePath, image.buffer)
          if (image.thumbnail && thumbnailRelativePath) {
            await writeFile(resolveImportStagingPath(thumbnailRelativePath), image.thumbnail.buffer)
          }
          await conn.beginTransaction()
          const [oldRows] = await conn.execute(
            'SELECT staging_file_path, thumbnail_staging_file_path FROM import_item_assets WHERE session_id = ? AND client_item_id = ? AND asset_index = ?',
            [sessionId, clientItemId, assetIndex],
          )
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
              image.buffer.length,
              image.hash,
              relativePath,
              thumbnailRelativePath,
              image.thumbnail?.mimeType ?? null,
              image.thumbnail?.buffer.length ?? 0,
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
            [relativePath, image.buffer.length, itemId],
          )
          await writeImportAudit(conn, sessionId, 'stage_asset', null, 'uploaded', {
            clientItemId, assetIndex, fileName: image.fileName, fileSize: image.buffer.length,
          }, itemId)
          await conn.commit()
          committed = true
          await removeImportStagingFiles(
            oldRows
              // 中文注释：是什么：flatMap 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 flatMap 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
              .flatMap((row) => [row.staging_file_path, row.thumbnail_staging_file_path])
              // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
              .filter((filePath) => filePath && filePath !== relativePath && filePath !== thumbnailRelativePath),
          )
          return { clientItemId, assetIndex, fileName: image.fileName, mimeType: image.mimeType, fileSize: image.buffer.length, contentHash: image.hash, stagingFilePath: relativePath }
        } catch (error) {
          if (!committed) {
            const rolledBack = await conn.rollback().then(() => true, () => false)
            if (rolledBack) await removeImportStagingFiles(writtenPaths)
          }
          throw error
        }
      })
    },

    // 中文注释：是什么：get_import_item_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 get_import_item_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async get_import_item_asset(payload) {
      const sessionId = Number(payload.sessionId)
      const clientItemId = `${payload.clientItemId ?? ''}`.trim().slice(0, 120)
      if (!sessionId || !clientItemId) throw new Error('导入明细不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        await loadImportSession(conn, sessionId)
        const [rows] = await conn.execute(
          `SELECT file_name, mime_type, file_size, content_hash, staging_file_path, asset_index
           FROM import_item_assets
           WHERE session_id = ? AND client_item_id = ?
           ORDER BY asset_index ASC, id ASC`,
          [sessionId, clientItemId],
        )
        return {
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          assets: await Promise.all(rows.map(async (row) => ({
            fileName: row.file_name,
            mimeType: row.mime_type,
            fileSize: Number(row.file_size ?? 0),
            contentHash: row.content_hash ?? '',
            assetIndex: Number(row.asset_index ?? 0),
            dataUrl: `data:${row.mime_type};base64,${(await readFile(resolveImportStagingPath(row.staging_file_path))).toString('base64')}`,
          }))),
        }
      })
    },

    // 中文注释：是什么：cleanup_import_session_staging 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cleanup_import_session_staging 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async cleanup_import_session_staging(payload) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        await loadImportSession(conn, sessionId)
        await removeImportSessionStaging(conn, sessionId)
        await cleanupExpiredImportStaging()
        await writeImportAudit(conn, sessionId, 'cleanup_staging', null, null, null)
        return { ok: true }
      })
    },

    // 中文注释：是什么：cleanup_import_sessions 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cleanup_import_sessions 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async cleanup_import_sessions(payload) {
      const statuses = normalizeImportCleanupStatuses(payload.statuses)
      const olderThanDays = numberOrZero(payload.olderThanDays)
      const includeStaging = payload.includeStaging !== false
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const params = [...statuses]
        const where = [
          'deleted_at IS NULL',
          `status IN (${statuses.map(
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => '?').join(',')})`,
        ]
        if (olderThanDays) {
          where.push('updated_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)')
          params.push(olderThanDays)
        }
        const [rows] = await conn.query(
          `SELECT id FROM import_sessions WHERE ${where.join(' AND ')} ORDER BY updated_at ASC, id ASC`,
          params,
        )
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const sessionIds = rows.map((row) => Number(row.id)).filter(Boolean)
        if (!sessionIds.length) {
          return { deletedCount: 0, message: '没有可清理的导入任务' }
        }
        if (includeStaging) {
          for (const sessionId of sessionIds) await removeImportSessionStaging(conn, sessionId)
        }
        await conn.query(
          `UPDATE import_sessions
           SET deleted_at = CURRENT_TIMESTAMP,
               locked_by = NULL,
               locked_at = NULL,
               heartbeat_at = NULL
           WHERE id IN (${sessionIds.map(
             /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
             () => '?').join(',')})`,
          sessionIds,
        )
        for (const sessionId of sessionIds) {
          await writeImportAudit(conn, sessionId, 'cleanup_session', null, null, {
            statuses,
            olderThanDays,
            includeStaging,
          })
        }
        return {
          deletedCount: sessionIds.length,
          message: `已清理 ${sessionIds.length} 个导入任务`,
        }
      })
    },

    // 中文注释：是什么：enqueue_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 enqueue_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async enqueue_import_session(payload) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const current = await loadImportSession(conn, sessionId)
        await conn.execute(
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
           WHERE id = ? AND status NOT IN ('completed', 'rolled_back')`,
          [numberOrZero(payload.priority), sessionId],
        )
        await writeImportAudit(conn, sessionId, 'enqueue', current.status, 'queued', payload)
        return loadImportSession(conn, sessionId)
      })
    },

    // 中文注释：是什么：update_import_session_priority 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_import_session_priority 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async update_import_session_priority(payload) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const current = await loadImportSession(conn, sessionId)
        const priority = numberOrZero(payload.priority)
        await conn.execute(
          "UPDATE import_sessions SET priority = ? WHERE id = ? AND status NOT IN ('completed', 'rolled_back')",
          [priority, sessionId],
        )
        await writeImportAudit(conn, sessionId, 'update_priority', current.status, current.status, { priority })
        return loadImportSession(conn, sessionId)
      })
    },

    // 中文注释：是什么：pause_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pause_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async pause_import_session(payload) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const current = await loadImportSession(conn, sessionId)
        await conn.execute(
          "UPDATE import_sessions SET status = 'paused', pause_requested = 1, locked_by = NULL, locked_at = NULL WHERE id = ? AND status NOT IN ('completed', 'rolled_back')",
          [sessionId],
        )
        await writeImportAudit(conn, sessionId, 'pause', current.status, 'paused', payload)
        return loadImportSession(conn, sessionId)
      })
    },

    // 中文注释：是什么：cancel_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cancel_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async cancel_import_session(payload) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const current = await loadImportSession(conn, sessionId)
        await conn.execute(
          `UPDATE import_sessions
           SET status = 'cancelled',
               cancel_requested = 1,
               locked_by = NULL,
               locked_at = NULL,
               completed_at = CURRENT_TIMESTAMP
           WHERE id = ? AND status NOT IN ('completed', 'rolled_back')`,
          [sessionId],
        )
        await writeImportAudit(conn, sessionId, 'cancel', current.status, 'cancelled', payload)
        return loadImportSession(conn, sessionId)
      })
    },

    // 中文注释：是什么：retry_failed_import_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 retry_failed_import_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async retry_failed_import_items(payload) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const current = await loadImportSession(conn, sessionId)
        await conn.execute(
          "UPDATE import_items SET status = CASE WHEN item_type = 'text' THEN 'draft' ELSE 'uploaded' END, error_message = NULL WHERE session_id = ? AND status = 'failed'",
          [sessionId],
        )
        await conn.execute(
          `UPDATE import_sessions
           SET status = 'queued',
               failed_count = 0,
               error_message = NULL,
               pause_requested = 0,
               cancel_requested = 0,
               retry_count = retry_count + 1,
               next_retry_at = NULL,
               completed_at = NULL
           WHERE id = ? AND status NOT IN ('completed', 'rolled_back')`,
          [sessionId],
        )
        await writeImportAudit(conn, sessionId, 'retry_failed', current.status, 'queued', payload)
        return loadImportSession(conn, sessionId)
      })
    },

    // 中文注释：是什么：retry_import_item 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 retry_import_item 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async retry_import_item(payload) {
      const sessionId = Number(payload.sessionId)
      const itemId = Number(payload.itemId)
      if (!sessionId || !itemId) throw new Error('导入明细不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const current = await loadImportSession(conn, sessionId)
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
        await conn.execute(
          `UPDATE import_sessions
           SET status = 'queued',
               failed_count = ?,
               error_message = CASE WHEN ? = 0 THEN NULL ELSE error_message END,
               pause_requested = 0,
               cancel_requested = 0,
               retry_count = retry_count + 1,
               next_retry_at = NULL,
               completed_at = NULL
           WHERE id = ? AND status NOT IN ('completed', 'rolled_back')`,
          [failedCount, failedCount, sessionId],
        )
        await writeImportAudit(conn, sessionId, 'retry_item', current.status, 'queued', {
          ...payload,
          failedCount,
        })
        return loadImportSession(conn, sessionId)
      })
    },

    // 中文注释：是什么：commit_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 commit_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async commit_import_session(payload, req) {
      const sessionId = Number(payload.sessionId)
      const requestedClientIds = Array.isArray(payload.clientItemIds)
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        ? payload.clientItemIds.map((id) => `${id}`.trim().slice(0, 120)).filter(Boolean)
        : []
      if (!sessionId) throw new Error('导入任务不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const session = await loadImportSession(conn, sessionId)
        const requestId = normalizeClientRequestId(
          payload.requestId ?? `${session.sessionKey}-commit`,
        )
        const defaultGroupId = Number(payload.defaultGroupId) || session.targetGroupId || null
        const params = [sessionId]
        const filter = requestedClientIds.length
          ? ` AND client_item_id IN (${requestedClientIds.map(
            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
            () => '?').join(',')})`
          : ''
        params.push(...requestedClientIds)
        const [rows] = await conn.query(
          `SELECT *
           FROM import_items
           WHERE session_id = ?
             AND status NOT IN ('saved', 'skipped', 'rolled_back')
             ${filter}
           ORDER BY sort_order ASC, id ASC`,
          params,
        )
        if (!rows.length) {
          return {
            message: '没有需要继续保存的导入项',
            data: await appData(defaultGroupId),
            savedItems: [],
            skippedItems: [],
            failedItems: [],
            savedCount: session.savedCount,
            skippedCount: session.skippedCount,
            failedCount: session.failedCount,
          }
        }

        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const items = rows.map((row) => importItemFromRow(row, { includeTextContent: true }))
        const assetsByClientId = await loadImportAssets(
          conn,
          sessionId,
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          requestedClientIds.length ? requestedClientIds : items.map((item) => item.clientItemId),
        )
        const targetGroupIds = [
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          ...new Set(items.map((item) => item.targetGroupId || defaultGroupId).filter(Boolean)),
        ]
        for (const groupId of targetGroupIds) {
          if (!(await groupExists(conn, groupId))) throw new Error(`目标素材库不存在：${groupId}`)
        }

        const seenByGroup = new Map()
        for (const groupId of targetGroupIds) {
          const [hashRows] = await conn.execute(
            'SELECT content_hash FROM material_items WHERE group_id = ? AND content_hash IS NOT NULL AND deleted_at IS NULL',
            [groupId],
          )
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          seenByGroup.set(groupId, new Set(hashRows.map((row) => row.content_hash)))
        }

        const savedItems = []
        const skippedItems = []
        const failedItems = []
        const touchedGroups = new Set()
        const writtenPaths = []
        let committed = false
        await conn.beginTransaction()
        try {
          await conn.execute(
            "UPDATE import_sessions SET status = 'running', started_at = COALESCE(started_at, CURRENT_TIMESTAMP) WHERE id = ?",
            [sessionId],
          )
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
              const images = []
              for (const asset of stagedAssets) {
                images.push(await stagedAssetToMaterialImage(asset))
              }
              const text = `${item.textContent ?? item.textPreview ?? ''}`.trim()
              if (!text && !images.length) {
                await conn.execute(
                  "UPDATE import_items SET status = 'skipped', error_message = NULL WHERE id = ?",
                  [item.id],
                )
                skippedItems.push({ clientItemId: item.clientItemId, status: 'skipped', targetGroupId })
                continue
              }

              // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
              const imageHashes = images.map((image) => image.hash)
              const itemType = materialItemType(text, images.length)
              const title = materialTitle(item.title, text, images)
              const value = materialValue(text, images)
              const contentHash = sha256(JSON.stringify({ text, imageHashes }))
              const sourceMeta = item.sourceMeta ?? {}
              const tags = normalizeTags(
                [...(item.tags ?? []), ...importSourceTags(sourceMeta)],
                title,
                value,
              )
              const seen = seenByGroup.get(targetGroupId) ?? new Set()
              if (payload.autoDeduplicate !== false && seen.has(contentHash)) {
                await conn.execute(
                  "UPDATE import_items SET status = 'skipped', error_message = NULL WHERE id = ?",
                  [item.id],
                )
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
	                if (!itemId) throw new Error('保存请求编号已被不同内容使用')
	              }

              if (createdMaterialItem) {
                const { writtenPaths: savedAssetPaths } = await insertMaterialAssetsFromImages(conn, itemId, images, sourceMeta)
                itemWrittenPaths.push(...savedAssetPaths)
                writtenPaths.push(...savedAssetPaths)
                await syncItemTags(conn, 'material', itemId, tags)
              }
              await conn.execute(
                "UPDATE import_items SET status = 'saved', material_item_id = ?, target_group_id = ?, error_message = NULL WHERE id = ?",
                [itemId, targetGroupId, item.id],
              )
              // 中文注释：只有素材和附件全部保存成功后才写入本轮去重集合，避免失败项污染后续导入判断。
              seen.add(contentHash)
              seenByGroup.set(targetGroupId, seen)
              touchedGroups.add(targetGroupId)
              savedItems.push({ clientItemId: item.clientItemId, materialItemId: itemId, status: 'saved', targetGroupId })
            } catch (error) {
              const message = errorMessage(error)
              if (itemId && createdMaterialItem) {
                await conn.execute('DELETE FROM material_items WHERE id = ?', [itemId])
              }
              if (itemWrittenPaths.length) {
                await removeMaterialFiles(itemWrittenPaths)
              }
              await conn.execute(
                "UPDATE import_items SET status = 'failed', error_message = ?, retry_count = retry_count + 1 WHERE id = ?",
                [message.slice(0, 2000), item.id],
              )
              failedItems.push({ clientItemId: item.clientItemId, status: 'failed', errorMessage: message })
            }
          }

          const [countRows] = await conn.execute(
            `SELECT
               SUM(status = 'saved') AS saved_count,
               SUM(status = 'skipped') AS skipped_count,
               SUM(status = 'failed') AS failed_count,
               SUM(status NOT IN ('saved', 'skipped', 'rolled_back')) AS remaining_count
             FROM import_items
             WHERE session_id = ?`,
            [sessionId],
          )
          const savedCount = Number(countRows[0]?.saved_count ?? 0)
          const skippedCount = Number(countRows[0]?.skipped_count ?? 0)
          const failedCount = Number(countRows[0]?.failed_count ?? 0)
          const remainingCount = Number(countRows[0]?.remaining_count ?? 0)
          const nextStatus = remainingCount === 0 && failedCount === 0 ? 'completed' : failedItems.length ? 'failed' : 'running'
          await conn.execute(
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
             WHERE id = ?`,
            [
              nextStatus,
              savedCount + skippedCount + failedCount,
              savedCount,
              skippedCount,
              failedCount,
              jsonText({ savedCount, skippedCount, failedCount, remainingCount }),
              failedItems[0]?.errorMessage?.slice(0, 2000) ?? null,
              nextStatus,
              nextStatus,
              nextStatus,
              nextStatus,
              sessionId,
            ],
          )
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
              // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
              after: { itemIds: savedItems.map((item) => item.materialItemId).filter(Boolean) },
            })
          }
          for (const groupId of touchedGroups) await syncMaterialGroupTags(conn, groupId)
          await conn.commit()
          committed = true
          // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          if (savedItems.length) await Promise.resolve().then(() => clearMediaRuntimeCaches('material')).catch((error) => console.warn(`[import-session] 素材缓存清理失败：${errorMessage(error)}`))
          // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          if (nextStatus === 'completed') await removeImportSessionStaging(conn, sessionId).catch((error) => console.warn(`[import-session] 暂存清理失败：${errorMessage(error)}`))
          return {
            message: failedItems.length
              ? `已保存 ${savedItems.length} 条，跳过 ${skippedItems.length} 条，失败 ${failedItems.length} 条`
              : `已保存 ${savedItems.length} 条，跳过 ${skippedItems.length} 条`,
            data: await appData(defaultGroupId),
            savedItems,
            skippedItems,
            failedItems,
            savedCount,
            skippedCount,
            failedCount,
          }
        } catch (error) {
          if (!committed) {
            const rolledBack = await conn.rollback().then(() => true, () => false)
            if (rolledBack) await removeMaterialFiles(writtenPaths)
          }
          throw error
        }
      })
    },

    // 中文注释：是什么：upsert_import_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 upsert_import_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async upsert_import_items(payload) {
      const sessionId = Number(payload.sessionId)
      const items = Array.isArray(payload.items) ? payload.items : []
      if (!sessionId) throw new Error('导入任务不存在')
      if (!items.length) return { savedCount: 0 }
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        await loadImportSession(conn, sessionId)
        await conn.beginTransaction()
        try {
          // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
          const values = items.map((item, index) => {
            const textContent = `${item.text ?? item.textPreview ?? ''}`.trim()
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
          await conn.query(
            `INSERT INTO import_items
              (session_id, client_item_id, target_group_id, status, item_type, title, text_preview, text_content, tags_json,
               source_meta_json, content_hash, perceptual_hash, image_width, image_height, original_size,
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
            [values],
          )
          await writeImportAudit(conn, sessionId, 'upsert_items', null, null, { count: items.length })
          await conn.commit()
          return { savedCount: values.length }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    // 中文注释：是什么：update_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async update_import_session(payload) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const current = await loadImportSession(conn, sessionId)
        const nextStatus = normalizeImportStatus(payload.status, current.status)
        await conn.execute(
          `UPDATE import_sessions
           SET status = ?,
               prepared_count = ?,
               uploaded_count = ?,
               saved_count = ?,
               skipped_count = ?,
               failed_count = ?,
               checkpoint_json = ?,
               error_message = ?,
               started_at = CASE WHEN ? = 'running' AND started_at IS NULL THEN CURRENT_TIMESTAMP ELSE started_at END,
               completed_at = CASE WHEN ? IN ('completed', 'cancelled', 'failed', 'rolled_back') THEN CURRENT_TIMESTAMP ELSE completed_at END
           WHERE id = ?`,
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
          ],
        )
        await writeImportAudit(conn, sessionId, 'update_session', current.status, nextStatus, payload)
        return loadImportSession(conn, sessionId)
      })
    },

    // 中文注释：是什么：update_import_items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_import_items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async update_import_items(payload) {
      const sessionId = Number(payload.sessionId)
      const items = Array.isArray(payload.items) ? payload.items : []
      if (!sessionId) throw new Error('导入任务不存在')
      if (!items.length) return { updatedCount: 0 }
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        await loadImportSession(conn, sessionId)
        await conn.beginTransaction()
        try {
          let updatedCount = 0
          for (const item of items) {
            const clientItemId = `${item.clientItemId ?? ''}`.trim().slice(0, 120)
            if (!clientItemId) continue
            const status = normalizeImportItemStatus(item.status)
            const [result] = await conn.execute(
              `UPDATE import_items
               SET status = ?,
                   material_item_id = ?,
                   target_group_id = COALESCE(?, target_group_id),
                   error_message = ?,
                   retry_count = retry_count + ?
               WHERE session_id = ? AND client_item_id = ?`,
              [
                status,
                Number(item.materialItemId) || null,
                Number(item.targetGroupId) || null,
                `${item.errorMessage ?? ''}`.trim().slice(0, 2000) || null,
                numberOrZero(item.retryDelta),
                sessionId,
                clientItemId,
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

    // 中文注释：是什么：rollback_import_session 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rollback_import_session 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async rollback_import_session(payload, req) {
      const sessionId = Number(payload.sessionId)
      if (!sessionId) throw new Error('导入任务不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const session = await loadImportSession(conn, sessionId)
        const [itemRows] = await conn.execute(
          'SELECT material_item_id FROM import_items WHERE session_id = ? AND material_item_id IS NOT NULL',
          [sessionId],
        )
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
        await removeImportSessionStaging(conn, sessionId)
        await writeImportAudit(conn, sessionId, 'rollback', session.status, 'rolled_back', { deletedCount })
        return {
          message: `已撤回 ${deletedCount} 条导入素材`,
          data: await appData(session.targetGroupId ?? null),
        }
      })
    },
  }

  return {
    ...importCommands,
  }
}
