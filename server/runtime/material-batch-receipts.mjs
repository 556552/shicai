import { MUTATION_REQUEST_TTL_DAYS } from './config.mjs'

function unpackReceipt(value) {
  const stored = JSON.parse(value)
  return stored?.receiptVersion === 1 ? stored : { result: stored }
}

/** 原请求摘要独立于库的当前字段规则，旧回执没有该摘要时仍走原校验路径。 */
export async function loadMaterialBatchReceiptByFingerprint(conn, requestId, requestFingerprint) {
  if (!requestId || !requestFingerprint) return null
  const [rows] = await conn.execute('SELECT result_json FROM material_batch_receipts WHERE request_id = ? LIMIT 1', [requestId])
  if (!rows[0]) return null
  const stored = unpackReceipt(rows[0].result_json)
  if (!stored.requestFingerprint) return null
  if (stored.requestFingerprint !== requestFingerprint) throw new Error('保存请求编号已被不同内容使用')
  return stored.result
}

export async function loadMaterialBatchReceipt(conn, requestId, requestHash) {
  if (!requestId) return null
  const [rows] = await conn.execute('SELECT request_hash, result_json FROM material_batch_receipts WHERE request_id = ? LIMIT 1', [requestId])
  if (!rows[0]) return null
  if (rows[0].request_hash !== requestHash) throw new Error('保存请求编号已被不同内容使用')
  return unpackReceipt(rows[0].result_json).result
}

export async function saveMaterialBatchReceipt(conn, requestId, requestHash, result, requestFingerprint) {
  if (!requestId) return
  // 与素材事务一同提交完整结果，重试时逐条状态不会因后续编辑或删除而改变。
  const stored = requestFingerprint ? { receiptVersion: 1, requestFingerprint, result } : result
  await conn.execute('INSERT INTO material_batch_receipts (request_id, request_hash, result_json) VALUES (?, ?, ?)', [requestId, requestHash, JSON.stringify(stored)])
  await conn.query(`DELETE FROM material_batch_receipts WHERE created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ${MUTATION_REQUEST_TTL_DAYS} DAY) LIMIT 100`)
}

export function materialBatchOutcomes(entries, savedIdsByIndex, existingIdsByHash) {
  const itemIdsByHash = new Map(existingIdsByHash)
  for (const entry of entries) {
    const id = savedIdsByIndex.get(entry.requestIndex)
    if (id) itemIdsByHash.set(entry.contentHash, id)
  }
  return entries.filter((entry) => entry.clientId).map((entry) => ({
    clientId: entry.clientId,
    status: savedIdsByIndex.has(entry.requestIndex) ? 'saved' : 'duplicate',
    itemId: savedIdsByIndex.get(entry.requestIndex) ?? itemIdsByHash.get(entry.contentHash) ?? null,
  }))
}