export function createBackgroundsRepository(ctx) {
  const {
    actorLabel,
    assetStoredPaths,
    backgroundAssetFromRow,
    backgroundAssetSummary,
    backgroundOrderBy,
    backgroundWhereClause,
    clearMediaRuntimeCaches,
    decodeImageUpload,
    generateRandomSelection,
    jsonText,
    normalizeBackgroundMotionPreset,
    normalizeBackgroundPalette,
    normalizeTags,
    normalizedWeight,
    optionalTitle,
    pagedResult,
    saveBackgroundAsset,
    softDeleteRows,
    withConfiguredConn,
    writeOperationJournal,
  } = ctx

  const backgroundCommands = {
    // 中文注释：是什么：list_background_assets 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 list_background_assets 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async list_background_assets(payload) {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const where = backgroundWhereClause(payload)
        const [countRows] = await conn.query(
          `SELECT COUNT(*) AS count FROM background_assets ${where.sql}`,
          where.params,
        )
        const total = Number(countRows[0]?.count ?? 0)
        const [rows] = await conn.query(`
          SELECT id, title, file_name, file_path, mime_type, file_size, content_hash,
            thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
            weight, enabled, motion_preset,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
          FROM background_assets
          ${where.sql}
          ORDER BY ${backgroundOrderBy(where.sortMode)}
          LIMIT ${where.limit} OFFSET ${where.offset}
        `, where.params)
        return {
          ...pagedResult(rows.map(backgroundAssetFromRow), total, where.limit, where.offset),
          summary: await backgroundAssetSummary(conn),
        }
      })
    },

    // 中文注释：是什么：pick_background_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pick_background_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async pick_background_asset(payload) {
      const previousId = Number(payload.previousId)
      const seed = `${payload.seed ?? ''}`.trim()
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.query(`
          SELECT id, title, file_name, content_hash, weight, enabled
          FROM background_assets
          WHERE enabled = 1 AND weight > 0 AND deleted_at IS NULL
          ORDER BY id ASC
        `)
        if (!rows.length) return null
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const candidates = rows.map((asset) => ({
          id: Number(asset.id),
          groupId: null,
          value: asset.title || asset.file_name || `background-${asset.id}`,
          weight: Number(asset.weight) || 0,
          enabled: Boolean(asset.enabled),
          uniqueKey: asset.content_hash || `background:${asset.id}`,
          item: { id: Number(asset.id) },
        }))
        const previous = Number.isFinite(previousId) && previousId > 0
          ? { selectedItemIds: [previousId] }
          : {}
        const rule = {
          count: 1,
          allowRepeat: false,
          seed,
          weightMode: 'item',
          excludePrevious: Boolean(previous.selectedItemIds),
          excludeScope: 'itemId',
          engine: 'server',
        }
        let selected = null
        try {
          selected = generateRandomSelection(rule, candidates, previous).selections[0]?.item ?? null
        } catch (error) {
          if (!previous.selectedItemIds) throw error
          selected = generateRandomSelection(
            { ...rule, allowRepeat: true, excludePrevious: false },
            candidates,
          ).selections[0]?.item ?? null
        }
        if (!selected?.id) return null
        const [assetRows] = await conn.query(`
          SELECT id, title, file_name, file_path, mime_type, file_size, content_hash,
            thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
            weight, enabled, motion_preset,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
          FROM background_assets
          WHERE id = ? AND deleted_at IS NULL
          LIMIT 1
        `, [selected.id])
        return assetRows[0] ? backgroundAssetFromRow(assetRows[0]) : null
      })
    },

    // 中文注释：是什么：upload_background_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 upload_background_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async upload_background_asset(payload) {
      const image = decodeImageUpload(payload.image)
      const title = optionalTitle(payload.title) ?? image.fileName.replace(/\.[^.]+$/, '').slice(0, 200)
      const savedAsset = await saveBackgroundAsset(image)
      const writtenPaths = assetStoredPaths(savedAsset)
      try {
        // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        const uploaded = await withConfiguredConn(async (conn) => {
          const [result] = await conn.execute(
            `INSERT INTO background_assets
              (title, file_name, file_path, mime_type, file_size, content_hash,
               thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
               weight, enabled, motion_preset)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              title,
              savedAsset.fileName,
              savedAsset.filePath,
              savedAsset.mimeType,
              savedAsset.fileSize,
              savedAsset.contentHash,
              savedAsset.thumbnailPath,
              savedAsset.thumbnailMimeType,
              savedAsset.thumbnailSize,
              jsonText(normalizeBackgroundPalette(payload.palette)),
              JSON.stringify(normalizeTags(payload.tags)),
              normalizedWeight(payload.weight ?? 1),
              payload.enabled === false ? 0 : 1,
              normalizeBackgroundMotionPreset(payload.motionPreset),
            ],
          )
          const [rows] = await conn.execute(
            `SELECT id, title, file_name, file_path, mime_type, file_size, content_hash,
              thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
              weight, enabled, motion_preset,
              DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
              DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
             FROM background_assets
             WHERE id = ?
             LIMIT 1`,
            [Number(result.insertId)],
          )
          return backgroundAssetFromRow(rows[0])
        })
        clearMediaRuntimeCaches('background')
        return uploaded
      } catch (error) {
        await removeMaterialFiles(writtenPaths)
        throw error
      }
    },

    // 中文注释：是什么：update_background_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 update_background_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async update_background_asset(payload) {
      const id = Number(payload.id)
      if (!Number.isFinite(id) || id <= 0) throw new Error('背景图片不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const fields = []
        const values = []
        if (Object.hasOwn(payload, 'title')) {
          fields.push('title = ?')
          values.push(optionalTitle(payload.title))
        }
        if (Object.hasOwn(payload, 'enabled')) {
          fields.push('enabled = ?')
          values.push(payload.enabled === false ? 0 : 1)
        }
        if (Object.hasOwn(payload, 'weight')) {
          fields.push('weight = ?')
          values.push(normalizedWeight(payload.weight ?? 1))
        }
        if (Object.hasOwn(payload, 'motionPreset')) {
          fields.push('motion_preset = ?')
          values.push(normalizeBackgroundMotionPreset(payload.motionPreset))
        }
        if (Object.hasOwn(payload, 'palette')) {
          fields.push('palette_json = ?')
          values.push(jsonText(normalizeBackgroundPalette(payload.palette)))
        }
        if (Object.hasOwn(payload, 'tags')) {
          fields.push('tags_json = ?')
          values.push(JSON.stringify(normalizeTags(payload.tags)))
        }
        if (fields.length) {
          await conn.execute(
            `UPDATE background_assets SET ${fields.join(', ')} WHERE id = ? AND deleted_at IS NULL`,
            [...values, id],
          )
        }
        const [rows] = await conn.execute(
          `SELECT id, title, file_name, file_path, mime_type, file_size, content_hash,
            thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
            weight, enabled, motion_preset,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
           FROM background_assets
           WHERE id = ? AND deleted_at IS NULL
           LIMIT 1`,
          [id],
        )
        if (!rows[0]) throw new Error('背景图片不存在')
        clearMediaRuntimeCaches('background')
        return backgroundAssetFromRow(rows[0])
      })
    },

    // 中文注释：是什么：delete_background_asset 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 delete_background_asset 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async delete_background_asset(payload, req) {
      const id = Number(payload.id)
      if (!Number.isFinite(id) || id <= 0) throw new Error('背景图片不存在')
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.execute(
          'SELECT id, title, file_name, file_path, thumbnail_path FROM background_assets WHERE id = ? AND deleted_at IS NULL LIMIT 1',
          [id],
        )
        if (!rows[0]) return { deletedCount: 0, message: '背景图片不存在' }
        const actor = actorLabel(req, payload)
        await conn.beginTransaction()
        let deletedCount = 0
        try {
          deletedCount = await softDeleteRows(conn, 'background_assets', [id], actor)
          if (deletedCount) {
            await writeOperationJournal(conn, {
              action: 'delete_background_asset',
              targetType: 'background_asset',
              actorLabel: actor,
              summary: `删除背景图片：${rows[0].title || rows[0].file_name || id}`,
              before: { backgroundIds: [id], files: assetStoredPaths(rows[0]) },
              after: { backgroundIds: [id], deletedAt: new Date().toISOString() },
            })
          }
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        clearMediaRuntimeCaches('background')
        return { deletedCount, message: deletedCount ? '已移入回收站' : '背景图片不存在' }
      })
    },
  }

  return {
    ...backgroundCommands,
  }
}
