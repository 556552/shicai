import { validateMaterialGroupBackupHierarchy, restoreMaterialGroupBackupParents } from './material-hierarchy-backup.mjs'
import { jsonText } from '../utils/json.mjs'
import { uniqueGroupName } from '../utils/names.mjs'
import { normalizedBackupDateTime } from '../utils/validation.mjs'
import { normalizeCustomFieldValues, normalizeMaterialFieldSchema } from '../../shared/customFields.mjs'
import { restoreCustomFieldValuesFromBackup, restoreFieldSchemaFromBackup } from './custom-field-backup.mjs'
import { restoreMaterialRelationBackup } from './material-relation-backup.mjs'
import { assetStoredPaths, saveMaterialAsset } from '../media/assets.mjs'
import { losslessBackupMaterialValue, restoreMaterialSourceArtifactBackups } from './source-artifacts.mjs'
import { createBatchInserter, updateColumnById } from '../utils/sql-batch.mjs'
import { normalizedWeight } from './backup-data-helpers.mjs'
import { normalizeGroupDisplayConfig } from './app-data.mjs'
import { materialAssetInsertValues, optionalTitle } from './material-helpers.mjs'
import { tagsJsonFromBackup } from './tags.mjs'
import { normalizeMaterialGroupDescription } from '../../shared/materialGroupDescription.mjs'

export async function restoreBackupMaterials(conn, backup, {
  readSourceArtifactJson,
  requireBackupAssetBuffer,
  writtenPaths,
}) {
  const fallback = new Date().toISOString().slice(0, 19).replace('T', ' ')
  const usedNamesByParent = new Map()
  const categoryKeyToId = new Map()
  const groupNameToId = new Map()
  const itemKeyToId = new Map()
  const pendingGroupFieldSchemas = []
  const restoredGroups = []
  const pendingItemCustomFields = []
  const pendingSourceArtifacts = []
  const annotations = createBatchInserter(conn, `INSERT INTO material_reading_annotations
    (item_id, annotation_type, start_offset, end_offset, excerpt, note, color, created_at, updated_at)
   VALUES ?`)
  const groups = backup.groups.length ? backup.groups : [{ name: '默认素材库', items: [] }]

  validateMaterialGroupBackupHierarchy(groups)

  const categories = Array.isArray(backup.categories) ? backup.categories : []
  const restoredCategories = []
  for (const category of categories) {
    const categoryName = `${category.name ?? ''}`.trim() || '未命名分类'
    const [result] = await conn.execute(
      'INSERT INTO material_categories (name, parent_id, sort_order, created_at, updated_at) VALUES (?, NULL, ?, ?, ?)',
      [categoryName, Math.max(0, Math.floor(Number(category.sortOrder ?? 0))),
        normalizedBackupDateTime(category.createdAt) ?? fallback, normalizedBackupDateTime(category.updatedAt) ?? fallback],
    )
    const categoryId = Number(result.insertId)
    if (!categoryKeyToId.has(categoryName)) categoryKeyToId.set(categoryName, categoryId)
    if (category.backupId) categoryKeyToId.set(`${category.backupId}`.trim(), categoryId)
    restoredCategories.push({ category, categoryId })
  }
  const requestedCategoryParents = new Map(restoredCategories.map(({ category, categoryId }) => [
    categoryId,
    category.parentBackupId
      ? (categoryKeyToId.get(`${category.parentBackupId}`.trim()) ?? null)
      : null,
  ]))
  // 在写入外键前校验完整父链，损坏备份不能把分类树恢复成循环结构。
  for (const categoryId of requestedCategoryParents.keys()) {
    const seen = new Set()
    let currentId = categoryId
    while (currentId !== null) {
      if (seen.has(currentId)) throw new Error('备份中的素材分类层级存在循环')
      seen.add(currentId)
      currentId = requestedCategoryParents.get(currentId) ?? null
    }
  }
  for (const [categoryId, parentId] of requestedCategoryParents) {
    if (parentId !== null) {
      await conn.execute('UPDATE material_categories SET parent_id = ?, updated_at = updated_at WHERE id = ?', [parentId, categoryId])
    }
  }

  for (const group of [...groups].sort((left, right) => Number(left.parentGroupBackupId != null) - Number(right.parentGroupBackupId != null))) {
    const parentKey = `${group.parentGroupBackupId ?? ''}`
    const usedNames = usedNamesByParent.get(parentKey) ?? new Set(); usedNamesByParent.set(parentKey, usedNames)
    const parentGroupId = group.parentGroupBackupId == null ? null : groupNameToId.get(`${group.parentGroupBackupId}`)
    const groupName = uniqueGroupName(group.name, usedNames)
    const displayConfig = normalizeGroupDisplayConfig(group.displayConfig)
    const fieldSchema = normalizeMaterialFieldSchema(group.fieldSchema)
    const categoryId = categoryKeyToId.get(`${group.categoryBackupId ?? group.categoryName ?? ''}`.trim()) ?? null
    const [result] = await conn.execute(
      'INSERT INTO material_groups (name, description, category_id, content_mode, parent_group_id, sort_order, display_config_json, field_schema_json, archived, archived_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        groupName,
        normalizeMaterialGroupDescription(group.description) || null,
        categoryId,
        group.contentMode ?? 'direct', parentGroupId,
        Math.max(0, Math.floor(Number(group.sortOrder ?? 0))),
        JSON.stringify(displayConfig),
        JSON.stringify(fieldSchema),
        group.archived ? 1 : 0,
        group.archived ? normalizedBackupDateTime(group.archivedAt) : null,
        normalizedBackupDateTime(group.createdAt) ?? fallback,
        normalizedBackupDateTime(group.updatedAt) ?? fallback,
      ],
    )
    const groupId = Number(result.insertId)
    pendingGroupFieldSchemas.push({ groupId, fieldSchema: group.fieldSchema })
    restoredGroups.push({ group, groupId, categoryId })
    if (!groupNameToId.has(group.name)) groupNameToId.set(group.name, groupId)
    if (!groupNameToId.has(groupName)) groupNameToId.set(groupName, groupId)
    if (group.backupId) groupNameToId.set(`${group.backupId}`.trim(), groupId)

    const items = Array.isArray(group.items) ? group.items : []
    for (const [itemIndex, item] of items.entries()) {
      const backupAssets = Array.isArray(item.assets) ? item.assets : []
      const value = losslessBackupMaterialValue(item.value, backupAssets)
      if (!value && !backupAssets.length && backup.includesMedia !== false) continue // 不含媒体的备份仍保留条目元数据。

      const itemType = `${item.itemType ?? 'text'}`.trim() || 'text'
      const [itemResult] = await conn.execute(
        `INSERT INTO material_items
          (group_id, item_type, title, value, tags_json, enabled, weight, content_hash,
           note, favorite, pinned, source_meta_json, custom_fields_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          groupId,
          itemType,
          optionalTitle(item.title),
          value,
          tagsJsonFromBackup(item.tags, item.title, value),
          item.enabled === false ? 0 : 1,
          normalizedWeight(item.weight ?? 1),
          `${item.contentHash ?? ''}`.trim() || null,
          `${item.note ?? ''}`.trim().slice(0, 2000) || null,
          item.favorite ? 1 : 0,
          item.pinned ? 1 : 0,
          jsonText(item.sourceMeta),
          JSON.stringify(normalizeCustomFieldValues(fieldSchema, item.customFields)),
          normalizedBackupDateTime(item.createdAt) ?? fallback,
          normalizedBackupDateTime(item.updatedAt) ?? fallback,
        ],
      )
      const itemId = Number(itemResult.insertId)
      const backupId = `${item.backupId ?? `legacy-${group.name}-${itemIndex}`}`.trim()
      itemKeyToId.set(backupId, itemId)
      pendingItemCustomFields.push({ itemId, groupId, customFields: item.customFields })

      const reading = item.reading && typeof item.reading === 'object' && !Array.isArray(item.reading)
        ? item.reading
        : null
      if (reading) {
        const status = ['unread', 'reading', 'read'].includes(reading.status) ? reading.status : 'unread'
        const progress = Math.max(0, Math.min(1, Number(reading.progress) || 0))
        await conn.execute(
          `INSERT INTO material_reading_states
             (item_id, status, progress, position_offset, position_label, summary,
              review_questions_json, insights_hash, last_read_at, completed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            itemId,
            status,
            progress,
            Math.max(0, Math.floor(Number(reading.positionOffset) || 0)),
            `${reading.positionLabel ?? ''}`.trim().slice(0, 200) || null,
            `${reading.summary ?? ''}`.trim() || null,
            JSON.stringify((Array.isArray(reading.reviewQuestions) ? reading.reviewQuestions : [])
              .map((question) => `${question}`.trim()).filter(Boolean).slice(0, 20)),
            `${reading.insightsHash ?? ''}`.trim().slice(0, 64) || null,
            normalizedBackupDateTime(reading.lastReadAt),
            status === 'read' ? normalizedBackupDateTime(reading.completedAt) : null,
          ],
        )
        for (const annotation of (Array.isArray(reading.annotations) ? reading.annotations : []).slice(0, 20_000)) {
          const annotationType = ['highlight', 'note', 'bookmark'].includes(annotation?.annotationType)
            ? annotation.annotationType
            : 'highlight'
          const startOffset = Math.min(value.length, Math.max(0, Math.floor(Number(annotation?.startOffset) || 0)))
          const endOffset = annotationType === 'bookmark'
            ? startOffset
            : Math.min(value.length, Math.max(startOffset, Math.floor(Number(annotation?.endOffset) || startOffset)))
          await annotations.add([
              itemId,
              annotationType,
              startOffset,
              endOffset,
              annotationType === 'bookmark' ? null : value.slice(startOffset, endOffset),
              `${annotation?.note ?? ''}`.trim().slice(0, 10_000) || null,
              `${annotation?.color ?? ''}`.trim().slice(0, 20) || null,
              normalizedBackupDateTime(annotation?.createdAt) ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
              normalizedBackupDateTime(annotation?.updatedAt) ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
          ])
        }
      }

      for (const [assetIndex, asset] of backupAssets.entries()) {
        const restoredAsset = await requireBackupAssetBuffer(asset)
        const savedAsset = await saveMaterialAsset(
          itemId,
          restoredAsset.image,
          Number.isFinite(Number(asset.sortOrder)) ? Number(asset.sortOrder) : assetIndex,
        )
        writtenPaths.push(...assetStoredPaths(savedAsset))
        await conn.execute(
          `INSERT INTO material_assets
            (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
             source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          materialAssetInsertValues(savedAsset),
        )
      }
      pendingSourceArtifacts.push({ itemId, sourceArtifacts: item.sourceArtifacts, canonicalText: value })
    }
  }

  await restoreMaterialGroupBackupParents(conn, restoredGroups, groupNameToId)

  await annotations.flush()
  await restoreMaterialSourceArtifactBackups(conn, pendingSourceArtifacts, { readArtifactJson: readSourceArtifactJson })

  const restoredFieldSchemas = new Map()
  for (const pending of pendingGroupFieldSchemas) {
    const restored = restoreFieldSchemaFromBackup(pending.fieldSchema, groupNameToId)
    restoredFieldSchemas.set(pending.groupId, restored)
    await conn.execute('UPDATE material_groups SET field_schema_json = ?, updated_at = updated_at WHERE id = ?', [JSON.stringify(restored), pending.groupId])
  }
  // 全部素材 ID 就绪后一次映射跨库关系字段，按批写回并保留备份时间戳。
  await updateColumnById(conn, {
    table: 'material_items',
    column: 'custom_fields_json',
    preserveUpdatedAt: true,
    entries: pendingItemCustomFields.map((pending) => {
      const schema = restoredFieldSchemas.get(pending.groupId) ?? normalizeMaterialFieldSchema({})
      return [pending.itemId, JSON.stringify(restoreCustomFieldValuesFromBackup(pending.customFields, schema, itemKeyToId))]
    }),
  })

  await restoreMaterialRelationBackup(conn, backup, {
    itemKeyToId,
    pendingItemCustomFields,
    restoredFieldSchemas,
  })

  await conn.query(
    "UPDATE material_items SET content_hash = SHA2(CONCAT('text:', value), 256), updated_at = updated_at WHERE item_type = 'text' AND (content_hash IS NULL OR content_hash = '')",
  )
  return { categoryKeyToId, groupNameToId, itemKeyToId }
}
