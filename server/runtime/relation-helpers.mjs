import { normalizeMaterialFieldSchema } from '../../shared/customFields.mjs'

const MATERIAL_NODE_PREVIEW_LENGTH = 240

// SQL 只投影预览；短结果回退原值，兼容桌面 SUBSTR 遇 NUL 截断，最终仍按 UTF-16 裁切。
function materialPreviewSql(column) {
  const preview = `SUBSTR(${column}, 1, ${MATERIAL_NODE_PREVIEW_LENGTH})`
  return `CASE WHEN CHAR_LENGTH(${preview}) < ${MATERIAL_NODE_PREVIEW_LENGTH} THEN ${column} ELSE ${preview} END`
}

export const LEARNING_ROLES = new Set(['none', 'path', 'contradiction'])

export function relationTypeFromRow(row) {
  const learningRole = LEARNING_ROLES.has(`${row.learning_role ?? ''}`)
    ? `${row.learning_role}`
    : 'none'
  return {
    key: `${row.type_key}`,
    forwardName: `${row.forward_name}`,
    reverseName: `${row.reverse_name}`,
    symmetric: Number(row.symmetric) !== 0,
    color: row.color ? `${row.color}` : null,
    enabled: Number(row.enabled) !== 0,
    sortOrder: Number(row.sort_order ?? 0),
    learningRole,
  }
}

export function materialNodeFromRow(row, prefix) {
  return {
    id: Number(row[`${prefix}_id`]),
    groupId: Number(row[`${prefix}_group_id`]),
    groupName: `${row[`${prefix}_group_name`] ?? ''}`,
    itemType: `${row[`${prefix}_item_type`] ?? 'text'}`,
    title: row[`${prefix}_title`] === null ? null : `${row[`${prefix}_title`]}`,
    valuePreview: `${row[`${prefix}_value`] ?? ''}`.slice(0, MATERIAL_NODE_PREVIEW_LENGTH),
  }
}

export function relationFromRow(row) {
  return {
    id: Number(row.id),
    revision: Number(row.revision ?? 1),
    sourceItemId: Number(row.source_item_id),
    targetItemId: Number(row.target_item_id),
    typeKey: `${row.type_key}`,
    context: `${row.context_text ?? ''}`,
    createdAt: `${row.created_at ?? ''}`,
    updatedAt: `${row.updated_at ?? ''}`,
    type: relationTypeFromRow(row),
    source: materialNodeFromRow(row, 'source'),
    target: materialNodeFromRow(row, 'target'),
  }
}

export const RELATION_SELECT = `
  SELECT r.id, r.source_item_id, r.target_item_id, r.type_key, r.context_text, r.revision,
    r.created_at, r.updated_at,
    t.forward_name, t.reverse_name, t.symmetric, t.color, t.enabled, t.sort_order,
    t.learning_role,
    source.id AS source_id, source.group_id AS source_group_id, source.item_type AS source_item_type,
    source.title AS source_title, ${materialPreviewSql('source.value')} AS source_value, source_group.name AS source_group_name,
    target.id AS target_id, target.group_id AS target_group_id, target.item_type AS target_item_type,
    target.title AS target_title, ${materialPreviewSql('target.value')} AS target_value, target_group.name AS target_group_name
  FROM material_relations r
  INNER JOIN material_relation_types t ON t.type_key = r.type_key
  INNER JOIN material_items source ON source.id = r.source_item_id AND source.deleted_at IS NULL
  INNER JOIN material_groups source_group ON source_group.id = source.group_id AND source_group.deleted_at IS NULL
  INNER JOIN material_items target ON target.id = r.target_item_id AND target.deleted_at IS NULL
  INNER JOIN material_groups target_group ON target_group.id = target.group_id AND target_group.deleted_at IS NULL`

function safeIds(values) {
  return [...new Set((values ?? []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))]
}

function safeTypeKeys(values) {
  return [...new Set((values ?? []).map((key) => `${key ?? ''}`.trim()).filter((key) => /^[a-z][a-z0-9_-]{0,63}$/.test(key)))]
}

export async function relationRowsByIds(conn, relationIds) {
  const ids = safeIds(relationIds)
  if (!ids.length) return []
  const placeholders = ids.map(() => '?').join(',')
  const [rows] = await conn.query(
    `${RELATION_SELECT} WHERE r.id IN (${placeholders}) ORDER BY r.id`,
    ids,
  )
  return rows.map(relationFromRow)
}

export async function materialNodesByIds(conn, itemIds) {
  const ids = safeIds(itemIds)
  if (!ids.length) return []
  const placeholders = ids.map(() => '?').join(',')
  const [rows] = await conn.query(
    `SELECT i.id AS node_id, i.group_id AS node_group_id, i.item_type AS node_item_type,
       i.title AS node_title, ${materialPreviewSql('i.value')} AS node_value, g.name AS node_group_name
     FROM material_items i
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.id IN (${placeholders}) AND i.deleted_at IS NULL AND g.deleted_at IS NULL`,
    ids,
  )
  return rows.map((row) => materialNodeFromRow(row, 'node'))
}

// 中文注释：MySQL 预处理协议对 LIMIT ? 不稳定，这里用 query 绑定，避免 mysqld_stmt_execute。
export async function loadRelationsForItem(conn, itemId, limit) {
  const [rows] = await conn.query(
    `${RELATION_SELECT}
     WHERE r.source_item_id = ? OR r.target_item_id = ?
     ORDER BY r.updated_at DESC, r.id DESC
     LIMIT ?`,
    [itemId, itemId, limit],
  )
  return rows.map(relationFromRow)
}

export async function loadRelationSummary(conn, itemId) {
  const [rows] = await conn.query(
    `SELECT
       SUM(CASE WHEN r.source_item_id = ? THEN 1 ELSE 0 END) AS outgoing_count,
       SUM(CASE WHEN r.target_item_id = ? AND t.symmetric = 0 THEN 1 ELSE 0 END) AS incoming_count,
       COUNT(*) AS total
     FROM material_relations r
     INNER JOIN material_relation_types t ON t.type_key = r.type_key
     INNER JOIN material_items source ON source.id = r.source_item_id AND source.deleted_at IS NULL
     INNER JOIN material_items target ON target.id = r.target_item_id AND target.deleted_at IS NULL
     WHERE r.source_item_id = ? OR r.target_item_id = ?`,
    [itemId, itemId, itemId, itemId],
  )
  const row = rows[0] ?? {}
  return {
    outgoingCount: Number(row.outgoing_count ?? 0),
    incomingCount: Number(row.incoming_count ?? 0),
    total: Number(row.total ?? 0),
  }
}

export function filterGraphRelations(relations, { typeKeys = [], groupId = null } = {}) {
  const allowedTypes = new Set(safeTypeKeys(typeKeys))
  const scopedGroupId = Number(groupId)
  return relations.filter((relation) => {
    if (allowedTypes.size && !allowedTypes.has(relation.typeKey)) return false
    if (Number.isSafeInteger(scopedGroupId) && scopedGroupId > 0) {
      return relation.source.groupId === scopedGroupId || relation.target.groupId === scopedGroupId
    }
    return true
  })
}

export function graphFromRelations(rootItemId, relations, extraNodes = [], nodeLimit = Infinity) {
  const nodes = new Map()
  const edges = []
  for (const node of extraNodes.slice(0, nodeLimit)) nodes.set(node.id, node)
  for (const relation of relations) {
    // 无起点的分组查询按边取候选，最终需按不同端点计数，不能把边数误当节点数。
    const added = new Set([relation.source.id, relation.target.id].filter((id) => !nodes.has(id))).size
    if (nodes.size + added > nodeLimit) continue
    nodes.set(relation.source.id, relation.source)
    nodes.set(relation.target.id, relation.target)
    edges.push(relation)
  }
  return {
    rootItemId,
    nodes: [...nodes.values()],
    edges,
  }
}

export async function loadLearningPlan(conn, itemId, strategy) {
  const role = strategy === 'contradiction' ? 'contradiction' : 'path'
  const relations = await loadRelationsForItem(conn, itemId, 300)
  const matched = relations.filter((relation) => relation.type.learningRole === role && relation.type.enabled)
  const seen = new Set()
  const items = []
  const pairs = []
  for (const relation of matched) {
    const related = relation.sourceItemId === itemId ? relation.target : relation.source
    if (seen.has(related.id)) continue
    seen.add(related.id)
    items.push(related)
    pairs.push({
      typeKey: relation.typeKey,
      typeName: relation.sourceItemId === itemId || relation.type.symmetric
        ? relation.type.forwardName
        : relation.type.reverseName,
      item: related,
    })
  }
  return { strategy: role, itemId, items, pairs }
}

export async function loadGroupGraphRelations(conn, { groupId, typeKeys, limit }) {
  const conditions = []
  const parameters = []
  if (Number.isSafeInteger(Number(groupId)) && Number(groupId) > 0) {
    conditions.push('(source.group_id = ? OR target.group_id = ?)')
    parameters.push(Number(groupId), Number(groupId))
  }
  const allowedTypes = safeTypeKeys(typeKeys)
  if (allowedTypes.length) {
    conditions.push(`r.type_key IN (${allowedTypes.map(() => '?').join(',')})`)
    parameters.push(...allowedTypes)
  }
  parameters.push(limit)
  const [rows] = await conn.query(
    `${RELATION_SELECT}
     ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
     ORDER BY r.updated_at DESC, r.id DESC
     LIMIT ?`,
    parameters,
  )
  return rows.map(relationFromRow)
}

async function loadTypeRow(conn, typeKey) {
  const [rows] = await conn.query(
    `SELECT type_key, symmetric, enabled
     FROM material_relation_types
     WHERE type_key = ?`,
    [typeKey],
  )
  return rows[0] ?? null
}

export async function insertMaterialRelation(conn, {
  sourceItemId,
  targetItemId,
  typeKey,
  context = '',
  metadata = null,
}) {
  if (sourceItemId === targetItemId) return null
  const type = await loadTypeRow(conn, typeKey)
  if (!type || Number(type.enabled) === 0) return null
  let sourceId = Number(sourceItemId)
  let targetId = Number(targetItemId)
  if (Number(type.symmetric) !== 0 && sourceId > targetId) {
    [sourceId, targetId] = [targetId, sourceId]
  }
  try {
    const [result] = await conn.execute(
      `INSERT INTO material_relations
         (source_item_id, target_item_id, type_key, context_text, metadata_json)
       VALUES (?, ?, ?, ?, ?)`,
      [sourceId, targetId, typeKey, context || null, metadata ? JSON.stringify(metadata) : null],
    )
    return Number(result.insertId)
  } catch (error) {
    if (
      error?.code === 'ER_DUP_ENTRY'
      || error?.code === 'ER_NO_REFERENCED_ROW_2'
      || /unique|duplicate|foreign key/i.test(`${error?.message ?? ''}`)
    ) return null
    throw error
  }
}

export async function ensureDerivedFromRelation(conn, sourceItemId, targetItemId) {
  try {
    return await insertMaterialRelation(conn, {
      sourceItemId,
      targetItemId,
      typeKey: 'derived_from',
      metadata: { source: 'reading_annotation' },
    })
  } catch (error) {
    if (/no such table|doesn't exist|unknown table/i.test(`${error?.message ?? ''}`)) return null
    throw error
  }
}

function parseCustomFields(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return { ...value }
  try {
    const parsed = JSON.parse(value || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function relationFieldTypeKey(field) {
  const key = `${field.relationTypeKey ?? 'related'}`.trim()
  return /^[a-z][a-z0-9_-]{0,63}$/.test(key) ? key : 'related'
}

async function neighborIdsByType(conn, itemId, typeKeys) {
  const keys = safeTypeKeys(typeKeys)
  if (!keys.length) return new Map()
  const placeholders = keys.map(() => '?').join(',')
  const [rows] = await conn.query(
    `SELECT type_key, source_item_id, target_item_id
     FROM material_relations
     WHERE (source_item_id = ? OR target_item_id = ?)
       AND type_key IN (${placeholders})`,
    [itemId, itemId, ...keys],
  )
  const byType = new Map(keys.map((key) => [key, new Set()]))
  for (const row of rows) {
    const relatedId = Number(row.source_item_id) === itemId
      ? Number(row.target_item_id)
      : Number(row.source_item_id)
    byType.get(`${row.type_key}`)?.add(relatedId)
  }
  return byType
}

export async function hydrateRelationCustomFields(conn, itemId, schemaValue, customFields) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const relationFields = schema.fields.filter((field) => field.type === 'relation')
  if (!relationFields.length) return customFields
  const neighbors = await neighborIdsByType(conn, itemId, relationFields.map(relationFieldTypeKey))
  const next = { ...customFields }
  for (const field of relationFields) {
    next[field.id] = [...(neighbors.get(relationFieldTypeKey(field)) ?? [])]
  }
  return next
}

export async function applyCustomFieldRelationEdges(conn, itemId, schemaValue, customFields) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const relationFields = schema.fields.filter((field) => field.type === 'relation')
  if (!relationFields.length) return
  const neighbors = await neighborIdsByType(conn, itemId, relationFields.map(relationFieldTypeKey))
  for (const field of relationFields) {
    const typeKey = relationFieldTypeKey(field)
    const desired = new Set(
      (Array.isArray(customFields?.[field.id]) ? customFields[field.id] : [])
        .map(Number)
        .filter((id) => Number.isSafeInteger(id) && id > 0 && id !== itemId),
    )
    const current = neighbors.get(typeKey) ?? new Set()
    for (const targetId of desired) {
      if (current.has(targetId)) continue
      await insertMaterialRelation(conn, {
        sourceItemId: itemId,
        targetItemId: targetId,
        typeKey,
        metadata: { source: 'custom_field', fieldId: field.id },
      })
    }
    const removed = [...current].filter((id) => !desired.has(id))
    if (!removed.length) continue
    const placeholders = removed.map(() => '?').join(',')
    await conn.execute(
      `DELETE FROM material_relations
       WHERE type_key = ?
         AND (
           (source_item_id = ? AND target_item_id IN (${placeholders}))
           OR (target_item_id = ? AND source_item_id IN (${placeholders}))
         )`,
      [typeKey, itemId, ...removed, itemId, ...removed],
    )
  }
}

export async function refreshRelationFieldValues(conn, itemIds) {
  const ids = safeIds(itemIds)
  if (!ids.length) return
  const placeholders = ids.map(() => '?').join(',')
  const [itemRows] = await conn.query(
    `SELECT i.id, i.group_id, i.custom_fields_json, g.field_schema_json
     FROM material_items i
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.id IN (${placeholders}) AND i.deleted_at IS NULL`,
    ids,
  )
  for (const row of itemRows) {
    const schema = parseCustomFields(row.field_schema_json)
    const current = parseCustomFields(row.custom_fields_json)
    const next = await hydrateRelationCustomFields(conn, Number(row.id), schema, current)
    // 关系字段也参与随机筛选和离线编辑的修订校验，未变化时保持原修订号。
    if (JSON.stringify(current) === JSON.stringify(next)) continue
    await conn.execute(
      'UPDATE material_items SET custom_fields_json = ?, revision = revision + 1 WHERE id = ?',
      [JSON.stringify(next), Number(row.id)],
    )
  }
}

export async function backfillCustomFieldRelations(conn) {
  const [groupRows] = await conn.query('SELECT id, field_schema_json FROM material_groups')
  const relationFieldsByGroup = new Map()
  for (const group of groupRows) {
    const schema = normalizeMaterialFieldSchema(parseCustomFields(group.field_schema_json))
    const fields = schema.fields.filter((field) => field.type === 'relation')
    if (fields.length) relationFieldsByGroup.set(Number(group.id), fields)
  }
  if (!relationFieldsByGroup.size) return { inserted: 0 }

  let inserted = 0
  let cursor = 0
  while (true) {
    const [itemRows] = await conn.query(
      `SELECT id, group_id, custom_fields_json
       FROM material_items
       WHERE id > ? AND deleted_at IS NULL AND custom_fields_json IS NOT NULL
       ORDER BY id ASC
       LIMIT 200`,
      [cursor],
    )
    if (!itemRows.length) break
    for (const item of itemRows) {
      cursor = Number(item.id)
      const fields = relationFieldsByGroup.get(Number(item.group_id)) ?? []
      if (!fields.length) continue
      const values = parseCustomFields(item.custom_fields_json)
      for (const field of fields) {
        const targets = Array.isArray(values?.[field.id]) ? values[field.id] : []
        for (const rawTargetId of targets) {
          const targetId = Number(rawTargetId)
          if (!Number.isSafeInteger(targetId) || targetId <= 0 || targetId === Number(item.id)) continue
          const created = await insertMaterialRelation(conn, {
            sourceItemId: Number(item.id),
            targetItemId: targetId,
            typeKey: relationFieldTypeKey(field),
            metadata: {
              migratedFrom: 'custom_field',
              fieldId: `${field.id}`.slice(0, 64),
              fieldName: `${field.name ?? ''}`.slice(0, 80),
            },
          })
          if (created) inserted += 1
        }
      }
    }
    if (itemRows.length < 200) break
  }
  return { inserted }
}
