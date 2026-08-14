import { SEARCH_CONFIG, effectiveExactVectorLimit, searchModelKey } from './config.mjs'

let vectorSnapshot = null

export function encodeSearchVector(vector) {
  const buffer = Buffer.allocUnsafe(vector.length * 4)
  for (let index = 0; index < vector.length; index += 1) buffer.writeFloatLE(Number(vector[index]) || 0, index * 4)
  return buffer
}

export function decodeSearchVector(value, dimensions) {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value ?? [])
  if (!dimensions || buffer.byteLength !== dimensions * 4) return null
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

async function loadVectorSnapshot(conn, config) {
  const modelKey = searchModelKey(config)
  const vectorLimit = effectiveExactVectorLimit(config)
  const [[status]] = await conn.query(
    'SELECT index_uid, generation FROM search_index_status WHERE id = 1 LIMIT 1',
  )
  const snapshotKey = `${conn.driver}:${status?.index_uid ?? ''}:${Number(status?.generation ?? 0)}:${modelKey}:${vectorLimit}`
  if (vectorSnapshot?.key === snapshotKey) return vectorSnapshot
  const [rows] = await conn.execute(
    `SELECT d.source_type, d.source_id, d.group_id, d.metadata_json,
       c.id AS chunk_id,
       e.dimensions, e.vector_blob
     FROM search_chunk_embeddings e
     INNER JOIN search_chunks c ON c.id = e.chunk_id
     INNER JOIN search_documents d ON d.id = c.document_id
     WHERE e.model_key = ?
     ORDER BY d.id ASC, c.ordinal ASC
     LIMIT ?`,
    [modelKey, vectorLimit + 1],
  )
  vectorSnapshot = {
    key: snapshotKey,
    rows: rows.slice(0, vectorLimit).map(({ vector_blob: vectorBlob, metadata_json: metadataJson, dimensions, ...row }) => {
      const vector = decodeSearchVector(vectorBlob, Number(dimensions))
      if (!vector) return null
      return { ...row, metadata: parsedMetadata(metadataJson), vector, vectorMagnitude: vectorMagnitude(vector) }
    }).filter(Boolean),
    truncated: rows.length > vectorLimit,
  }
  return vectorSnapshot
}

async function hydrateVectorResults(conn, results) {
  if (!results.length) return results
  const ids = results.map((row) => Number(row.chunk_id))
  const [chunks] = await conn.query(
    `SELECT id AS chunk_id, chunk_text, heading, start_offset, end_offset
     FROM search_chunks WHERE id IN (${ids.map(() => '?').join(',')})`,
    ids,
  )
  const chunksById = new Map(chunks.map((chunk) => [Number(chunk.chunk_id), chunk]))
  return results.map((row) => ({ ...row, ...chunksById.get(Number(row.chunk_id)) }))
}

export function invalidateSearchVectorSnapshot() {
  vectorSnapshot = null
}

export async function hasSearchVectors(conn, config = SEARCH_CONFIG) {
  const [[row]] = await conn.execute(
    'SELECT 1 AS available FROM search_chunk_embeddings WHERE model_key = ? LIMIT 1',
    [searchModelKey(config)],
  )
  return Boolean(row)
}

export async function searchExactVectors(conn, queryVector, parsed, config = SEARCH_CONFIG) {
  const snapshot = await loadVectorSnapshot(conn, config)
  const queryMagnitude = vectorMagnitude(queryVector)
  const bestByDocument = new Map()
  for (const [index, row] of snapshot.rows.entries()) {
    // 中文注释：精确扫描分片让出事件循环，避免大索引阻塞健康检查和其他请求。
    if (index > 0 && index % 512 === 0) await new Promise((resolve) => setImmediate(resolve))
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
  const results = [...bestByDocument.values()]
    .sort((left, right) => right.score - left.score)
    .slice(0, config.vectorCandidates)
  return {
    truncated: snapshot.truncated,
    results: await hydrateVectorResults(conn, results),
  }
}
