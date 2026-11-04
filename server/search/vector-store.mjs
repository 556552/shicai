import { materialLeafGroupSql } from '../runtime/material-hierarchy.mjs'
import { SEARCH_CONFIG, effectiveExactVectorLimit, searchModelKey } from './config.mjs'
import { endianness } from 'node:os'

let vectorSnapshot = null
let loadingSnapshot = null

// 当前生产 MySQL 的原生预处理不接受 LIMIT 参数；只允许边界归一后的整数字面量进入 SQL。
export function boundedSearchSqlLimit(value, maximum, label = '搜索查询条数') {
  const numeric = Number(value)
  const upperBound = Math.trunc(Number(maximum))
  if (!Number.isFinite(numeric) || !Number.isSafeInteger(upperBound) || upperBound < 1) {
    throw new TypeError(`${label}必须是有界数值`)
  }
  const normalized = Math.trunc(numeric)
  if (!Number.isSafeInteger(normalized)) throw new TypeError(`${label}必须是安全整数`)
  return Math.min(upperBound, Math.max(1, normalized))
}

export function encodeSearchVector(vector) {
  const buffer = Buffer.allocUnsafe(vector.length * 4)
  for (let index = 0; index < vector.length; index += 1) buffer.writeFloatLE(Number(vector[index]) || 0, index * 4)
  return buffer
}

export function decodeSearchVector(value, dimensions) {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value ?? [])
  if (!dimensions || buffer.byteLength !== dimensions * 4) return null
  if (endianness() === 'LE' && buffer.byteOffset % 4 === 0) {
    // 中文注释：小端且对齐时直接建立视图，其他架构继续逐值解码以保持备份可移植性。
    return new Float32Array(buffer.buffer, buffer.byteOffset, dimensions)
  }
  const vector = new Float32Array(dimensions)
  for (let index = 0; index < dimensions; index += 1) vector[index] = buffer.readFloatLE(index * 4)
  return vector
}

export function cosineSearchScore(left, right) {
  if (!left || !right || left.length !== right.length || !left.length) return -1
  let dot = 0
  let leftNorm = 0
  let rightNorm = 0
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index]
    leftNorm += left[index] * left[index]
    rightNorm += right[index] * right[index]
  }
  if (!leftNorm || !rightNorm) return -1
  return dot / Math.sqrt(leftNorm * rightNorm)
}

function parsedMetadata(value) {
  try {
    const parsed = JSON.parse(`${value ?? '{}'}`)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function vectorMagnitude(vector) {
  let squared = 0
  for (let index = 0; index < vector.length; index += 1) squared += vector[index] * vector[index]
  return Math.sqrt(squared)
}

function documentAllowed(row, parsed) {
  if (parsed.kinds?.length && !parsed.kinds.includes(row.source_type)) return false
  const metadata = row.metadata
  if (parsed.typeFilter && metadata.itemType !== parsed.typeFilter) return false
  if (parsed.weight && !parsed.weight.operator) return true
  if (parsed.weight) {
    const weight = Number(metadata.weight ?? 0)
    const expected = Number(parsed.weight.value)
    if (parsed.weight.operator === '>' && !(weight > expected)) return false
    if (parsed.weight.operator === '>=' && !(weight >= expected)) return false
    if (parsed.weight.operator === '<' && !(weight < expected)) return false
    if (parsed.weight.operator === '<=' && !(weight <= expected)) return false
    if (parsed.weight.operator === '=' && weight !== expected) return false
  }
  const tags = Array.isArray(metadata.tags) ? metadata.tags.map((tag) => `${tag}`.toLowerCase()) : []
  return (parsed.tags ?? []).every((tag) => tags.some((value) => value.includes(`${tag}`.toLowerCase())))
}

async function loadVectorSnapshot(withReadConn, config) {
  const modelKey = searchModelKey(config)
  const vectorLimit = boundedSearchSqlLimit(effectiveExactVectorLimit(config), 2_000_000, '精确向量数量')
  const snapshotLimit = boundedSearchSqlLimit(vectorLimit + 1, 2_000_001, '向量快照条数')
  const { status, driver } = await withReadConn(async (conn) => {
    const [[status]] = await conn.query('SELECT index_uid, generation FROM search_index_status WHERE id = 1 LIMIT 1')
    return { status, driver: conn.driver }
  })
  const snapshotKey = `${driver}:${status?.index_uid ?? ''}:${Number(status?.generation ?? 0)}:${modelKey}:${vectorLimit}`
  if (vectorSnapshot?.key === snapshotKey) return vectorSnapshot
  if (loadingSnapshot?.key === snapshotKey) return loadingSnapshot.promise
  // 同代冷请求共享一次有字节预算的装载，旧代完成不能覆盖重建后的缓存。
  const loading = { key: snapshotKey, promise: null }
  loadingSnapshot = loading
  loading.promise = (async () => {
    const [rows] = await withReadConn((conn) => conn.execute(
      `SELECT d.source_type, d.source_id, d.group_id, d.metadata_json,
         c.id AS chunk_id,
         e.dimensions, e.vector_blob
       FROM search_chunk_embeddings e
       INNER JOIN search_chunks c ON c.id = e.chunk_id
       INNER JOIN search_documents d ON d.id = c.document_id
       WHERE e.model_key = ? AND (d.source_type <> 'material' OR EXISTS (
         SELECT 1 FROM material_items i INNER JOIN material_groups g ON g.id = i.group_id
         WHERE i.id = d.source_id AND i.deleted_at IS NULL AND ${materialLeafGroupSql()}))
       ORDER BY d.id ASC, c.ordinal ASC
       LIMIT ${snapshotLimit}`,
      [modelKey],
    ))
    const decoded = []
    for (const [index, { vector_blob: vectorBlob, metadata_json: metadataJson, dimensions, ...row }] of rows.slice(0, vectorLimit).entries()) {
      if (index && index % 256 === 0) await new Promise(setImmediate)
      const vector = decodeSearchVector(vectorBlob, Number(dimensions))
      const magnitude = vector ? vectorMagnitude(vector) : 0
      // 损坏或零向量没有有效方向，不能进入堆并占用正常候选名额。
      if (magnitude > 0 && Number.isFinite(magnitude)) {
        decoded.push({ ...row, metadata: parsedMetadata(metadataJson), vector, vectorMagnitude: magnitude })
      }
    }
    const snapshot = {
      key: snapshotKey,
      rows: decoded,
      truncated: rows.length > vectorLimit,
    }
    if (loadingSnapshot === loading) vectorSnapshot = snapshot
    return snapshot
  })().finally(() => { if (loadingSnapshot === loading) loadingSnapshot = null })
  return loading.promise
}

async function hydrateVectorResults(conn, results) {
  if (!results.length) return results
  const ids = results.map((row) => Number(row.chunk_id))
  const [chunks] = await conn.query(
    `SELECT c.id AS chunk_id, c.chunk_text, c.heading, c.start_offset, c.end_offset
     FROM search_chunks c INNER JOIN search_documents d ON d.id = c.document_id
     WHERE c.id IN (${ids.map(() => '?').join(',')}) AND (d.source_type <> 'material' OR EXISTS (
       SELECT 1 FROM material_items i INNER JOIN material_groups g ON g.id = i.group_id
       WHERE i.id = d.source_id AND i.deleted_at IS NULL AND ${materialLeafGroupSql()}))`,
    ids,
  )
  const chunksById = new Map(chunks.map((chunk) => [Number(chunk.chunk_id), chunk]))
  // 缓存向量可能早于父库归档；最终水合再次验证祖先，已失效分块不能沿用缓存正文。
  return results.filter((row) => chunksById.has(Number(row.chunk_id))).map((row) => ({ ...row, ...chunksById.get(Number(row.chunk_id)) }))
}

export function invalidateSearchVectorSnapshot() {
  vectorSnapshot = null
  loadingSnapshot = null
}

export async function hasSearchVectors(conn, config = SEARCH_CONFIG) {
  const [[row]] = await conn.execute(
    'SELECT 1 AS available FROM search_chunk_embeddings WHERE model_key = ? LIMIT 1',
    [searchModelKey(config)],
  )
  return Boolean(row)
}

export async function searchExactVectors(conn, queryVector, parsed, config = SEARCH_CONFIG, signal) {
  signal?.throwIfAborted()
  // 兼容直接连接的内部调用；服务请求传租约函数，解码和评分期间释放连接。
  const withReadConn = typeof conn === 'function' ? conn : (run) => run(conn)
  const snapshot = await loadVectorSnapshot(withReadConn, config)
  const queryMagnitude = vectorMagnitude(queryVector)
  if (!Number.isFinite(queryMagnitude) || queryMagnitude <= 0) throw new Error('查询向量数值无效')
  const bestByDocument = new Map()
  for (const [index, row] of snapshot.rows.entries()) {
    // 中文注释：精确扫描分片让出事件循环，避免大索引阻塞健康检查和其他请求。
    if (index > 0 && index % 512 === 0) await new Promise((resolve) => setImmediate(resolve))
    signal?.throwIfAborted()
    if (!documentAllowed(row, parsed)) continue
    if (row.vector.length !== queryVector.length) continue
    let dot = 0
    for (let dimension = 0; dimension < queryVector.length; dimension += 1) {
      dot += queryVector[dimension] * row.vector[dimension]
    }
    const score = queryMagnitude && row.vectorMagnitude ? dot / (queryMagnitude * row.vectorMagnitude) : -1
    const key = `${row.source_type}:${row.source_id}`
    const current = bestByDocument.get(key)
    if (!current || score > current.score) {
      const result = { ...row }
      delete result.vector
      delete result.vectorMagnitude
      bestByDocument.set(key, { ...result, score })
    }
  }
  const results = topVectorResults(bestByDocument.values(), config.vectorCandidates)
  return {
    truncated: snapshot.truncated,
    results: await withReadConn((readConn) => hydrateVectorResults(readConn, results)),
  }
}

function topVectorResults(values, limit) {
  const heap = []
  // 同分时保留较早扫描到的文档，使不同候选预算始终截取同一稳定排序。
  const compare = (left, right) => left.value.score - right.value.score || right.ordinal - left.ordinal
  const swap = (left, right) => { [heap[left], heap[right]] = [heap[right], heap[left]] }
  const bubbleUp = (index) => {
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2)
      if (compare(heap[parent], heap[index]) <= 0) break
      swap(parent, index)
      index = parent
    }
  }
  const bubbleDown = (index) => {
    while (true) {
      const left = index * 2 + 1
      const right = left + 1
      let smallest = index
      if (left < heap.length && compare(heap[left], heap[smallest]) < 0) smallest = left
      if (right < heap.length && compare(heap[right], heap[smallest]) < 0) smallest = right
      if (smallest === index) break
      swap(index, smallest)
      index = smallest
    }
  }
  let ordinal = 0
  for (const value of values) {
    const candidate = { value, ordinal: ordinal++ }
    if (heap.length < limit) {
      heap.push(candidate)
      bubbleUp(heap.length - 1)
    } else if (compare(candidate, heap[0]) > 0) {
      heap[0] = candidate
      bubbleDown(0)
    }
  }
  return heap.sort((left, right) => compare(right, left)).map(({ value }) => value)
}
