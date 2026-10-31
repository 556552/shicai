import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { materialNodeFromRow } from './relation-helpers.mjs'
import { rankRelationSuggestions, relationSuggestionConfig, suggestionTerms } from './material-relation-suggestions-ranking.mjs'

function activeMaterial(item, group) {
  return `${item}.deleted_at IS NULL AND ${item}.enabled = 1 AND ${group}.deleted_at IS NULL AND ${group}.archived = 0`
}

function existingRelation(direction, { item = 'i', typed = false } = {}) {
  const outgoing = direction === 'outgoing'
  return `EXISTS (
    SELECT 1 FROM material_relations r
    INNER JOIN material_items other ON other.id = r.${outgoing ? 'target' : 'source'}_item_id
    INNER JOIN material_groups other_group ON other_group.id = other.group_id
    WHERE r.${outgoing ? 'source' : 'target'}_item_id = ${item}.id
      AND ${activeMaterial('other', 'other_group')}${typed ? ' AND r.type_key = ?' : ''}
  )`
}

function nodeColumns(textLimit) {
  return `i.id AS node_id, i.group_id AS node_group_id, i.item_type AS node_item_type,
    i.title AS node_title, SUBSTR(i.value, 1, ${textLimit}) AS node_value, g.name AS node_group_name`
}

function candidateScope(itemId, groupId) {
  const conditions = [activeMaterial('i', 'g'), 'i.id <> ?',
    'NOT EXISTS (SELECT 1 FROM material_relations r WHERE r.source_item_id = ? AND r.target_item_id = i.id)',
    'NOT EXISTS (SELECT 1 FROM material_relations r WHERE r.target_item_id = ? AND r.source_item_id = i.id)']
  const params = [itemId, itemId, itemId]
  if (groupId) { conditions.push('i.group_id = ?'); params.push(groupId) }
  return { sql: conditions.join(' AND '), params }
}

async function recallCandidates(conn, source, terms, scope, limit) {
  const tables = 'FROM material_items i INNER JOIN material_groups g ON g.id = i.group_id'
  const [tagRows] = await conn.query(
    `SELECT DISTINCT i.id ${tables}
     INNER JOIN item_tags candidate_tag ON candidate_tag.target_type = 'material' AND candidate_tag.item_id = i.id
     INNER JOIN item_tags source_tag ON source_tag.target_type = 'material'
       AND source_tag.item_id = ? AND source_tag.tag_id = candidate_tag.tag_id
     WHERE ${scope.sql} ORDER BY i.id DESC LIMIT ?`,
    [Number(source.node_id), ...scope.params, limit + 1],
  )
  let lexicalRows = []
  // 沿用既有全文索引；SQL 只召回窄 ID，正文在候选去重、限额之后读取。
  const query = terms.filter((term) => conn.driver !== 'sqlite' || [...term].length >= 3)
    .map((term) => conn.driver === 'sqlite' ? `"${term.replaceAll('"', '""')}"` : `${term.replace(/[^\p{L}\p{N}_]/gu, '')}*`)
    .filter((term) => term !== '*').join(conn.driver === 'sqlite' ? ' OR ' : ' ')
  if (query) {
    const match = conn.driver === 'sqlite'
      ? 'i.id IN (SELECT rowid FROM material_items_fts WHERE material_items_fts MATCH ?)'
      : 'MATCH(i.title, i.value, i.tags_json, i.note) AGAINST (? IN BOOLEAN MODE)'
    const [rows] = await conn.query(
      `SELECT i.id ${tables} WHERE ${scope.sql} AND ${match} ORDER BY i.id DESC LIMIT ?`,
      [...scope.params, query, limit + 1],
    )
    lexicalRows = rows
  }
  // 交替合并两个召回来源，单个热门标签不会挤掉全部正文相关候选。
  const ids = new Set()
  for (let index = 0; index < Math.max(tagRows.length, lexicalRows.length); index += 1) {
    if (tagRows[index]) ids.add(Number(tagRows[index].id))
    if (lexicalRows[index]) ids.add(Number(lexicalRows[index].id))
  }
  let limited = tagRows.length > limit || lexicalRows.length > limit || ids.size > limit
  if (ids.size < limit) {
    const [recent] = await conn.query(
      `SELECT i.id ${tables} WHERE ${scope.sql} ORDER BY i.id DESC LIMIT ?`, [...scope.params, limit + 1],
    )
    for (const row of recent) ids.add(Number(row.id))
    limited ||= recent.length > limit || ids.size > limit
  }
  return { ids: [...ids].slice(0, limit), limited }
}

async function loadSuggestionCandidates(conn, payload, config) {
  const [sourceRows] = await conn.query(
    `SELECT ${nodeColumns(config.textLimit)}, SUBSTR(i.tags_json, 1, ${config.tagTextLimit}) AS tags_json,
      (${existingRelation('outgoing')} OR ${existingRelation('incoming')}) AS has_relations
     FROM material_items i INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.id = ? AND ${activeMaterial('i', 'g')}`, [payload.itemId],
  )
  const source = sourceRows[0]
  if (!source) throw new Error('素材不存在、已停用或所在素材库已归档')
  const terms = suggestionTerms(source)
  const scope = candidateScope(payload.itemId, payload.groupId)
  const recalled = await recallCandidates(conn, source, terms, scope, config.candidateLimit)
  let candidates = []
  if (recalled.ids.length) {
    const [rows] = await conn.query(
      `SELECT ${nodeColumns(config.textLimit)}, SUBSTR(i.tags_json, 1, ${config.tagTextLimit}) AS tags_json
       FROM material_items i INNER JOIN material_groups g ON g.id = i.group_id
       WHERE i.id IN (${recalled.ids.map(() => '?').join(',')}) AND ${scope.sql}`,
      [...recalled.ids, ...scope.params],
    )
    candidates = rows
  }
  return { source, candidates, terms, limited: recalled.limited }
}

export async function loadRelationSuggestions(withReadConn, payload, config = relationSuggestionConfig()) {
  const { source, candidates, terms, limited } = await withReadConn((conn) => loadSuggestionCandidates(conn, payload, config))
  const ranked = []
  // 候选评分不占数据库连接；高限额下每 20 条让出事件循环，保持其他请求可响应。
  for (let start = 0; start < candidates.length; start += 20) {
    ranked.push(...rankRelationSuggestions(source, candidates.slice(start, start + 20), terms, payload.limit))
    if (start + 20 < candidates.length) await yieldToEventLoop()
  }
  return {
    itemId: Number(payload.itemId),
    suggestions: ranked.sort((left, right) => right.score - left.score || right.item.id - left.item.id).slice(0, payload.limit),
    candidateCount: candidates.length,
    limited,
    sourceIsolated: Number(source.has_relations) === 0,
    terms,
  }
}

export async function loadRelationHealth(conn, payload) {
  const { groupId, kind, typeKey, direction, afterId, limit } = payload
  if (kind === 'missing_prerequisite') {
    const [types] = await conn.query(
      'SELECT type_key FROM material_relation_types WHERE type_key = ? AND enabled = 1 AND symmetric = 0', [typeKey],
    )
    if (!types.length) throw new Error('请选择启用的非对称关系类型作为前置检查规则')
  }
  const conditions = [activeMaterial('i', 'g'), 'i.id > ?']
  const params = [afterId]
  if (groupId) { conditions.push('i.group_id = ?'); params.push(groupId) }
  if (kind === 'missing_prerequisite') {
    conditions.push(`NOT ${existingRelation(direction, { typed: true })}`)
    params.push(typeKey)
  } else {
    conditions.push(`NOT ${existingRelation('outgoing')}`, `NOT ${existingRelation('incoming')}`)
  }
  // 前置规则由调用者明确选定；无关系的节点也可能是合法起点，这里只提供待检查清单。
  const [rows] = await conn.query(
    `SELECT ${nodeColumns(240)} FROM material_items i INNER JOIN material_groups g ON g.id = i.group_id
     WHERE ${conditions.join(' AND ')} ORDER BY i.id ASC LIMIT ?`, [...params, limit + 1],
  )
  const items = rows.slice(0, limit).map((row) => materialNodeFromRow(row, 'node'))
  return { items, nextCursor: rows.length > limit ? items.at(-1).id : null, kind, typeKey, direction }
}