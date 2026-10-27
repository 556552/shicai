// 中文注释：把「循环里逐条 UPDATE」收敛成按批次的 CASE 写入，避免素材合并/排序等路径出现 N+1。
// CASE ... WHEN 语法在 MySQL 与 SQLite 上行为一致；批次外的行走 ELSE 保留原值，不会被批量语句误伤。
export const SQL_BATCH_SIZE = 200

export function chunk(values, size) {
  const batches = []
  for (let offset = 0; offset < values.length; offset += size) {
    batches.push(values.slice(offset, offset + size))
  }
  return batches
}

export async function loadAutoIncrementStep(conn) {
  if (conn.driver !== 'mysql') return 1
  const [rows] = await conn.query('SELECT @@auto_increment_increment AS value')
  const value = Number(rows[0]?.value ?? 1)
  return Number.isSafeInteger(value) && value > 0 ? value : 1
}

/**
 * 按主键批量写同一列。
 * @param entries [[id, value], ...]；重复 id 以最后一次出现为准，与逐条 UPDATE 的覆盖语义一致。
 * @param preserveUpdatedAt 备份恢复时保留原更新时间，阻止 MySQL 的 ON UPDATE 自动重写。
 * @param scopeColumn 可选的附加约束列（如 item_id），用于保留原逐条语句里的归属校验。
 */
export async function updateColumnById(conn, {
  table,
  column,
  entries,
  idColumn = 'id',
  scopeColumn = '',
  scopeValue,
  batchSize = SQL_BATCH_SIZE,
  preserveUpdatedAt = false,
}) {
  const deduped = [...new Map(entries.map(([id, value]) => [Number(id), value])).entries()]
    .filter(([id]) => Number.isFinite(id))
  if (!deduped.length) return 0
  const scopeSql = scopeColumn ? ` AND ${scopeColumn} = ?` : ''
  for (const batch of chunk(deduped, batchSize)) {
    const cases = batch.map(() => 'WHEN ? THEN ?').join(' ')
    const caseParams = batch.flatMap(([id, value]) => [id, value])
    const ids = batch.map(([id]) => id)
    await conn.execute(
      `UPDATE ${table} SET ${column} = CASE ${idColumn} ${cases} ELSE ${column} END${preserveUpdatedAt ? ', updated_at = updated_at' : ''}
       WHERE ${idColumn} IN (${ids.map(() => '?').join(',')})${scopeSql}`,
      scopeColumn ? [...caseParams, ...ids, scopeValue] : [...caseParams, ...ids],
    )
  }
  return deduped.length
}

/**
 * 按主键批量写连续的排序值，语义等价于「循环里 sortOrder += 1 逐条 UPDATE」。
 */
export async function updateSortOrderById(conn, { table, ids, scopeColumn = '', scopeValue, startAt = 0 }) {
  return updateColumnById(conn, {
    table,
    column: 'sort_order',
    entries: ids.map((id, index) => [id, startAt + index]),
    scopeColumn,
    scopeValue,
  })
}


// 有界批量插入：同时限制行数和内容字节，避免备份长文本集中在一个 SQL 包中。
export function createBatchInserter(conn, sql, { maxRows = SQL_BATCH_SIZE, maxBytes = 512 * 1024 } = {}) {
  let rows = []
  let bytes = 0
  async function flush() {
    if (!rows.length) return
    await conn.query(sql, [rows])
    rows = []
    bytes = 0
  }
  return {
    async add(row) {
      const rowBytes = row.reduce((sum, value) => sum + (typeof value === 'string' ? Buffer.byteLength(value) : 8), 0)
      if (rows.length && (rows.length >= maxRows || bytes + rowBytes > maxBytes)) await flush()
      rows.push(row)
      bytes += rowBytes
    },
    flush,
  }
}