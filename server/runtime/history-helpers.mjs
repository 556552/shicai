import { parseJsonObject } from '../utils/json.mjs'
import { optionalLabel } from '../utils/names.mjs'
import { pageLimit, pageOffset, safeNumber } from '../utils/numbers.mjs'
import { deletedAtSelect, pagedResult, uniquePositiveIds } from './material-helpers.mjs'
import { decodePageCursor, encodePageCursor, pageCursorSeek } from './page-cursor.mjs'
import { normalizeCustomFieldFilters } from '../../shared/customFields.mjs'

const DEFAULT_HISTORY_PAGE_SIZE = 100
const MAX_HISTORY_PAGE_SIZE = 300
const HISTORY_ASSET_INSERT_BATCH_SIZE = 500
const MAX_RANDOM_META_COUNT = 10_000
// 指定素材范围沿用生成命令协议上限，与实际生成数量分别限额。
const MAX_RANDOM_META_ITEM_IDS = 50_000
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
    cursor: `${payload.cursor ?? ''}`.trim(),
  }
}

function historyLikePattern(value) {
  return `%${value.replace(/[\\%_]/g,
    (part) => `\\${part}`)}%`
}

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
    conditions.push('h.created_at >= ? AND h.created_at < ?')
    params.push(query.date, nextDateKey(query.date))
  }
  if (query.beforeDate) {
    conditions.push('h.created_at < ?')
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
    cursor: query.cursor,
  }
}

function nextDateKey(value) {
  const [year, month, day] = `${value}`.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + 1))
  return date.toISOString().slice(0, 10)
}

function historyOrderBy(sortMode) {
  if (sortMode === 'oldest') return 'h.created_at ASC, h.id ASC'
  if (sortMode === 'count_desc') return 'h.count_requested DESC, h.created_at DESC, h.id DESC'
  if (sortMode === 'length_desc') return 'h.result_length DESC, h.created_at DESC, h.id DESC'
  return 'h.created_at DESC, h.id DESC'
}

function historyCursorColumns(sortMode, row = {}) {
  const columns = []
  if (sortMode === 'count_desc') {
    columns.push({ expression: 'h.count_requested', direction: 'desc', value: Number(row.count_requested ?? 0) })
    columns.push({ expression: 'h.created_at', direction: 'desc', value: row.created_at })
  } else if (sortMode === 'length_desc') {
    columns.push({ expression: 'h.result_length', direction: 'desc', value: Number(row.result_length ?? 0) })
    columns.push({ expression: 'h.created_at', direction: 'desc', value: row.created_at })
  } else {
    columns.push({ expression: 'h.created_at', direction: sortMode === 'oldest' ? 'asc' : 'desc', value: row.created_at })
  }
  columns.push({ expression: 'h.id', direction: sortMode === 'oldest' ? 'asc' : 'desc', value: Number(row.id) })
  return columns
}

function mapHistoryRow(row) {
  return {
    id: Number(row.id),
    revision: Math.max(1, Number(row.revision) || 1),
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

async function loadHistory(conn, filters = {}) {
  const where = historyWhereClause({ ...filters, limit: filters?.limit ?? 200 })
  const [rows] = await conn.query(`
    SELECT
      h.id,
      h.revision,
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
        -- 与前端 HISTORY_LIST_PREVIEW_MAX_CHARS 对齐；完整围栏由 historyListFormattedPreview 再收口。
        WHEN CHAR_LENGTH(h.result) > 500 THEN CONCAT(SUBSTRING(h.result, 1, 500), '...')
        ELSE h.result
      END AS result_preview,
      h.result_length,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM generation_history h
    LEFT JOIN material_groups g ON g.id = h.group_id
    ${where.sql}
    ORDER BY ${historyOrderBy(where.sortMode)}
    LIMIT ${where.limit} OFFSET ${where.offset}
  `, where.params)

  return rows.map(mapHistoryRow)
}

async function countAllHistory(conn) {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS count
     FROM generation_history h
     WHERE h.deleted_at IS NULL`,
  )
  return Number(rows[0]?.count ?? 0)
}

async function loadHistoryPage(conn, filters = {}) {
  const where = historyWhereClause(filters)
  const limit = where.limit
  const offset = where.offset
  const cursorColumns = historyCursorColumns(where.sortMode)
  const cursor = decodePageCursor(where.cursor, {
    kind: 'history',
    sortMode: where.sortMode,
    valueCount: cursorColumns.length,
  })
  const total = cursor
    ? cursor.total
    : Number((await conn.query(
        `SELECT COUNT(*) AS count
         FROM generation_history h
         LEFT JOIN material_groups g ON g.id = h.group_id
         ${where.sql}`,
        where.params,
      ))[0][0]?.count ?? 0)
  const seek = cursor ? pageCursorSeek(cursorColumns, cursor.values) : { sql: '', params: [] }
  const currentOffset = cursor?.offset ?? offset
  const [rows] = await conn.query(`
    SELECT
      h.id,
      h.revision,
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
        -- 与前端 HISTORY_LIST_PREVIEW_MAX_CHARS 对齐；完整围栏由 historyListFormattedPreview 再收口。
        WHEN CHAR_LENGTH(h.result) > 500 THEN CONCAT(SUBSTRING(h.result, 1, 500), '...')
        ELSE h.result
      END AS result_preview,
      h.result_length,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM generation_history h
    LEFT JOIN material_groups g ON g.id = h.group_id
    ${where.sql} ${seek.sql}
    ORDER BY ${historyOrderBy(where.sortMode)}
    LIMIT ${limit + 1}${cursor ? '' : ` OFFSET ${offset}`}
  `, [...where.params, ...seek.params])

  const hasMore = rows.length > limit
  const pageRows = rows.slice(0, limit)
  const lastRow = pageRows.at(-1)
  const nextCursor = hasMore && lastRow
    ? encodePageCursor({
        kind: 'history',
        sortMode: where.sortMode,
        values: historyCursorColumns(where.sortMode, lastRow).map((column) => column.value),
        offset: currentOffset + pageRows.length,
        total,
      })
    : null
  return pagedResult(pageRows.map(mapHistoryRow), total, limit, currentOffset, { hasMore, nextCursor })
}
async function loadHistorySnapshots(conn, ids) {
  const historyIds = uniquePositiveIds(ids)
  if (!historyIds.length) return []
  const [rows] = await conn.query(
    `SELECT h.id, h.revision, h.group_id, g.name AS group_name, h.source_label, h.result_name, h.result_set, h.count_requested,
       h.allow_repeat, h.output_format, h.include_index, h.result, h.result_payload,
       h.rule_snapshot, h.favorite, ${deletedAtSelect('h')},
       DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
     FROM generation_history h
     LEFT JOIN material_groups g ON g.id = h.group_id
     WHERE h.id IN (${historyIds.map(
       () => '?').join(',')})
     ORDER BY h.id ASC`,
    historyIds,
  )
  return rows.map((row) => ({
    id: Number(row.id),
    revision: Math.max(1, Number(row.revision) || 1),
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
    quotas: normalizeResultQuotas(meta.quotas),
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
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) return undefined
  const normalizeTextList = (value) => Array.isArray(value)
    ? [...new Set(value.slice(0, MAX_RANDOM_META_COUNT).map((item) => optionalLabel(item)?.replace(/^#+/, '').toLowerCase()).filter(Boolean))]
    : []
  const normalizeIds = (value, limit = MAX_RANDOM_META_COUNT) => [...new Set(value.slice(0, limit).map(safeNumber).filter((id) => id !== null && id > 0))]
  const tags = normalizeTextList(filters.tags)
  const itemTypes = normalizeTextList(filters.itemTypes)
  const groupIds = Array.isArray(filters.groupIds) ? normalizeIds(filters.groupIds) : []
  // 历史仅保存一层字段值；先去掉嵌套值，避免元信息触发共享规范化中的数组递归。
  const customFields = normalizeCustomFieldFilters(Array.isArray(filters.customFields)
    ? filters.customFields.slice(0, 100).map((field) => field && typeof field === 'object'
      ? { ...field, value: normalizeResultFilterValue(field.value) }
      : field)
    : [])
  const result = {}
  if (tags.length) result.tags = tags
  if (itemTypes.length) result.itemTypes = itemTypes
  if (groupIds.length) result.groupIds = groupIds
  // 空数组代表空候选池，不能像未指定 itemIds 一样丢弃。
  if (Array.isArray(filters.itemIds)) result.itemIds = normalizeIds(filters.itemIds, MAX_RANDOM_META_ITEM_IDS)
  else if (filters.itemIds === null) result.itemIds = null
  if (customFields.length) result.customFields = customFields
  if (tags.length && filters.tagMatch === 'all') result.tagMatch = 'all'
  return Object.keys(result).length ? result : undefined
}

function normalizeResultFilterValue(value) {
  const scalar = (item) => item === null || typeof item === 'string' || typeof item === 'boolean'
    || (typeof item === 'number' && Number.isFinite(item))
  return Array.isArray(value) ? value.slice(0, 100).filter(scalar) : scalar(value) ? value : undefined
}

function normalizeResultQuotas(quotas) {
  if (!Array.isArray(quotas) || !quotas.length || quotas.length > MAX_RANDOM_META_COUNT) return undefined
  const result = []
  let total = 0
  for (const quota of quotas) {
    const count = safeNumber(quota?.count)
    // 配额必须作为完整计划保存；非法或超量时不保留可能误导复查的部分计划。
    if (!Number.isInteger(count) || count <= 0 || (total += count) > MAX_RANDOM_META_COUNT) return undefined
    const filters = normalizeResultFilters(quota.filters)
    result.push({ count, ...(filters ? { filters } : {}) })
  }
  return result
}

function normalizeRandomPoolSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return undefined
  const items = Array.isArray(snapshot.items)
    ? snapshot.items.slice(0, 200).map((item) => ({
        id: typeof item?.id === 'number' ? item.id : optionalLabel(item?.id) ?? '',
        groupId: Number.isFinite(Number(item?.groupId)) ? Number(item.groupId) : null,
        uniqueKey: optionalLabel(item?.uniqueKey) ?? '',
        baseWeight: Number.isFinite(Number(item?.baseWeight)) ? Number(item.baseWeight) : 0,
        effectiveWeight: Number.isFinite(Number(item?.effectiveWeight)) ? Number(item.effectiveWeight) : 0,
        fairnessMultiplier: Number.isFinite(Number(item?.fairnessMultiplier)) ? Number(item.fairnessMultiplier) : 1,
      })).filter((item) => item.uniqueKey)
    : []
  if (!items.length) return undefined
  return {
    sampleSize: Number.isFinite(Number(snapshot.sampleSize)) ? Number(snapshot.sampleSize) : items.length,
    truncatedCount: Number.isFinite(Number(snapshot.truncatedCount)) ? Number(snapshot.truncatedCount) : 0,
    totalEffectiveWeight: Number.isFinite(Number(snapshot.totalEffectiveWeight))
      ? Number(snapshot.totalEffectiveWeight)
      : items.reduce((sum, item) => sum + item.effectiveWeight, 0),
    items,
  }
}

async function createHistoryMediaSnapshot(conn, historyId, resultItemIds, resultMeta) {
  const sequence = resultItemIds.map(Number).filter((id) => Number.isFinite(id) && id > 0)
  if (!sequence.length) return null
  const uniqueIds = [...new Set(sequence)]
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
  if (assetRows.length) {
    // 中文注释：历史快照资产一次批量落库，再按历史 ID 回读主键，避免图文结果按图片数放大数据库 RTT。
    for (let offset = 0; offset < assetRows.length; offset += HISTORY_ASSET_INSERT_BATCH_SIZE) {
      await conn.query(
        `INSERT INTO generation_history_assets
          (history_id, source_item_id, file_name, file_path, mime_type, file_size,
           thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
         VALUES ?`,
        [assetRows.slice(offset, offset + HISTORY_ASSET_INSERT_BATCH_SIZE)
          .map((row) => historyAssetInsertValues(historyId, Number(row.item_id), row))],
      )
    }
  }
  const [insertedAssetRows] = assetRows.length
    ? await conn.execute(
        `SELECT id, source_item_id
         FROM generation_history_assets
         WHERE history_id = ?
         ORDER BY source_item_id ASC, sort_order ASC, id ASC`,
        [historyId],
      )
    : [[]]
  for (const row of insertedAssetRows) {
    const itemId = Number(row.source_item_id)
    const current = assetsByItem.get(itemId) ?? []
    current.push(Number(row.id))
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
  countAllHistory,
  createHistoryMediaSnapshot,
  historyAssetInsertValues,
  historyLikePattern,
  historyWhereClause,
  loadHistory,
  loadHistoryPage,
  loadHistorySnapshots,
  normalizeHistoryQuery,
}
