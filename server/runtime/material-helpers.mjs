import { jsonText, parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { pageLimit, pageOffset, safeNumber } from '../utils/numbers.mjs'
import { assetStoredPaths, removeMaterialFiles, saveMaterialAsset } from '../media/assets.mjs'
import {
  customFieldGroupLabel,
  normalizeCustomFieldFilters,
  normalizeMaterialFieldSchema,
} from '../../shared/customFields.mjs'
import { customFieldIndexQuery, syncMaterialCustomFieldIndex } from './custom-field-index.mjs'
import { decodePageCursor, encodePageCursor, pageCursorSeek } from './page-cursor.mjs'
import { MAX_RANDOM_CANDIDATE_ITEMS } from './config.mjs'
import { SQL_BATCH_SIZE, chunk } from '../utils/sql-batch.mjs'

const DEFAULT_MATERIAL_PAGE_SIZE = 200
const MAX_MATERIAL_PAGE_SIZE = 500
const DEFAULT_MATERIAL_SORT_MODE = 'created_desc'
const MATERIAL_SEQUENCE_NUMBER_SQL = `(
      SELECT COUNT(*)
      FROM material_items ranked
      WHERE ranked.group_id = i.group_id
        AND ranked.deleted_at IS NULL
        AND ranked.id <= i.id
    ) AS sequence_number`
function materialLikePattern(value) {
  return `%${value.replace(/[\\%_]/g, (part) => `\\${part}`)}%`
}

function materialImportSessionIdFromText(value) {
  const text = `${value ?? ''}`.trim()
  const match = text.match(/^(?:导入任务\s*#?\s*)?(\d+)$/)
  const id = match ? Number(match[1]) : 0
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

function materialFtsQuery(value) {
  const text = `${value ?? ''}`.replace(/["*:^(){}[\]]+/g, ' ').trim()
  return [...text].length >= 3 ? `"${text.replaceAll('"', '""')}"` : ''
}
async function groupExists(conn, groupId) {
  const [rows] = await conn.execute('SELECT COUNT(*) AS count FROM material_groups WHERE id = ? AND deleted_at IS NULL AND archived = 0', [
    groupId,
  ])
  return Number(rows[0]?.count ?? 0) > 0
}

async function itemGroupId(conn, itemId) {
  const [rows] = await conn.execute(
    `SELECT i.group_id
     FROM material_items i
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.id = ? AND i.deleted_at IS NULL AND g.deleted_at IS NULL AND g.archived = 0`,
    [itemId],
  )
  if (!rows.length) throw new Error('素材不存在')
  return Number(rows[0].group_id)
}

async function resolveActiveGroupId(conn, requestedGroupId, settings) {
  if (requestedGroupId && (await groupExists(conn, requestedGroupId))) return requestedGroupId
  if (settings.defaultGroupId && (await groupExists(conn, settings.defaultGroupId))) {
    return settings.defaultGroupId
  }

  const [rows] = await conn.query('SELECT id FROM material_groups WHERE deleted_at IS NULL AND archived = 0 ORDER BY id LIMIT 1')
  return rows[0]?.id ? Number(rows[0].id) : null
}

function pagedResult(items, total, limit, offset, page = {}) {
  return {
    items,
    total,
    limit,
    offset,
    hasMore: page.hasMore ?? offset + items.length < total,
    ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
  }
}

function mapMaterialItem(row) {
  return {
    id: Number(row.id),
    revision: Math.max(1, Number(row.revision) || 1),
    groupId: Number(row.group_id),
    itemType: row.item_type || 'text',
    title: row.title,
    value: row.value,
    tags: parseJsonStringArray(row.tags_json),
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    contentHash: row.content_hash,
    note: row.note ?? null,
    favorite: Number(row.favorite ?? 0) !== 0,
    pinned: Number(row.pinned ?? 0) !== 0,
    sourceMeta: parseJsonObject(row.source_meta_json),
    customFields: parseJsonObject(row.custom_fields_json),
    importSessionId: row.import_session_id ? Number(row.import_session_id) : null,
    assetCount: Number(row.asset_count ?? 0),
    sequenceNumber: Number.isFinite(Number(row.sequence_number)) && Number(row.sequence_number) > 0
      ? Number(row.sequence_number)
      : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const MATERIAL_ITEM_SELECT_SQL = `
      id,
      revision,
      group_id,
      item_type,
      title,
      value,
      tags_json,
      enabled,
      weight,
      content_hash,
      note,
      favorite,
      pinned,
      source_meta_json,
      custom_fields_json,
      import_session_id,
      (SELECT COUNT(*) FROM material_assets a WHERE a.item_id = material_items.id) AS asset_count,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
`

const MATERIAL_RANDOM_CANDIDATE_SELECT_SQL = `
      id,
      revision,
      group_id,
      item_type,
      title,
      value,
      tags_json,
      enabled,
      weight,
      content_hash,
      custom_fields_json
`

const ACTIVE_MATERIAL_GROUP_EXISTS_SQL = `
      EXISTS (SELECT 1 FROM material_groups g WHERE g.id = material_items.group_id AND g.deleted_at IS NULL AND g.archived = 0)
`

async function loadItems(conn, groupId, options = {}) {
  if (!groupId) return []
  const randomCandidateMode = options.randomCandidate === true
  if (randomCandidateMode) {
    return loadRandomCandidateItems(conn, 'material_items.group_id = ?', [groupId], options)
  }
  const [rows] = await conn.execute(
    `
    SELECT ${MATERIAL_ITEM_SELECT_SQL}
    FROM material_items
    WHERE group_id = ? AND deleted_at IS NULL
    ORDER BY id DESC
    `,
    [groupId],
  )

  return rows.map(mapMaterialItem)
}

async function loadItemsForGroups(conn, groupIds, options = {}) {
  const ids = [...new Set((groupIds ?? []).map(Number).filter((id) => Number.isFinite(id) && id > 0))]
  if (!ids.length) return []
  const placeholders = ids.map(() => '?').join(',')
  const randomCandidateMode = options.randomCandidate === true
  if (randomCandidateMode) {
    return loadRandomCandidateItems(conn, `material_items.group_id IN (${placeholders})`, ids, options)
  }
  const [rows] = await conn.query(
    `
    SELECT ${MATERIAL_ITEM_SELECT_SQL}
    FROM material_items
    WHERE group_id IN (${placeholders})${options.includeDisabled === true ? '' : ' AND enabled = 1'} AND deleted_at IS NULL
      AND ${ACTIVE_MATERIAL_GROUP_EXISTS_SQL}
    ORDER BY group_id ASC, id DESC
    `,
    ids,
  )

  return rows.map(mapMaterialItem)
}

async function loadRandomCandidateItems(conn, baseClause, params) {
  const activeClause = `${baseClause} AND enabled = 1 AND deleted_at IS NULL AND ${ACTIVE_MATERIAL_GROUP_EXISTS_SQL}`
  const items = []
  const batchSize = 5000
  let afterId = 0
  while (true) {
    const currentBatchSize = Math.min(batchSize, MAX_RANDOM_CANDIDATE_ITEMS - items.length + 1)
    const [rows] = await conn.query(
      `
      SELECT ${MATERIAL_RANDOM_CANDIDATE_SELECT_SQL}
      FROM material_items
      WHERE ${activeClause} AND id > ?
      ORDER BY id ASC
      LIMIT ${currentBatchSize}
      `,
      [...params, afterId],
    )
    if (!rows.length) break
    items.push(...rows.map(mapMaterialItem))
    if (items.length > MAX_RANDOM_CANDIDATE_ITEMS) {
      throw new Error(`随机候选超过 ${MAX_RANDOM_CANDIDATE_ITEMS} 条，请缩小素材库范围或调整 MAX_RANDOM_CANDIDATE_ITEMS`)
    }
    afterId = Number(rows.at(-1)?.id ?? afterId)
    if (rows.length < currentBatchSize) break
  }
  return items
}

async function loadItemsByIds(conn, ids) {
  const itemIds = uniquePositiveIds(ids)
  if (!itemIds.length) return []
  const [rows] = await conn.query(
    `SELECT ${MATERIAL_ITEM_SELECT_SQL}
     FROM material_items
     WHERE id IN (${itemIds.map(() => '?').join(',')}) AND deleted_at IS NULL`,
    itemIds,
  )
  const items = new Map(rows.map((row) => [Number(row.id), mapMaterialItem(row)]))
  return itemIds.map((id) => items.get(id)).filter(Boolean)
}

function normalizeMaterialQuery(payload = {}) {
  const groupId = safeNumber(payload.groupId)
  const createdWithinDays = Math.floor(Number(payload.createdWithinDays))
  return {
    groupId: Number.isFinite(groupId) && groupId > 0 ? groupId : null,
    searchTerm: `${payload.searchTerm ?? ''}`.trim().toLowerCase().slice(0, 120),
    statusFilter: ['enabled', 'disabled', 'favorite', 'pinned'].includes(payload.statusFilter) ? payload.statusFilter : 'all',
    typeFilter: ['text', 'multiline', 'image', 'gallery', 'mixed'].includes(payload.typeFilter) ? payload.typeFilter : 'all',
    weightFilter: ['zero', 'positive', 'heavy'].includes(payload.weightFilter) ? payload.weightFilter : 'all',
    tagFilter: `${payload.tagFilter ?? ''}`.trim().replace(/^#+/, '').toLowerCase().slice(0, 64),
    sourceFilter: `${payload.sourceFilter ?? ''}`.trim().toLowerCase().slice(0, 120),
    createdWithinDays: Number.isSafeInteger(createdWithinDays) && createdWithinDays > 0 && createdWithinDays <= 36_500 ? createdWithinDays : null,
    customFieldFilters: normalizeCustomFieldFilters(payload.customFieldFilters),
    customFieldSort: payload.customFieldSort && typeof payload.customFieldSort === 'object'
      ? {
          fieldId: `${payload.customFieldSort.fieldId ?? ''}`.trim().slice(0, 80),
          direction: payload.customFieldSort.direction === 'desc' ? 'desc' : 'asc',
        }
      : null,
    customFieldGroupBy: `${payload.customFieldGroupBy ?? ''}`.trim().slice(0, 80),
    sortMode: ['created_desc', 'updated_desc', 'weight_desc', 'weight_asc', 'type_asc'].includes(payload.sortMode)
      ? payload.sortMode
      : DEFAULT_MATERIAL_SORT_MODE,
    limit: pageLimit(payload.limit, DEFAULT_MATERIAL_PAGE_SIZE, MAX_MATERIAL_PAGE_SIZE),
    offset: pageOffset(payload.offset),
    cursor: `${payload.cursor ?? ''}`.trim(),
  }
}

function materialOrderBy(sortMode) {
  const prefix = 'i.pinned DESC, i.favorite DESC, '
  if (sortMode === 'created_desc') return `${prefix}i.created_at DESC, i.id DESC`
  if (sortMode === 'weight_desc') return `${prefix}i.weight DESC, i.updated_at DESC, i.id DESC`
  if (sortMode === 'weight_asc') return `${prefix}i.weight ASC, i.updated_at DESC, i.id DESC`
  if (sortMode === 'type_asc') return `${prefix}i.item_type ASC, i.updated_at DESC, i.id DESC`
  return `${prefix}i.updated_at DESC, i.id DESC`
}

function materialCursorColumns(sortMode, row = {}) {
  const columns = [
    { expression: 'i.pinned', direction: 'desc', key: 'pinned', value: Number(row.pinned ?? 0) },
    { expression: 'i.favorite', direction: 'desc', key: 'favorite', value: Number(row.favorite ?? 0) },
  ]
  if (sortMode === 'created_desc') columns.push({ expression: 'i.created_at', direction: 'desc', key: 'created_at', value: row.created_at })
  else if (sortMode === 'weight_desc' || sortMode === 'weight_asc') {
    columns.push({ expression: 'i.weight', direction: sortMode === 'weight_asc' ? 'asc' : 'desc', key: 'weight', value: Number(row.weight ?? 0) })
    columns.push({ expression: 'i.updated_at', direction: 'desc', key: 'updated_at', value: row.updated_at })
  } else if (sortMode === 'type_asc') {
    columns.push({ expression: 'i.item_type', direction: 'asc', key: 'item_type', value: row.item_type })
    columns.push({ expression: 'i.updated_at', direction: 'desc', key: 'updated_at', value: row.updated_at })
  } else columns.push({ expression: 'i.updated_at', direction: 'desc', key: 'updated_at', value: row.updated_at })
  columns.push({ expression: 'i.id', direction: 'desc', key: 'id', value: Number(row.id) })
  return columns
}

function materialCursorSelect() {
  return `i.pinned, i.favorite, i.weight, i.item_type,
    DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
    DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at`
}

function materialWhereClause(filters = {}, options = {}) {
  const query = normalizeMaterialQuery(filters)
  const conditions = [
    'i.deleted_at IS NULL',
    'EXISTS (SELECT 1 FROM material_groups g WHERE g.id = i.group_id AND g.deleted_at IS NULL AND g.archived = 0)',
  ]
  const params = []

  if (!query.groupId) conditions.push('1 = 0')
  else {
    conditions.push('i.group_id = ?')
    params.push(query.groupId)
  }
  if (query.statusFilter === 'enabled') conditions.push('i.enabled = 1')
  if (query.statusFilter === 'disabled') conditions.push('i.enabled = 0')
  if (query.statusFilter === 'favorite') conditions.push('i.favorite = 1')
  if (query.statusFilter === 'pinned') conditions.push('i.pinned = 1')
  if (query.createdWithinDays) {
    // 与智能集合采用同一服务端时间口径，计数和两条分页路径复用此条件。
    conditions.push('i.created_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)')
    params.push(query.createdWithinDays)
  }
  if (query.typeFilter === 'multiline') {
    conditions.push("(i.item_type = 'text' AND (i.value LIKE ? OR i.value LIKE ?))")
    params.push('%\n%', '%\r%')
  } else if (query.typeFilter !== 'all') {
    conditions.push('i.item_type = ?')
    params.push(query.typeFilter)
  }
  if (query.weightFilter === 'zero') conditions.push('i.weight = 0')
  if (query.weightFilter === 'positive') conditions.push('i.weight > 0')
  if (query.weightFilter === 'heavy') conditions.push('i.weight >= 2')
  if (query.tagFilter) {
    conditions.push(`EXISTS (
      SELECT 1
      FROM item_tags it
      INNER JOIN tags t ON t.id = it.tag_id
      WHERE it.target_type = 'material' AND it.item_id = i.id AND t.name = ?
    )`)
    params.push(query.tagFilter)
  }
  if (query.sourceFilter) {
    const sourceKeyword = materialLikePattern(query.sourceFilter)
    const sourceImportSessionId = materialImportSessionIdFromText(query.sourceFilter)
    if (query.sourceFilter === 'manual' || query.sourceFilter === '手动添加') {
      conditions.push("(i.import_session_id IS NULL AND (i.source_meta_json IS NULL OR i.source_meta_json = ''))")
    } else {
      conditions.push(`(
        LOWER(COALESCE(i.source_meta_json, '')) LIKE ? ESCAPE '\\\\'
        OR CAST(COALESCE(i.import_session_id, 0) AS CHAR) LIKE ? ESCAPE '\\\\'
        ${sourceImportSessionId ? 'OR i.import_session_id = ?' : ''}
      )`)
      params.push(sourceKeyword, sourceKeyword)
      if (sourceImportSessionId) params.push(sourceImportSessionId)
    }
  }
  if (query.searchTerm) {
    const keyword = materialLikePattern(query.searchTerm)
    const tagKeyword = materialLikePattern(query.searchTerm.replace(/^#/, ''))
    const searchImportSessionId = materialImportSessionIdFromText(query.searchTerm)
    const sqliteFtsQuery = options.indexedSearch === 'sqlite' ? materialFtsQuery(query.searchTerm) : ''
    const mysqlFtsQuery = options.indexedSearch === 'mysql' && [...query.searchTerm].length >= 2
    if (sqliteFtsQuery || mysqlFtsQuery) {
      conditions.push(`i.id IN (
        ${sqliteFtsQuery
          ? 'SELECT rowid FROM material_page_search_fts WHERE material_page_search_fts MATCH ?'
          : `SELECT search_index.material_id FROM material_page_search_projection search_index
             WHERE MATCH(search_index.search_text) AGAINST (? IN NATURAL LANGUAGE MODE)`}
        UNION
        SELECT it.item_id
          FROM item_tags it
          INNER JOIN tags t ON t.id = it.tag_id
          WHERE it.target_type = 'material' AND t.name LIKE ? ESCAPE '\\\\'
        ${searchImportSessionId ? 'UNION SELECT id FROM material_items WHERE import_session_id = ?' : ''}
      )`)
      params.push(sqliteFtsQuery || query.searchTerm)
      params.push(tagKeyword)
      if (searchImportSessionId) params.push(searchImportSessionId)
    } else {
      conditions.push(`(
        LOWER(i.value) LIKE ? ESCAPE '\\\\'
        OR LOWER(COALESCE(i.title, '')) LIKE ? ESCAPE '\\\\'
        OR LOWER(i.item_type) LIKE ? ESCAPE '\\\\'
        OR LOWER(COALESCE(i.source_meta_json, '')) LIKE ? ESCAPE '\\\\'
        OR LOWER(COALESCE(i.custom_fields_json, '')) LIKE ? ESCAPE '\\\\'
        OR CAST(COALESCE(i.import_session_id, 0) AS CHAR) LIKE ? ESCAPE '\\\\'
        ${searchImportSessionId ? 'OR i.import_session_id = ?' : ''}
        OR EXISTS (
          SELECT 1
          FROM item_tags it
          INNER JOIN tags t ON t.id = it.tag_id
          WHERE it.target_type = 'material' AND it.item_id = i.id AND t.name LIKE ? ESCAPE '\\\\'
        )
      )`)
      params.push(keyword, keyword, keyword, keyword, keyword, keyword, tagKeyword)
      if (searchImportSessionId) params.splice(params.length - 1, 0, searchImportSessionId)
    }
  }

  return {
    sql: `WHERE ${conditions.join(' AND ')}`,
    params,
    limit: query.limit,
    offset: query.offset,
    sortMode: query.sortMode,
    customFieldFilters: query.customFieldFilters,
    customFieldSort: query.customFieldSort,
    customFieldGroupBy: query.customFieldGroupBy,
    searchTerm: query.searchTerm,
  }
}

async function loadMaterialPage(conn, filters = {}, options = {}) {
  const normalizedQuery = normalizeMaterialQuery(filters)
  const indexedSearch = normalizedQuery.searchTerm && ['mysql', 'sqlite'].includes(conn.driver)
    ? conn.driver
    : false
  const where = materialWhereClause(filters, { indexedSearch })
  const limit = where.limit
  const offset = where.offset
  const hasCustomQuery = Boolean(
    where.customFieldFilters.length ||
    where.customFieldSort?.fieldId ||
    where.customFieldGroupBy,
  )
  if (hasCustomQuery) {
    const [groupRows] = await conn.execute(
      'SELECT field_schema_json FROM material_groups WHERE id = ? AND deleted_at IS NULL AND archived = 0',
      [Number(filters.groupId)],
    )
    const fieldSchema = normalizeMaterialFieldSchema(parseJsonObject(groupRows[0]?.field_schema_json))
    const customSort = where.customFieldSort?.fieldId
      ? where.customFieldSort
      : where.customFieldGroupBy
        ? { fieldId: where.customFieldGroupBy, direction: 'asc' }
        : null
    if (!options.skipIndexSync) await syncMaterialCustomFieldIndex(conn, filters.groupId)
    const indexedQuery = customFieldIndexQuery(fieldSchema, where.customFieldFilters, customSort)
    const filterSuffix = indexedQuery.filterSql ? ` AND ${indexedQuery.filterSql}` : ''
    const cursorColumns = indexedQuery.sortColumns.length
      ? indexedQuery.sortColumns
      : materialCursorColumns(where.sortMode)
    const cursorSortMode = indexedQuery.sortColumns.length
      ? `custom:${customSort.fieldId}:${customSort.direction}`
      : where.sortMode
    const cursor = decodePageCursor(normalizedQuery.cursor, {
      kind: 'materials-custom',
      sortMode: cursorSortMode,
      valueCount: cursorColumns.length,
    })
    const matchedCount = cursor
      ? cursor.total
      : Number((await conn.query(
          `SELECT COUNT(*) AS count FROM material_items i ${where.sql}${filterSuffix}`,
          [...where.params, ...indexedQuery.params],
        ))[0][0]?.count ?? 0)
    const seek = cursor ? pageCursorSeek(cursorColumns, cursor.values) : { sql: '', params: [] }
    const currentOffset = cursor?.offset ?? offset
    const [idRows] = await conn.query(
      `SELECT i.id, ${indexedQuery.sortSelect || materialCursorSelect()}
       FROM material_items i
       ${indexedQuery.sortJoin}
       ${where.sql}${filterSuffix} ${seek.sql}
       ORDER BY ${indexedQuery.sortOrder || materialOrderBy(where.sortMode)}
       LIMIT ${limit + 1}${cursor ? '' : ` OFFSET ${offset}`}`,
      [...indexedQuery.sortParams, ...where.params, ...indexedQuery.params, ...seek.params],
    )
    const hasMore = idRows.length > limit
    const pageIdRows = idRows.slice(0, limit)
    const orderedIds = pageIdRows.map((row) => Number(row.id))
    if (!orderedIds.length) return pagedResult([], matchedCount, limit, currentOffset, { hasMore: false })
    const placeholders = orderedIds.map(() => '?').join(',')
    const [pageRows] = await conn.query(
      `SELECT ${MATERIAL_ITEM_SELECT_SQL},
              (
                SELECT COUNT(*)
                FROM material_items ranked
                WHERE ranked.group_id = material_items.group_id
                  AND ranked.deleted_at IS NULL
                  AND ranked.id <= material_items.id
              ) AS sequence_number
       FROM material_items
       WHERE id IN (${placeholders}) AND deleted_at IS NULL
         AND ${ACTIVE_MATERIAL_GROUP_EXISTS_SQL}`,
      orderedIds,
    )
    const rowsById = new Map(pageRows.map((row) => [Number(row.id), mapMaterialItem(row)]))
    const items = orderedIds.map((id) => rowsById.get(id)).filter(Boolean)
    if (where.customFieldGroupBy) {
      for (const item of items) item.customFieldGroup = customFieldGroupLabel(item, fieldSchema, where.customFieldGroupBy)
    }
    const lastRow = pageIdRows.at(-1)
    const nextCursor = hasMore && lastRow
      ? encodePageCursor({
          kind: 'materials-custom',
          sortMode: cursorSortMode,
          values: cursorColumns.map((column) => lastRow[column.key] ?? column.value),
          offset: currentOffset + pageIdRows.length,
          total: matchedCount,
        })
      : null
    return pagedResult(items, matchedCount, limit, currentOffset, { hasMore, nextCursor })
  }
  const cursorColumns = materialCursorColumns(where.sortMode)
  const cursor = decodePageCursor(normalizedQuery.cursor, {
    kind: 'materials',
    sortMode: where.sortMode,
    valueCount: cursorColumns.length,
  })
  const total = cursor
    ? cursor.total
    : Number((await conn.query(
        `SELECT COUNT(*) AS count FROM material_items i ${where.sql}`,
        where.params,
      ))[0][0]?.count ?? 0)
  const seek = cursor ? pageCursorSeek(cursorColumns, cursor.values) : { sql: '', params: [] }
  const pageOffset = cursor?.offset ?? offset
  const [rows] = await conn.query(
    `
    SELECT
      i.id,
      i.revision,
      i.group_id,
      i.item_type,
      i.title,
      i.value,
      i.tags_json,
      i.enabled,
      i.weight,
      i.content_hash,
      i.note,
      i.favorite,
      i.pinned,
      i.source_meta_json,
      i.custom_fields_json,
      i.import_session_id,
      (SELECT COUNT(*) FROM material_assets a WHERE a.item_id = i.id) AS asset_count,
      ${MATERIAL_SEQUENCE_NUMBER_SQL},
      DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM material_items i
    ${where.sql} ${seek.sql}
    ORDER BY ${materialOrderBy(where.sortMode)}
    LIMIT ${limit + 1}${cursor ? '' : ` OFFSET ${offset}`}
    `,
    [...where.params, ...seek.params],
  )
  const hasMore = rows.length > limit
  const pageRows = rows.slice(0, limit)
  const lastRow = pageRows.at(-1)
  const nextCursor = hasMore && lastRow
    ? encodePageCursor({
        kind: 'materials',
        sortMode: where.sortMode,
        values: materialCursorColumns(where.sortMode, lastRow).map((column) => column.value),
        offset: pageOffset + pageRows.length,
        total,
      })
    : null
  return pagedResult(pageRows.map(mapMaterialItem), total, limit, pageOffset, { hasMore, nextCursor })
}

async function loadMaterialItem(conn, id) {
  const [rows] = await conn.execute(
    `
    SELECT
      i.id,
      i.revision,
      i.group_id,
      i.item_type,
      i.title,
      i.value,
      i.tags_json,
      i.enabled,
      i.weight,
      i.content_hash,
      i.note,
      i.favorite,
      i.pinned,
      i.source_meta_json,
      i.custom_fields_json,
      i.import_session_id,
      (SELECT COUNT(*) FROM material_assets a WHERE a.item_id = i.id) AS asset_count,
      DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM material_items i
    INNER JOIN material_groups g ON g.id = i.group_id
    WHERE i.id = ? AND i.deleted_at IS NULL AND g.deleted_at IS NULL AND g.archived = 0
    LIMIT 1
    `,
    [id],
  )
  return rows[0] ? mapMaterialItem(rows[0]) : null
}
function assetSourceMeta(sourceMeta, index) {
  if (!sourceMeta || typeof sourceMeta !== 'object' || Array.isArray(sourceMeta)) return null
  const sources = Array.isArray(sourceMeta.sources) ? sourceMeta.sources : []
  const source = sources[index] && typeof sources[index] === 'object' && !Array.isArray(sources[index])
    ? sources[index]
    : null
  if (source) {
    return {
      ...source,
      imageIndex: index,
      sourceLabel: source.sourceLabel ?? sourceMeta.sourceLabel ?? null,
    }
  }
  return {
    ...sourceMeta,
    imageIndex: index,
  }
}

function withAssetSourceMeta(asset, sourceMeta, index) {
  return {
    ...asset,
    sourceMeta: assetSourceMeta(sourceMeta, index),
  }
}
function deletedAtSelect(alias = '') {
  const prefix = alias ? `${alias}.` : ''
  return `DATE_FORMAT(${prefix}deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at`
}

function uniquePositiveIds(ids) {
  return [...new Set((ids ?? []).map(Number).filter((id) => Number.isFinite(id) && id > 0))]
}

async function loadMaterialSnapshots(conn, ids) {
  const itemIds = uniquePositiveIds(ids)
  if (!itemIds.length) return []
  if (itemIds.length > SQL_BATCH_SIZE) {
    const snapshots = []
    for (const batch of chunk(itemIds, SQL_BATCH_SIZE)) {
      snapshots.push(...await loadMaterialSnapshots(conn, batch))
    }
    return snapshots
  }
  const placeholders = itemIds.map(() => '?').join(',')
  const [itemRows] = await conn.query(
    `SELECT
       i.id, i.revision, i.group_id, g.name AS group_name, i.item_type, i.title, i.value, i.tags_json,
       i.enabled, i.weight, i.content_hash, i.note, i.favorite, i.pinned, i.source_meta_json, i.custom_fields_json, i.import_session_id,
       i.client_request_id, i.client_request_hash, i.client_request_index,
       ${deletedAtSelect('i')},
       DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM material_items i
     LEFT JOIN material_groups g ON g.id = i.group_id
     WHERE i.id IN (${placeholders})
     ORDER BY i.id ASC`,
    itemIds,
  )
  const [assetRows] = await conn.query(
    `SELECT id, item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash, source_meta_json,
       thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order,
       DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
     FROM material_assets
     WHERE item_id IN (${placeholders})
     ORDER BY item_id ASC, sort_order ASC, id ASC`,
    itemIds,
  )
  const assetsByItem = new Map()
  for (const row of assetRows) {
    const itemId = Number(row.item_id)
    const current = assetsByItem.get(itemId) ?? []
    current.push({
      id: Number(row.id),
      itemId,
      assetType: row.asset_type,
      fileName: row.file_name,
      filePath: row.file_path,
      mimeType: row.mime_type,
      fileSize: Number(row.file_size ?? 0),
      contentHash: row.content_hash,
      sourceMeta: parseJsonObject(row.source_meta_json),
      thumbnailPath: row.thumbnail_path ?? null,
      thumbnailMimeType: row.thumbnail_mime_type ?? null,
      thumbnailSize: Number(row.thumbnail_size ?? 0),
      sortOrder: Number(row.sort_order ?? 0),
      createdAt: row.created_at,
    })
    assetsByItem.set(itemId, current)
  }
  return itemRows.map((row) => ({
    id: Number(row.id),
    revision: Math.max(1, Number(row.revision) || 1),
    groupId: Number(row.group_id),
    groupName: row.group_name,
    itemType: row.item_type || 'text',
    title: row.title,
    value: row.value,
    tags: parseJsonStringArray(row.tags_json),
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    contentHash: row.content_hash,
    note: row.note ?? null,
    favorite: Number(row.favorite ?? 0) !== 0,
    pinned: Number(row.pinned ?? 0) !== 0,
    sourceMeta: parseJsonObject(row.source_meta_json),
    customFields: parseJsonObject(row.custom_fields_json),
    importSessionId: row.import_session_id ? Number(row.import_session_id) : null,
    clientRequestId: row.client_request_id,
    clientRequestHash: row.client_request_hash,
    clientRequestIndex: row.client_request_index === null ? null : Number(row.client_request_index),
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    assets: assetsByItem.get(Number(row.id)) ?? [],
  }))
}

async function loadQuoteSnapshots(conn, ids) {
  const quoteIds = uniquePositiveIds(ids)
  if (!quoteIds.length) return []
  const rows = []
  for (const batch of chunk(quoteIds, SQL_BATCH_SIZE)) {
    const [batchRows] = await conn.query(
      `SELECT q.id, q.revision, q.group_id, g.name AS group_name, q.value, q.tags_json, q.enabled, q.weight, q.pinned,
         ${deletedAtSelect('q')},
         DATE_FORMAT(q.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
         DATE_FORMAT(q.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
       FROM quote_items q
       LEFT JOIN quote_groups g ON g.id = q.group_id
       WHERE q.id IN (${batch.map(() => '?').join(',')})
       ORDER BY q.id ASC`,
      batch,
    )
    rows.push(...batchRows)
  }
  return rows.map((row) => ({
    id: Number(row.id),
    revision: Math.max(1, Number(row.revision) || 1),
    groupId: Number(row.group_id),
    groupName: row.group_name,
    value: row.value,
    tags: parseJsonStringArray(row.tags_json),
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    pinned: Number(row.pinned ?? 0) !== 0,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}
function optionalTitle(value) {
  const title = `${value ?? ''}`.trim().slice(0, 200)
  return title || null
}
function materialItemType(text, imageCount) {
  if (imageCount && text) return 'mixed'
  if (imageCount > 1) return 'gallery'
  if (imageCount === 1) return 'image'
  return 'text'
}

function materialValue(text, images) {
  if (text) return text
  return images.map((image) => image.fileName).join('\n')
}

function materialTitle(title, text, images) {
  const explicitTitle = optionalTitle(title)
  if (explicitTitle) return explicitTitle
  const firstLine = text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .find(Boolean)
  if (firstLine) return firstLine.slice(0, 80)
  if (images.length === 1) return images[0].fileName
  if (images.length > 1) return `图片组 ${images.length} 张`
  return null
}

function materialAssetInsertValues(asset) {
  return [
    asset.itemId,
    asset.assetType,
    asset.fileName,
    asset.filePath,
    asset.mimeType,
    asset.fileSize,
    asset.contentHash,
    jsonText(asset.sourceMeta),
    asset.thumbnailPath,
    asset.thumbnailMimeType,
    asset.thumbnailSize,
    asset.sortOrder,
  ]
}

async function insertMaterialAssetsFromImages(conn, itemId, images, sourceMeta) {
  return insertMaterialAssetsFromImageIterable(conn, itemId, images, sourceMeta)
}

async function insertMaterialAssetsFromImageIterable(conn, itemId, images, sourceMeta) {
  const assets = []
  const writtenPaths = []
  let index = 0
  try {
    for await (const image of images) {
      const asset = withAssetSourceMeta(await saveMaterialAsset(itemId, image, index), sourceMeta, index)
      writtenPaths.push(...assetStoredPaths(asset))
      assets.push(asset)
      index += 1
    }
    if (!assets.length) return { assets, writtenPaths }
    for (let start = 0; start < assets.length; start += 100) {
      await conn.query(
        `INSERT INTO material_assets
          (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
           source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
         VALUES ?`,
        [assets.slice(start, start + 100).map(materialAssetInsertValues)],
      )
    }
    return { assets, writtenPaths }
  } catch (error) {
    await removeMaterialFiles(writtenPaths)
    throw error
  }
}
function materialTitleFromNames(title, text, imageNames) {
  const explicitTitle = optionalTitle(title)
  if (explicitTitle) return explicitTitle
  const firstLine = text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .find(Boolean)
  if (firstLine) return firstLine.slice(0, 80)
  if (imageNames.length === 1) return imageNames[0].slice(0, 200)
  if (imageNames.length > 1) return `图片组 ${imageNames.length} 张`
  return null
}

export {
  DEFAULT_MATERIAL_PAGE_SIZE,
  deletedAtSelect,
  groupExists,
  insertMaterialAssetsFromImageIterable,
  insertMaterialAssetsFromImages,
  itemGroupId,
  loadItems,
  loadItemsByIds,
  loadItemsForGroups,
  loadMaterialItem,
  loadMaterialPage,
  loadMaterialSnapshots,
  loadQuoteSnapshots,
  materialAssetInsertValues,
  materialItemType,
  materialTitle,
  materialTitleFromNames,
  materialValue,
  optionalTitle,
  pagedResult,
  resolveActiveGroupId,
  uniquePositiveIds,
  withAssetSourceMeta,
}
