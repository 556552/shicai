import { decodePageCursor, encodePageCursor, pageCursorSeek } from '../runtime/page-cursor.mjs'
import {
  normalizeSpiderVerseEffectBeat,
  normalizeSpiderVerseEffectScene,
} from '../../shared/spiderVerseEffectBinding.mjs'

function backgroundCursorColumns(sortMode, row = {}) {
  const columns = []
  if (sortMode === 'created_desc') columns.push({ expression: 'created_at', direction: 'desc', value: row.created_at })
  else if (sortMode === 'weight_desc' || sortMode === 'weight_asc') {
    columns.push({ expression: 'weight', direction: sortMode === 'weight_asc' ? 'asc' : 'desc', value: Number(row.weight ?? 0) })
    columns.push({ expression: 'updated_at', direction: 'desc', value: row.updated_at })
  } else if (sortMode === 'title_asc') {
    columns.push({ expression: 'display_title', direction: 'asc', value: row.display_title })
  } else columns.push({ expression: 'updated_at', direction: 'desc', value: row.updated_at })
  columns.push({ expression: 'id', direction: sortMode === 'title_asc' ? 'asc' : 'desc', value: Number(row.id) })
  return columns
}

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
    removeMaterialFiles,
    saveBackgroundAsset,
    softDeleteRows,
    withConfiguredConn,
    withConfiguredReadConn,
    writeOperationJournal,
  } = ctx
  const withReadConn = withConfiguredReadConn ?? withConfiguredConn

  const backgroundCommands = {
    // 固定选图按主键恢复，不遍历随机池；停用随机不影响手动选用。
    async get_background_asset(payload) {
      return withReadConn(async (conn) => {
        const [rows] = await conn.execute(`
          SELECT id, title, file_name, file_path, mime_type, file_size, content_hash,
            thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
            weight, enabled, motion_preset, effect_beat, effect_scene,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
          FROM background_assets
          WHERE id = ? AND deleted_at IS NULL
          LIMIT 1
        `, [payload.id])
        return rows[0] ? backgroundAssetFromRow(rows[0]) : null
      })
    },

    async list_background_assets(payload) {
      return withReadConn(async (conn) => {
        const where = backgroundWhereClause(payload)
        const cursorColumns = backgroundCursorColumns(where.sortMode)
        const cursor = decodePageCursor(where.cursor, {
          kind: 'backgrounds',
          sortMode: where.sortMode,
          valueCount: cursorColumns.length,
        })
        const total = cursor
          ? cursor.total
          : Number((await conn.query(
              `SELECT COUNT(*) AS count FROM background_assets ${where.sql}`,
              where.params,
            ))[0][0]?.count ?? 0)
        const seek = cursor ? pageCursorSeek(cursorColumns, cursor.values) : { sql: '', params: [] }
        const currentOffset = cursor?.offset ?? where.offset
        const [rows] = await conn.query(`
          SELECT id, title, display_title, file_name, file_path, mime_type, file_size, content_hash,
            thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
            weight, enabled, motion_preset, effect_beat, effect_scene,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
          FROM background_assets
          ${where.sql} ${seek.sql}
          ORDER BY ${backgroundOrderBy(where.sortMode)}
          LIMIT ${where.limit + 1}${cursor ? '' : ` OFFSET ${where.offset}`}
        `, [...where.params, ...seek.params])
        const hasMore = rows.length > where.limit
        const pageRows = rows.slice(0, where.limit)
        const lastRow = pageRows.at(-1)
        const nextCursor = hasMore && lastRow
          ? encodePageCursor({
              kind: 'backgrounds',
              sortMode: where.sortMode,
              values: backgroundCursorColumns(where.sortMode, lastRow).map((column) => column.value),
              offset: currentOffset + pageRows.length,
              total,
            })
          : null
        return {
          ...pagedResult(pageRows.map(backgroundAssetFromRow), total, where.limit, currentOffset, { hasMore, nextCursor }),
          summary: await backgroundAssetSummary(conn),
        }
      })
    },

    async pick_background_asset(payload) {
      const previousId = Number(payload.previousId)
      const seed = `${payload.seed ?? ''}`.trim()
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.query(`
          SELECT id, title, file_name, content_hash, weight, enabled
          FROM background_assets
          WHERE enabled = 1 AND weight > 0 AND deleted_at IS NULL
          ORDER BY id ASC
        `)
        if (!rows.length) return null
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
        let selected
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
            weight, enabled, motion_preset, effect_beat, effect_scene,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
            DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
          FROM background_assets
          WHERE id = ? AND deleted_at IS NULL
          LIMIT 1
        `, [selected.id])
        return assetRows[0] ? backgroundAssetFromRow(assetRows[0]) : null
      })
    },

    async upload_background_asset(payload) {
      const image = decodeImageUpload(payload.image)
      const title = optionalTitle(payload.title) ?? image.fileName.replace(/\.[^.]+$/, '').slice(0, 200)
      const savedAsset = await saveBackgroundAsset(image)
      const writtenPaths = assetStoredPaths(savedAsset)
      try {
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
              weight, enabled, motion_preset, effect_beat, effect_scene,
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

    async update_background_asset(payload) {
      const id = Number(payload.id)
      if (!Number.isFinite(id) || id <= 0) throw new Error('背景图片不存在')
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
        // 解绑与改绑走同一条路径：拍号为空即清空该图的特效绑定，附带分镜随之作废。
        if (Object.hasOwn(payload, 'effectBeat')) {
          const beat = normalizeSpiderVerseEffectBeat(payload.effectBeat)
          fields.push('effect_beat = ?', 'effect_scene = ?')
          values.push(beat, beat === null ? null : normalizeSpiderVerseEffectScene(payload.effectScene) || null)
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
            weight, enabled, motion_preset, effect_beat, effect_scene,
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

    async delete_background_asset(payload, req) {
      const id = Number(payload.id)
      if (!Number.isFinite(id) || id <= 0) throw new Error('背景图片不存在')
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.execute(
          'SELECT id, title, file_name, file_path, thumbnail_path FROM background_assets WHERE id = ? AND deleted_at IS NULL LIMIT 1',
          [id],
        )
        if (!rows[0]) return { deletedCount: 0, message: '背景图片不存在' }
        const actor = actorLabel(req, payload)
        await conn.beginTransaction()
        let deletedCount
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
