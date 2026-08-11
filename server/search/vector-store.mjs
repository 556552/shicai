import { SEARCH_CONFIG, searchModelKey } from './config.mjs'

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
  const [[status]] = await conn.query(
    'SELECT index_uid, generation FROM search_index_status WHERE id = 1 LIMIT 1',
  )
  const snapshotKey = `${conn.driver}:${status?.index_uid ?? ''}:${Number(status?.generation ?? 0)}:${modelKey}`
  if (vectorSnapshot?.key === snapshotKey) return vectorSnapshot
  const [rows] = await conn.execute(
    `SELECT d.source_type, d.source_id, d.group_id, d.metadata_json,
       c.id AS chunk_id, c.chunk_text, c.heading, c.start_offset, c.end_offset,
       e.dimensions, e.vector_blob
     FROM search_chunk_embeddings e
     INNER JOIN search_chunks c ON c.id = e.chunk_id
     INNER JOIN search_documents d ON d.id = c.document_id
     WHERE e.model_key = ?
     ORDER BY d.id ASC, c.ordinal ASC
     LIMIT ?`,
    [modelKey, config.maximumExactVectors],
  )
  vectorSnapshot = {
    key: snapshotKey,
    rows: rows.map((row) => ({
      ...row,
      metadata: parsedMetadata(row.metadata_json),
      vector: decodeSearchVector(row.vector_blob, Number(row.dimensions)),
    })).filter((row) => row.vector),
    truncated: rows.length >= config.maximumExactVectors,
  }
  return vectorSnapshot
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
  const bestByDocument = new Map()
  for (const row of snapshot.rows) {
    if (!documentAllowed(row, parsed)) continue
    const score = cosineSearchScore(queryVector, row.vector)
    const key = `${row.source_type}:${row.source_id}`
    const current = bestByDocument.get(key)
    if (!current || score > current.score) bestByDocument.set(key, { ...row, score })
  }
  return {
    truncated: snapshot.truncated,
    results: [...bestByDocument.values()]
      .sort((left, right) => right.score - left.score)
      .slice(0, config.vectorCandidates),
  }
}
