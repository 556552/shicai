import { materialLeafGroupSql } from './material-hierarchy.mjs'
import { parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { MAX_RANDOM_CANDIDATE_ITEMS } from './config.mjs'

const SMART_VIEW_FIELDS = new Set([
  'created_at',
  'last_used_at',
  'miss_rounds',
  'weight',
  'tags',
  'ocr_review',
  'favorite',
  'reviewed',
  'reading_status',
  'learning_score',
  'learning_attempts',
  'learning_error',
  'learning_last_at',
  'source',
  'item_type',
  'relation',
])
const SMART_VIEW_OPERATORS = {
  created_at: new Set(['within_days', 'older_than_days']),
  last_used_at: new Set(['unused_days', 'used_within_days', 'never']),
  miss_rounds: new Set(['gte', 'lte']),
  weight: new Set(['gt', 'gte', 'eq', 'lte', 'lt']),
  tags: new Set(['contains_any', 'contains_all', 'excludes']),
  ocr_review: new Set(['is']),
  favorite: new Set(['is']),
  reviewed: new Set(['is']),
  reading_status: new Set(['is']),
  learning_score: new Set(['gte', 'lte']),
  learning_attempts: new Set(['gte', 'lte']),
  learning_error: new Set(['is']),
  learning_last_at: new Set(['unused_days', 'used_within_days', 'never']),
  source: new Set(['contains']),
  item_type: new Set(['in']),
  relation: new Set(['exists', 'type_is', 'related_to']),
}

function smartViewText(value, limit = 240) {
  return `${value ?? ''}`.trim().slice(0, limit)
}

function smartViewNumber(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, Math.min(1_000_000, number)) : fallback
}

function smartViewStringList(value, limit = 100) {
  const source = Array.isArray(value) ? value : `${value ?? ''}`.split(/[,，]/)
  return [...new Set(source.map((entry) => smartViewText(entry, 64).replace(/^#+/, '').toLowerCase()).filter(Boolean))].slice(0, limit)
}

export function normalizeSmartViewRule(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const conditions = Array.isArray(source.conditions)
    ? source.conditions.slice(0, 50).map((condition) => {
        const item = condition && typeof condition === 'object' && !Array.isArray(condition) ? condition : {}
        const field = SMART_VIEW_FIELDS.has(item.field) ? item.field : 'created_at'
        const allowedOperators = SMART_VIEW_OPERATORS[field]
        const operator = allowedOperators.has(item.operator) ? item.operator : [...allowedOperators][0]
        let conditionValue = item.value
        if (['created_at', 'last_used_at', 'miss_rounds', 'weight', 'learning_score', 'learning_attempts', 'learning_last_at'].includes(field)) {
          conditionValue = smartViewNumber(conditionValue)
        } else if (['tags', 'item_type'].includes(field)) {
          conditionValue = smartViewStringList(conditionValue)
        } else if (['ocr_review', 'favorite', 'reviewed'].includes(field)) {
          conditionValue = conditionValue !== false
        } else if (field === 'reading_status') {
          conditionValue = ['unread', 'reading', 'read'].includes(item.value) ? item.value : 'unread'
        } else if (field === 'relation') {
          if (operator === 'exists') conditionValue = conditionValue !== false
          else if (operator === 'related_to') conditionValue = smartViewNumber(conditionValue)
          else conditionValue = smartViewText(conditionValue, 64)
        } else {
          conditionValue = smartViewText(conditionValue).toLowerCase()
        }
        return { field, operator, value: conditionValue }
      })
    : []
  return {
    version: 1,
    match: source.match === 'any' ? 'any' : 'all',
    groupIds: [...new Set((source.groupIds ?? []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, 5000),
    conditions,
  }
}

function smartViewLikePattern(value) {
  return `%${`${value}`.replace(/[\\%_]/g, (part) => `\\${part}`)}%`
}

function numericComparison(column, operator, value) {
  const comparisons = { eq: '=', gt: '>', gte: '>=', lt: '<', lte: '<=' }
  const comparison = comparisons[operator] ?? '>='
  return { sql: `${column} ${comparison} ?`, params: [smartViewNumber(value)] }
}

function tagExistsSql(comparison = '=') {
  return `EXISTS (
    SELECT 1
    FROM item_tags it
    INNER JOIN tags t ON t.id = it.tag_id
    WHERE it.target_type = 'material' AND it.item_id = i.id AND t.name ${comparison} ?
  )`
}

function reviewedConditionSql() {
  return `EXISTS (
    SELECT 1
    FROM memory_cards mc
    INNER JOIN memory_plans mp ON mp.card_id = mc.id
    WHERE mc.source_item_id = i.id AND mp.enabled = 1 AND mp.review_count > 0
  )`
}

function ocrReviewConditionSql() {
  return `(
    LOWER(COALESCE(i.source_meta_json, '')) LIKE '%"needsreview":true%'
    OR ${tagExistsSql('=')}
  )`
}

function smartViewConditionSql(condition) {
  const field = condition.field
  const operator = condition.operator
  const value = condition.value
  if (field === 'created_at') {
    const comparison = operator === 'older_than_days' ? '<' : '>='
    return { sql: `i.created_at ${comparison} DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)`, params: [Math.floor(smartViewNumber(value))] }
  }
  if (field === 'last_used_at') {
    const days = Math.floor(smartViewNumber(value))
    if (operator === 'never') return { sql: '(rs.item_id IS NULL OR rs.hit_count = 0)', params: [] }
    if (operator === 'used_within_days') {
      return { sql: 'rs.last_hit_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)', params: [days] }
    }
    return {
      sql: `(
        rs.last_hit_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)
        OR (rs.last_hit_at IS NULL AND i.created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY))
      )`,
      params: [days, days],
    }
  }
  if (field === 'miss_rounds') {
    return numericComparison('GREATEST(COALESCE(rgs.current_round, 0) - COALESCE(rs.last_hit_round, rgs.current_round, 0), 0)', operator, value)
  }
  if (field === 'weight') return numericComparison('i.weight', operator, value)
  if (field === 'tags') {
    const tags = smartViewStringList(value)
    if (!tags.length) return { sql: '1 = 1', params: [] }
    if (operator === 'contains_all') {
      return { sql: tags.map(() => tagExistsSql()).join(' AND '), params: tags }
    }
    const joined = tags.map(() => tagExistsSql()).join(' OR ')
    return { sql: operator === 'excludes' ? `NOT (${joined})` : `(${joined})`, params: tags }
  }
  if (field === 'ocr_review') {
    const expected = value !== false
    return { sql: expected ? ocrReviewConditionSql() : `NOT ${ocrReviewConditionSql()}`, params: ['ocr待校对'] }
  }
  if (field === 'favorite') return { sql: `i.favorite = ${value === false ? '0' : '1'}`, params: [] }
  if (field === 'reviewed') {
    const sql = reviewedConditionSql()
    return { sql: value === false ? `NOT ${sql}` : sql, params: [] }
  }
  if (field === 'reading_status') {
    const status = ['unread', 'reading', 'read'].includes(value) ? value : 'unread'
    return {
      sql: `COALESCE((
        SELECT reading_state.status
        FROM material_reading_states reading_state
        WHERE reading_state.item_id = i.id
      ), 'unread') = ?`,
      params: [status],
    }
  }
  if (field === 'learning_score') {
    return numericComparison(`COALESCE((
      SELECT AVG(learning_score.score) * 100
      FROM learning_attempts learning_score
      WHERE learning_score.object_type = 'material' AND learning_score.object_id = i.id
    ), 0)`, operator, value)
  }
  if (field === 'learning_attempts') {
    return numericComparison(`(
      SELECT COUNT(*)
      FROM learning_attempts learning_count
      WHERE learning_count.object_type = 'material' AND learning_count.object_id = i.id
    )`, operator, value)
  }
  if (field === 'learning_error') {
    return {
      sql: `EXISTS (
        SELECT 1
        FROM learning_attempts learning_error
        WHERE learning_error.object_type = 'material'
          AND learning_error.object_id = i.id
          AND learning_error.error_type = ?
      )`,
      params: [smartViewText(value, 32)],
    }
  }
  if (field === 'learning_last_at') {
    const days = Math.floor(smartViewNumber(value))
    const latest = `(
      SELECT MAX(learning_last.created_at)
      FROM learning_attempts learning_last
      WHERE learning_last.object_type = 'material' AND learning_last.object_id = i.id
    )`
    if (operator === 'never') return { sql: `${latest} IS NULL`, params: [] }
    if (operator === 'used_within_days') {
      return { sql: `${latest} >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)`, params: [days] }
    }
    return { sql: `(${latest} < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY) OR ${latest} IS NULL)`, params: [days] }
  }
  if (field === 'source') {
    return {
      sql: `(
        LOWER(COALESCE(i.source_meta_json, '')) LIKE ? ESCAPE '\\\\'
        OR CAST(COALESCE(i.import_session_id, 0) AS CHAR) LIKE ? ESCAPE '\\\\'
      )`,
      params: [smartViewLikePattern(value), smartViewLikePattern(value)],
    }
  }
  if (field === 'item_type') {
    const itemTypes = smartViewStringList(value).filter((type) => ['text', 'image', 'gallery', 'mixed'].includes(type))
    if (!itemTypes.length) return { sql: '1 = 0', params: [] }
    return { sql: `i.item_type IN (${itemTypes.map(() => '?').join(',')})`, params: itemTypes }
  }
  if (field === 'relation') {
    const existsSql = `EXISTS (
      SELECT 1 FROM material_relations relation_edge
      WHERE relation_edge.source_item_id = i.id OR relation_edge.target_item_id = i.id
    )`
    if (operator === 'exists') {
      return { sql: value === false ? `NOT ${existsSql}` : existsSql, params: [] }
    }
    if (operator === 'related_to') {
      const relatedId = Math.floor(smartViewNumber(value))
      return {
        sql: `EXISTS (
          SELECT 1 FROM material_relations relation_edge
          WHERE (relation_edge.source_item_id = i.id AND relation_edge.target_item_id = ?)
             OR (relation_edge.target_item_id = i.id AND relation_edge.source_item_id = ?)
        )`,
        params: [relatedId, relatedId],
      }
    }
    return {
      sql: `EXISTS (
        SELECT 1 FROM material_relations relation_edge
        WHERE (relation_edge.source_item_id = i.id OR relation_edge.target_item_id = i.id)
          AND relation_edge.type_key = ?
      )`,
      params: [smartViewText(value, 64)],
    }
  }
  return { sql: '1 = 1', params: [] }
}

export function smartViewWhereClause(ruleValue) {
  const rule = normalizeSmartViewRule(ruleValue)
  const baseConditions = [
    'i.deleted_at IS NULL',
    'i.enabled = 1',
    `EXISTS (SELECT 1 FROM material_groups g WHERE g.id = i.group_id AND ${materialLeafGroupSql()})`,
  ]
  const params = []
  if (rule.groupIds.length) {
    baseConditions.push(`i.group_id IN (${rule.groupIds.map(() => '?').join(',')})`)
    params.push(...rule.groupIds)
  }
  const conditionParts = rule.conditions.map(smartViewConditionSql)
  if (conditionParts.length) {
    baseConditions.push(`(${conditionParts.map((part) => `(${part.sql})`).join(rule.match === 'any' ? ' OR ' : ' AND ')})`)
    conditionParts.forEach((part) => params.push(...part.params))
  }
  return { sql: baseConditions.join(' AND '), params, rule }
}

export function mapSmartView(row, itemCount = undefined) {
  return {
    id: Number(row.id),
    name: row.name,
    description: row.description ?? '',
    rule: normalizeSmartViewRule(parseJsonObject(row.rule_json)),
    ...(itemCount === undefined ? {} : { itemCount: Number(itemCount) }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function loadSmartViewRow(conn, id) {
  const [rows] = await conn.execute(
    `SELECT id, name, description, rule_json,
       DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM smart_views WHERE id = ?`,
    [id],
  )
  return rows[0] ?? null
}

export async function countSmartViewItems(conn, rule) {
  const where = smartViewWhereClause(rule)
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS count
     FROM material_items i
     LEFT JOIN random_item_stats rs ON rs.item_id = i.id
     LEFT JOIN random_group_stats rgs ON rgs.group_id = i.group_id
     WHERE ${where.sql}`,
    where.params,
  )
  return Number(rows[0]?.count ?? 0)
}

export async function countSmartViews(conn, views, batchSize = 5) {
  const counts = new Map()
  for (let offset = 0; offset < views.length; offset += batchSize) {
    const batch = views.slice(offset, offset + batchSize)
    const params = []
    const branches = batch.map((view) => {
      const where = smartViewWhereClause(view.rule)
      params.push(view.id, ...where.params)
      return `SELECT ? AS view_id, COUNT(*) AS count
        FROM material_items i
        LEFT JOIN random_item_stats rs ON rs.item_id = i.id
        LEFT JOIN random_group_stats rgs ON rgs.group_id = i.group_id
        WHERE ${where.sql}`
    })
    if (!branches.length) continue
    // 中文注释：不同规则仍需独立计算，但合并为有界 UNION 批次，避免集合数量线性放大数据库往返。
    const [rows] = await conn.query(branches.join('\nUNION ALL\n'), params)
    rows.forEach((row) => counts.set(Number(row.view_id), Number(row.count ?? 0)))
  }
  return counts
}

function mapSmartViewMaterial(row) {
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
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const SMART_VIEW_MATERIAL_SELECT_SQL = `
       i.id, i.revision, i.group_id, i.item_type, i.title, i.value, i.tags_json, i.enabled, i.weight,
       i.content_hash, i.note, i.favorite, i.pinned, i.source_meta_json, i.custom_fields_json, i.import_session_id,
       (SELECT COUNT(*) FROM material_assets a WHERE a.item_id = i.id) AS asset_count,
       DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
`

const SMART_VIEW_RANDOM_CANDIDATE_SELECT_SQL = `
       i.id, i.revision, i.group_id, i.item_type, i.title, i.value, i.tags_json, i.enabled, i.weight,
       i.content_hash, i.custom_fields_json
`

export async function loadSmartViewItems(conn, rule, options = {}) {
  const where = smartViewWhereClause(rule)
  const limit = Math.min(200_000, Math.max(1, Math.floor(Number(options.limit) || 50_000)))
  if (options.randomCandidate === true) {
    const [rows] = await conn.query(
      `SELECT ${SMART_VIEW_RANDOM_CANDIDATE_SELECT_SQL}
       FROM material_items i
       LEFT JOIN random_item_stats rs ON rs.item_id = i.id
       LEFT JOIN random_group_stats rgs ON rgs.group_id = i.group_id
       WHERE ${where.sql}
       ORDER BY i.id ASC
       LIMIT ${MAX_RANDOM_CANDIDATE_ITEMS + 1}`,
      where.params,
    )
    if (rows.length > MAX_RANDOM_CANDIDATE_ITEMS) {
      throw new Error(`随机候选超过 ${MAX_RANDOM_CANDIDATE_ITEMS} 条，请缩小智能集合范围或调整 MAX_RANDOM_CANDIDATE_ITEMS`)
    }
    return rows.map(mapSmartViewMaterial)
  }
  const [rows] = await conn.query(
    `SELECT ${SMART_VIEW_MATERIAL_SELECT_SQL}
     FROM material_items i
     LEFT JOIN random_item_stats rs ON rs.item_id = i.id
     LEFT JOIN random_group_stats rgs ON rgs.group_id = i.group_id
     WHERE ${where.sql}
     ORDER BY i.id ASC
     LIMIT ${limit}`,
    where.params,
  )
  return rows.map(mapSmartViewMaterial)
}

export async function loadSmartViewItemIds(conn, rule) {
  const where = smartViewWhereClause(rule)
  const [rows] = await conn.query(
    `SELECT i.id
     FROM material_items i
     LEFT JOIN random_item_stats rs ON rs.item_id = i.id
     LEFT JOIN random_group_stats rgs ON rgs.group_id = i.group_id
     WHERE ${where.sql}`,
    where.params,
  )
  return rows.map((row) => Number(row.id)).filter((id) => Number.isFinite(id) && id > 0)
}

export async function loadSmartViewGroupIds(conn, rule) {
  const where = smartViewWhereClause(rule)
  const [rows] = await conn.query(
    `SELECT DISTINCT i.group_id
     FROM material_items i
     LEFT JOIN random_item_stats rs ON rs.item_id = i.id
     LEFT JOIN random_group_stats rgs ON rgs.group_id = i.group_id
     WHERE ${where.sql}`,
    where.params,
  )
  return rows.map((row) => Number(row.group_id)).filter((id) => Number.isFinite(id) && id > 0)
}

export async function previewSmartView(conn, rule, limit = 8) {
  const where = smartViewWhereClause(rule)
  const previewLimit = Math.min(100, Math.max(1, Math.floor(Number(limit) || 8)))
  const [countRows] = await conn.query(
    `SELECT COUNT(*) AS count
     FROM material_items i
     LEFT JOIN random_item_stats rs ON rs.item_id = i.id
     LEFT JOIN random_group_stats rgs ON rgs.group_id = i.group_id
     WHERE ${where.sql}`,
    where.params,
  )
  const [rows] = await conn.query(
    `SELECT i.id, i.group_id, g.name AS group_name, i.item_type, i.title, i.value, i.weight,
       COALESCE(rs.hit_count, 0) AS hit_count,
       GREATEST(COALESCE(rgs.current_round, 0) - COALESCE(rs.last_hit_round, rgs.current_round, 0), 0) AS miss_rounds,
       DATE_FORMAT(rs.last_hit_at, '%Y-%m-%d %H:%i:%s') AS last_used_at,
       DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
     FROM material_items i
     INNER JOIN material_groups g ON g.id = i.group_id
     LEFT JOIN random_item_stats rs ON rs.item_id = i.id
     LEFT JOIN random_group_stats rgs ON rgs.group_id = i.group_id
     WHERE ${where.sql}
     ORDER BY i.updated_at DESC, i.id DESC
     LIMIT ${previewLimit}`,
    where.params,
  )
  return {
    total: Number(countRows[0]?.count ?? 0),
    samples: rows.map((row) => ({
      id: Number(row.id),
      groupId: Number(row.group_id),
      groupName: row.group_name,
      itemType: row.item_type,
      title: row.title,
      value: row.value,
      weight: Number(row.weight ?? 1),
      hitCount: Number(row.hit_count ?? 0),
      missRounds: Number(row.miss_rounds ?? 0),
      lastUsedAt: row.last_used_at ?? null,
      createdAt: row.created_at,
    })),
  }
}