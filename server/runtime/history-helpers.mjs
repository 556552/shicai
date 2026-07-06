import { parseJsonObject } from '../utils/json.mjs'
import { optionalLabel } from '../utils/names.mjs'
import { pageLimit, pageOffset, safeNumber } from '../utils/numbers.mjs'
import { deletedAtSelect, pagedResult, uniquePositiveIds } from './material-helpers.mjs'

const DEFAULT_HISTORY_PAGE_SIZE = 100
const MAX_HISTORY_PAGE_SIZE = 300
// 中文注释：是什么：normalizeHistoryQuery 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeHistoryQuery 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeHistoryQuery(payload = {}) {
  const groupFilter = `${payload.groupFilter ?? 'all'}`.trim() || 'all'
  const selectedGroupId = payload.selectedGroupId === null || payload.selectedGroupId === undefined
    ? null
    : safeNumber(payload.selectedGroupId)
  const date = `${payload.date ?? ''}`.trim()
  const beforeDate = `${payload.beforeDate ?? ''}`.trim()
  return {
    groupFilter,
    selectedGroupId: Number.isFinite(selectedGroupId) ? selectedGroupId : null,
    searchTerm: `${payload.searchTerm ?? ''}`.trim().toLowerCase(),
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
    beforeDate: /^\d{4}-\d{2}-\d{2}$/.test(beforeDate) ? beforeDate : '',
    favoriteOnly: Boolean(payload.favoriteOnly),
    sortMode: `${payload.sortMode ?? 'newest'}`.trim(),
    limit: pageLimit(payload.limit, DEFAULT_HISTORY_PAGE_SIZE, MAX_HISTORY_PAGE_SIZE),
    offset: pageOffset(payload.offset),
  }
}

// 中文注释：是什么：historyLikePattern 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 historyLikePattern 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function historyLikePattern(value) {
  return `%${value.replace(/[\\%_]/g,
    /* 中文注释：是什么：replace 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 replace 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
    (part) => `\\${part}`)}%`
}

// 中文注释：是什么：historyWhereClause 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 historyWhereClause 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function historyWhereClause(filters = {}) {
  const query = normalizeHistoryQuery(filters)
  const conditions = ['h.deleted_at IS NULL']
  const params = []

  if (query.groupFilter === 'current') {
    if (query.selectedGroupId === null) conditions.push('1 = 0')
    else {
      conditions.push('h.group_id = ?')
      params.push(query.selectedGroupId)
    }
  } else if (query.groupFilter === 'mixed') {
    conditions.push('h.source_label IS NOT NULL')
  } else if (query.groupFilter.startsWith('group:')) {
    const groupId = Number(query.groupFilter.slice(6))
    if (Number.isFinite(groupId)) {
      conditions.push('h.group_id = ?')
      params.push(groupId)
    }
  }

  if (query.favoriteOnly) conditions.push('h.favorite = 1')
  if (query.date) {
    conditions.push('DATE(h.created_at) = ?')
    params.push(query.date)
  }
  if (query.beforeDate) {
    conditions.push('DATE(h.created_at) < ?')
    params.push(query.beforeDate)
  }
  if (query.searchTerm) {
    const keyword = historyLikePattern(query.searchTerm)
    conditions.push(`(
      LOWER(COALESCE(h.source_label, g.name, '')) LIKE ? ESCAPE '\\\\'
      OR LOWER(COALESCE(h.result_name, '')) LIKE ? ESCAPE '\\\\'
      OR LOWER(h.result) LIKE ? ESCAPE '\\\\'
      OR LOWER(h.output_format) LIKE ? ESCAPE '\\\\'
    )`)
    params.push(keyword, keyword, keyword, keyword)
  }

  return {
    sql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
    sortMode: query.sortMode,
    limit: query.limit,
    offset: query.offset,
  }
}

// 中文注释：是什么：historyOrderBy 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 historyOrderBy 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function historyOrderBy(sortMode) {
  if (sortMode === 'oldest') return 'h.created_at ASC, h.id ASC'
  if (sortMode === 'count_desc') return 'h.count_requested DESC, h.created_at DESC, h.id DESC'
  if (sortMode === 'length_desc') return 'CHAR_LENGTH(h.result) DESC, h.created_at DESC, h.id DESC'
  return 'h.created_at DESC, h.id DESC'
}

// 中文注释：是什么：mapHistoryRow 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mapHistoryRow 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function mapHistoryRow(row) {
  return {
    id: Number(row.id),
    groupId: row.group_id === null ? null : Number(row.group_id),
    groupName: row.name,
    sourceLabel: row.source_label,
    resultName: row.result_name,
    resultSet: Number(row.result_set ?? 0) !== 0,
    countRequested: Number(row.count_requested),
    allowRepeat: Number(row.allow_repeat) !== 0,
    outputFormat: row.output_format,
    includeIndex: Number(row.include_index) !== 0,
    favorite: Number(row.favorite ?? 0) !== 0,
    ruleSnapshot: parseJsonObject(row.rule_snapshot),
    hasMedia: Number(row.has_media) !== 0,
    resultPreview: row.result_preview,
    resultLength: Number(row.result_length),
    createdAt: row.created_at,
  }
}

// 中文注释：是什么：loadHistory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadHistory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadHistory(conn, filters = {}) {
  const where = historyWhereClause({ ...filters, limit: filters?.limit ?? 200 })
  const [rows] = await conn.query(`
    SELECT
      h.id,
      h.group_id,
      g.name,
      h.source_label,
      h.result_name,
      h.result_set,
      h.count_requested,
      h.allow_repeat,
      h.output_format,
      h.include_index,
      h.favorite,
      h.rule_snapshot,
      EXISTS (
        SELECT 1 FROM generation_history_assets a WHERE a.history_id = h.id
      ) AS has_media,
      CASE
        WHEN CHAR_LENGTH(h.result) > 500 THEN CONCAT(SUBSTRING(h.result, 1, 500), '...')
        ELSE h.result
      END AS result_preview,
      CHAR_LENGTH(h.result) AS result_length,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM generation_history h
    LEFT JOIN material_groups g ON g.id = h.group_id
    ${where.sql}
    ORDER BY ${historyOrderBy(where.sortMode)}
    LIMIT ${where.limit} OFFSET ${where.offset}
  `, where.params)

  return rows.map(mapHistoryRow)
}

// 中文注释：是什么：loadHistoryPage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadHistoryPage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadHistoryPage(conn, filters = {}) {
  const where = historyWhereClause(filters)
  const limit = where.limit
  const offset = where.offset
  const [countRows] = await conn.query(
    `SELECT COUNT(*) AS count
     FROM generation_history h
     LEFT JOIN material_groups g ON g.id = h.group_id
     ${where.sql}`,
    where.params,
  )
  const total = Number(countRows[0]?.count ?? 0)
  const [rows] = await conn.query(`
    SELECT
      h.id,
      h.group_id,
      g.name,
      h.source_label,
      h.result_name,
      h.result_set,
      h.count_requested,
      h.allow_repeat,
      h.output_format,
      h.include_index,
      h.favorite,
      h.rule_snapshot,
      EXISTS (
        SELECT 1 FROM generation_history_assets a WHERE a.history_id = h.id
      ) AS has_media,
      CASE
        WHEN CHAR_LENGTH(h.result) > 500 THEN CONCAT(SUBSTRING(h.result, 1, 500), '...')
        ELSE h.result
      END AS result_preview,
      CHAR_LENGTH(h.result) AS result_length,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM generation_history h
    LEFT JOIN material_groups g ON g.id = h.group_id
    ${where.sql}
    ORDER BY ${historyOrderBy(where.sortMode)}
    LIMIT ${limit} OFFSET ${offset}
  `, where.params)

  return pagedResult(rows.map(mapHistoryRow), total, limit, offset)
}
// 中文注释：是什么：loadHistorySnapshots 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadHistorySnapshots 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadHistorySnapshots(conn, ids) {
  const historyIds = uniquePositiveIds(ids)
  if (!historyIds.length) return []
  const [rows] = await conn.query(
    `SELECT h.id, h.group_id, g.name AS group_name, h.source_label, h.result_name, h.result_set, h.count_requested,
       h.allow_repeat, h.output_format, h.include_index, h.result, h.result_payload,
       h.rule_snapshot, h.favorite, ${deletedAtSelect('h')},
       DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
     FROM generation_history h
     LEFT JOIN material_groups g ON g.id = h.group_id
     WHERE h.id IN (${historyIds.map(
       /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
       () => '?').join(',')})
     ORDER BY h.id ASC`,
    historyIds,
  )
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    id: Number(row.id),
    groupId: row.group_id === null ? null : Number(row.group_id),
    groupName: row.group_name,
    sourceLabel: row.source_label,
    resultName: row.result_name,
    resultSet: Number(row.result_set ?? 0) !== 0,
    countRequested: Number(row.count_requested ?? 0),
    allowRepeat: Number(row.allow_repeat) !== 0,
    outputFormat: row.output_format,
    includeIndex: Number(row.include_index) !== 0,
    favorite: Number(row.favorite ?? 0) !== 0,
    ruleSnapshot: parseJsonObject(row.rule_snapshot),
    resultPayload: parseJsonObject(row.result_payload),
    resultLength: `${row.result ?? ''}`.length,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
  }))
}
// 中文注释：是什么：historyAssetInsertValues 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 historyAssetInsertValues 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function historyAssetInsertValues(historyId, sourceItemId, asset) {
  return [
    historyId,
    sourceItemId,
    asset.fileName ?? asset.file_name,
    asset.filePath ?? asset.file_path,
    asset.mimeType ?? asset.mime_type,
    Number(asset.fileSize ?? asset.file_size ?? 0),
    asset.thumbnailPath ?? asset.thumbnail_path ?? null,
    asset.thumbnailMimeType ?? asset.thumbnail_mime_type ?? null,
    Number(asset.thumbnailSize ?? asset.thumbnail_size ?? 0),
    Number(asset.sortOrder ?? asset.sort_order ?? 0),
  ]
}
// 中文注释：是什么：normalizeResultMeta 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeResultMeta 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeResultMeta(meta) {
  if (!meta || typeof meta !== 'object') return undefined
  const diagnostics = {}
  if (meta.diagnostics && typeof meta.diagnostics === 'object') {
    for (const [key, value] of Object.entries(meta.diagnostics)) {
      if (Number.isFinite(Number(value))) diagnostics[key] = Number(value)
    }
  }
  return {
    algorithm: optionalLabel(meta.algorithm) ?? undefined,
    generatedAt: optionalLabel(meta.generatedAt) ?? undefined,
    engine: optionalLabel(meta.engine) ?? undefined,
    rng: optionalLabel(meta.rng) ?? undefined,
    allowRepeat: typeof meta.allowRepeat === 'boolean' ? meta.allowRepeat : undefined,
    mixedMode: typeof meta.mixedMode === 'boolean' ? meta.mixedMode : undefined,
    weightMode: optionalLabel(meta.weightMode) ?? undefined,
    fairnessMode: optionalLabel(meta.fairnessMode) ?? undefined,
    excludeScope: optionalLabel(meta.excludeScope) ?? undefined,
    filters: normalizeResultFilters(meta.filters),
    candidateCount: Number.isFinite(Number(meta.candidateCount)) ? Number(meta.candidateCount) : undefined,
    uniqueCandidateCount: Number.isFinite(Number(meta.uniqueCandidateCount)) ? Number(meta.uniqueCandidateCount) : undefined,
    sourceGroupCount: Number.isFinite(Number(meta.sourceGroupCount)) ? Number(meta.sourceGroupCount) : undefined,
    seed: optionalLabel(meta.seed) ?? undefined,
    excludePreviousResult: typeof meta.excludePreviousResult === 'boolean' ? meta.excludePreviousResult : undefined,
    poolHash: optionalLabel(meta.poolHash) ?? undefined,
    poolSnapshot: normalizeRandomPoolSnapshot(meta.poolSnapshot),
    selectionPoolSnapshot: normalizeRandomPoolSnapshot(meta.selectionPoolSnapshot),
    ...(Object.keys(diagnostics).length ? { diagnostics } : {}),
  }
}

function normalizeResultFilters(filters) {
  if (!filters || typeof filters !== 'object') return undefined
  const normalizeTextList = (value) => Array.isArray(value)
    ? [...new Set(value.map((item) => optionalLabel(item)?.replace(/^#+/, '').toLowerCase()).filter(Boolean))]
    : []
  const tags = normalizeTextList(filters.tags)
  const itemTypes = normalizeTextList(filters.itemTypes)
  const groupIds = Array.isArray(filters.groupIds)
    ? [...new Set(filters.groupIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))]
    : []
  const result = {}
  if (tags.length) result.tags = tags
  if (itemTypes.length) result.itemTypes = itemTypes
  if (groupIds.length) result.groupIds = groupIds
  if (tags.length && filters.tagMatch === 'all') result.tagMatch = 'all'
  return Object.keys(result).length ? result : undefined
}

// 中文注释：是什么：normalizeRandomPoolSnapshot 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeRandomPoolSnapshot 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeRandomPoolSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return undefined
  const items = Array.isArray(snapshot.items)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ? snapshot.items.slice(0, 200).map((item) => ({
        id: typeof item?.id === 'number' ? item.id : optionalLabel(item?.id) ?? '',
        groupId: Number.isFinite(Number(item?.groupId)) ? Number(item.groupId) : null,
        uniqueKey: optionalLabel(item?.uniqueKey) ?? '',
        baseWeight: Number.isFinite(Number(item?.baseWeight)) ? Number(item.baseWeight) : 0,
        effectiveWeight: Number.isFinite(Number(item?.effectiveWeight)) ? Number(item.effectiveWeight) : 0,
        fairnessMultiplier: Number.isFinite(Number(item?.fairnessMultiplier)) ? Number(item.fairnessMultiplier) : 1,
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      })).filter((item) => item.uniqueKey)
    : []
  if (!items.length) return undefined
  return {
    sampleSize: Number.isFinite(Number(snapshot.sampleSize)) ? Number(snapshot.sampleSize) : items.length,
    truncatedCount: Number.isFinite(Number(snapshot.truncatedCount)) ? Number(snapshot.truncatedCount) : 0,
    totalEffectiveWeight: Number.isFinite(Number(snapshot.totalEffectiveWeight))
      ? Number(snapshot.totalEffectiveWeight)
      // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      : items.reduce((sum, item) => sum + item.effectiveWeight, 0),
    items,
  }
}

// 中文注释：是什么：createHistoryMediaSnapshot 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createHistoryMediaSnapshot 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function createHistoryMediaSnapshot(conn, historyId, resultItemIds, resultMeta) {
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const sequence = resultItemIds.map(Number).filter((id) => Number.isFinite(id) && id > 0)
  if (!sequence.length) return null
  const uniqueIds = [...new Set(sequence)]
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const placeholders = uniqueIds.map(() => '?').join(',')
  const [itemRows] = await conn.query(
    `SELECT id, group_id, item_type, title, value
     FROM material_items
     WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
    uniqueIds,
  )
  if (itemRows.length !== uniqueIds.length) {
    throw new Error('部分素材已发生变化，请重新生成')
  }
  const [assetRows] = await conn.query(
    `SELECT item_id, file_name, file_path, mime_type, file_size,
       thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order
     FROM material_assets
     WHERE item_id IN (${placeholders})
     ORDER BY item_id ASC, sort_order ASC, id ASC`,
    uniqueIds,
  )
  const assetsByItem = new Map()
  for (const row of assetRows) {
    const itemId = Number(row.item_id)
    const [insert] = await conn.execute(
      `INSERT INTO generation_history_assets
        (history_id, source_item_id, file_name, file_path, mime_type, file_size,
         thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      historyAssetInsertValues(historyId, itemId, row),
    )
    const current = assetsByItem.get(itemId) ?? []
    current.push(Number(insert.insertId))
    assetsByItem.set(itemId, current)
  }

  const items = {}
  for (const row of itemRows) {
    const itemId = Number(row.id)
    const itemType = row.item_type || 'text'
    items[itemId] = {
      itemId,
      groupId: Number(row.group_id),
      itemType,
      title: row.title,
      text: itemType === 'image' || itemType === 'gallery' ? '' : row.value,
      assetIds: assetsByItem.get(itemId) ?? [],
    }
  }
  const meta = normalizeResultMeta(resultMeta)
  return JSON.stringify({ version: 2, sequence, items, ...(meta ? { meta } : {}) })
}

export {
  DEFAULT_HISTORY_PAGE_SIZE,
  createHistoryMediaSnapshot,
  historyAssetInsertValues,
  historyLikePattern,
  historyWhereClause,
  loadHistory,
  loadHistoryPage,
  loadHistorySnapshots,
  normalizeHistoryQuery,
}
