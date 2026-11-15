import { normalizeMaterialGroupMode } from '../../shared/materialHierarchy.mjs'
import { loadMaterialGroupSubtree, restoreMaterialGroupTree, validateMaterialGroupParent } from './material-hierarchy.mjs'
import { parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { assertQuoteValueFits } from '../utils/quote-values.mjs'
import { insertMaterialSourceArtifact } from './source-artifacts.mjs'
import { updateColumnById, updateSortOrderById, SQL_BATCH_SIZE } from '../utils/sql-batch.mjs'
import { normalizeMaterialGroupDescription } from '../../shared/materialGroupDescription.mjs'

export const OBJECT_VERSION_TARGET_TYPES = Object.freeze([
  'material_item',
  'material_group',
  'quote_item',
  'auto_tag_rule',
  'display_config',
  'config_template',
  'automation_task',
])

const OBJECT_VERSION_TARGET_SET = new Set(OBJECT_VERSION_TARGET_TYPES)
const IGNORED_DIFF_FIELDS = new Set(['createdAt', 'updatedAt', 'revision'])
const FIELD_LABELS = {
  algorithmVariant: '算法版本',
  archived: '归档状态',
  backupIncludeMedia: '包含媒体',
  backupPreviewBeforeRestore: '恢复前预览',
  backupRetentionCount: '备份保留数',
  categoryId: '所属分类',
  parentGroupId: '所属素材库',
  contentMode: '素材库形式',
  config: '配置',
  defaultMode: '默认展示模式',
  description: '说明',
  directoryPath: '监听目录',
  directoryTargetGroupId: '导入目标素材库',
  displayConfig: '展示配置',
  enabled: '启用状态',
  fieldLabels: '字段标签',
  fieldMappings: '字段映射',
  generationAllowRepeat: '允许重复',
  generationCount: '生成数量',
  generationTargetGroupId: '生成目标素材库',
  groupId: '所属库',
  historyRetentionDays: '历史保留天数',
  intervalMinutes: '执行间隔',
  itemType: '素材类型',
  kind: '任务类型',
  markdown: 'Markdown 配置',
  matchMode: '匹配方式',
  maxRetries: '最大重试次数',
  name: '名称',
  note: '备注',
  outlineMode: '目录显示模式',
  pattern: '匹配内容',
  pinned: '置顶',
  preferReaderForLongText: '长文本阅读模式',
  presetId: '展示预设',
  priority: '优先级',
  reader: '阅读配置',
  showOutline: '显示正文目录',
  sortOrder: '排序',
  sourceGroupId: '来源素材库',
  sourceType: '来源类型',
  tags: '标签',
  targetTags: '目标标签',
  templateType: '模板类型',
  templates: '展示模板',
  title: '标题',
  value: '内容',
  weight: '权重',
}

function dateValue(row, key) {
  return row?.[key] ?? null
}

function jsonValue(value, fallback = {}) {
  if (value === null || value === undefined || value === '') return fallback
  if (typeof value === 'object') return value
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

function targetIdValue(value) {
  const id = Number(value)
  return Number.isSafeInteger(id) && id >= 0 ? id : 0
}

function automationSnapshot(row) {
  if (!row) return null
  const config = parseJsonObject(row.config_json) ?? {}
  return {
    kind: `${row.kind}`,
    enabled: Number(row.enabled ?? 0) !== 0,
    intervalMinutes: Number(row.interval_minutes ?? 0),
    maxRetries: Number(row.max_retries ?? 0),
    ...config,
  }
}

function materialGroupVersionSnapshot(row) {
  return {
    id: Number(row.id),
    name: row.name,
    description: row.description ?? '',
    categoryId: row.category_id === null ? null : Number(row.category_id),
    parentGroupId: row.parent_group_id == null ? null : Number(row.parent_group_id),
    contentMode: normalizeMaterialGroupMode(row.content_mode),
    sortOrder: Number(row.sort_order ?? 0),
    archived: Number(row.archived ?? 0) !== 0,
    archivedAt: dateValue(row, 'archived_at'),
    deletedAt: dateValue(row, 'deleted_at'),
    createdAt: dateValue(row, 'created_at'),
    updatedAt: dateValue(row, 'updated_at'),
  }
}

// 批量快照沿用单对象字段映射，分类整理不再逐库读取前后版本。
export async function loadMaterialGroupVersionSnapshots(conn, ids) {
  const snapshots = []
  for (let offset = 0; offset < ids.length; offset += SQL_BATCH_SIZE) {
    const batch = ids.slice(offset, offset + SQL_BATCH_SIZE)
    const [rows] = await conn.query(
      `SELECT id, name, description, category_id, parent_group_id, content_mode, sort_order, archived,
        DATE_FORMAT(archived_at, '%Y-%m-%d %H:%i:%s') AS archived_at,
        DATE_FORMAT(deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at,
        DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
        DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
       FROM material_groups WHERE id IN (${batch.map(() => '?').join(',')})`, batch,
    )
    snapshots.push(...rows.map(materialGroupVersionSnapshot))
  }
  const byId = new Map(snapshots.map((snapshot) => [snapshot.id, snapshot]))
  return ids.map((id) => byId.get(Number(id))).filter(Boolean)
}

export async function loadObjectVersionSnapshot(conn, targetType, targetId, targetKey = '') {
  if (!OBJECT_VERSION_TARGET_SET.has(targetType)) return null
  const id = targetIdValue(targetId)
  if (targetType === 'material_item') {
    const [rows] = await conn.execute(
      `SELECT i.id, i.group_id, g.name AS group_name, i.item_type, i.title, i.value, i.tags_json,
         i.enabled, i.weight, i.content_hash, i.note, i.favorite, i.pinned, i.source_meta_json,
         DATE_FORMAT(i.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at,
         DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
         DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
       FROM material_items i
       LEFT JOIN material_groups g ON g.id = i.group_id
       WHERE i.id = ? LIMIT 1`,
      [id],
    )
    if (!rows.length) return null
    const row = rows[0]
    const [assets] = await conn.execute(
      `SELECT id, item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
         source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order,
         DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
       FROM material_assets WHERE item_id = ? ORDER BY sort_order ASC, id ASC`,
      [id],
    )
    return {
      id,
      groupId: Number(row.group_id),
      groupName: row.group_name ?? null,
      itemType: row.item_type || 'text',
      title: row.title ?? null,
      value: `${row.value ?? ''}`,
      tags: parseJsonStringArray(row.tags_json),
      enabled: Number(row.enabled) !== 0,
      weight: Number(row.weight ?? 1),
      contentHash: row.content_hash ?? null,
      note: row.note ?? null,
      favorite: Number(row.favorite ?? 0) !== 0,
      pinned: Number(row.pinned ?? 0) !== 0,
      sourceMeta: parseJsonObject(row.source_meta_json),
      deletedAt: dateValue(row, 'deleted_at'),
      createdAt: dateValue(row, 'created_at'),
      updatedAt: dateValue(row, 'updated_at'),
      assets: assets.map((asset) => ({
        id: Number(asset.id),
        itemId: Number(asset.item_id),
        assetType: asset.asset_type,
        fileName: asset.file_name,
        filePath: asset.file_path,
        mimeType: asset.mime_type,
        fileSize: Number(asset.file_size ?? 0),
        contentHash: asset.content_hash ?? null,
        sourceMeta: parseJsonObject(asset.source_meta_json),
        thumbnailPath: asset.thumbnail_path ?? null,
        thumbnailMimeType: asset.thumbnail_mime_type ?? null,
        thumbnailSize: Number(asset.thumbnail_size ?? 0),
        sortOrder: Number(asset.sort_order ?? 0),
        createdAt: dateValue(asset, 'created_at'),
      })),
    }
  }
  if (targetType === 'material_group' || targetType === 'display_config') {
    const [rows] = await conn.execute(
      `SELECT g.id, g.name, g.description, g.category_id, g.parent_group_id, g.content_mode, g.sort_order, g.display_config_json, g.archived,
         DATE_FORMAT(g.archived_at, '%Y-%m-%d %H:%i:%s') AS archived_at,
         DATE_FORMAT(g.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at,
         DATE_FORMAT(g.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
         DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
       FROM material_groups g WHERE g.id = ? LIMIT 1`,
      [id],
    )
    if (!rows.length) return null
    const row = rows[0]
    const displayConfig = parseJsonObject(row.display_config_json) ?? {}
    if (targetType === 'display_config') {
      return {
        id,
        groupId: id,
        groupName: row.name,
        displayConfig,
        updatedAt: dateValue(row, 'updated_at'),
      }
    }
    return materialGroupVersionSnapshot(row)
  }
  if (targetType === 'quote_item') {
    const [rows] = await conn.execute(
      `SELECT q.id, q.revision, q.group_id, g.name AS group_name, q.value, q.tags_json, q.enabled, q.weight, q.pinned,
         DATE_FORMAT(q.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at,
         DATE_FORMAT(q.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
         DATE_FORMAT(q.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
       FROM quote_items q
       LEFT JOIN quote_groups g ON g.id = q.group_id
       WHERE q.id = ? LIMIT 1`,
      [id],
    )
    if (!rows.length) return null
    const row = rows[0]
    return {
      id,
      revision: Math.max(1, Number(row.revision) || 1),
      groupId: Number(row.group_id),
      groupName: row.group_name ?? null,
      value: `${row.value ?? ''}`,
      tags: parseJsonStringArray(row.tags_json),
      enabled: Number(row.enabled) !== 0,
      weight: Number(row.weight ?? 1),
      pinned: Number(row.pinned ?? 0) !== 0,
      deletedAt: dateValue(row, 'deleted_at'),
      createdAt: dateValue(row, 'created_at'),
      updatedAt: dateValue(row, 'updated_at'),
    }
  }
  if (targetType === 'auto_tag_rule') {
    const [rows] = await conn.execute(
      `SELECT id, name, source_type, match_mode, pattern, target_tags_json, enabled, priority,
         DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
         DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
       FROM auto_tag_rules WHERE id = ? LIMIT 1`,
      [id],
    )
    if (!rows.length) return null
    const row = rows[0]
    return {
      id,
      name: row.name,
      sourceType: row.source_type,
      matchMode: row.match_mode,
      pattern: row.pattern ?? '',
      targetTags: parseJsonStringArray(row.target_tags_json),
      enabled: Number(row.enabled ?? 0) !== 0,
      priority: Number(row.priority ?? 100),
      createdAt: dateValue(row, 'created_at'),
      updatedAt: dateValue(row, 'updated_at'),
    }
  }
  if (targetType === 'config_template') {
    const [rows] = await conn.execute(
      `SELECT id, template_type, name, description, config_json, source_group_id,
         DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
         DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
       FROM config_templates WHERE id = ? LIMIT 1`,
      [id],
    )
    if (!rows.length) return null
    const row = rows[0]
    return {
      id,
      templateType: row.template_type,
      name: row.name,
      description: row.description ?? null,
      config: parseJsonObject(row.config_json) ?? {},
      sourceGroupId: row.source_group_id === null ? null : Number(row.source_group_id),
      createdAt: dateValue(row, 'created_at'),
      updatedAt: dateValue(row, 'updated_at'),
    }
  }
  const kind = `${targetKey ?? ''}`.trim()
  if (!kind) return null
  const [rows] = await conn.execute(
    'SELECT kind, enabled, interval_minutes, max_retries, config_json FROM automation_tasks WHERE kind = ? LIMIT 1',
    [kind],
  )
  return automationSnapshot(rows[0])
}

function comparable(value) {
  if (Array.isArray(value)) return value.map(comparable)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !IGNORED_DIFF_FIELDS.has(key))
    .map(([key, entry]) => [key, comparable(entry)]))
}

function sameValue(left, right) {
  return JSON.stringify(comparable(left)) === JSON.stringify(comparable(right))
}

function fieldLabel(path) {
  const key = path.split('.').at(-1) ?? path
  return FIELD_LABELS[key] ?? key
}

function fieldDiff(before, after, path = '', output = []) {
  if (sameValue(before, after) || output.length >= 120) return output
  const beforeObject = before && typeof before === 'object' && !Array.isArray(before)
  const afterObject = after && typeof after === 'object' && !Array.isArray(after)
  if (beforeObject && afterObject) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
    for (const key of keys) {
      if (IGNORED_DIFF_FIELDS.has(key)) continue
      fieldDiff(before[key], after[key], path ? `${path}.${key}` : key, output)
      if (output.length >= 120) break
    }
    return output
  }
  output.push({
    path: path || 'value',
    label: fieldLabel(path || 'value'),
    before: before ?? null,
    after: after ?? null,
  })
  return output
}

function inferredTargetLabel(targetType, targetId, targetKey, before, after, storedLabel) {
  if (storedLabel) return storedLabel
  const snapshot = after && typeof after === 'object' ? after : before
  const label = snapshot?.name ?? snapshot?.title ?? snapshot?.groupName ?? snapshot?.value ?? snapshot?.kind
  if (label !== null && label !== undefined && `${label}`.trim()) return `${label}`.trim().slice(0, 160)
  return targetType === 'automation_task' ? targetKey : `#${targetId}`
}

// 旧版本可能没有 target_label，只投影短标签，列表仍无需传输完整快照。
function snapshotLabelProjection(column) {
  const labels = ['name', 'title', 'groupName', 'value', 'kind'].map((key) =>
    `CASE WHEN LOWER(JSON_TYPE(${column} -> '$.${key}')) = 'null' THEN NULL ELSE ${column} ->> '$.${key}' END`)
  return `SUBSTR(TRIM(COALESCE(${labels.join(', ')})), 1, 160)`
}

export async function loadObjectVersions(conn, payload = {}) {
  const includeChanges = payload.includeChanges !== false
  const targetType = OBJECT_VERSION_TARGET_SET.has(payload.targetType) ? payload.targetType : ''
  const targetKey = `${payload.targetKey ?? ''}`.trim().slice(0, 160)
  const searchTerm = `${payload.searchTerm ?? ''}`.trim().toLowerCase().slice(0, 120)
  const limit = Math.min(300, Math.max(1, Math.floor(Number(payload.limit) || 160)))
  const where = [`target_type IN (${OBJECT_VERSION_TARGET_TYPES.map(() => '?').join(',')})`]
  const params = [...OBJECT_VERSION_TARGET_TYPES]
  if (payload.versionId) {
    where.push('id = ?')
    params.push(Number(payload.versionId))
  }
  if (targetType) {
    where.push('target_type = ?')
    params.push(targetType)
  }
  if (targetKey) {
    where.push("COALESCE(target_key, CAST(target_id AS CHAR)) = ?")
    params.push(targetKey)
  }
  if (searchTerm) {
    const pattern = `%${searchTerm.replace(/[\\%_]/g, (value) => `\\${value}`)}%`
    where.push(`(
      LOWER(COALESCE(target_label, '')) LIKE ? ESCAPE '\\\\'
      OR LOWER(COALESCE(actor_label, '')) LIKE ? ESCAPE '\\\\'
      OR LOWER(COALESCE(source_device, '')) LIKE ? ESCAPE '\\\\'
      OR LOWER(action) LIKE ? ESCAPE '\\\\'
    )`)
    params.push(pattern, pattern, pattern, pattern)
  }
  const [rows] = await conn.query(
    `SELECT id, target_type, target_id, target_key, target_label, action, operation_key, actor_label,
       source_device, ${includeChanges ? 'before_json, after_json' : `
         CASE WHEN JSON_VALID(before_json) THEN LOWER(JSON_TYPE(before_json)) = 'object' ELSE 0 END AS can_restore,
         CASE WHEN target_label IS NOT NULL AND target_label <> '' THEN NULL
           WHEN JSON_VALID(after_json) AND LOWER(JSON_TYPE(after_json)) IN ('object', 'array') THEN ${snapshotLabelProjection('after_json')}
           WHEN JSON_VALID(before_json) THEN ${snapshotLabelProjection('before_json')}
           ELSE NULL END AS inferred_label`},
       DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
     FROM data_versions
     WHERE ${where.join(' AND ')}
     ORDER BY created_at DESC, id DESC
     LIMIT ${limit}`,
    params,
  )
  return rows.map((row) => {
    const before = jsonValue(row.before_json, null)
    const after = jsonValue(row.after_json, null)
    const rowTargetKey = `${row.target_key ?? row.target_id ?? ''}`
    return {
      id: Number(row.id),
      targetType: row.target_type,
      targetId: Number(row.target_id),
      targetKey: rowTargetKey,
      targetLabel: inferredTargetLabel(row.target_type, row.target_id, rowTargetKey, before, after, row.target_label || (includeChanges ? null : row.inferred_label)),
      action: row.action,
      operationKey: row.operation_key ?? null,
      actorLabel: row.actor_label ?? null,
      sourceDevice: row.source_device ?? null,
      changes: includeChanges ? fieldDiff(before, after) : [],
      changesLoaded: includeChanges,
      canRestore: !includeChanges ? Boolean(Number(row.can_restore)) : Boolean(before && typeof before === 'object' && !Array.isArray(before)),
      createdAt: row.created_at,
    }
  })
}

async function restoreMaterialSnapshot(conn, targetId, snapshot, services) {
  const restoreAssetIds = (snapshot.assets ?? []).map((asset) => Number(asset.id)).filter(Boolean)
  const [assets] = await conn.execute(
    'SELECT id, file_path, thumbnail_path FROM material_assets WHERE item_id = ? ORDER BY sort_order ASC, id ASC',
    [targetId],
  )
  const existingIds = new Set(assets.map((asset) => Number(asset.id)))
  const missingCount = restoreAssetIds.filter((assetId) => !existingIds.has(assetId)).length
  if (missingCount) throw new Error(`旧版本引用的 ${missingCount} 张图片已不存在，不能安全恢复`)
  const removedAssets = assets.filter((asset) => !restoreAssetIds.includes(Number(asset.id)))
  const tags = services.normalizeTags(snapshot.tags ?? [])
  const value = `${snapshot.value ?? ''}`
  if (!value.trim() && !restoreAssetIds.length) throw new Error('旧版本没有可恢复内容')
  await conn.execute('SELECT id FROM material_items WHERE id = ? FOR UPDATE', [targetId])
  await conn.execute(
    `UPDATE material_items
     SET group_id = ?, item_type = ?, title = ?, value = ?, tags_json = ?, enabled = ?, weight = ?,
         content_hash = ?, note = ?, favorite = ?, pinned = ?, source_meta_json = ?,
         deleted_at = ?, deleted_by = NULL, revision = revision + 1
     WHERE id = ?`,
    [
      Number(snapshot.groupId),
      `${snapshot.itemType ?? 'text'}`.slice(0, 20),
      snapshot.title ?? null,
      value,
      JSON.stringify(tags),
      snapshot.enabled ? 1 : 0,
      services.normalizedWeight(snapshot.weight ?? 1),
      snapshot.contentHash ?? null,
      `${snapshot.note ?? ''}`.trim().slice(0, 2000) || null,
      snapshot.favorite ? 1 : 0,
      snapshot.pinned ? 1 : 0,
      snapshot.sourceMeta && typeof snapshot.sourceMeta === 'object' && !Array.isArray(snapshot.sourceMeta)
        ? JSON.stringify(snapshot.sourceMeta)
        : null,
      snapshot.deletedAt ?? null,
      targetId,
    ],
  )
  await updateSortOrderById(conn, { table: 'material_assets', ids: restoreAssetIds, scopeColumn: 'item_id', scopeValue: targetId })
  if (removedAssets.length) {
    await conn.query(
      `DELETE FROM material_assets WHERE item_id = ? AND id IN (${removedAssets.map(() => '?').join(',')})`,
      [targetId, ...removedAssets.map((asset) => Number(asset.id))],
    )
  }
  await services.syncItemTags(conn, 'material', targetId, tags)
  return removedAssets
}

export async function restoreObjectVersionSnapshot(conn, version, snapshot, services) {
  const targetType = `${version.target_type}`
  const targetId = targetIdValue(version.target_id)
  const targetKey = `${version.target_key ?? version.target_id ?? ''}`
  if (!OBJECT_VERSION_TARGET_SET.has(targetType)) throw new Error('该对象类型暂不支持恢复')
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) throw new Error('版本快照不完整')
  let removedAssets = []
  if (targetType === 'material_item') {
    if (Number(snapshot.id) !== targetId) throw new Error('版本快照和当前素材不一致')
    removedAssets = await restoreMaterialSnapshot(conn, targetId, snapshot, services)
    const [restoredAssets] = await conn.execute(
      `SELECT file_name, mime_type, file_size, content_hash, sort_order
       FROM material_assets WHERE item_id = ? ORDER BY sort_order ASC, id ASC`,
      [targetId],
    )
    await insertMaterialSourceArtifact(conn, targetId, null, `${snapshot.value ?? ''}`, restoredAssets)
  } else if (targetType === 'material_group') {
    if (Number(snapshot.id) !== targetId) throw new Error('版本快照和当前素材库不一致')
    const [groups] = await conn.execute('SELECT parent_group_id, content_mode, deleted_at, deleted_with_parent_id FROM material_groups WHERE id = ? FOR UPDATE', [targetId])
    const current = groups[0]
    if (!current) throw new Error('素材库不存在')
    const parentId = Object.hasOwn(snapshot, 'parentGroupId') ? snapshot.parentGroupId : current.parent_group_id
    const name = `${snapshot.name ?? ''}`.trim().slice(0, 120)
    const categoryId = parentId == null ? (snapshot.categoryId ?? null) : null
    if (snapshot.contentMode && snapshot.contentMode !== current.content_mode) throw new Error('版本恢复不能隐式更改素材库形式')
    // 版本可能指向已删除的旧父库；在同一事务恢复目标祖先，后续冲突会整体回滚。
    if (!snapshot.deletedAt && parentId != null) await restoreMaterialGroupTree(conn, parentId)
    await validateMaterialGroupParent(conn, parentId, current.content_mode, targetId)
    if (current.deleted_at && !snapshot.deletedAt) {
      // 先接回快照位置再恢复子树，避免连带复活后来移入的无关旧父分支。
      if (parentId !== current.parent_group_id) {
        if (current.deleted_with_parent_id != null) {
          const descendants = await loadMaterialGroupSubtree(conn, targetId, { includeDeleted: true, forUpdate: true, columns: 'g.id, g.deleted_at, g.deleted_with_parent_id' })
          await updateColumnById(conn, { table: 'material_groups', column: 'deleted_with_parent_id', entries: descendants
            .filter((group) => Number(group.id) !== targetId && group.deleted_at && Number(group.deleted_with_parent_id) === Number(current.deleted_with_parent_id))
            .map((group) => [Number(group.id), targetId]) })
        }
      }
      // 尚在回收站时先写入历史名称和位置，避免按后来目录的名称约束误判恢复冲突。
      await conn.execute('UPDATE material_groups SET name = ?, category_id = ?, parent_group_id = ? WHERE id = ?', [name, categoryId, parentId ?? null, targetId])
      await restoreMaterialGroupTree(conn, targetId)
    }
    // 旧版本没有说明字段，不让旧快照意外抹掉后来补充的说明。
    await conn.execute(
      `UPDATE material_groups
       SET name = ?, description = CASE WHEN ? THEN ? ELSE description END,
           category_id = ?, parent_group_id = ?, sort_order = ?, archived = ?, archived_at = ?,
           deleted_at = ?, deleted_by = NULL
       WHERE id = ?`,
      [
        name,
        snapshot.description !== undefined && snapshot.description !== null ? 1 : 0,
        normalizeMaterialGroupDescription(snapshot.description) || null,
        categoryId,
        parentId ?? null,
        Number(snapshot.sortOrder ?? 0),
        snapshot.archived ? 1 : 0,
        snapshot.archivedAt ?? null,
        snapshot.deletedAt ?? null,
        targetId,
      ],
    )
  } else if (targetType === 'display_config') {
    await conn.execute('SELECT id FROM material_groups WHERE id = ? FOR UPDATE', [targetId])
    await conn.execute(
      'UPDATE material_groups SET display_config_json = ? WHERE id = ?',
      [JSON.stringify(services.normalizeGroupDisplayConfig(snapshot.displayConfig)), targetId],
    )
  } else if (targetType === 'quote_item') {
    if (Number(snapshot.id) !== targetId) throw new Error('版本快照和当前语录不一致')
    assertQuoteValueFits(`${snapshot.value ?? ''}`)
    const tags = services.normalizeTags(snapshot.tags ?? [])
    await conn.execute(
      `UPDATE quote_items
       SET group_id = ?, value = ?, tags_json = ?, enabled = ?, weight = ?, pinned = ?,
           deleted_at = ?, deleted_by = NULL, revision = revision + 1
       WHERE id = ?`,
      [
        Number(snapshot.groupId),
        `${snapshot.value ?? ''}`,
        JSON.stringify(tags),
        snapshot.enabled ? 1 : 0,
        services.normalizedWeight(snapshot.weight ?? 1),
        snapshot.pinned ? 1 : 0,
        snapshot.deletedAt ?? null,
        targetId,
      ],
    )
    await services.syncItemTags(conn, 'quote', targetId, tags)
  } else if (targetType === 'auto_tag_rule') {
    const values = [
      `${snapshot.name ?? ''}`.trim().slice(0, 120),
      `${snapshot.sourceType ?? 'all'}`.slice(0, 20),
      `${snapshot.matchMode ?? 'contains'}`.slice(0, 20),
      `${snapshot.pattern ?? ''}`.trim().slice(0, 240) || null,
      JSON.stringify(services.normalizeTags(snapshot.targetTags ?? [])),
      snapshot.enabled ? 1 : 0,
      Number(snapshot.priority ?? 100),
    ]
    const [rows] = await conn.execute('SELECT id FROM auto_tag_rules WHERE id = ? LIMIT 1', [targetId])
    if (rows.length) {
      await conn.execute(
        `UPDATE auto_tag_rules
         SET name = ?, source_type = ?, match_mode = ?, pattern = ?, target_tags_json = ?, enabled = ?, priority = ?
         WHERE id = ?`,
        [...values, targetId],
      )
    } else {
      await conn.execute(
        `INSERT INTO auto_tag_rules
          (id, name, source_type, match_mode, pattern, target_tags_json, enabled, priority)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [targetId, ...values],
      )
    }
  } else if (targetType === 'config_template') {
    const values = [
      `${snapshot.templateType ?? 'random'}`.slice(0, 20),
      `${snapshot.name ?? ''}`.trim().slice(0, 120),
      `${snapshot.description ?? ''}`.trim().slice(0, 500) || null,
      JSON.stringify(snapshot.config && typeof snapshot.config === 'object' ? snapshot.config : {}),
      snapshot.sourceGroupId ?? null,
    ]
    const [rows] = await conn.execute('SELECT id FROM config_templates WHERE id = ? LIMIT 1', [targetId])
    if (rows.length) {
      await conn.execute(
        `UPDATE config_templates
         SET template_type = ?, name = ?, description = ?, config_json = ?, source_group_id = ?
         WHERE id = ?`,
        [...values, targetId],
      )
    } else {
      await conn.execute(
        `INSERT INTO config_templates
          (id, template_type, name, description, config_json, source_group_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [targetId, ...values],
      )
    }
  } else {
    if (`${snapshot.kind ?? ''}` !== targetKey) throw new Error('版本快照和自动化任务不一致')
    const config = Object.fromEntries(Object.entries(snapshot).filter(([key]) =>
      !['kind', 'enabled', 'intervalMinutes', 'maxRetries'].includes(key)))
    await conn.execute(
      `UPDATE automation_tasks
       SET enabled = ?, interval_minutes = ?, max_retries = ?, config_json = ?,
           next_retry_at = NULL, retry_count = 0,
           next_run_at = CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE NULL END
       WHERE kind = ?`,
      [
        snapshot.enabled ? 1 : 0,
        Math.max(0, Number(snapshot.intervalMinutes ?? 0)),
        Math.max(0, Number(snapshot.maxRetries ?? 0)),
        JSON.stringify(config),
        snapshot.enabled ? 1 : 0,
        targetKey,
      ],
    )
  }
  return {
    after: await loadObjectVersionSnapshot(conn, targetType, targetId, targetKey),
    removedAssets,
    targetId,
    targetKey,
    targetType,
  }
}

export function parseObjectVersionSnapshot(value) {
  return jsonValue(value, null)
}