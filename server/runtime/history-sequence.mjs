// 统计只需要命中序列；正文快照保留原格式，派生列在同一事务中写入。
export function historySequenceJson(resultPayload) {
  try {
    const sequence = JSON.parse(resultPayload)?.sequence
    return JSON.stringify(Array.isArray(sequence) ? sequence : [])
  } catch { return '[]' }
}

export async function saveHistoryResultPayload(conn, historyId, resultPayload) {
  await conn.execute(
    'UPDATE generation_history SET result_payload = ?, result_sequence_json = ? WHERE id = ?',
    [resultPayload, historySequenceJson(resultPayload), historyId],
  )
}

export async function addHistorySequenceProjection(conn) {
  await conn.query('ALTER TABLE generation_history ADD COLUMN result_sequence_json LONGTEXT NULL').catch((error) => {
    if (error?.code !== 'ER_DUP_FIELDNAME' && !/duplicate column name/i.test(`${error?.message ?? ''}`)) throw error
  })
  let lastId = 0
  // 只在升级时解析一次；游标与字节预算约束每批，正文不返回应用内存。
  while (true) {
    const [rows] = await conn.query(
      `SELECT id, OCTET_LENGTH(result_payload) AS payload_bytes FROM generation_history
       WHERE id > ? AND result_payload IS NOT NULL AND result_sequence_json IS NULL
       ORDER BY id ASC LIMIT 200`, [lastId],
    )
    if (!rows.length) break
    let bytes = 0
    let endId = lastId
    for (const row of rows) {
      const size = Number(row.payload_bytes) || 0
      if (endId > lastId && bytes + size > 4 * 1024 * 1024) break
      bytes += size
      endId = Number(row.id)
    }
    await conn.execute(
      `UPDATE generation_history SET result_sequence_json = CASE WHEN JSON_VALID(result_payload)
         THEN COALESCE(JSON_EXTRACT(result_payload, '$.sequence'), '[]') ELSE '[]' END
       WHERE id > ? AND id <= ? AND result_payload IS NOT NULL AND result_sequence_json IS NULL`,
      [lastId, endId],
    )
    lastId = endId
  }
}