import { parseJsonStringArray } from '../utils/json.mjs'
import {
  mutationRequestAlreadyApplied,
  mutationRequestHash,
  normalizeClientRequestId,
} from '../runtime/idempotency.mjs'
import { expectedRevision, revisionConflict } from '../runtime/revisions.mjs'
import { loadMaterialGroupVersionSnapshots, loadObjectVersionSnapshot } from '../runtime/object-versions.mjs'
import { invalidateMaterialCustomFieldIndex, syncMaterialCustomFieldIndex } from '../runtime/custom-field-index.mjs'
import { appendMaterialOriginalSources, insertInitialMaterialSourceArtifacts, insertMaterialSourceArtifact, insertMaterialSourceArtifacts, loadLatestMaterialSourceArtifact, sourceArtifactCanonicalText, sourceArtifactPreferredCanonicalText } from '../runtime/source-artifacts.mjs'
import { SQL_BATCH_SIZE, loadAutoIncrementStep, updateColumnById, updateSortOrderById } from '../utils/sql-batch.mjs'
import {
  mergeMaterialFieldSchemas,
  normalizeCustomFieldValues,
  normalizeMaterialFieldSchema,
  remapCustomFieldValues,
} from '../../shared/customFields.mjs'
import {
  applyCustomFieldRelationEdges,
  hydrateRelationCustomFields,
  loadRelationSummary,
} from '../runtime/relation-helpers.mjs'
import { cancelImportSessionsForUnavailableGroup } from '../runtime/import-group-lifecycle.mjs'
import { withNamedLock } from '../utils/named-lock.mjs'
import { copyLibraryFilesForGroup, moveLibraryFilesForGroups } from '../runtime/library-file-backup.mjs'
import { loadMaterialBatchReceipt, materialBatchOutcomes, saveMaterialBatchReceipt } from '../runtime/material-batch-receipts.mjs'
import { normalizeMaterialGroupDescription } from '../../shared/materialGroupDescription.mjs'

// 中文注释：素材库名唯一键冲突转成用户可读提示（sqlite 驱动已把唯一冲突规范为 ER_DUP_ENTRY），与桌面端 MySQL 1062 口径一致。
function duplicateGroupNameError(error) {
  return error?.code === 'ER_DUP_ENTRY' ? new Error('素材库名称已存在') : error
}

function duplicateCategoryNameError(error) {
  return error?.code === 'ER_DUP_ENTRY' ? new Error('大类名称已存在') : error
}

async function withMaterialCategoryMutation(conn, handler) {
  return withNamedLock(conn, 'rts-material-categories', 15, async () => {
    await conn.beginTransaction()
    try {
      const result = await handler()
      await conn.commit()
      return result
    } catch (error) {
      await conn.rollback().catch(() => undefined)
      throw duplicateCategoryNameError(error)
    }
  })
}

// 中文注释：展示观测的保留策略——分析窗口仅 7 天（app-data.mjs），保留 30 天余量后过期即清；
// 进程内计数器让清理搭写入便车、低频执行，避免观测表随使用时长无限膨胀。
const DISPLAY_OBSERVATION_RETENTION_DAYS = 30
const DISPLAY_OBSERVATION_CLEANUP_EVERY = 50
let displayObservationWriteTick = 0

export function createMaterialsRepository(ctx) {
  const {
    DEFAULT_SETTINGS,
    MAX_COMPLEX_MATERIAL_ITEMS,
    MAX_IMAGES_PER_MATERIAL,
    MAX_IMAGE_UPLOADS_PER_REQUEST,
    actorLabel,
    appData,
    assetStoredPaths,
    boundedPositiveInteger,
    clearMediaRuntimeCaches,
    createDiagnosticBundle,
    decodeImageUpload,
    extractTags,
    groupExists,
    itemGroupId,
    jsonText,
    loadDataDiagnostics,
    loadItemsForGroups,
    loadMaterialItem,
    loadMaterialPage,
    loadMaterialSnapshots,
    loadOperationJournal,
    loadRecycleBin,
    loadSettings,
    materialAssetInsertValues,
    materialItemType,
    materialTitle,
    materialTitleFromNames,
    materialValue,
    mediaAssetFromRow,
    mergedTagsJson,
    nonEmptyName,
    normalizeTags,
    normalizeGroupDisplayConfig,
    normalizedWeight,
    parseJsonObject,
    parseLines,
    removeMaterialFiles,
    removeUnreferencedMaterialFiles,
    restoreBackupData,
    restoreRecycleEntry,
    runMediaConsistencyCheck,
    saveMaterialAsset,
    saveSettingsToDb,
    sha256,
    softDeleteRows,
    sourceDeviceLabel,
    syncItemTags,
    syncItemTagsBatch,
    syncMaterialGroupTags,
    syncQuoteGroupTags,
    syncQuoteItemsTags,
    undoOperation,
    uniquePositiveIds,
    withAssetSourceMeta,
    withConfiguredConn,
    withConfiguredReadConn,
    writeDataVersion,
    writeDataVersions,
    writeOperationJournal,
  } = ctx
  const scheduleCustomFieldIndexSync = (groupId) => {
    const immediate = setImmediate(() => {
      withConfiguredConn((conn) => syncMaterialCustomFieldIndex(conn, groupId))
        .catch((error) => console.warn(`[custom-field-index] ${error?.message ?? error}`))
    })
    immediate.unref?.()
  }
  const withReadConn = withConfiguredReadConn ?? withConfiguredConn

  const copyNameCandidate = (baseName, index) => {
    const suffix = index <= 1 ? ' 副本' : ` 副本 ${index}`
    return `${baseName}`.slice(0, Math.max(1, 120 - suffix.length)) + suffix
  }

  const updatedContentTags = (snapshot, nextTitle, nextValue) => {
    const oldExtracted = new Set(extractTags(snapshot?.title ?? '', snapshot?.value ?? ''))
    return normalizeTags([
      ...(snapshot?.tags ?? []).filter((tag) => !oldExtracted.has(tag)),
      ...extractTags(nextTitle ?? '', nextValue ?? ''),
    ])
  }

  const nextMaterialGroupCopyName = async (conn, baseName) => {
    const [rows] = await conn.query('SELECT name FROM material_groups WHERE deleted_at IS NULL')
    const used = new Set(rows.map((row) => `${row.name}`))
    let index = 1
    let name = copyNameCandidate(baseName, index)
    while (used.has(name)) {
      index += 1
      name = copyNameCandidate(baseName, index)
    }
    return name
  }

  const loadCopyRelations = async (conn, itemIds, selectSql, orderSql) => {
    const rows = []
    // 中文注释：兼容 SQLite 默认绑定参数上限，大素材库复制时也不会退化成逐条查询。
    for (let offset = 0; offset < itemIds.length; offset += 400) {
      const ids = itemIds.slice(offset, offset + 400)
      const [batch] = await conn.query(
        `${selectSql} WHERE item_id IN (${ids.map(() => '?').join(', ')}) ${orderSql}`,
        ids,
      )
      rows.push(...batch)
    }
    return rows
  }

  const materialCategoryExists = async (conn, categoryId) => {
    const id = Number(categoryId)
    if (!Number.isFinite(id) || id <= 0) return false
    const [rows] = await conn.execute('SELECT id FROM material_categories WHERE id = ?', [id])
    return rows.length > 0
  }

  const assertUniqueMaterialCategoryName = async (conn, name, parentId = null, excludedId = null) => {
    const id = Number(excludedId)
    const parent = Number(parentId)
    const normalizedParentId = Number.isFinite(parent) && parent > 0 ? parent : null
    const parentCondition = '((parent_id = ?) OR (parent_id IS NULL AND ? IS NULL))'
    const [rows] = Number.isFinite(id) && id > 0
      ? await conn.execute(`SELECT id FROM material_categories WHERE name = ? AND ${parentCondition} AND id <> ?`, [name, normalizedParentId, normalizedParentId, id])
      : await conn.execute(`SELECT id FROM material_categories WHERE name = ? AND ${parentCondition}`, [name, normalizedParentId, normalizedParentId])
    if (rows.length) throw new Error('大类名称已存在')
  }

  const materialCategoryRows = async (conn) => {
    const [rows] = await conn.query('SELECT id, parent_id, sort_order FROM material_categories ORDER BY sort_order ASC, id ASC')
    return rows.map((row) => ({
      id: Number(row.id),
      parentId: row.parent_id === null ? null : Number(row.parent_id),
      sortOrder: Number(row.sort_order ?? 0),
    }))
  }

  const assertMaterialCategoryParent = async (conn, categoryId, parentId) => {
    if (parentId === null) return
    if (!(await materialCategoryExists(conn, parentId))) throw new Error('目标父分类不存在')
    if (categoryId !== null && categoryId === parentId) throw new Error('分类不能移动到自身')
    const rows = await materialCategoryRows(conn)
    const parents = new Map(rows.map((row) => [row.id, row.parentId]))
    const seen = new Set()
    let current = parentId
    while (current !== null) {
      if (current === categoryId) throw new Error('分类不能移动到自己的子分类')
      if (seen.has(current)) throw new Error('分类层级存在循环，请先修复分类结构')
      seen.add(current)
      current = parents.get(current) ?? null
    }
  }

  const categorySubtreeIds = async (conn, categoryId) => {
    const rows = await materialCategoryRows(conn)
    const children = new Map()
    for (const row of rows) {
      const siblings = children.get(row.parentId) ?? []
      siblings.push(row.id)
      children.set(row.parentId, siblings)
    }
    const ids = []
    const stack = [{ id: categoryId, depth: 0 }]
    const seen = new Set()
    while (stack.length) {
      const current = stack.pop()
      if (seen.has(current.id)) throw new Error('分类层级存在循环，请先修复分类结构')
      seen.add(current.id)
      ids.push(current)
      for (const childId of children.get(current.id) ?? []) stack.push({ id: childId, depth: current.depth + 1 })
    }
    return ids
  }

  const reorderMaterialCategorySiblings = async (conn, parentId, movingId, beforeCategoryId = null) => {
    const [rows] = await conn.execute(
      `SELECT id FROM material_categories
       WHERE ((parent_id = ?) OR (parent_id IS NULL AND ? IS NULL)) AND id <> ?
       ORDER BY sort_order ASC, id ASC`,
      [parentId, parentId, movingId],
    )
    const ids = rows.map((row) => Number(row.id))
    const beforeIndex = beforeCategoryId === null ? -1 : ids.indexOf(beforeCategoryId)
    ids.splice(beforeIndex >= 0 ? beforeIndex : ids.length, 0, movingId)
    await writeMaterialCategoryOrder(conn, ids)
  }

  const writeMaterialCategoryOrder = async (conn, ids) => {
    if (!ids.length) return
    for (let start = 0; start < ids.length; start += 200) {
      const batch = ids.slice(start, start + 200)
      const cases = batch.map(() => 'WHEN ? THEN ?').join(' ')
      const caseParams = batch.flatMap((id, index) => [id, start + index])
      await conn.execute(
        `UPDATE material_categories SET sort_order = CASE id ${cases} ELSE sort_order END
         WHERE id IN (${batch.map(() => '?').join(',')})`,
        [...caseParams, ...batch],
      )
    }
  }

  const selectedMaterialIds = async (conn, ids, groupId) => {
    const itemIds = uniquePositiveIds(ids)
    if (!itemIds.length) return []
    const placeholders = itemIds.map(() => '?').join(',')
    const safeGroupId = Number(groupId)
    const hasGroupId = Number.isFinite(safeGroupId) && safeGroupId > 0
    const [rows] = await conn.query(
      `SELECT id FROM material_items WHERE id IN (${placeholders}) AND deleted_at IS NULL${hasGroupId ? ' AND group_id = ?' : ''}`,
      hasGroupId ? [...itemIds, safeGroupId] : itemIds,
    )
    return rows.map((row) => Number(row.id)).filter(Boolean)
  }

  const loadGroupFieldSchema = async (conn, groupId, options = {}) => {
    const suffix = options.forUpdate ? ' FOR UPDATE' : ''
    const [rows] = await conn.execute(
      `SELECT field_schema_json FROM material_groups WHERE id = ? AND deleted_at IS NULL${suffix}`,
      [Number(groupId)],
    )
    if (!rows.length) throw new Error('素材库不存在')
    return normalizeMaterialFieldSchema(parseJsonObject(rows[0].field_schema_json))
  }

  const mergeGroupFieldSchema = async (conn, targetGroupId, sourceGroupIds, itemIds = null) => {
    let targetSchema = await loadGroupFieldSchema(conn, targetGroupId, { forUpdate: true })
    const selectedIds = Array.isArray(itemIds) ? new Set(itemIds.map(Number)) : null
    for (const sourceGroupId of [...new Set(sourceGroupIds.map(Number))]) {
      if (!sourceGroupId || sourceGroupId === targetGroupId) continue
      const sourceSchema = await loadGroupFieldSchema(conn, sourceGroupId, { forUpdate: true })
      const merged = mergeMaterialFieldSchemas(targetSchema, sourceSchema)
      if (Object.keys(merged.idMap).some((fieldId) => merged.idMap[fieldId] !== fieldId)) {
        // 中文注释：按主键游标分批读自定义字段，避免大库一次把整组 JSON 拉进内存。
        let cursorId = 0
        for (;;) {
          const [rows] = await conn.execute(
            `SELECT id, custom_fields_json
             FROM material_items
             WHERE group_id = ? AND deleted_at IS NULL AND id > ?
             ORDER BY id ASC
             LIMIT ${SQL_BATCH_SIZE}`,
            [sourceGroupId, cursorId],
          )
          if (!rows.length) break
          await updateColumnById(conn, {
            table: 'material_items',
            column: 'custom_fields_json',
            entries: rows
              .filter((row) => !selectedIds || selectedIds.has(Number(row.id)))
              .map((row) => [
                Number(row.id),
                JSON.stringify(remapCustomFieldValues(parseJsonObject(row.custom_fields_json), merged.idMap)),
              ]),
          })
          cursorId = Number(rows[rows.length - 1].id)
        }
      }
      targetSchema = merged.schema
    }
    await conn.execute(
      'UPDATE material_groups SET field_schema_json = ? WHERE id = ?',
      [JSON.stringify(targetSchema), targetGroupId],
    )
    await invalidateMaterialCustomFieldIndex(conn, targetGroupId)
    return targetSchema
  }

  const replaceText = (value, findText, replaceValue) => {
    const source = `${value ?? ''}`
    if (!findText) return source
    return source.split(findText).join(replaceValue)
  }

  const opsCommands = {
    async load_recycle_bin(payload) {
      return withConfiguredConn((conn) => loadRecycleBin(conn, payload.limit))
    },

    async restore_recycle_entry(payload, req) {
      const targetType = `${payload.targetType ?? ''}`.trim()
      const targetId = Number(payload.targetId)
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        await conn.beginTransaction()
        try {
          const restoredCount = await restoreRecycleEntry(conn, targetType, targetId)
          if (!restoredCount) throw new Error('回收站条目不存在或已恢复')
          await writeOperationJournal(conn, {
            action: 'restore_recycle_entry',
            targetType,
            actorLabel: actor,
            reversible: false,
            summary: `恢复回收站条目：${targetType}#${targetId}`,
            payload: { targetType, targetId },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: '已从回收站恢复',
          data: await appData(payload.groupId ?? null),
        }
      })
    },

    async load_operation_journal(payload) {
      return withConfiguredConn((conn) => loadOperationJournal(conn, payload))
    },

    async load_data_diagnostics(payload) {
      return withConfiguredConn((conn) => loadDataDiagnostics(conn, payload))
    },

    async export_diagnostic_bundle(payload) {
      return withConfiguredConn((conn) => createDiagnosticBundle(conn, payload))
    },

    async undo_operation(payload, req) {
      const operationId = Number(payload.operationId)
      if (!operationId) throw new Error('操作记录不存在')
      return withConfiguredConn(async (conn) => {
        const result = await undoOperation(conn, operationId, actorLabel(req, payload), restoreBackupData, {
          syncQuoteGroupTags,
          syncQuoteItemsTags,
        })
        return {
          message: result.message,
          data: await appData(payload.groupId ?? result.defaultGroupId ?? null),
        }
      })
    },

    async load_material_versions(payload) {
      const targetType = `${payload.targetType ?? 'material_item'}`.trim().slice(0, 40)
      const targetId = Number(payload.targetId)
      const limit = boundedPositiveInteger(payload.limit, 30, 80)
      if (!targetId) throw new Error('版本记录目标不存在')
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.execute(
          `SELECT id, target_type, target_id, action, operation_key, actor_label, before_json, after_json,
             DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
           FROM data_versions
           WHERE target_type = ? AND target_id = ?
           ORDER BY created_at DESC, id DESC
           LIMIT ${limit}`,
          [targetType, targetId],
        )
        return rows.map((row) => ({
          id: Number(row.id),
          targetType: row.target_type,
          targetId: Number(row.target_id),
          action: row.action,
          operationKey: row.operation_key,
          actorLabel: row.actor_label,
          before: parseJsonObject(row.before_json),
          after: parseJsonObject(row.after_json),
          createdAt: row.created_at,
        }))
      })
    },

    async restore_material_version(payload, req) {
      const versionId = Number(payload.versionId)
      const targetId = Number(payload.targetId)
      if (!versionId || !targetId) throw new Error('版本记录目标不存在')
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const groupId = await itemGroupId(conn, targetId)
        const [versionRows] = await conn.execute(
          `SELECT before_json
           FROM data_versions
           WHERE id = ? AND target_type = 'material_item' AND target_id = ?
           LIMIT 1`,
          [versionId, targetId],
        )
        if (!versionRows.length) throw new Error('版本记录不存在')
        const snapshot = parseJsonObject(versionRows[0].before_json)
        if (!snapshot || Number(snapshot.id) !== targetId) throw new Error('版本快照和当前素材不一致')
        if (snapshot.deletedAt) throw new Error('不能直接恢复已删除状态的版本快照')
        const restoreAssetIds = (snapshot.assets ?? []).map((asset) => Number(asset.id)).filter(Boolean)
        const [existingAssets] = await conn.execute(
          `SELECT id, file_path, thumbnail_path
           FROM material_assets
           WHERE item_id = ?
           ORDER BY sort_order ASC, id ASC`,
          [targetId],
        )
        const existingAssetIds = new Set(existingAssets.map((asset) => Number(asset.id)))
        const missingAssetCount = restoreAssetIds.filter((assetId) => !existingAssetIds.has(assetId)).length
        if (missingAssetCount) throw new Error(`旧版本引用的 ${missingAssetCount} 张图片已不在当前素材中，不能安全恢复`)
        const removedAssets = existingAssets.filter((asset) => !restoreAssetIds.includes(Number(asset.id)))
        const tags = normalizeTags(snapshot.tags ?? [])
        const value = `${snapshot.value ?? ''}`
        if (!value.trim() && !restoreAssetIds.length) throw new Error('旧版本没有可恢复内容')
        const fieldSchema = await loadGroupFieldSchema(conn, groupId)
        const customFields = normalizeCustomFieldValues(fieldSchema, snapshot.customFields)
        const before = await loadMaterialSnapshots(conn, [targetId])
        await conn.beginTransaction()
        try {
          await conn.execute(
            `UPDATE material_items
             SET item_type = ?, title = ?, value = ?, tags_json = ?, enabled = ?, weight = ?,
                 content_hash = ?, note = ?, favorite = ?, pinned = ?, source_meta_json = ?, custom_fields_json = ?,
                 revision = revision + 1
             WHERE id = ? AND deleted_at IS NULL`,
            [
              `${snapshot.itemType ?? 'text'}`.slice(0, 20),
              snapshot.title ?? null,
              value,
              JSON.stringify(tags),
              snapshot.enabled ? 1 : 0,
              normalizedWeight(snapshot.weight ?? 1),
              snapshot.contentHash ?? null,
              `${snapshot.note ?? ''}`.trim().slice(0, 2000) || null,
              snapshot.favorite ? 1 : 0,
              snapshot.pinned ? 1 : 0,
              snapshot.sourceMeta && typeof snapshot.sourceMeta === 'object' && !Array.isArray(snapshot.sourceMeta)
                ? jsonText(snapshot.sourceMeta)
                : null,
              JSON.stringify(customFields),
              targetId,
            ],
          )
          await updateSortOrderById(conn, {
            table: 'material_assets',
            ids: restoreAssetIds,
            scopeColumn: 'item_id',
            scopeValue: targetId,
          })
          if (removedAssets.length) {
            await conn.query(
              `DELETE FROM material_assets WHERE item_id = ? AND id IN (${removedAssets.map(() => '?').join(',')})`,
              [targetId, ...removedAssets.map((asset) => Number(asset.id))],
            )
          }
          const [restoredAssets] = await conn.execute(
            `SELECT file_name, mime_type, file_size, content_hash, sort_order
             FROM material_assets WHERE item_id = ? ORDER BY sort_order ASC, id ASC`,
            [targetId],
          )
          await insertMaterialSourceArtifact(conn, targetId, null, value, restoredAssets)
          await syncItemTags(conn, 'material', targetId, tags)
          const after = await loadMaterialSnapshots(conn, [targetId])
          await writeDataVersion(conn, 'material_item', targetId, 'restore_material_version', before[0] ?? null, after[0] ?? null, null, actor, {
            sourceDevice: sourceDeviceLabel(req, payload),
            targetKey: targetId,
            targetLabel: after[0]?.title ?? after[0]?.value?.slice(0, 80),
          })
          await writeOperationJournal(conn, {
            action: 'restore_material_version',
            targetType: 'material_item',
            actorLabel: actor,
            reversible: false,
            summary: '恢复素材版本',
            payload: { versionId, targetId },
            before: before[0] ?? null,
            after: after[0] ?? null,
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        if (removedAssets.length) {
          await removeUnreferencedMaterialFiles(conn, removedAssets.flatMap(assetStoredPaths)).catch(() => {})
          clearMediaRuntimeCaches('material')
        }
        return {
          message: '素材版本已恢复',
          data: await appData(payload.groupId ?? groupId),
        }
      })
    },

    async run_media_consistency_check(payload, req) {
      const report = await runMediaConsistencyCheck(withConfiguredConn, withConfiguredReadConn)
      return withConfiguredConn(async (conn) => {
        await writeOperationJournal(conn, {
          action: 'run_media_consistency_check',
          targetType: 'media',
          actorLabel: actorLabel(req, payload),
          reversible: false,
          summary: `媒体巡检：缺失 ${report.missingCount}，孤儿 ${report.orphanCount}`,
          after: report,
        })
        return report
      })
    },
  }

  const materialGroupCommands = {
    async create_material_category(payload, req) {
      const name = nonEmptyName(payload.name, '大类名称')
      const parentId = payload.parentId === null || payload.parentId === undefined ? null : Number(payload.parentId)
      return withConfiguredConn(async (conn) => {
        const created = await withMaterialCategoryMutation(conn, async () => {
          await assertMaterialCategoryParent(conn, null, parentId)
          await assertUniqueMaterialCategoryName(conn, name, parentId)
          const actor = actorLabel(req, payload)
          const [sortRows] = await conn.execute(
            `SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_sort_order
             FROM material_categories WHERE ((parent_id = ?) OR (parent_id IS NULL AND ? IS NULL))`,
            [parentId, parentId],
          )
          const [result] = await conn.execute(
            'INSERT INTO material_categories (name, parent_id, sort_order) VALUES (?, ?, ?)',
            [name, parentId, Number(sortRows[0]?.next_sort_order ?? 0)],
          )
          const categoryId = Number(result.insertId)
          await writeOperationJournal(conn, {
            action: 'create_material_category',
            targetType: 'material_category',
            actorLabel: actor,
            reversible: false,
            summary: `创建素材库大类：${name}`,
            after: { categoryId, name, parentId },
          })
          return categoryId
        })
        return {
          message: `已创建大类：${name}`,
          createdCategoryId: created,
          data: await appData(),
        }
      })
    },

    async rename_material_category(payload, req) {
      const id = Number(payload.id)
      const name = nonEmptyName(payload.name, '大类名称')
      return withConfiguredConn(async (conn) => {
        await withMaterialCategoryMutation(conn, async () => {
          const [rows] = await conn.execute('SELECT id, name, parent_id FROM material_categories WHERE id = ?', [id])
          if (!rows.length) throw new Error('大类不存在')
          const parentId = rows[0].parent_id === null ? null : Number(rows[0].parent_id)
          await assertUniqueMaterialCategoryName(conn, name, parentId, id)
          await conn.execute('UPDATE material_categories SET name = ? WHERE id = ?', [name, id])
          await writeOperationJournal(conn, {
            action: 'rename_material_category',
            targetType: 'material_category',
            actorLabel: actorLabel(req, payload),
            reversible: false,
            summary: `重命名素材库大类：${rows[0].name} -> ${name}`,
            before: { categoryId: id, name: rows[0].name },
            after: { categoryId: id, name },
          })
        })
        return {
          message: '大类已重命名',
          data: await appData(),
        }
      })
    },

    async move_material_category(payload, req) {
      const id = Number(payload.id)
      const parentId = payload.parentId === null || payload.parentId === undefined ? null : Number(payload.parentId)
      const beforeCategoryId = payload.beforeCategoryId === null || payload.beforeCategoryId === undefined
        ? null
        : Number(payload.beforeCategoryId)
      return withConfiguredConn(async (conn) => {
        await withMaterialCategoryMutation(conn, async () => {
          const [rows] = await conn.execute('SELECT id, name, parent_id, sort_order FROM material_categories WHERE id = ?', [id])
          if (!rows.length) throw new Error('大类不存在')
          await assertMaterialCategoryParent(conn, id, parentId)
          await assertUniqueMaterialCategoryName(conn, rows[0].name, parentId, id)
          if (beforeCategoryId !== null) {
            const [beforeRows] = await conn.execute(
              `SELECT id FROM material_categories
               WHERE id = ? AND ((parent_id = ?) OR (parent_id IS NULL AND ? IS NULL))`,
              [beforeCategoryId, parentId, parentId],
            )
            if (!beforeRows.length || beforeCategoryId === id) throw new Error('目标排序位置不存在')
          }
          const previousParentId = rows[0].parent_id === null ? null : Number(rows[0].parent_id)
          await conn.execute('UPDATE material_categories SET parent_id = ? WHERE id = ?', [parentId, id])
          await reorderMaterialCategorySiblings(conn, parentId, id, beforeCategoryId)
          if (previousParentId !== parentId) {
            const [remainingRows] = await conn.execute(
              `SELECT id FROM material_categories WHERE ((parent_id = ?) OR (parent_id IS NULL AND ? IS NULL)) ORDER BY sort_order ASC, id ASC`,
              [previousParentId, previousParentId],
            )
            await writeMaterialCategoryOrder(conn, remainingRows.map((row) => Number(row.id)))
          }
          await writeOperationJournal(conn, {
            action: 'move_material_category',
            targetType: 'material_category',
            actorLabel: actorLabel(req, payload),
            reversible: false,
            summary: `移动素材库分类：${rows[0].name}`,
            before: { categoryId: id, parentId: previousParentId, sortOrder: Number(rows[0].sort_order ?? 0) },
            after: { categoryId: id, parentId, beforeCategoryId },
          })
        })
        return { message: '分类位置已更新', data: await appData() }
      })
    },

    async delete_material_category(payload, req) {
      const id = Number(payload.id)
      const strategy = payload.strategy === 'subtree' ? 'subtree' : 'promote'
      const hasRequestedTarget = payload.targetCategoryId !== undefined
      const requestedTargetId = payload.targetCategoryId === null ? null : Number(payload.targetCategoryId)
      return withConfiguredConn(async (conn) => {
        await withMaterialCategoryMutation(conn, async () => {
          const [rows] = await conn.execute('SELECT id, name, parent_id FROM material_categories WHERE id = ?', [id])
          if (!rows.length) throw new Error('大类不存在')
          const parentId = rows[0].parent_id === null ? null : Number(rows[0].parent_id)
          const targetCategoryId = hasRequestedTarget ? requestedTargetId : parentId
          if (targetCategoryId !== null && !(await materialCategoryExists(conn, targetCategoryId))) throw new Error('素材库转移目标不存在')
          const subtree = await categorySubtreeIds(conn, id)
          const subtreeIds = subtree.map((entry) => entry.id)
          if (targetCategoryId !== null && subtreeIds.includes(targetCategoryId)) throw new Error('不能把素材库转移到待删除的分类中')
          if (strategy === 'promote') {
            const [conflicts] = await conn.execute(
              `SELECT child.name
               FROM material_categories child
               INNER JOIN material_categories sibling
                 ON sibling.name = child.name
                AND ((sibling.parent_id = ?) OR (sibling.parent_id IS NULL AND ? IS NULL))
                AND sibling.id <> ?
               WHERE child.parent_id = ?
               LIMIT 1`,
              [parentId, parentId, id, id],
            )
            if (conflicts.length) throw new Error(`子分类“${conflicts[0].name}”与父级现有分类重名，请先重命名或移动后再删除`)
          }
          const [parentSiblingRows] = await conn.execute(
            `SELECT id FROM material_categories
             WHERE ((parent_id = ?) OR (parent_id IS NULL AND ? IS NULL))
             ORDER BY sort_order ASC, id ASC`,
            [parentId, parentId],
          )
          const [directChildRows] = strategy === 'promote'
            ? await conn.execute('SELECT id FROM material_categories WHERE parent_id = ? ORDER BY sort_order ASC, id ASC', [id])
            : [[]]
          const finalSiblingOrder = parentSiblingRows.flatMap((row) => (
            Number(row.id) === id
              ? (strategy === 'promote' ? directChildRows.map((child) => Number(child.id)) : [])
              : [Number(row.id)]
          ))
          const actor = actorLabel(req, payload)
          const affectedCategoryIds = strategy === 'subtree' ? subtreeIds : [id]
          const placeholders = affectedCategoryIds.map(() => '?').join(',')
          const [result] = await conn.query(
            `UPDATE material_groups SET category_id = ? WHERE category_id IN (${placeholders}) AND deleted_at IS NULL`,
            [targetCategoryId, ...affectedCategoryIds],
          )
          if (strategy === 'promote') {
            await conn.execute('UPDATE material_categories SET parent_id = ? WHERE parent_id = ?', [parentId, id])
            await conn.execute('DELETE FROM material_categories WHERE id = ?', [id])
          } else {
            for (const category of [...subtree].sort((left, right) => right.depth - left.depth)) {
              await conn.execute('DELETE FROM material_categories WHERE id = ?', [category.id])
            }
          }
          await writeMaterialCategoryOrder(conn, finalSiblingOrder)
          await writeOperationJournal(conn, {
            action: 'delete_material_category',
            targetType: 'material_category',
            actorLabel: actor,
            reversible: false,
            summary: `删除素材库大类：${rows[0].name}`,
            before: { categoryId: id, name: rows[0].name },
            after: { strategy, targetCategoryId, movedGroupCount: Number(result.affectedRows ?? 0), deletedCategoryCount: affectedCategoryIds.length },
          })
        })
        return {
          message: strategy === 'subtree' ? '分类树已删除，素材库已安全转移' : '分类已删除，子分类和素材库已安全转移',
          data: await appData(),
        }
      })
    },

    async assign_groups_to_category(payload, req) {
      const groupIds = uniquePositiveIds(payload.groupIds)
      const categoryId = payload.categoryId === null || payload.categoryId === undefined ? null : Number(payload.categoryId)
      if (!groupIds.length) throw new Error('请先选择素材库')
      return withConfiguredConn(async (conn) => {
        if (categoryId !== null && !(await materialCategoryExists(conn, categoryId))) throw new Error('目标大类不存在')
        const placeholders = groupIds.map(() => '?').join(',')
        const [groups] = await conn.query(
          `SELECT id, category_id FROM material_groups WHERE id IN (${placeholders}) AND deleted_at IS NULL AND archived = 0`,
          groupIds,
        )
        if (groups.length !== groupIds.length) throw new Error('部分素材库不存在或已归档')
        const actor = actorLabel(req, payload)
        await conn.beginTransaction()
        try {
          const beforeVersions = await loadMaterialGroupVersionSnapshots(conn, groupIds)
          const [result] = await conn.query(
            `UPDATE material_groups SET category_id = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL AND archived = 0`,
            [categoryId, ...groupIds],
          )
          const afterById = new Map((await loadMaterialGroupVersionSnapshots(conn, groupIds)).map((group) => [group.id, group]))
          await writeDataVersions(conn, beforeVersions.map((before) => ({
            targetType: 'material_group', targetId: before.id, action: 'assign_groups_to_category',
            before, after: afterById.get(before.id), actor,
            metadata: { sourceDevice: sourceDeviceLabel(req, payload), targetKey: before.id, targetLabel: afterById.get(before.id)?.name ?? before.name },
          })))
          await writeOperationJournal(conn, {
            action: 'assign_groups_to_category',
            targetType: 'material_group',
            actorLabel: actor,
            reversible: false,
            summary: `${categoryId === null ? '移到未分类' : '归类'} ${Number(result.affectedRows ?? 0)} 个素材库`,
            payload: { groupIds, categoryId },
            before: { groups: groups.map((group) => ({ id: Number(group.id), categoryId: group.category_id === null ? null : Number(group.category_id) })) },
            after: { categoryId, updatedCount: Number(result.affectedRows ?? 0) },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: categoryId === null
            ? `已将 ${groupIds.length} 个素材库移到未分类`
            : `已整理 ${groupIds.length} 个素材库`,
          data: await appData(),
        }
      })
    },

    async create_group(payload, req) {
      const name = nonEmptyName(payload.name, '素材库名称')
      const description = normalizeMaterialGroupDescription(payload.description)
      const groupId = await withConfiguredConn(async (conn) => {
        const categoryId = payload.categoryId === null || payload.categoryId === undefined ? null : Number(payload.categoryId)
        if (categoryId !== null && !(await materialCategoryExists(conn, categoryId))) throw new Error('目标大类不存在')
        const [result] = await conn.execute(
          'INSERT INTO material_groups (name, description, category_id) VALUES (?, ?, ?)',
          [name, description || null, categoryId],
        ).catch((error) => {
          throw duplicateGroupNameError(error)
        })
        const groupId = Number(result.insertId)
        const after = await loadObjectVersionSnapshot(conn, 'material_group', groupId)
        await writeDataVersion(conn, 'material_group', groupId, 'create_group', null, after, null, actorLabel(req, payload), {
          sourceDevice: sourceDeviceLabel(req, payload),
          targetKey: groupId,
          targetLabel: name,
        })
        return groupId
      })
      return {
        message: `已创建素材库：${name}`,
        data: await appData(groupId),
      }
    },

    async copy_group(payload, req) {
      const id = Number(payload.id)
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const [groupRows] = await conn.execute(
          'SELECT id, name, description, category_id, sort_order, display_config_json, field_schema_json FROM material_groups WHERE id = ? AND deleted_at IS NULL AND archived = 0',
          [id],
        )
        if (!groupRows.length) throw new Error('素材库不存在')
        const name = `${payload.name ?? ''}`.trim()
          ? nonEmptyName(payload.name, '素材库名称')
          : await nextMaterialGroupCopyName(conn, groupRows[0].name)
        await conn.beginTransaction()
        try {
          const [groupResult] = await conn.execute(
            'INSERT INTO material_groups (name, description, category_id, sort_order, display_config_json, field_schema_json) VALUES (?, ?, ?, ?, ?, ?)',
            [name, groupRows[0].description ?? null, groupRows[0].category_id ?? null, Number(groupRows[0].sort_order ?? 0), groupRows[0].display_config_json ?? null, groupRows[0].field_schema_json ?? null],
          ).catch((error) => {
            throw duplicateGroupNameError(error)
          })
          const targetGroupId = Number(groupResult.insertId)
          const copiedIds = []
          const autoIncrementStep = conn.driver === 'mysql'
            ? Number((await conn.query('SELECT @@auto_increment_increment AS value'))[0][0]?.value ?? 1) || 1
            : 1
          let cursor = 0
          // 复制只保留一批正文和工件；跨批只留下日志需要的新增 ID。
          for (;;) {
            const copiedIdBySourceId = new Map()
            const [items] = await conn.execute(
              `SELECT id, item_type, title, value, tags_json, enabled, weight, content_hash,
                      source_meta_json, custom_fields_json, import_session_id, note, favorite, pinned
               FROM material_items
               WHERE group_id = ? AND deleted_at IS NULL AND id > ?
               ORDER BY id ASC LIMIT ${SQL_BATCH_SIZE}`,
              [id, cursor],
            )
            if (!items.length) break
            const sourceItemIds = items.map((item) => Number(item.id))
            const assets = await loadCopyRelations(
              conn,
              sourceItemIds,
              `SELECT item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
                      source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order
               FROM material_assets`,
              'ORDER BY item_id ASC, sort_order ASC, id ASC',
            )
            const sourceArtifacts = await loadCopyRelations(
              conn,
              sourceItemIds,
              `SELECT item_id, revision, schema_version, source_kind, primary_mime_type, manifest_sha256,
                      byte_length, captured_at, artifact_json, created_at
               FROM material_source_artifacts`,
              'ORDER BY item_id ASC, revision ASC, id ASC',
            )
            const batch = items
            const [itemResult] = await conn.query(
              `INSERT INTO material_items
                (group_id, item_type, title, value, tags_json, enabled, weight, content_hash,
                 source_meta_json, custom_fields_json, import_session_id, note, favorite, pinned)
               VALUES ?`,
              [batch.map((item) => [
                targetGroupId,
                item.item_type,
                item.title,
                item.value,
                item.tags_json,
                Number(item.enabled) !== 0 ? 1 : 0,
                Number(item.weight ?? 1),
                item.content_hash,
                item.source_meta_json,
                item.custom_fields_json,
                item.import_session_id,
                item.note,
                Number(item.favorite ?? 0) !== 0 ? 1 : 0,
                Number(item.pinned ?? 0) !== 0 ? 1 : 0,
              ])],
            )
            const firstId = Number(itemResult.insertId ?? 0)
            if (!firstId) throw new Error('复制素材后无法确定新记录编号')
            for (const [index, item] of batch.entries()) {
              const newItemId = firstId + index * autoIncrementStep
              copiedIds.push(newItemId)
              copiedIdBySourceId.set(Number(item.id), newItemId)
            }
            const assetValues = assets.map((asset) => [
              copiedIdBySourceId.get(Number(asset.item_id)), asset.asset_type, asset.file_name, asset.file_path,
              asset.mime_type, Number(asset.file_size ?? 0), asset.content_hash, asset.source_meta_json,
              asset.thumbnail_path, asset.thumbnail_mime_type, Number(asset.thumbnail_size ?? 0), Number(asset.sort_order ?? 0),
            ]).filter((row) => row[0])
            for (let offset = 0; offset < assetValues.length; offset += 500) {
              await conn.query(
                `INSERT INTO material_assets
                  (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
                   source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
                 VALUES ?`,
                [assetValues.slice(offset, offset + 500)],
              )
            }
            const artifactValues = sourceArtifacts.map((artifact) => [
              copiedIdBySourceId.get(Number(artifact.item_id)), artifact.revision, artifact.schema_version,
              artifact.source_kind, artifact.primary_mime_type, artifact.manifest_sha256, artifact.byte_length,
              artifact.captured_at, artifact.artifact_json, artifact.created_at,
            ]).filter((row) => row[0])
            for (let offset = 0; offset < artifactValues.length; offset += 100) {
              await conn.query(
                `INSERT INTO material_source_artifacts
                  (item_id, revision, schema_version, source_kind, primary_mime_type, manifest_sha256,
                   byte_length, captured_at, artifact_json, created_at)
                 VALUES ?`,
                [artifactValues.slice(offset, offset + 100)],
              )
            }
            await syncItemTagsBatch(conn, items.map((item) => ({
              targetType: 'material', itemId: copiedIdBySourceId.get(Number(item.id)),
              tags: normalizeTags(parseJsonStringArray(item.tags_json), item.title, item.value),
            })))
            cursor = Number(items.at(-1).id)
            if (items.length < SQL_BATCH_SIZE) break
          }
          const copiedFileCount = await copyLibraryFilesForGroup(conn, id, targetGroupId)
          const copiedGroup = await loadObjectVersionSnapshot(conn, 'material_group', targetGroupId)
          await writeDataVersion(conn, 'material_group', targetGroupId, 'copy_group', null, copiedGroup, null, actor, {
            sourceDevice: sourceDeviceLabel(req, payload),
            targetKey: targetGroupId,
            targetLabel: name,
          })
          await writeOperationJournal(conn, {
            action: 'copy_group',
            targetType: 'material_group',
            actorLabel: actor,
            summary: `复制素材库：${groupRows[0].name} -> ${name}`,
            before: { groupId: id },
            after: { groupId: targetGroupId, itemIds: copiedIds, fileCount: copiedFileCount },
          })
          await conn.commit()
          return {
            message: `已复制素材库：${name}`,
            data: await appData(targetGroupId),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async archive_group(payload, req) {
      const id = Number(payload.id)
      const archived = payload.archived !== false
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const before = await loadObjectVersionSnapshot(conn, 'material_group', id)
        await conn.beginTransaction()
        let fallbackGroupId
        let groupName
        try {
          const [activeRows] = archived
            ? await conn.query(
                'SELECT id FROM material_groups WHERE deleted_at IS NULL AND archived = 0 ORDER BY id FOR UPDATE',
              )
            : [[]]
          const [groupRows] = await conn.execute(
            'SELECT id, name, archived FROM material_groups WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
            [id],
          )
          if (!groupRows.length) throw new Error('素材库不存在')
          groupName = groupRows[0].name
          if (archived) {
            if (activeRows.length <= 1 && Number(groupRows[0].archived ?? 0) === 0) {
              throw new Error('至少需要保留一个未归档素材库')
            }
            fallbackGroupId = Number(activeRows.find((row) => Number(row.id) !== id)?.id) || null
          }
          await conn.execute(
            'UPDATE material_groups SET archived = ?, archived_at = CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id = ? AND deleted_at IS NULL',
            [archived ? 1 : 0, archived ? 1 : 0, id],
          )
          const settings = await loadSettings(conn).catch(() => DEFAULT_SETTINGS)
          if (archived && Number(settings.defaultGroupId) === id) {
            await saveSettingsToDb(conn, { ...settings, defaultGroupId: fallbackGroupId })
          }
          if (archived) {
            await cancelImportSessionsForUnavailableGroup(conn, id, '目标素材库已归档')
          }
          const after = await loadObjectVersionSnapshot(conn, 'material_group', id)
          await writeDataVersion(conn, 'material_group', id, archived ? 'archive_group' : 'unarchive_group', before, after, null, actor, {
            sourceDevice: sourceDeviceLabel(req, payload),
            targetKey: id,
            targetLabel: groupName,
          })
          await writeOperationJournal(conn, {
            action: archived ? 'archive_group' : 'unarchive_group',
            targetType: 'material_group',
            actorLabel: actor,
            reversible: false,
            summary: `${archived ? '归档' : '取消归档'}素材库：${groupName}`,
            payload: { groupId: id, archived },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: archived ? '素材库已归档' : '素材库已取消归档',
          data: await appData(archived ? fallbackGroupId : id),
        }
      })
    },

    async merge_groups(payload, req) {
      const sourceGroupIds = uniquePositiveIds(payload.sourceGroupIds).filter((id) => id !== Number(payload.targetGroupId))
      const targetGroupId = Number(payload.targetGroupId)
      if (!sourceGroupIds.length) throw new Error('请选择要合并的素材库')
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        if (!(await groupExists(conn, targetGroupId))) throw new Error('目标素材库不存在')
        const placeholders = sourceGroupIds.map(() => '?').join(',')
        const [sourceRows] = await conn.query(
          `SELECT id, name FROM material_groups WHERE id IN (${placeholders}) AND deleted_at IS NULL AND archived = 0`,
          sourceGroupIds,
        )
        if (sourceRows.length !== sourceGroupIds.length) throw new Error('源素材库不存在')
        await conn.beginTransaction()
        try {
          await mergeGroupFieldSchema(conn, targetGroupId, sourceGroupIds)
          const [result] = await conn.query(
            `UPDATE material_items
             SET group_id = ?, revision = revision + 1
             WHERE group_id IN (${placeholders}) AND deleted_at IS NULL`,
            [targetGroupId, ...sourceGroupIds],
          )
          const movedFileCount = await moveLibraryFilesForGroups(conn, sourceGroupIds, targetGroupId)
          if (payload.archiveSources !== false) {
            await conn.query(
              `UPDATE material_groups SET archived = 1, archived_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
              sourceGroupIds,
            )
          }
          await syncMaterialGroupTags(conn, targetGroupId)
          await writeOperationJournal(conn, {
            action: 'merge_groups',
            targetType: 'material_group',
            actorLabel: actor,
            reversible: false,
            summary: `合并 ${sourceGroupIds.length} 个素材库到 ${targetGroupId}`,
            payload: { sourceGroupIds, targetGroupId, archiveSources: payload.archiveSources !== false },
            after: { movedCount: Number(result.affectedRows ?? 0), movedFileCount },
          })
          await conn.commit()
          return {
            message: `已合并 ${Number(result.affectedRows ?? 0)} 条素材${movedFileCount ? `、${movedFileCount} 个文件` : ''}`,
            data: await appData(targetGroupId),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async rename_group(payload, req) {
      const id = Number(payload.id)
      const name = nonEmptyName(payload.name, '素材库名称')
      const description = normalizeMaterialGroupDescription(payload.description)
      return withConfiguredConn(async (conn) => {
        if (!(await groupExists(conn, id))) throw new Error('素材库不存在')
        const before = await loadObjectVersionSnapshot(conn, 'material_group', id)
        // 兼容旧客户端只改名称；说明只有显式提交时才替换，空文本用于清空。
        await conn.execute('UPDATE material_groups SET name = ?, description = CASE WHEN ? THEN ? ELSE description END WHERE id = ?', [name, description !== undefined ? 1 : 0, description || null, id]).catch((error) => {
          throw duplicateGroupNameError(error)
        })
        const after = await loadObjectVersionSnapshot(conn, 'material_group', id)
        await writeDataVersion(conn, 'material_group', id, 'rename_group', before, after, null, actorLabel(req, payload), {
          sourceDevice: sourceDeviceLabel(req, payload),
          targetKey: id,
          targetLabel: name,
        })
        return {
          message: '素材库已重命名',
          data: await appData(id),
        }
      })
    },

    async save_group_display_config(payload, req) {
      const id = Number(payload.id)
      const displayConfig = normalizeGroupDisplayConfig(payload.displayConfig)
      return withConfiguredConn(async (conn) => {
        if (!(await groupExists(conn, id))) throw new Error('素材库不存在')
        const before = await loadObjectVersionSnapshot(conn, 'display_config', id)
        await conn.execute('UPDATE material_groups SET display_config_json = ? WHERE id = ?', [
          JSON.stringify(displayConfig),
          id,
        ])
        const after = await loadObjectVersionSnapshot(conn, 'display_config', id)
        await writeDataVersion(conn, 'display_config', id, 'save_group_display_config', before, after, null, actorLabel(req, payload), {
          sourceDevice: sourceDeviceLabel(req, payload),
          targetKey: id,
          targetLabel: after?.groupName,
        })
        return {
          message: '素材库展示配置已保存',
          data: await appData(id),
        }
      })
    },

    async save_group_field_schema(payload, req) {
      const id = Number(payload.id)
      const fieldSchema = normalizeMaterialFieldSchema(payload.fieldSchema)
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        if (!(await groupExists(conn, id))) throw new Error('素材库不存在')
        await conn.beginTransaction()
        try {
          const before = await loadGroupFieldSchema(conn, id, { forUpdate: true })
          await conn.execute(
            'UPDATE material_groups SET field_schema_json = ? WHERE id = ?',
            [JSON.stringify(fieldSchema), id],
          )
          await invalidateMaterialCustomFieldIndex(conn, id)
          await writeOperationJournal(conn, {
            action: 'save_group_field_schema',
            targetType: 'material_group',
            actorLabel: actor,
            summary: `更新素材库自定义字段：${fieldSchema.fields.length} 个`,
            before: { fieldSchema: before },
            after: { fieldSchema },
          })
          await conn.commit()
          scheduleCustomFieldIndexSync(id)
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: `已保存 ${fieldSchema.fields.length} 个自定义字段`,
          data: await appData(id),
        }
      })
    },

    async record_display_observation(payload) {
      const eventType = `${payload.eventType ?? ''}`.trim().slice(0, 40) || 'unknown'
      const itemKey = `${payload.itemKey ?? ''}`.trim().slice(0, 160) || null
      const kind = `${payload.kind ?? ''}`.trim().slice(0, 40) || null
      const preferredMode = `${payload.preferredMode ?? ''}`.trim().slice(0, 40) || null
      const layoutHint = `${payload.layoutHint ?? ''}`.trim().slice(0, 40) || null
      const qualityScore = Number.isFinite(Number(payload.qualityScore)) ? Math.round(Number(payload.qualityScore)) : null
      return withConfiguredConn(async (conn) => {
        await conn.execute(
          `INSERT INTO display_observations
            (event_type, item_key, kind, preferred_mode, layout_hint, quality_score, risk_flags_json, rules_json, diagnostics_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            eventType,
            itemKey,
            kind,
            preferredMode,
            layoutHint,
            qualityScore,
            JSON.stringify(Array.isArray(payload.riskFlags) ? payload.riskFlags.slice(0, 40) : []),
            JSON.stringify(Array.isArray(payload.rules) ? payload.rules.slice(0, 40) : []),
            JSON.stringify(payload.diagnostics && typeof payload.diagnostics === 'object' ? payload.diagnostics : {}),
          ],
        )
        // 中文注释：观测表原本只增不删；每 50 次写入顺带清理一批过期观测（分析窗口只看 7 天，
        // 保留 30 天余量），LIMIT 限幅避免单次删除阻塞写路径。
        displayObservationWriteTick += 1
        if (displayObservationWriteTick >= DISPLAY_OBSERVATION_CLEANUP_EVERY) {
          displayObservationWriteTick = 0
          await conn.execute(
            `DELETE FROM display_observations
             WHERE created_at < DATE_SUB(NOW(), INTERVAL ${DISPLAY_OBSERVATION_RETENTION_DAYS} DAY)
             LIMIT 500`,
          )
        }
        return { ok: true }
      })
    },

    async delete_group(payload, req) {
      const id = Number(payload.id)
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const beforeVersion = await loadObjectVersionSnapshot(conn, 'material_group', id)
        await conn.beginTransaction()
        let fallbackGroupId
        try {
          const [activeRows] = await conn.query(
            'SELECT id, name FROM material_groups WHERE deleted_at IS NULL AND archived = 0 ORDER BY id FOR UPDATE',
          )
          if (activeRows.length <= 1) throw new Error('至少需要保留一个素材库')
          const group = activeRows.find((row) => Number(row.id) === id)
          if (!group) throw new Error('素材库不存在')
          fallbackGroupId = Number(activeRows.find((row) => Number(row.id) !== id)?.id) || null
          const [result] = await conn.execute(
            'UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ? AND deleted_at IS NULL',
            [actor, id],
          )
          if (result.affectedRows === 0) throw new Error('素材库不存在')
          const settings = await loadSettings(conn).catch(() => DEFAULT_SETTINGS)
          if (Number(settings.defaultGroupId) === id) {
            await saveSettingsToDb(conn, {
              ...settings,
              defaultGroupId: fallbackGroupId,
            })
          }
          await cancelImportSessionsForUnavailableGroup(conn, id, '目标素材库已删除')
          await writeDataVersion(conn, 'material_group', id, 'delete_group', beforeVersion, { deleted: true }, null, actor, {
            sourceDevice: sourceDeviceLabel(req, payload),
            targetKey: id,
            targetLabel: group.name,
          })
          await writeOperationJournal(conn, {
            action: 'delete_group',
            targetType: 'material_group',
            actorLabel: actor,
            summary: `删除素材库：${group.name}`,
            before: { groupIds: [id], groups: [group] },
            after: { deletedAt: new Date().toISOString() },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: '素材库已移入回收站',
          data: await appData(fallbackGroupId),
        }
      })
    },
  }

  const materialCommands = {
    async add_items(payload, req) {
      const groupId = Number(payload.groupId)
      const lines = parseLines(payload.rawText)
      const requestId = normalizeClientRequestId(payload.requestId)
      const requestHash = requestId
        ? sha256(JSON.stringify({ groupId, autoDeduplicate: Boolean(payload.autoDeduplicate), lines }))
        : ''
      if (!lines.length) throw new Error('没有可保存的素材')

      const mutation = await withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        let message
        let insertedIds = []
        let insertedValues = []
        await conn.beginTransaction()
        try {
          const [groupRows] = await conn.execute(
            'SELECT id FROM material_groups WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
            [groupId],
          )
          if (!groupRows.length) throw new Error('素材库不存在')
          const alreadyApplied = await mutationRequestAlreadyApplied(conn, { requestId, commandName: 'add_items', requestHash })
          const receipt = await loadMaterialBatchReceipt(conn, requestId, requestHash)
          if (receipt || alreadyApplied) {
            // 重试重放原批次的新增 ID 与正文，不受后续编辑、删除或当前去重结果影响。
            await conn.commit()
            return receipt ?? { message: '保存请求已处理', insertedIds, insertedValues }
          }

          let values = lines
          if (payload.autoDeduplicate) {
            // 按行与导入/复杂纯文本沿用两种哈希，兼容已有记录且查询始终有界。
            const hashes = [...new Set(lines.flatMap((value) => [sha256(`text:${value}`), sha256(JSON.stringify({ text: value, imageHashes: [] }))]))]
            const seen = new Set()
            for (let offset = 0; offset < hashes.length; offset += 1000) {
              const batch = hashes.slice(offset, offset + 1000)
              const [existingRows] = await conn.query(
                `SELECT value FROM material_items
                 WHERE group_id = ? AND item_type = 'text' AND deleted_at IS NULL
                   AND content_hash IN (${batch.map(() => '?').join(',')})`,
                [groupId, ...batch],
              )
              existingRows.forEach((row) => seen.add(row.value))
            }
            values = lines.filter((line) => {
              if (seen.has(line)) return false
              seen.add(line)
              return true
            })
          }
          if (!values.length) {
            const result = { message: '没有新增素材，重复内容已跳过', insertedIds, insertedValues }
            await saveMaterialBatchReceipt(conn, requestId, requestHash, result)
            await conn.commit()
            return result
          }

          const autoIncrementStep = await loadAutoIncrementStep(conn)
          const [result] = await conn.query(
            "INSERT INTO material_items (group_id, item_type, title, value, tags_json, content_hash) VALUES ?",
            [values.map((value) => [groupId, 'text', null, value, JSON.stringify(extractTags(value)), sha256(`text:${value}`)])],
          )
          const firstId = Number(result.insertId ?? 0)
          insertedIds = firstId
            ? Array.from({ length: Number(result.affectedRows ?? values.length) }, (_item, index) => firstId + index * autoIncrementStep)
            : []
          insertedValues = values
          await insertInitialMaterialSourceArtifacts(conn, insertedIds.map((itemId, index) => ({
            itemId, source: null, canonicalText: values[index] ?? '', assets: [],
          })))
          await syncItemTagsBatch(conn, insertedIds.map((itemId, index) => ({
            targetType: 'material',
            itemId,
            tags: extractTags(values[index]),
          })))
          await writeOperationJournal(conn, {
            action: 'add_items',
            targetType: 'material_item',
            actorLabel: actor,
            summary: `新增 ${values.length} 条素材`,
            payload: { groupId },
            after: { itemIds: insertedIds },
          })
          message = `已新增 ${values.length} 条素材`
          // 回执与素材、来源及标签同事务提交；失败后同一个 requestId 可安全重试。
          await saveMaterialBatchReceipt(conn, requestId, requestHash, { message, insertedIds, insertedValues })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }

        return { message, insertedIds, insertedValues }
      })
      return { ...mutation, data: await appData(groupId) }
    },

    async add_items_with_fields(payload, req) {
      const groupId = Number(payload.groupId)
      const entries = Array.isArray(payload.entries) ? payload.entries.slice(0, MAX_COMPLEX_MATERIAL_ITEMS) : []
      if (!entries.length) throw new Error('没有可导入的字段素材')
      const mutation = await withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const fieldSchema = await loadGroupFieldSchema(conn, groupId)
        const seen = new Set()
        const candidates = []
        let skipped = 0
        for (const entry of entries) {
          const value = `${entry?.value ?? ''}`
          if (!value.trim()) continue
          if (payload.autoDeduplicate !== false && seen.has(value)) {
            skipped += 1
            continue
          }
          seen.add(value)
          candidates.push({ entry, value, contentHash: sha256(`text:${value}`) })
        }
        const existingHashes = new Set()
        if (payload.autoDeduplicate !== false) {
          const hashes = [...new Set(candidates.map((entry) => entry.contentHash))]
          for (let offset = 0; offset < hashes.length; offset += 1000) {
            const batch = hashes.slice(offset, offset + 1000)
            const [rows] = await conn.query(
              `SELECT content_hash FROM material_items
               WHERE group_id = ? AND item_type = 'text' AND deleted_at IS NULL
                 AND content_hash IN (${batch.map(() => '?').join(',')})`,
              [groupId, ...batch],
            )
            rows.forEach((row) => existingHashes.add(row.content_hash))
          }
        }
        const normalized = []
        for (const { entry, value, contentHash } of candidates) {
          if (existingHashes.has(contentHash)) {
            skipped += 1
            continue
          }
          normalized.push({
            title: `${entry?.title ?? ''}`.trim().slice(0, 200) || null,
            value,
            enabled: entry?.enabled !== false ? 1 : 0,
            weight: normalizedWeight(entry?.weight ?? 1),
            customFields: normalizeCustomFieldValues(fieldSchema, entry?.customFields, { requireRequired: true }),
            contentHash,
          })
        }
        if (!normalized.length) {
          return { message: skipped ? `没有新增素材，跳过重复 ${skipped} 条` : '没有可导入的字段素材' }
        }
        await conn.beginTransaction()
        let insertedIds
        try {
          const [result] = await conn.query(
            `INSERT INTO material_items
              (group_id, item_type, title, value, tags_json, enabled, weight, content_hash, custom_fields_json)
             VALUES ?`,
            [normalized.map((entry) => [
              groupId,
              'text',
              entry.title,
              entry.value,
              JSON.stringify(extractTags(entry.title ?? '', entry.value)),
              entry.enabled,
              entry.weight,
              entry.contentHash,
              JSON.stringify(entry.customFields),
            ])],
          )
          const firstId = Number(result.insertId ?? 0)
          insertedIds = firstId
            ? Array.from({ length: Number(result.affectedRows ?? normalized.length) }, (_entry, index) => firstId + index)
            : []
          await insertInitialMaterialSourceArtifacts(conn, insertedIds.map((itemId, index) => ({
            itemId, source: null, canonicalText: normalized[index]?.value ?? '', assets: [],
          })))
          await syncItemTagsBatch(conn, insertedIds.map((itemId, index) => ({
            targetType: 'material', itemId, tags: extractTags(normalized[index]?.title ?? '', normalized[index]?.value ?? ''),
          })))
          await writeOperationJournal(conn, {
            action: 'add_items_with_fields',
            targetType: 'material_item',
            actorLabel: actor,
            summary: `导入 ${normalized.length} 条字段素材`,
            payload: { groupId },
            after: { itemIds: insertedIds },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return { message: `已导入 ${normalized.length} 条字段素材${skipped ? `，跳过重复 ${skipped} 条` : ''}`, insertedIds, insertedValues: normalized.map((entry) => entry.value) }
      })
      return { ...mutation, data: await appData(groupId) }
    },

    async add_complex_items(payload, req) {
      const groupId = Number(payload.groupId)
      const entries = Array.isArray(payload.entries) ? payload.entries : []
      const requestId = normalizeClientRequestId(payload.requestId)
      // 剪贴板重试摘要只依赖原请求，避免素材库字段变更改变摘要；原文和图片元数据也参与校验。
      const clipboardRequestHash = requestId && payload.clipboardScope
        ? sha256(JSON.stringify({ groupId, autoDeduplicate: Boolean(payload.autoDeduplicate), entries }))
        : ''
      const clientIds = entries.map((entry) => `${entry?.clientId ?? ''}`.trim()).filter(Boolean)
      if (new Set(clientIds).size !== clientIds.length) throw new Error('客户端条目编号重复')
      if (!entries.length) throw new Error('没有可保存的复杂素材')
      if (entries.length > MAX_COMPLEX_MATERIAL_ITEMS) {
        throw new Error(`一次最多保存 ${MAX_COMPLEX_MATERIAL_ITEMS} 条复杂素材`)
      }
      const uploadImageCount = entries.reduce(
        (count, entry) => count + (Array.isArray(entry?.images) ? entry.images.length : 0),
        0,
      )
      if (uploadImageCount > MAX_IMAGE_UPLOADS_PER_REQUEST) {
        throw new Error(`单次最多上传 ${MAX_IMAGE_UPLOADS_PER_REQUEST} 张图片，请分批保存`)
      }

      const mutation = await withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        await conn.beginTransaction()
        const writtenPaths = []
        let committed = false
        try {
          if (payload.clipboardScope) {
            // 与完整恢复保持相同锁顺序；已提交批次先返回回执，不受后续归档/删除或字段变化影响。
            const [scopeRows] = await conn.execute('SELECT scope_uid FROM clipboard_states WHERE id = 1 FOR UPDATE')
            if (scopeRows[0]?.scope_uid !== payload.clipboardScope) throw new Error('剪贴板工作区已更换，请重新读取同步状态；草稿仍保留')
            const receipt = await loadMaterialBatchReceipt(conn, requestId, clipboardRequestHash)
            if (receipt) {
              await conn.commit()
              committed = true
              return { ...receipt, mediaChanged: false }
            }
          }
          const [groupRows] = await conn.execute(
            'SELECT id, field_schema_json, archived FROM material_groups WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
            [groupId],
          )
          if (!groupRows.length) throw new Error('素材库不存在')
          if (payload.clipboardScope && groupRows[0].archived) throw new Error('素材库已归档，请选择其他素材库；草稿仍保留')
          const fieldSchema = normalizeMaterialFieldSchema(parseJsonObject(groupRows[0].field_schema_json))
          const seen = new Set()
          const candidateEntries = []
          const requestEntries = []
          const clipboardSources = new Map()
          const duplicateTitles = []

          for (const [requestIndex, entry] of entries.entries()) {
            const text = sourceArtifactPreferredCanonicalText(entry?.sourceArtifact, entry?.text ?? '')
            const images = Array.isArray(entry?.images) ? entry.images.map(decodeImageUpload) : []
            if (!text && !images.length) {
              if (entry?.clientId) throw new Error('所选内容不能为空')
              continue
            }
            if (images.length > MAX_IMAGES_PER_MATERIAL) {
              throw new Error(`单条素材最多保存 ${MAX_IMAGES_PER_MATERIAL} 张图片`)
            }
            const imageHashes = images.map((image) => image.hash)
            const itemType = materialItemType(text, images.length)
            const title = materialTitle(entry?.title, text, images)
            const value = materialValue(text, images)
            const sourceMeta = entry?.sourceMeta && typeof entry.sourceMeta === 'object' && !Array.isArray(entry.sourceMeta)
              ? entry.sourceMeta
              : null
            const contentHash = sha256(JSON.stringify({ text, imageHashes }))
            const tagsJson = mergedTagsJson(entry?.tags, title, value)
            const customFields = normalizeCustomFieldValues(fieldSchema, entry?.customFields, { requireRequired: true })
            const clientId = `${entry?.clientId ?? ''}`.trim()
            if (payload.clipboardScope && entry?.sourceArtifact) clipboardSources.set(clientId, {
              source: entry.sourceArtifact, canonicalText: value,
              assets: images.map((image, sortOrder) => ({ sortOrder, fileName: image.fileName, mimeType: image.mimeType, fileSize: image.buffer?.length ?? 0, contentHash: image.hash })),
            })
            requestEntries.push({ requestIndex, itemType, title, value, tagsJson, contentHash, imageHashes, sourceMeta, customFields, ...(clientId ? { clientId } : {}) })
            if (payload.autoDeduplicate && seen.has(contentHash)) {
              duplicateTitles.push(title ?? value.slice(0, 40) ?? '复杂素材')
              continue
            }
            seen.add(contentHash)
            candidateEntries.push({ requestIndex, itemType, title, value, tagsJson, contentHash, sourceMeta, sourceArtifact: entry?.sourceArtifact, customFields, images })
          }
          // 已保存/重复逐条结果与原始来源一同提交；同一素材的新表示只追加一次修订。
          const retainDuplicateSources = (result) => appendMaterialOriginalSources(conn, result.outcomes.flatMap((outcome) => {
            const source = clipboardSources.get(outcome.clientId)
            return outcome.status === 'duplicate' && source && outcome.itemId ? [{ itemId: outcome.itemId, ...source }] : []
          }))
          let normalizedEntries = candidateEntries
          const existingIdsByHash = new Map()
          if (payload.autoDeduplicate && candidateEntries.length) {
            const existingHashes = new Set()
            // 纯文本兼容按行保存的旧哈希；映回候选哈希，让回执和重复原文仍定位同一素材。
            const candidateHashByAlias = new Map()
            for (const entry of candidateEntries) {
              candidateHashByAlias.set(entry.contentHash, entry.contentHash)
              if (entry.itemType === 'text' && !entry.images.length) candidateHashByAlias.set(sha256(`text:${entry.value}`), entry.contentHash)
            }
            const hashes = [...candidateHashByAlias.keys()]
            for (let offset = 0; offset < hashes.length; offset += 1000) {
              const batch = hashes.slice(offset, offset + 1000)
              const [rows] = await conn.query(
                `SELECT id, content_hash FROM material_items
                 WHERE group_id = ? AND deleted_at IS NULL
                   AND content_hash IN (${batch.map(() => '?').join(',')})`,
                [groupId, ...batch],
              )
              rows.forEach((row) => {
                const candidateHash = candidateHashByAlias.get(row.content_hash)
                existingHashes.add(candidateHash)
                const previous = existingIdsByHash.get(candidateHash)
                if (!previous || Number(row.id) < previous) existingIdsByHash.set(candidateHash, Number(row.id))
              })
            }
            normalizedEntries = candidateEntries.filter((entry) => {
              if (!existingHashes.has(entry.contentHash)) return true
              duplicateTitles.push(entry.title ?? entry.value.slice(0, 40) ?? '复杂素材')
              return false
            })
          }

          const requestHash = requestId
            ? clipboardRequestHash || sha256(JSON.stringify({ groupId, autoDeduplicate: Boolean(payload.autoDeduplicate), entries: requestEntries }))
            : ''
          const alreadyApplied = await mutationRequestAlreadyApplied(conn, { requestId, commandName: 'add_complex_items', requestHash })
          if (requestId) {
            const receipt = await loadMaterialBatchReceipt(conn, requestId, requestHash)
            if (receipt) {
              await conn.commit()
              committed = true
              return { ...receipt, mediaChanged: false }
            }
            const [requestRows] = await conn.execute(
              `SELECT id, value, content_hash, client_request_index, client_request_hash FROM material_items
               WHERE group_id = ? AND client_request_id = ?
               ORDER BY client_request_index ASC, id ASC`,
              [groupId, requestId],
            )
            if (requestRows.length || alreadyApplied) {
              if (requestRows.some((row) => row.client_request_hash !== requestHash)) {
                throw new Error('保存请求编号已被不同内容使用')
              }
              await conn.commit()
              committed = true
              return {
                message: `已保存 ${requestRows.length} 条素材`,
                mediaChanged: false,
                insertedIds: requestRows.map((row) => Number(row.id)).filter((id) => id > 0),
                insertedValues: requestRows.map((row) => `${row.value ?? ''}`),
                outcomes: materialBatchOutcomes(requestEntries, new Map(requestRows.map((row) => [Number(row.client_request_index), Number(row.id)])), existingIdsByHash),
              }
            }
          }
          if (!normalizedEntries.length) {
            const result = {
              message: duplicateTitles.length ? `没有新增素材，跳过重复 ${duplicateTitles.length} 条` : '没有可保存的素材',
              insertedIds: [], insertedValues: [], outcomes: materialBatchOutcomes(requestEntries, new Map(), existingIdsByHash),
            }
            await retainDuplicateSources(result)
            await saveMaterialBatchReceipt(conn, requestId, requestHash, result)
            await conn.commit()
            committed = true
            return { ...result, mediaChanged: false }
          }

          // 中文注释：条目一次 INSERT；图片落盘仍需 itemId，资产行与来源工件再分别批量写入。
          const autoIncrementStep = await loadAutoIncrementStep(conn)
          const [insertResult] = await conn.query(
            `INSERT INTO material_items
              (group_id, item_type, title, value, tags_json, enabled, weight, content_hash,
               source_meta_json, custom_fields_json, client_request_id, client_request_hash, client_request_index)
             VALUES ?`,
            [normalizedEntries.map((entry) => [
              groupId,
              entry.itemType,
              entry.title,
              entry.value,
              entry.tagsJson,
              1,
              1,
              entry.contentHash,
              jsonText(entry.sourceMeta),
              JSON.stringify(entry.customFields),
              requestId || null,
              requestHash || null,
              requestId ? entry.requestIndex : null,
            ])],
          )
          const firstId = Number(insertResult.insertId ?? 0)
          const insertedIds = firstId
            ? Array.from(
              { length: Number(insertResult.affectedRows ?? normalizedEntries.length) },
              (_item, index) => firstId + index * autoIncrementStep,
            )
            : []
          const pendingAssets = []
          const sourceArtifacts = []
          for (const [entryIndex, entry] of normalizedEntries.entries()) {
            const itemId = insertedIds[entryIndex]
            const assets = []
            for (const [index, image] of entry.images.entries()) {
              const asset = withAssetSourceMeta(await saveMaterialAsset(itemId, image, index), entry.sourceMeta, index)
              writtenPaths.push(...assetStoredPaths(asset))
              assets.push(asset)
            }
            pendingAssets.push(...assets)
            sourceArtifacts.push({
              itemId,
              source: entry.sourceArtifact,
              canonicalText: entry.value,
              assets,
            })
          }
          if (pendingAssets.length) {
            await conn.query(
              `INSERT INTO material_assets
                (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
                 source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
               VALUES ?`,
              [pendingAssets.map(materialAssetInsertValues)],
            )
          }
          await insertInitialMaterialSourceArtifacts(conn, sourceArtifacts)
          await writeOperationJournal(conn, {
            action: 'add_complex_items',
            targetType: 'material_item',
            actorLabel: actor,
            summary: `新增 ${insertedIds.length} 条复杂素材`,
            payload: { groupId, requestId: requestId || null },
            after: { itemIds: insertedIds },
          })
          await syncItemTagsBatch(conn, insertedIds.map((itemId, index) => ({
            targetType: 'material', itemId, tags: JSON.parse(normalizedEntries[index].tagsJson),
          })))
          const result = {
            message: duplicateTitles.length
              ? `已新增 ${insertedIds.length} 条复杂素材，跳过重复 ${duplicateTitles.length} 条`
              : `已新增 ${insertedIds.length} 条复杂素材`,
            insertedIds, insertedValues: normalizedEntries.map((entry) => entry.value),
            outcomes: materialBatchOutcomes(requestEntries, new Map(normalizedEntries.map((entry, index) => [entry.requestIndex, insertedIds[index]])), existingIdsByHash),
          }
          await retainDuplicateSources(result)
          await saveMaterialBatchReceipt(conn, requestId, requestHash, result)
          await conn.commit()
          committed = true
          return { ...result, mediaChanged: true }
        } catch (error) {
          if (!committed) {
            const rolledBack = await conn.rollback().then(() => true, () => false)
            if (rolledBack) await removeMaterialFiles(writtenPaths)
          }
          throw error
        }
      })
      if (mutation.mediaChanged) clearMediaRuntimeCaches('material')
      return {
        message: mutation.message,
        insertedIds: mutation.insertedIds ?? [],
        insertedValues: mutation.insertedValues ?? [],
        outcomes: mutation.outcomes ?? [],
        data: await appData(groupId),
      }
    },

    async get_material_detail(payload) {
      const id = Number(payload.id)
      return withConfiguredConn(async (conn) => {
        const item = await loadMaterialItem(conn, id)
        if (!item) throw new Error('素材不存在')
        const [rows] = await conn.execute(
          `SELECT id, item_id, file_name, file_path, mime_type, file_size, content_hash, source_meta_json,
             thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order
           FROM material_assets
           WHERE item_id = ?
           ORDER BY sort_order ASC, id ASC`,
          [id],
        )
        const assets = rows.map((row) => mediaAssetFromRow(row, 'material'))
        const sourceArtifact = await loadLatestMaterialSourceArtifact(conn, id)
        if (sourceArtifact?.integrityVerified && item.itemType !== 'image' && item.itemType !== 'gallery') {
          item.value = sourceArtifactCanonicalText(sourceArtifact)
        }
        let relationSummary = { outgoingCount: 0, incomingCount: 0, total: 0 }
        try {
          const fieldSchema = await loadGroupFieldSchema(conn, item.groupId)
          item.customFields = await hydrateRelationCustomFields(conn, id, fieldSchema, item.customFields ?? {})
          relationSummary = await loadRelationSummary(conn, id)
        } catch (error) {
          if (!/no such table|doesn't exist|unknown table|unknown column/i.test(`${error?.message ?? ''}`)) throw error
        }
        return { item, assets, sourceArtifact, relationSummary }
      })
    },

    async update_complex_item(payload, req) {
      const id = Number(payload.id)
      const text = sourceArtifactPreferredCanonicalText(payload.sourceArtifact, payload.text ?? '')
      const enabled = payload.enabled ? 1 : 0
      const weight = normalizedWeight(payload.weight ?? 1)
      const revision = expectedRevision(payload.expectedRevision)
      const requestId = normalizeClientRequestId(payload.requestId)
      const keepAssetIds = [...new Set((payload.keepAssetIds ?? []).map(Number).filter((value) => value > 0))]
      if (Array.isArray(payload.newImages) && payload.newImages.length > MAX_IMAGE_UPLOADS_PER_REQUEST) {
        throw new Error(`单次最多上传 ${MAX_IMAGE_UPLOADS_PER_REQUEST} 张图片，请分批保存`)
      }
      const newImages = Array.isArray(payload.newImages)
        ? payload.newImages.map(decodeImageUpload)
        : []
      const requestHash = requestId
        ? mutationRequestHash({
            id,
            title: payload.title ?? null,
            text,
            enabled,
            weight,
            keepAssetIds,
            newImages: newImages.map((image) => ({ fileName: image.fileName, hash: image.hash })),
            customFields: payload.customFields,
            autoDeduplicate: payload.autoDeduplicate !== false,
            revision,
          })
        : ''

      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const groupId = await itemGroupId(conn, id)
        const before = await loadMaterialSnapshots(conn, [id])
        const fieldSchema = await loadGroupFieldSchema(conn, groupId)
        const customFields = Object.hasOwn(payload, 'customFields')
          ? normalizeCustomFieldValues(fieldSchema, payload.customFields, { requireRequired: true })
          : before[0]?.customFields ?? {}
        const [existingAssets] = await conn.execute(
          `SELECT id, file_name, file_path, mime_type, file_size, content_hash,
             thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order
           FROM material_assets
           WHERE item_id = ?
           ORDER BY sort_order ASC, id ASC`,
          [id],
        )
        const existingById = new Map(existingAssets.map((asset) => [Number(asset.id), asset]))
        if (keepAssetIds.some((assetId) => !existingById.has(assetId))) {
          throw new Error('素材图片已发生变化，请重新打开后再保存')
        }
        const keptAssets = keepAssetIds.map((assetId) => existingById.get(assetId))
        if (keptAssets.length + newImages.length > MAX_IMAGES_PER_MATERIAL) {
          throw new Error(`单条素材最多保存 ${MAX_IMAGES_PER_MATERIAL} 张图片`)
        }
        if (!text && !keptAssets.length && !newImages.length) {
          throw new Error('素材必须包含文本或图片')
        }

        const imageNames = [
          ...keptAssets.map((asset) => asset.file_name),
          ...newImages.map((image) => image.fileName),
        ]
        const imageHashes = [
          ...keptAssets.map((asset) => asset.content_hash).filter(Boolean),
          ...newImages.map((image) => image.hash),
        ]
        const contentHash = sha256(JSON.stringify({ text, imageHashes }))
        if (payload.autoDeduplicate !== false) {
          const [duplicates] = await conn.execute(
            'SELECT id FROM material_items WHERE group_id = ? AND content_hash = ? AND id <> ? AND deleted_at IS NULL LIMIT 1',
            [groupId, contentHash, id],
          )
          if (duplicates.length) throw new Error('当前素材库已存在相同内容')
        }

        const itemType = materialItemType(text, imageNames.length)
        const title = materialTitleFromNames(payload.title, text, imageNames)
        const value = text || imageNames.join('\n')
        const removedAssets = existingAssets.filter(
          (asset) => !keepAssetIds.includes(Number(asset.id)),
        )
        const writtenPaths = []

        await conn.beginTransaction()
        let committed = false
        try {
          if (await mutationRequestAlreadyApplied(conn, {
            requestId,
            commandName: 'update_complex_item',
            requestHash,
          })) {
            await conn.commit()
            committed = true
            return {
              message: '复杂素材更新请求已处理',
              revision: before[0]?.revision,
              data: await appData(groupId),
            }
          }
          await updateSortOrderById(conn, {
            table: 'material_assets',
            ids: keptAssets.map((asset) => asset.id),
            scopeColumn: 'item_id',
            scopeValue: id,
          })
          // 中文注释：保留图已批量重排，新图从保留图之后继续编号。
          let sortOrder = keptAssets.length

          for (const image of newImages) {
            const asset = await saveMaterialAsset(id, image, sortOrder)
            writtenPaths.push(...assetStoredPaths(asset))
            await conn.execute(
              `INSERT INTO material_assets
                (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
                 source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              materialAssetInsertValues(asset),
            )
            sortOrder += 1
          }

          if (removedAssets.length) {
            const placeholders = removedAssets.map(() => '?').join(',')
            await conn.query(
              `DELETE FROM material_assets WHERE item_id = ? AND id IN (${placeholders})`,
              [id, ...removedAssets.map((asset) => Number(asset.id))],
            )
          }
          const nextTags = updatedContentTags(before[0], title, value)
          const [updateResult] = await conn.execute(
            `UPDATE material_items
             SET item_type = ?, title = ?, value = ?, tags_json = ?, enabled = ?, weight = ?, content_hash = ?,
                 custom_fields_json = ?, revision = revision + 1
             WHERE id = ? AND deleted_at IS NULL${revision ? ' AND revision = ?' : ''}`,
            [itemType, title, value, JSON.stringify(nextTags), enabled, weight, contentHash, JSON.stringify(customFields), id, ...(revision ? [revision] : [])],
          )
          if (!Number(updateResult.affectedRows ?? 0)) {
            const [currentRows] = await conn.execute(
              'SELECT revision FROM material_items WHERE id = ? AND deleted_at IS NULL',
              [id],
            )
            if (!currentRows.length) throw new Error('素材不存在')
            throw revisionConflict('素材', currentRows[0].revision)
          }
          const [currentAssets] = await conn.execute(
            `SELECT file_name, mime_type, file_size, content_hash, sort_order
             FROM material_assets
             WHERE item_id = ?
             ORDER BY sort_order ASC, id ASC`,
            [id],
          )
          await insertMaterialSourceArtifact(conn, id, payload.sourceArtifact, value, currentAssets)
          await syncItemTags(conn, 'material', id, nextTags)
          if (Object.hasOwn(payload, 'customFields')) {
            await applyCustomFieldRelationEdges(conn, id, fieldSchema, customFields).catch((error) => {
              if (!/no such table|doesn't exist|unknown table/i.test(`${error?.message ?? ''}`)) throw error
            })
          }
          const after = await loadMaterialSnapshots(conn, [id])
          await writeDataVersion(conn, 'material_item', id, 'update_complex_item', before[0] ?? null, after[0] ?? null, null, actor, {
            sourceDevice: sourceDeviceLabel(req, payload),
            targetKey: id,
            targetLabel: after[0]?.title ?? after[0]?.value?.slice(0, 80),
          })
          await conn.commit()
          committed = true
        } catch (error) {
          if (!committed) {
            const rolledBack = await conn.rollback().then(() => true, () => false)
            if (rolledBack) await removeMaterialFiles(writtenPaths)
          }
          throw error
        }

        await removeUnreferencedMaterialFiles(conn, removedAssets.flatMap(assetStoredPaths))
        clearMediaRuntimeCaches('material')
        return {
          message: '复杂素材已更新',
          revision: (before[0]?.revision ?? 0) + 1,
          data: await appData(groupId),
        }
      })
    },

    async load_items_for_groups(payload) {
      return withConfiguredConn((conn) => loadItemsForGroups(conn, payload.groupIds, {
        includeDisabled: payload.includeDisabled === true,
      }))
    },

    async load_material_page(payload) {
      const needsIndexSync = Boolean(
        payload.customFieldFilters?.length ||
        payload.customFieldSort?.fieldId ||
        payload.customFieldGroupBy,
      )
      if (needsIndexSync) {
        await withConfiguredConn((conn) => syncMaterialCustomFieldIndex(conn, payload.groupId))
      }
      return withReadConn((conn) => loadMaterialPage(conn, payload, { skipIndexSync: needsIndexSync }))
    },
  }

  const materialMutationCommands = {
    async update_item_custom_fields(payload, req) {
      const id = Number(payload.id)
      const revision = expectedRevision(payload.expectedRevision)
      const requestId = normalizeClientRequestId(payload.requestId)
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const groupId = await itemGroupId(conn, id)
        const fieldSchema = await loadGroupFieldSchema(conn, groupId)
        const customFields = normalizeCustomFieldValues(fieldSchema, payload.customFields, { requireRequired: true })
        const requestHash = requestId
          ? mutationRequestHash({ id, customFields, revision })
          : ''
        const before = await loadMaterialSnapshots(conn, [id])
        await conn.beginTransaction()
        try {
          if (await mutationRequestAlreadyApplied(conn, {
            requestId,
            commandName: 'update_item_custom_fields',
            requestHash,
          })) {
            await conn.commit()
            return {
              message: '自定义字段更新请求已处理',
              revision: before[0]?.revision,
              data: await appData(groupId),
            }
          }
          const [result] = await conn.execute(
            `UPDATE material_items
             SET custom_fields_json = ?, revision = revision + 1
             WHERE id = ? AND deleted_at IS NULL${revision ? ' AND revision = ?' : ''}`,
            [JSON.stringify(customFields), id, ...(revision ? [revision] : [])],
          )
          if (!Number(result.affectedRows ?? 0)) {
            const [currentRows] = await conn.execute(
              'SELECT revision FROM material_items WHERE id = ? AND deleted_at IS NULL',
              [id],
            )
            if (!currentRows.length) throw new Error('素材不存在')
            throw revisionConflict('素材', currentRows[0].revision)
          }
          await applyCustomFieldRelationEdges(conn, id, fieldSchema, customFields).catch((error) => {
            if (!/no such table|doesn't exist|unknown table/i.test(`${error?.message ?? ''}`)) throw error
          })
          const after = await loadMaterialSnapshots(conn, [id])
          await writeDataVersion(conn, 'material_item', id, 'update_item_custom_fields', before[0] ?? null, after[0] ?? null, null, actor)
          await conn.commit()
          return {
            message: '自定义字段已更新',
            revision: after[0]?.revision,
            data: await appData(groupId),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async update_item(payload, req) {
      const id = Number(payload.id)
      const value = sourceArtifactPreferredCanonicalText(payload.sourceArtifact, payload.value ?? '')
      if (!value.trim()) throw new Error('素材内容不能为空')
      const enabled = payload.enabled ? 1 : 0
      const weight = normalizedWeight(payload.weight ?? 1)
      const revision = expectedRevision(payload.expectedRevision)
      const requestId = normalizeClientRequestId(payload.requestId)
      const requestHash = requestId
        ? mutationRequestHash({ id, value, enabled, weight, revision })
        : ''
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const groupId = await itemGroupId(conn, id)
        const before = await loadMaterialSnapshots(conn, [id])
        await conn.beginTransaction()
        try {
          if (await mutationRequestAlreadyApplied(conn, {
            requestId,
            commandName: 'update_item',
            requestHash,
          })) {
            await conn.commit()
            return {
              message: '素材更新请求已处理',
              revision: before[0]?.revision,
              data: await appData(groupId),
            }
          }
          const nextTags = updatedContentTags(before[0], before[0]?.title ?? '', value)
          const [result] = await conn.execute(
            `UPDATE material_items
             SET value = ?, tags_json = ?, enabled = ?, weight = ?,
                 content_hash = CASE WHEN item_type = 'text' THEN SHA2(CONCAT('text:', ?), 256) ELSE content_hash END,
                 revision = revision + 1
             WHERE id = ? AND deleted_at IS NULL${revision ? ' AND revision = ?' : ''}`,
            [value, JSON.stringify(nextTags), enabled, weight, value, id, ...(revision ? [revision] : [])],
          )
          if (!Number(result.affectedRows ?? 0)) {
            const [currentRows] = await conn.execute(
              'SELECT revision FROM material_items WHERE id = ? AND deleted_at IS NULL',
              [id],
            )
            if (!currentRows.length) throw new Error('素材不存在')
            throw revisionConflict('素材', currentRows[0].revision)
          }
          await syncItemTags(conn, 'material', id, nextTags)
          await insertMaterialSourceArtifact(conn, id, payload.sourceArtifact, value)
          const after = await loadMaterialSnapshots(conn, [id])
          await writeDataVersion(conn, 'material_item', id, 'update_item', before[0] ?? null, after[0] ?? null, null, actor, {
            sourceDevice: sourceDeviceLabel(req, payload),
            targetKey: id,
            targetLabel: after[0]?.title ?? after[0]?.value?.slice(0, 80),
          })
          await conn.commit()
          return {
            message: '素材已更新',
            revision: after[0]?.revision,
            data: await appData(groupId),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async delete_item(payload, req) {
      const id = Number(payload.id)
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const groupId = await itemGroupId(conn, id)
        const before = await loadMaterialSnapshots(conn, [id])
        await conn.beginTransaction()
        try {
          const count = await softDeleteRows(conn, 'material_items', [id], actor)
          if (!count) throw new Error('素材不存在')
          await writeOperationJournal(conn, {
            action: 'delete_item',
            targetType: 'material_item',
            actorLabel: actor,
            summary: '删除素材',
            before: { itemIds: [id], items: before },
            after: { deletedAt: new Date().toISOString() },
          })
          await writeDataVersion(conn, 'material_item', id, 'delete_item', before[0] ?? null, { deleted: true }, null, actor, {
            sourceDevice: sourceDeviceLabel(req, payload),
            targetKey: id,
            targetLabel: before[0]?.title ?? before[0]?.value?.slice(0, 80),
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: '素材已移入回收站',
          data: await appData(groupId),
        }
      })
    },

    async batch_update_items(payload) {
      const ids = [...new Set((payload.ids ?? []).map(Number).filter((id) => id > 0))]
      if (!ids.length) throw new Error('请先选择素材')
      return withConfiguredConn(async (conn) => {
        const placeholders = ids.map(() => '?').join(',')
        const groupId = Number(payload.groupId)
        const hasGroupId = Number.isFinite(groupId) && groupId > 0
        const [result] = await conn.query(
          `UPDATE material_items
           SET enabled = ?, revision = revision + 1
           WHERE id IN (${placeholders}) AND deleted_at IS NULL${hasGroupId ? ' AND group_id = ?' : ''}`,
          hasGroupId
            ? [payload.enabled ? 1 : 0, ...ids, groupId]
            : [payload.enabled ? 1 : 0, ...ids],
        )
        return {
          message: `已${payload.enabled ? '启用' : '停用'} ${Number(result.affectedRows ?? 0)} 条素材`,
          data: await appData(payload.groupId ?? null),
        }
      })
    },

    async batch_replace_items(payload, req) {
      const findText = `${payload.findText ?? ''}`
      const replaceValue = `${payload.replaceText ?? ''}`
      if (!findText) throw new Error('请输入要查找的内容')
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const ids = await selectedMaterialIds(conn, payload.ids, payload.groupId)
        if (!ids.length) throw new Error('请先选择素材')
        const before = await loadMaterialSnapshots(conn, ids)
        const beforeById = new Map(before.map((snapshot) => [snapshot.id, snapshot]))
        let updatedCount
        const changedIds = []
        await conn.beginTransaction()
        try {
          // 中文注释：先在内存里算完全部替换结果，再按批次写库。原先是每条素材 3 次往返
          //（UPDATE + 来源工件 + 标签同步），500 条就是 1500 次 SQL。
          const replacements = []
          for (const item of before) {
            const nextTitle = item.title === null ? null : replaceText(item.title, findText, replaceValue).slice(0, 200)
            const nextValue = replaceText(item.value, findText, replaceValue)
            if (nextTitle === item.title && nextValue === item.value) continue
            replacements.push({
              id: item.id,
              title: nextTitle,
              value: nextValue,
              tags: updatedContentTags(item, nextTitle, nextValue),
            })
          }
          for (let offset = 0; offset < replacements.length; offset += SQL_BATCH_SIZE) {
            const batch = replacements.slice(offset, offset + SQL_BATCH_SIZE)
            const idCases = batch.map(() => 'WHEN ? THEN ?').join(' ')
            // content_hash 仍交给数据库计算，避免 JS 侧另写一套哈希口径与既有行不一致。
            await conn.execute(
              `UPDATE material_items
               SET title = CASE id ${idCases} ELSE title END,
                   value = CASE id ${idCases} ELSE value END,
                   tags_json = CASE id ${idCases} ELSE tags_json END,
                   content_hash = CASE WHEN item_type = 'text'
                     THEN SHA2(CONCAT('text:', CASE id ${idCases} ELSE value END), 256)
                     ELSE content_hash END,
                   revision = revision + 1
               WHERE id IN (${batch.map(() => '?').join(',')}) AND deleted_at IS NULL`,
              [
                ...batch.flatMap((entry) => [entry.id, entry.title]),
                ...batch.flatMap((entry) => [entry.id, entry.value]),
                ...batch.flatMap((entry) => [entry.id, JSON.stringify(entry.tags)]),
                ...batch.flatMap((entry) => [entry.id, entry.value]),
                ...batch.map((entry) => entry.id),
              ],
            )
          }
          await insertMaterialSourceArtifacts(conn, replacements.map((entry) => ({
            itemId: entry.id,
            source: null,
            canonicalText: entry.value,
          })))
          await syncItemTagsBatch(conn, replacements.map((entry) => ({
            targetType: 'material',
            itemId: entry.id,
            tags: entry.tags,
          })))
          changedIds.push(...replacements.map((entry) => entry.id))
          updatedCount = replacements.length
          const after = changedIds.length ? await loadMaterialSnapshots(conn, changedIds) : []
          if (after.length) {
            // 中文注释：版本快照与其他批量写路径共用分片入库，避免 MySQL 逐条往返。
            await writeDataVersions(conn, after.map((item) => ({
              targetType: 'material_item',
              targetId: item.id,
              action: 'batch_replace_items',
              before: beforeById.get(item.id) ?? null,
              after: item,
              operationKey: null,
              actor,
              metadata: {
                sourceDevice: sourceDeviceLabel(req, payload),
                targetKey: item.id,
                targetLabel: item.title ?? item.value?.slice(0, 80),
              },
            })))
          }
          await writeOperationJournal(conn, {
            action: 'batch_replace_items',
            targetType: 'material_item',
            actorLabel: actor,
            summary: `批量替换 ${updatedCount} 条素材`,
            payload: { groupId: payload.groupId ?? null, findText },
            before: { itemIds: ids },
            after: { updatedCount },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: `已替换 ${updatedCount} 条素材`,
          data: await appData(payload.groupId ?? null),
        }
      })
    },

    async batch_update_item_weights(payload, req) {
      const weight = normalizedWeight(payload.weight ?? 1)
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const ids = await selectedMaterialIds(conn, payload.ids, payload.groupId)
        if (!ids.length) throw new Error('请先选择素材')
        const placeholders = ids.map(() => '?').join(',')
        await conn.beginTransaction()
        try {
          const [result] = await conn.query(
            `UPDATE material_items
             SET weight = ?, revision = revision + 1
             WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
            [weight, ...ids],
          )
          await writeOperationJournal(conn, {
            action: 'batch_update_item_weights',
            targetType: 'material_item',
            actorLabel: actor,
            summary: `批量调整权重 ${Number(result.affectedRows ?? 0)} 条素材`,
            payload: { groupId: payload.groupId ?? null, weight },
            before: { itemIds: ids },
            after: { weight, updatedCount: Number(result.affectedRows ?? 0) },
          })
          await conn.commit()
          return {
            message: `已调整 ${Number(result.affectedRows ?? 0)} 条素材权重`,
            data: await appData(payload.groupId ?? null),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async batch_delete_items(payload, req) {
      const ids = uniquePositiveIds(payload.ids)
      if (!ids.length) throw new Error('请先选择素材')
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const placeholders = ids.map(() => '?').join(',')
        const groupId = Number(payload.groupId)
        const hasGroupId = Number.isFinite(groupId) && groupId > 0
        const before = await loadMaterialSnapshots(conn, ids)
        await conn.beginTransaction()
        try {
          const [result] = await conn.query(
            `UPDATE material_items
             SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ?
             WHERE id IN (${placeholders}) AND deleted_at IS NULL${hasGroupId ? ' AND group_id = ?' : ''}`,
            hasGroupId ? [actor, ...ids, groupId] : [actor, ...ids],
          )
          const deletedIds = before
            .filter((item) => ids.includes(item.id) && (!hasGroupId || item.groupId === groupId))
            .map((item) => item.id)
          await writeOperationJournal(conn, {
            action: 'batch_delete_items',
            targetType: 'material_item',
            actorLabel: actor,
            summary: `批量删除 ${Number(result.affectedRows ?? 0)} 条素材`,
            before: { itemIds: deletedIds, items: before },
            after: { deletedAt: new Date().toISOString() },
          })
          await conn.commit()
          return {
            message: `已移入回收站 ${Number(result.affectedRows ?? 0)} 条素材`,
            data: await appData(payload.groupId ?? null),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async move_items(payload, req) {
      const ids = uniquePositiveIds(payload.ids)
      const targetGroupId = Number(payload.targetGroupId)
      if (!ids.length) throw new Error('请先选择素材')
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        if (!(await groupExists(conn, targetGroupId))) throw new Error('目标素材库不存在')
        const placeholders = ids.map(() => '?').join(',')
        const groupId = Number(payload.groupId)
        const hasGroupId = Number.isFinite(groupId) && groupId > 0
        await conn.beginTransaction()
        try {
          const [sourceItemRows] = await conn.query(
            `SELECT id, group_id
             FROM material_items
             WHERE id IN (${placeholders}) AND deleted_at IS NULL${hasGroupId ? ' AND group_id = ?' : ''}`,
            hasGroupId ? [...ids, groupId] : ids,
          )
          if (!sourceItemRows.length) throw new Error('请先选择素材')
          const selectedIds = sourceItemRows.map((row) => Number(row.id))
          const selectedPlaceholders = selectedIds.map(() => '?').join(',')
          const sourceGroupIds = [...new Set(sourceItemRows.map((row) => Number(row.group_id)))]
          await mergeGroupFieldSchema(
            conn,
            targetGroupId,
            sourceGroupIds,
            selectedIds,
          )
          const [result] = await conn.query(
            `UPDATE material_items
             SET group_id = ?, revision = revision + 1
             WHERE id IN (${selectedPlaceholders}) AND deleted_at IS NULL`,
            [targetGroupId, ...selectedIds],
          )
          await syncMaterialGroupTags(conn, targetGroupId)
          for (const sourceGroupId of sourceGroupIds) {
            if (sourceGroupId !== targetGroupId) await syncMaterialGroupTags(conn, sourceGroupId)
          }
          await writeOperationJournal(conn, {
            action: 'move_items',
            targetType: 'material_item',
            actorLabel: actor,
            summary: `移动 ${Number(result.affectedRows ?? 0)} 条素材`,
            payload: { sourceGroupId: hasGroupId ? groupId : null, targetGroupId },
            before: { itemIds: ids },
            after: { targetGroupId, movedCount: Number(result.affectedRows ?? 0) },
          })
          await conn.commit()
          return {
            message: `已移动 ${Number(result.affectedRows ?? 0)} 条素材`,
            data: await appData(payload.groupId ?? null),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async move_items_to_new_group(payload, req) {
      const ids = uniquePositiveIds(payload.ids)
      const name = nonEmptyName(payload.name, '素材库名称')
      if (!ids.length) throw new Error('请先选择素材')
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const selectedIds = await selectedMaterialIds(conn, ids, payload.groupId)
        if (!selectedIds.length) throw new Error('请先选择素材')
        const placeholders = selectedIds.map(() => '?').join(',')
        const sourceGroupId = Number(payload.groupId)
        const [sourceGroups] = Number.isFinite(sourceGroupId) && sourceGroupId > 0
          ? await conn.execute('SELECT category_id, field_schema_json FROM material_groups WHERE id = ? AND deleted_at IS NULL', [sourceGroupId])
          : [[]]
        const categoryId = sourceGroups[0]?.category_id ?? null
        await conn.beginTransaction()
        try {
          const [groupResult] = await conn.execute(
            'INSERT INTO material_groups (name, category_id, field_schema_json) VALUES (?, ?, ?)',
            [name, categoryId, sourceGroups[0]?.field_schema_json ?? null],
          ).catch((error) => {
            throw duplicateGroupNameError(error)
          })
          const targetGroupId = Number(groupResult.insertId)
          const [sourceItemRows] = await conn.query(
            `SELECT group_id FROM material_items WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
            selectedIds,
          )
          await mergeGroupFieldSchema(
            conn,
            targetGroupId,
            [...new Set(sourceItemRows.map((row) => Number(row.group_id)))],
            selectedIds,
          )
          const [result] = await conn.query(
            `UPDATE material_items
             SET group_id = ?, revision = revision + 1
             WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
            [targetGroupId, ...selectedIds],
          )
          await syncMaterialGroupTags(conn, targetGroupId)
          await writeOperationJournal(conn, {
            action: 'move_items_to_new_group',
            targetType: 'material_item',
            actorLabel: actor,
            summary: `移动 ${Number(result.affectedRows ?? 0)} 条素材到新素材库：${name}`,
            payload: { sourceGroupId: payload.groupId ?? null, targetGroupId },
            before: { itemIds: selectedIds },
            after: { targetGroupId, movedCount: Number(result.affectedRows ?? 0) },
          })
          await conn.commit()
          return {
            message: `已移动 ${Number(result.affectedRows ?? 0)} 条素材到 ${name}`,
            data: await appData(targetGroupId),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async update_item_meta(payload, req) {
      const id = Number(payload.id)
      const revision = expectedRevision(payload.expectedRevision)
      const requestId = normalizeClientRequestId(payload.requestId)
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const groupId = await itemGroupId(conn, id)
        const before = await loadMaterialSnapshots(conn, [id])
        const fields = []
        const values = []
        if (Object.hasOwn(payload, 'note')) {
          fields.push('note = ?')
          values.push(`${payload.note ?? ''}`.trim().slice(0, 2000) || null)
        }
        if (Object.hasOwn(payload, 'favorite')) {
          fields.push('favorite = ?')
          values.push(payload.favorite ? 1 : 0)
        }
        if (Object.hasOwn(payload, 'pinned')) {
          fields.push('pinned = ?')
          values.push(payload.pinned ? 1 : 0)
        }
        if (!fields.length) throw new Error('没有可更新的素材信息')
        const requestHash = requestId
          ? mutationRequestHash({ id, fields, values, revision })
          : ''
        await conn.beginTransaction()
        try {
          if (await mutationRequestAlreadyApplied(conn, {
            requestId,
            commandName: 'update_item_meta',
            requestHash,
          })) {
            await conn.commit()
            return {
              message: '素材信息更新请求已处理',
              revision: before[0]?.revision,
              data: await appData(groupId),
            }
          }
          const [result] = await conn.execute(
            `UPDATE material_items
             SET ${fields.join(', ')}, revision = revision + 1
             WHERE id = ? AND deleted_at IS NULL${revision ? ' AND revision = ?' : ''}`,
            [...values, id, ...(revision ? [revision] : [])],
          )
          if (!Number(result.affectedRows ?? 0)) {
            const [currentRows] = await conn.execute(
              'SELECT revision FROM material_items WHERE id = ? AND deleted_at IS NULL',
              [id],
            )
            if (!currentRows.length) throw new Error('素材不存在')
            throw revisionConflict('素材', currentRows[0].revision)
          }
          const after = await loadMaterialSnapshots(conn, [id])
          await writeDataVersion(conn, 'material_item', id, 'update_item_meta', before[0] ?? null, after[0] ?? null, null, actor, {
            sourceDevice: sourceDeviceLabel(req, payload),
            targetKey: id,
            targetLabel: after[0]?.title ?? after[0]?.value?.slice(0, 80),
          })
          await conn.commit()
          return {
            message: '素材信息已更新',
            revision: after[0]?.revision,
            data: await appData(groupId),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async clear_group_items(payload, req) {
      const groupId = Number(payload.groupId)
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        if (!(await groupExists(conn, groupId))) throw new Error('素材库不存在')
        const [itemRows] = await conn.execute(
          'SELECT id FROM material_items WHERE group_id = ? AND deleted_at IS NULL ORDER BY id ASC',
          [groupId],
        )
        const itemIds = itemRows.map((row) => Number(row.id)).filter(Boolean)
        const before = await loadMaterialSnapshots(conn, itemIds)
        await conn.beginTransaction()
        try {
          const count = await softDeleteRows(conn, 'material_items', itemIds, actor)
          await writeOperationJournal(conn, {
            action: 'clear_group_items',
            targetType: 'material_item',
            actorLabel: actor,
            summary: `清空素材库 ${count} 条素材`,
            payload: { groupId },
            before: { itemIds, items: before },
            after: { deletedAt: new Date().toISOString() },
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return {
          message: '素材已移入回收站',
          data: await appData(groupId),
        }
      })
    },
  }

  return {
    ...opsCommands,
    ...materialGroupCommands,
    ...materialCommands,
    ...materialMutationCommands,
  }
}
