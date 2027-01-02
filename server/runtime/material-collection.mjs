import { materialLeafGroupSql } from './material-hierarchy.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'
import { decodePageCursor, encodePageCursor } from './page-cursor.mjs'

export const MATERIAL_COLLECTION_LIMITS = Object.freeze({
  items: readNumberEnv('MATERIAL_COLLECTION_MAX_ITEMS', 50_000, { integer: true, min: 1, max: 1_000_000 }),
  bytes: readNumberEnv('MATERIAL_COLLECTION_MAX_BYTES', 64 * 1024 * 1024, { integer: true, min: 1024, max: 1024 * 1024 * 1024 }),
  pageBytes: readNumberEnv('MATERIAL_COLLECTION_PAGE_BYTES', 4 * 1024 * 1024, { integer: true, min: 1024, max: 64 * 1024 * 1024 }),
})
export const RANDOM_CANDIDATE_MAX_BYTES = readNumberEnv('RANDOM_CANDIDATE_MAX_BYTES', 64 * 1024 * 1024, { integer: true, min: 1024, max: 1024 * 1024 * 1024 })
export const MATERIAL_COLLECTION_ROW_BYTES = `512 + ${['value', 'title', 'tags_json', 'note', 'source_meta_json', 'custom_fields_json'].map((column) => `COALESCE(OCTET_LENGTH(${column}), 0)`).join(' + ')}`

/** 在读正文前限制集合；分页保持既有 group ASC / id DESC 顺序，不改变随机种子输入。 */
export async function loadMaterialGroupCollection(conn, ids, options, select, mapRow) {
  const where = `group_id IN (${ids.map(() => '?').join(',')})${options.includeDisabled === true ? '' : ' AND enabled = 1'} AND deleted_at IS NULL
    AND EXISTS (SELECT 1 FROM material_groups g WHERE g.id = material_items.group_id AND ${materialLeafGroupSql()})`
  const limits = MATERIAL_COLLECTION_LIMITS
  if (!options.paged) {
    const [[budget]] = await conn.query(`SELECT COUNT(*) AS item_count, COALESCE(SUM(${MATERIAL_COLLECTION_ROW_BYTES}), 0) AS total_bytes FROM material_items WHERE ${where}`, ids)
    if (Number(budget?.item_count ?? 0) > limits.items || Number(budget?.total_bytes ?? 0) > limits.bytes) throw new Error('素材集合超过读取预算，请缩小范围或调整 MATERIAL_COLLECTION_MAX_ITEMS / MATERIAL_COLLECTION_MAX_BYTES')
    const items = []
    let cursor = null, bytes = 0
    do {
      const page = await loadMaterialGroupCollection(conn, ids, { ...options, paged: true, cursor }, select, mapRow)
      bytes += page.bytes
      if (items.length + page.items.length > limits.items || bytes > limits.bytes) throw new Error('素材集合已超过读取预算，请缩小范围')
      items.push(...page.items)
      cursor = page.nextCursor
    } while (cursor)
    return items
  }
  const sortMode = `${ids.join(',')}:${options.includeDisabled === true}`
  const cursor = decodePageCursor(options.cursor, { kind: 'material-collection', sortMode, valueCount: 2 })
  if (cursor && cursor.values.some((value) => !Number.isSafeInteger(value) || value <= 0)) throw new Error('素材集合分页游标无效')
  const seek = cursor ? ' AND (group_id > ? OR (group_id = ? AND id < ?))' : ''
  const params = cursor ? [...ids, cursor.values[0], cursor.values[0], cursor.values[1]] : ids
  const [narrow] = await conn.query(`SELECT id, group_id, ${MATERIAL_COLLECTION_ROW_BYTES} AS row_bytes FROM material_items WHERE ${where}${seek} ORDER BY group_id ASC, id DESC LIMIT 201`, params)
  let bytes = 0
  const selected = []
  for (const row of narrow.slice(0, 200)) {
    const size = Number(row.row_bytes)
    if (size > limits.bytes) throw new Error('单条素材超过读取预算，请调整 MATERIAL_COLLECTION_MAX_BYTES')
    if (selected.length && bytes + size > Math.min(limits.pageBytes, limits.bytes)) break
    bytes += size
    selected.push(row)
  }
  const [rows] = selected.length ? await conn.query(`SELECT ${select} FROM material_items WHERE ${where} AND id IN (${selected.map(() => '?').join(',')}) AND ${MATERIAL_COLLECTION_ROW_BYTES} <= CASE id ${selected.map(() => 'WHEN ? THEN ?').join(' ')} ELSE 0 END ORDER BY group_id ASC, id DESC`, [...ids, ...selected.map((row) => row.id), ...selected.flatMap((row) => [row.id, row.row_bytes])]) : [[]]
  // 正文增长时不在第二次查询中读入超预算数据，也不悄悄跳过并发修改的条目。
  if (rows.length !== selected.length) throw new Error('素材集合已变化，请重试读取')
  const actualBytes = rows.reduce((sum, row) => sum + materialCollectionRowBytes(row), 0)
  if (actualBytes > limits.bytes) throw new Error('素材集合已超过读取预算，请缩小范围')
  const last = selected.at(-1)
  return { items: rows.map(mapRow), bytes: actualBytes, limits,
    nextCursor: narrow.length > selected.length && last ? encodePageCursor({ kind: 'material-collection', sortMode, values: [Number(last.group_id), Number(last.id)], offset: 0, total: 0 }) : null }
}

export function materialCollectionRowBytes(row) {
  return 512 + ['value', 'title', 'tags_json', 'note', 'source_meta_json', 'custom_fields_json'].reduce((sum, key) => sum + Buffer.byteLength(`${row[key] ?? ''}`), 0)
}

// 只传回筛选字段的定长摘要，复核同秒变更时不再读取整批自定义字段正文。
export const RANDOM_FILTER_DIGEST = `SHA2(CONCAT(item_type, ':', weight, ':', COALESCE(OCTET_LENGTH(tags_json), 0), ':',
  COALESCE(tags_json, ''), COALESCE(custom_fields_json, '')), 256)`

/** 正式随机使用原有 ID 升序，不截断候选集；先读取长度，再水合有界的正文批次。 */
export async function loadBoundedRandomCandidates(conn, where, params, select, mapRow, maxItems, { from = 'material_items', idColumn = 'id' } = {}) {
  const items = []
  let afterId = 0, totalBytes = 0
  while (true) {
    const limit = Math.min(200, maxItems - items.length + 1)
    const [narrow] = await conn.query(`SELECT ${idColumn}, ${MATERIAL_COLLECTION_ROW_BYTES} AS row_bytes FROM ${from} WHERE ${where} AND ${idColumn} > ? ORDER BY ${idColumn} ASC LIMIT ${limit}`, [...params, afterId])
    if (!narrow.length) break
    if (items.length + narrow.length > maxItems) throw new Error(`随机候选超过 ${maxItems} 条，请缩小素材库范围或调整 MAX_RANDOM_CANDIDATE_ITEMS`)
    const selected = []
    let batchBytes = 0
    for (const row of narrow) {
      const size = Number(row.row_bytes)
      if (totalBytes + batchBytes + size > RANDOM_CANDIDATE_MAX_BYTES) throw new Error('随机候选超过字节预算，请缩小素材库范围或调整 RANDOM_CANDIDATE_MAX_BYTES')
      if (selected.length && batchBytes + size > MATERIAL_COLLECTION_LIMITS.pageBytes) break
      selected.push(row); batchBytes += size
    }
    const [rows] = await conn.query(`SELECT ${select}, ${RANDOM_FILTER_DIGEST} AS filter_digest FROM ${from} WHERE ${where} AND ${idColumn} IN (${selected.map(() => '?').join(',')}) AND ${MATERIAL_COLLECTION_ROW_BYTES} <= CASE ${idColumn} ${selected.map(() => 'WHEN ? THEN ?').join(' ')} ELSE 0 END ORDER BY ${idColumn} ASC`, [...params, ...selected.map((row) => row.id), ...selected.flatMap((row) => [row.id, row.row_bytes])])
    if (rows.length !== selected.length) throw new Error('随机候选已变化，请重试生成')
    totalBytes += batchBytes
    for (const row of rows) {
      const item = mapRow(row)
      item.filterDigest = row.filter_digest
      items.push(item)
    }
    afterId = Number(selected.at(-1).id)
    if (selected.length === narrow.length && narrow.length < limit) break
  }
  return items
}