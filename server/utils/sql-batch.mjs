// 中文注释：把「循环里逐条 UPDATE」收敛成按批次的 CASE 写入，避免素材合并/排序等路径出现 N+1。
// CASE ... WHEN 语法在 MySQL 与 SQLite 上行为一致；批次外的行走 ELSE 保留原值，不会被批量语句误伤。
export const SQL_BATCH_SIZE = 200

// MySQL 在集群/复制配置下自增步长可以大于 1，批量 INSERT 的后续关联不能默认 ID 连续。
export async function loadAutoIncrementStep(conn) {
  if (conn.driver !== 'mysql') return 1
  const [[row]] = await conn.query('SELECT @@auto_increment_increment AS value')
  const step = Math.trunc(Number(row?.value))
  return Number.isSafeInteger(step) && step > 0 ? step : 1
}

export function insertedAutoIncrementIds(result, expectedCount, step = 1) {
  const firstId = Number(result?.insertId ?? 0)
  const count = Math.trunc(Number(result?.affectedRows ?? expectedCount))
  const increment = Math.trunc(Number(step))
  if (!firstId || !Number.isSafeInteger(count) || count <= 0) return []
  const safeIncrement = Number.isSafeInteger(increment) && increment > 0 ? increment : 1
  return Array.from({ length: count }, (_entry, index) => firstId + index * safeIncrement)
}

export function chunk(values, size) {
  const batches = []
  for (let offset = 0; offset < values.length; offset += size) {
    batches.push(values.slice(offset, offset + size))
  }
  return batches
}

/**
 * 按主键批量写同一列。
 * @param entries [[id, value], ...]；重复 id 以最后一次出现为准，与逐条 UPDATE 的覆盖语义一致。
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
      `UPDATE ${table} SET ${column} = CASE ${idColumn} ${cases} ELSE ${column} END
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
