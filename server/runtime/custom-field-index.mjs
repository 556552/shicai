import { readNumberEnv } from '../utils/numbers.mjs'
import {
  findCustomField,
  materialCustomFieldValue,
  normalizeMaterialFieldSchema,
} from '../../shared/customFields.mjs'
import { parseJsonObject } from '../utils/json.mjs'

const CUSTOM_FIELD_INDEX_BATCH_SIZE = 500
const customFieldIndexSyncs = new Map()
const CUSTOM_FIELD_INDEX_BATCH_BYTES = readNumberEnv('CUSTOM_FIELD_INDEX_BATCH_BYTES', 4 * 1024 * 1024, { integer: true, min: 1024, max: 128 * 1024 * 1024 })

function normalizedIndexText(value) {
  return `${value ?? ''}`.trim().toLocaleLowerCase().slice(0, 1000)
}


function numericIndexValue(value) {
  if (value === null || value === undefined || value === '') return null
  const numeric = Number(value)
  if (Number.isFinite(numeric)) return numeric
  const timestamp = Date.parse(`${value}`)
  return Number.isFinite(timestamp) ? timestamp : null
}

function customFieldIndexRows(item, schemaValue) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const material = { customFields: parseJsonObject(item.custom_fields_json) }
  const rows = []
  for (const field of schema.fields) {
    const value = materialCustomFieldValue(material, field, schema)
    const values = Array.isArray(value) ? value : [value]
    for (const [ordinal, entry] of values.entries()) {
      const normalizedText = normalizedIndexText(entry)
      if (!normalizedText) continue
      rows.push([
        Number(item.id),
        Number(item.group_id),
        field.id,
        ordinal,
        normalizedText,
        numericIndexValue(entry),
      ])
    }
  }
  return rows
}

async function insertIndexRows(conn, rows) {
  for (let offset = 0; offset < rows.length; offset += CUSTOM_FIELD_INDEX_BATCH_SIZE) {
    await conn.query(
      `INSERT INTO material_custom_field_index
        (material_id, group_id, field_id, ordinal, normalized_text, value_number)
       VALUES ?`,
      [rows.slice(offset, offset + CUSTOM_FIELD_INDEX_BATCH_SIZE)],
    )
  }
}

async function syncMaterialCustomFieldIndexLocked(conn, safeGroupId, singleBatch = false) {
  const lockName = `rts-custom-field-index:${safeGroupId}`.slice(0, 64)
  let lockAcquired = conn.driver !== 'mysql'
  if (!lockAcquired) {
    const [rows] = await conn.query('SELECT GET_LOCK(?, ?) AS acquired', [lockName, 30])
    lockAcquired = Number(rows[0]?.acquired ?? 0) === 1
    if (!lockAcquired) throw new Error('自定义字段索引正在更新，请稍后重试')
  }
  let synchronized = 0
  try {
    while (true) {
      const [candidates] = await conn.execute(
        `SELECT i.id, COALESCE(OCTET_LENGTH(i.custom_fields_json), 0) + COALESCE(OCTET_LENGTH(g.field_schema_json), 0) + 128 AS row_bytes
         FROM material_items i INNER JOIN material_groups g ON g.id = i.group_id
         LEFT JOIN material_custom_field_index_state s ON s.material_id = i.id
         WHERE i.group_id = ? AND i.deleted_at IS NULL AND (s.material_id IS NULL OR s.material_revision <> i.revision)
         ORDER BY i.id ASC LIMIT ${CUSTOM_FIELD_INDEX_BATCH_SIZE}`, [safeGroupId],
      )
      if (!candidates.length) break
      const selected = []
      let bytes = 0
      for (const row of candidates) {
        const size = Number(row.row_bytes) || 128
        if (selected.length && bytes + size > CUSTOM_FIELD_INDEX_BATCH_BYTES) break
        selected.push(Number(row.id)); bytes += size
      }
      // 正文搜索已有独立、由触发器维护的 projection；此索引只需要自定义字段。
      const [items] = await conn.query(
        `SELECT i.id, i.group_id, i.revision, i.custom_fields_json, g.field_schema_json
         FROM material_items i INNER JOIN material_groups g ON g.id = i.group_id
         WHERE i.id IN (${selected.map(() => '?').join(',')}) AND i.group_id = ? AND i.deleted_at IS NULL`,
        [...selected, safeGroupId],
      )
      if (!items.length) { if (singleBatch) return selected.length; continue }
      const ids = items.map((item) => Number(item.id))
      const placeholders = ids.map(() => '?').join(',')
      await conn.beginTransaction()
      try {
        await conn.query(`DELETE FROM material_custom_field_index WHERE material_id IN (${placeholders})`, ids)
        await insertIndexRows(conn, items.flatMap((item) =>
          customFieldIndexRows(item, parseJsonObject(item.field_schema_json))))
        await conn.query(
          `INSERT INTO material_custom_field_index_state (material_id, group_id, material_revision, search_text)
           VALUES ?
           ON DUPLICATE KEY UPDATE
             group_id = VALUES(group_id),
             material_revision = VALUES(material_revision),
             search_text = VALUES(search_text)`,
          [items.map((item) => [
            Number(item.id),
            Number(item.group_id),
            Math.max(1, Number(item.revision) || 1),
            '',
          ])],
        )
        await conn.commit()
      } catch (error) {
        await conn.rollback().catch(() => undefined)
        throw error
      }
      synchronized += items.length
      if (singleBatch) break
    }
    return synchronized
  } finally {
    if (conn.driver === 'mysql' && lockAcquired) {
      await conn.query('SELECT RELEASE_LOCK(?) AS released', [lockName]).catch(() => undefined)
    }
  }
}

/** Rebuilds only material revisions missing from the normalized index and coalesces concurrent callers. */
export async function syncMaterialCustomFieldIndex(conn, groupId) {
  const safeGroupId = Number(groupId)
  if (!Number.isSafeInteger(safeGroupId) || safeGroupId <= 0) return 0
  const pending = customFieldIndexSyncs.get(safeGroupId)
  if (pending) return pending
  const task = syncMaterialCustomFieldIndexLocked(conn, safeGroupId)
    .finally(() => customFieldIndexSyncs.delete(safeGroupId))
  customFieldIndexSyncs.set(safeGroupId, task)
  return task
}

/** 合并等待者发生在申请连接前，每个批次释放租约，普通保存可穿插执行。 */
export async function syncMaterialCustomFieldIndexInBatches(withConn, groupId) {
  const id = Number(groupId)
  if (!Number.isSafeInteger(id) || id <= 0) return 0
  if (customFieldIndexSyncs.has(id)) return customFieldIndexSyncs.get(id)
  const task = (async () => {
    let total = 0
    for (;;) {
      const count = await withConn((conn) => syncMaterialCustomFieldIndexLocked(conn, id, true))
      total += count
      if (!count) return total
      await new Promise(setImmediate)
    }
  })().finally(() => customFieldIndexSyncs.delete(id))
  customFieldIndexSyncs.set(id, task)
  return task
}

export function requiresMaterialCustomFieldIndex(query = {}) {
  return Boolean(query.customFieldFilters?.length || query.customFieldSort?.fieldId || query.customFieldGroupBy)
}

export async function invalidateMaterialCustomFieldIndex(conn, groupId) {
  const safeGroupId = Number(groupId)
  if (!Number.isSafeInteger(safeGroupId) || safeGroupId <= 0) return
  await conn.execute(
    `DELETE FROM material_custom_field_index_state
     WHERE material_id IN (SELECT id FROM material_items WHERE group_id = ?)`,
    [safeGroupId],
  )
}

function filterExpectedValues(value) {
  return (Array.isArray(value) ? value : [value])
    .map(normalizedIndexText)
    .filter(Boolean)
}

function matchingValueSql(filter, alias, params) {
  const expectedValues = filterExpectedValues(filter.value)
  if (!expectedValues.length) return '1 = 0'
  if (filter.operator === 'eq' || filter.operator === 'neq') {
    params.push(...expectedValues)
    return `${alias}.normalized_text IN (${expectedValues.map(() => '?').join(',')})`
  }
  if (filter.operator === 'contains' || filter.operator === 'not_contains') {
    params.push(...expectedValues.map((value) => `%${value.replace(/[\\%_]/g, (part) => `\\${part}`)}%`))
    return `(${expectedValues.map(() => `${alias}.normalized_text LIKE ? ESCAPE '\\\\'`).join(' OR ')})`
  }
  const numeric = numericIndexValue(Array.isArray(filter.value) ? filter.value[0] : filter.value)
  if (numeric === null) return '1 = 0'
  const operator = { gt: '>', gte: '>=', lt: '<', lte: '<=' }[filter.operator]
  if (!operator) return '1 = 0'
  params.push(numeric)
  return `${alias}.value_number ${operator} ?`
}

export function customFieldIndexQuery(schemaValue, filters, sort) {
  const schema = normalizeMaterialFieldSchema(schemaValue)
  const params = []
  const predicates = []
  for (const [index, filter] of (filters ?? []).entries()) {
    const field = findCustomField(schema, filter.fieldId)
    if (!field) {
      predicates.push('1 = 0')
      continue
    }
    const alias = `custom_filter_${index}`
    const existsPrefix = `SELECT 1 FROM material_custom_field_index ${alias}
      WHERE ${alias}.material_id = i.id AND ${alias}.field_id = ?`
    params.push(field.id)
    if (filter.operator === 'empty') {
      predicates.push(`NOT EXISTS (${existsPrefix})`)
      continue
    }
    if (filter.operator === 'not_empty') {
      predicates.push(`EXISTS (${existsPrefix})`)
      continue
    }
    const matchParams = []
    const matchSql = matchingValueSql(filter, alias, matchParams)
    const negate = filter.operator === 'neq' || filter.operator === 'not_contains'
    if (negate) {
      predicates.push(`EXISTS (${existsPrefix}) AND NOT EXISTS (${existsPrefix} AND ${matchSql})`)
      params.push(field.id, ...matchParams)
    } else {
      predicates.push(`EXISTS (${existsPrefix} AND ${matchSql})`)
      params.push(...matchParams)
    }
  }

  const sortField = sort?.fieldId ? findCustomField(schema, sort.fieldId) : null
  if (!sortField) return {
    filterSql: predicates.join(' AND '),
    params,
    sortColumns: [],
    sortJoin: '',
    sortParams: [],
    sortSelect: '',
  }
  const cursorDirection = sort.direction === 'desc' ? 'desc' : 'asc'
  const numericSort = ['boolean', 'date', 'formula', 'number'].includes(sortField.type)
  const sortColumns = numericSort
    ? [
        { expression: 'COALESCE(custom_sort.value_number, 0)', direction: cursorDirection, key: 'custom_sort_number' },
        { expression: "COALESCE(custom_sort.normalized_text, '')", direction: cursorDirection, key: 'custom_sort_text' },
        { expression: 'i.id', direction: 'desc', key: 'id' },
      ]
    : [
        { expression: "COALESCE(custom_sort.normalized_text, '')", direction: cursorDirection, key: 'custom_sort_text' },
        { expression: 'i.id', direction: 'desc', key: 'id' },
      ]
  return {
    filterSql: predicates.join(' AND '),
    params,
    sortJoin: `LEFT JOIN material_custom_field_index custom_sort
      ON custom_sort.material_id = i.id AND custom_sort.field_id = ? AND custom_sort.ordinal = 0`,
    sortParams: [sortField.id],
    sortColumns,
    sortOrder: sortColumns.map((column) => `${column.expression} ${column.direction.toUpperCase()}`).join(', '),
    sortSelect: numericSort
      ? `COALESCE(custom_sort.value_number, 0) AS custom_sort_number,
         COALESCE(custom_sort.normalized_text, '') AS custom_sort_text`
      : `COALESCE(custom_sort.normalized_text, '') AS custom_sort_text`,
  }
}
