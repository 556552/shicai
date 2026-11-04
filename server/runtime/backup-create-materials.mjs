import { formatBytes } from '../utils/numbers.mjs'
import { parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { sha256 } from '../media/assets.mjs'
import { createCustomFieldBackupMapper } from './custom-field-backup.mjs'
import { loadMaterialRelationBackup } from './material-relation-backup.mjs'
import { MAX_BACKUP_ASSET_BYTES, MAX_JSON_BODY_BYTES } from './config.mjs'
import { loadMaterialSourceArtifactBackup, losslessBackupMaterialValue } from './source-artifacts.mjs'
import { backupAssetArchivePath } from './backup-zip.mjs'
import { addBackupZipEntry, createBackupFileReader, createBackupJsonAssetBudget } from './backup-stream.mjs'
import { normalizeGroupDisplayConfig } from './app-data.mjs'

export async function loadBackupMaterialRows(conn, assetMode) {
  const [backupSizeRows] = await conn.query(`
    SELECT COALESCE(SUM(file_size), 0) AS total_bytes
    FROM (
      SELECT file_path, MAX(file_size) AS file_size
      FROM (
        SELECT a.file_path, a.file_size
        FROM material_assets a
        INNER JOIN material_items i ON i.id = a.item_id
        INNER JOIN material_groups g ON g.id = i.group_id
        WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL
        UNION ALL
        SELECT a.thumbnail_path AS file_path, a.thumbnail_size AS file_size
        FROM material_assets a
        INNER JOIN material_items i ON i.id = a.item_id
        INNER JOIN material_groups g ON g.id = i.group_id
        WHERE a.thumbnail_path IS NOT NULL AND i.deleted_at IS NULL AND g.deleted_at IS NULL
        UNION ALL
        SELECT a.file_path, a.file_size
        FROM generation_history_assets a
        INNER JOIN generation_history h ON h.id = a.history_id
        WHERE h.deleted_at IS NULL
        UNION ALL
        SELECT a.thumbnail_path AS file_path, a.thumbnail_size AS file_size
        FROM generation_history_assets a
        INNER JOIN generation_history h ON h.id = a.history_id
        WHERE a.thumbnail_path IS NOT NULL AND h.deleted_at IS NULL
        UNION ALL
        SELECT a.file_path, a.file_size
        FROM background_assets a
        WHERE a.deleted_at IS NULL
        UNION ALL
        SELECT a.thumbnail_path AS file_path, a.thumbnail_size AS file_size
        FROM background_assets a
        WHERE a.thumbnail_path IS NOT NULL AND a.deleted_at IS NULL
      ) asset_files
      GROUP BY file_path
    ) unique_files
  `)
  const estimatedAssetBytes = Number(backupSizeRows[0]?.total_bytes ?? 0)
  const assetByteLimit = assetMode === 'base64'
    ? Math.min(MAX_BACKUP_ASSET_BYTES, Math.floor(MAX_JSON_BODY_BYTES / 2))
    : MAX_BACKUP_ASSET_BYTES
  if (assetMode !== 'omit' && estimatedAssetBytes > assetByteLimit) {
    throw new Error(`图片数据超过 ${formatBytes(assetByteLimit)}，请分批导出素材或先清理不需要的图片`)
  }
  const [categoryRows] = await conn.query('SELECT id, name, parent_id, sort_order, created_at, updated_at FROM material_categories ORDER BY sort_order ASC, id ASC')
  const [groupRows] = await conn.query('SELECT id, name, description, category_id, parent_group_id, content_mode, sort_order, display_config_json, field_schema_json, archived, archived_at, created_at, updated_at FROM material_groups WHERE deleted_at IS NULL ORDER BY id ASC')
  const [itemRows] = await conn.query(
    `SELECT i.id, i.group_id, i.item_type, i.title, i.value, i.tags_json, i.enabled, i.weight, i.content_hash,
       i.note, i.favorite, i.pinned, i.source_meta_json, i.custom_fields_json, i.created_at, i.updated_at
     FROM material_items i
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL
     ORDER BY i.group_id ASC, i.id ASC`,
  )
  const [readingStateRows] = await conn.query(`
    SELECT s.item_id, s.status, s.progress, s.position_offset, s.position_label, s.summary,
      s.review_questions_json, s.insights_hash,
      DATE_FORMAT(s.last_read_at, '%Y-%m-%d %H:%i:%s') AS last_read_at,
      DATE_FORMAT(s.completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at
    FROM material_reading_states s
    INNER JOIN material_items i ON i.id = s.item_id
    INNER JOIN material_groups g ON g.id = i.group_id
    WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL
    ORDER BY s.item_id ASC
  `)
  const [readingAnnotationRows] = await conn.query(`
    SELECT a.item_id, a.annotation_type, a.start_offset, a.end_offset, a.excerpt, a.note, a.color,
      DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(a.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM material_reading_annotations a
    INNER JOIN material_items i ON i.id = a.item_id
    INNER JOIN material_groups g ON g.id = i.group_id
    WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL
    ORDER BY a.item_id ASC, a.start_offset ASC, a.id ASC
  `)
  const [assetRows] = await conn.query(
    `SELECT a.item_id, a.file_name, a.file_path, a.mime_type, a.file_size, a.content_hash,
       a.thumbnail_path, a.thumbnail_mime_type, a.thumbnail_size, a.sort_order
     FROM material_assets a
     INNER JOIN material_items i ON i.id = a.item_id
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL
     ORDER BY a.item_id ASC, a.sort_order ASC, a.id ASC`,
  )
  return { categoryRows, groupRows, itemRows, readingStateRows, readingAnnotationRows, assetRows }
}

export async function prepareBackupMaterials(conn, rows, { assetMode, settings, zipFiles }) {
  const categoryBackupIdById = new Map(
    rows.categoryRows.map((category) => [Number(category.id), `category-${category.id}`]),
  )
  const categories = rows.categoryRows.map((category) => ({
    backupId: categoryBackupIdById.get(Number(category.id)),
    name: category.name,
    parentBackupId: category.parent_id === null
      ? null
      : categoryBackupIdById.get(Number(category.parent_id)) ?? null,
    sortOrder: Number(category.sort_order ?? 0),
    createdAt: category.created_at,
    updatedAt: category.updated_at,
  }))
  const groupBackupIdById = new Map(
    rows.groupRows.map((group) => [Number(group.id), `group-${group.id}`]),
  )
  const customFieldBackup = createCustomFieldBackupMapper(rows.groupRows, rows.itemRows, groupBackupIdById)
  const itemIdToBackupId = customFieldBackup.itemIdToBackupId
  const materialRelationBackup = await loadMaterialRelationBackup(conn, itemIdToBackupId)
  const groupsById = new Map(rows.groupRows.map((group) => {
    return [Number(group.id), {
        backupId: groupBackupIdById.get(Number(group.id)),
        name: group.name,
        description: group.description ?? '', contentMode: group.content_mode ?? 'direct', parentGroupBackupId: group.parent_group_id == null ? null : groupBackupIdById.get(Number(group.parent_group_id)) ?? null,
        categoryBackupId: group.category_id === null
          ? null
          : categoryBackupIdById.get(Number(group.category_id)) ?? null,
        sortOrder: Number(group.sort_order ?? 0),
        archived: Number(group.archived ?? 0) !== 0,
        archivedAt: group.archived_at,
        createdAt: group.created_at,
        updatedAt: group.updated_at,
        displayConfig: normalizeGroupDisplayConfig(parseJsonObject(group.display_config_json)),
        fieldSchema: customFieldBackup.schemaForGroup(group.id),
        items: [],
      }]
  }))
  const sourceArtifactBackup = await loadMaterialSourceArtifactBackup(conn, assetMode === 'path' && zipFiles ? {
    addArtifact: (artifactPath, content) => addBackupZipEntry(zipFiles, artifactPath, content),
  } : {})
  const readingStateByItemId = new Map(rows.readingStateRows.map((state) => [Number(state.item_id), state]))
  const readingAnnotationsByItemId = new Map()
  for (const annotation of rows.readingAnnotationRows) {
    const itemId = Number(annotation.item_id)
    const current = readingAnnotationsByItemId.get(itemId) ?? []
    current.push({
      annotationType: annotation.annotation_type,
      startOffset: Number(annotation.start_offset ?? 0),
      endOffset: Number(annotation.end_offset ?? 0),
      excerpt: annotation.excerpt ?? '',
      note: annotation.note ?? '',
      color: annotation.color ?? '',
      createdAt: annotation.created_at,
      updatedAt: annotation.updated_at,
    })
    readingAnnotationsByItemId.set(itemId, current)
  }
  return {
    ...rows,
    categories,
    categoryBackupIdById,
    groupBackupIdById,
    groupsById,
    customFieldBackup,
    itemIdToBackupId,
    materialRelationBackup,
    readingAnnotationsByItemId,
    readingStateByItemId,
    sourceArtifactBackup,
    defaultGroupBackupId: groupBackupIdById.get(Number(settings.defaultGroupId)) ?? null, defaultGroupName: rows.groupRows.find((group) => Number(group.id) === Number(settings.defaultGroupId))?.name ?? null,
  }
}

export function createBackupAssetWriter({ assetMode, zipFiles, warnings, reserveJsonAssetBytes, signal }) {
  let assetBytes = 0
  const reserveJsonBytes = reserveJsonAssetBytes ?? (assetMode === 'base64' ? createBackupJsonAssetBudget(assetMode) : () => undefined)
  const readBackupFile = createBackupFileReader({
    assetMode,
    warnings, signal,
    onBytes: (bytes) => { assetBytes += bytes },
  })
  // ZIP 已归档的文件只保留路径/哈希，不缓存 Buffer；共享图片不会反复读盘。
  const archivedFiles = new Map()
  async function archiveFile(filePath, label, mimeType, storedHash = '') {
    const key = JSON.stringify([filePath, mimeType, storedHash])
    if (archivedFiles.has(key)) return archivedFiles.get(key)
    const content = await readBackupFile(filePath, label)
    if (!content) return null
    const hash = storedHash || sha256(content)
    const archivePath = backupAssetArchivePath({ content_hash: hash, mime_type: mimeType }, content)
    await addBackupZipEntry(zipFiles, archivePath, content)
    const saved = { archivePath, hash, size: content.length }
    archivedFiles.set(key, saved)
    return saved
  }
  const backupAsset = async (asset) => {
    if (assetMode === 'omit') return null
    if (assetMode === 'path') {
      const original = await archiveFile(asset.file_path, asset.file_name, asset.mime_type, `${asset.content_hash ?? ''}`.trim())
      if (!original) return null
      const thumbnail = asset.thumbnail_path
        ? await archiveFile(asset.thumbnail_path, `${asset.file_name} 缩略图`, asset.thumbnail_mime_type)
        : null
      return {
        fileName: asset.file_name, mimeType: asset.mime_type, fileSize: Number(asset.file_size),
        contentHash: original.hash, sortOrder: Number(asset.sort_order), assetPath: original.archivePath,
        ...(thumbnail ? { thumbnailMimeType: asset.thumbnail_mime_type,
          thumbnailSize: Number(asset.thumbnail_size ?? thumbnail.size), thumbnailAssetPath: thumbnail.archivePath } : {}),
      }
    }
    const content = await readBackupFile(asset.file_path, asset.file_name)
    if (!content) return null
    const thumbnailContent = asset.thumbnail_path
      ? await readBackupFile(asset.thumbnail_path, `${asset.file_name} 缩略图`)
      : null
    const contentHash = `${asset.content_hash ?? ''}`.trim() || sha256(content)
    const baseAsset = {
      fileName: asset.file_name,
      mimeType: asset.mime_type,
      fileSize: Number(asset.file_size),
      contentHash,
      sortOrder: Number(asset.sort_order),
    }
    if (thumbnailContent) {
      baseAsset.thumbnailMimeType = asset.thumbnail_mime_type
      baseAsset.thumbnailSize = Number(asset.thumbnail_size ?? thumbnailContent.length)
    }
    // 编码前按真实 Buffer 长度计入每个副本，元数据大小不能掩盖重复引用或陈旧文件大小。
    reserveJsonBytes(Math.ceil(content.length / 3) * 4 + Math.ceil((thumbnailContent?.length ?? 0) / 3) * 4)
    return {
      ...baseAsset,
      dataBase64: content.toString('base64'),
      ...(thumbnailContent ? { thumbnailDataBase64: thumbnailContent.toString('base64') } : {}),
    }
  }
  return { backupAsset, getAssetBytes: () => assetBytes }
}

export async function populateBackupMaterials(prepared, backupAsset) {
  const assetsByItemId = new Map()
  for (const asset of prepared.assetRows) {
    const itemId = Number(asset.item_id)
    const savedAsset = await backupAsset(asset)
    if (!savedAsset) continue
    const current = assetsByItemId.get(itemId) ?? []
    current.push(savedAsset)
    assetsByItemId.set(itemId, current)
  }

  for (const item of prepared.itemRows) {
    const itemId = Number(item.id)
    const readingState = prepared.readingStateByItemId.get(itemId)
    const readingAnnotations = prepared.readingAnnotationsByItemId.get(itemId) ?? []
    const assets = assetsByItemId.get(itemId) ?? []
    const sourceArtifacts = prepared.sourceArtifactBackup.artifactsByItemId.get(itemId) ?? []
    prepared.groupsById.get(Number(item.group_id))?.items.push({
      backupId: prepared.itemIdToBackupId.get(itemId),
      itemType: item.item_type || 'text',
      title: item.title,
      value: losslessBackupMaterialValue(item.value, assets, prepared.sourceArtifactBackup.latestArtifactByItemId.get(itemId)),
      tags: parseJsonStringArray(item.tags_json),
      enabled: Number(item.enabled) !== 0,
      weight: Number(item.weight ?? 1),
      contentHash: item.content_hash,
      createdAt: item.created_at,
      updatedAt: item.updated_at,
      note: item.note ?? null,
      favorite: Number(item.favorite ?? 0) !== 0,
      pinned: Number(item.pinned ?? 0) !== 0,
      sourceMeta: parseJsonObject(item.source_meta_json),
      sourceArtifacts,
      customFields: prepared.customFieldBackup.valuesForItem(item),
      assets,
      ...((readingState || readingAnnotations.length) ? {
        reading: {
          status: readingState?.status ?? 'unread',
          progress: Number(readingState?.progress ?? 0),
          positionOffset: Number(readingState?.position_offset ?? 0),
          positionLabel: readingState?.position_label ?? '',
          summary: readingState?.summary ?? '',
          reviewQuestions: parseJsonStringArray(readingState?.review_questions_json),
          insightsHash: readingState?.insights_hash ?? null,
          lastReadAt: readingState?.last_read_at ?? null,
          completedAt: readingState?.completed_at ?? null,
          annotations: readingAnnotations,
        },
      } : {}),
    })
  }
  return {
    categories: prepared.categories,
    groups: [...prepared.groupsById.values()],
    defaultGroupName: prepared.defaultGroupName, defaultGroupBackupId: prepared.defaultGroupBackupId,
    categoryBackupIdById: prepared.categoryBackupIdById,
    groupBackupIdById: prepared.groupBackupIdById,
    itemIdToBackupId: prepared.itemIdToBackupId,
    ...prepared.materialRelationBackup,
  }
}
