import { materialLeafGroupSql } from '../runtime/material-hierarchy.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { SQL_BATCH_SIZE } from '../utils/sql-batch.mjs'
import { maintenanceBarrier } from '../runtime/maintenance-barrier.mjs'
import { withConfiguredConn, withConfiguredReadConn } from '../runtime/schema.mjs'
import { chunkSearchDocument } from './chunking.mjs'
import { runDocumentTask } from '../runtime/document-task-client.mjs'
import { SEARCH_CONFIG, effectiveExactVectorLimit, searchDocumentVersion, searchModelKey } from './config.mjs'
import { createEmbeddingProvider } from './model-providers.mjs'
import { boundedSearchSqlLimit, encodeSearchVector, invalidateSearchVectorSnapshot } from './vector-store.mjs'

let indexing = false
let sourceRevision = 0
let checkedRevision = -1
let checkedConfigKey = ''
let nextReconcileAt = 0

// 本实例和共享变更事件均标记脏状态；定期全量对账仍能发现进程外直接写库。
export function markSearchIndexDirty() { sourceRevision += 1 }
let embeddingFailureCount = 0
let embeddingRetryAt = 0

function indexBatchSize(config) {
  return boundedSearchSqlLimit(config.indexBatchSize, 100, '搜索索引批次')
}

function sha256(value) {
  return createHash('sha256').update(`${value ?? ''}`).digest('hex')
}

function textPreview(value, maximum = 180) {
  const text = `${value ?? ''}`.replace(/\s+/g, ' ').trim()
  return text.length <= maximum ? text : `${text.slice(0, maximum - 1)}…`
}

function flattenedValues(value, output = []) {
  if (value === null || value === undefined) return output
  if (Array.isArray(value)) {
    for (const entry of value) flattenedValues(entry, output)
  } else if (typeof value === 'object') {
    for (const entry of Object.values(value)) flattenedValues(entry, output)
  } else {
    const text = `${value}`.trim()
    if (text) output.push(text)
  }
  return output
}

function sourceDocument(row, sourceType) {
  const tags = parseJsonStringArray(row.tags_json)
  const customValues = flattenedValues(parseJsonObject(row.custom_fields_json)).join('\n')
  const sourceId = Number(row.source_id)
  const groupId = row.group_id === null || row.group_id === undefined ? null : Number(row.group_id)
  const body = `${row.body ?? ''}`
  const title = `${row.title ?? ''}`.trim() || textPreview(body, 72) || `${sourceType} #${sourceId}`
  const metadataText = [
    tags.length ? `标签：${tags.join('、')}` : '',
    row.note ? `备注：${row.note}` : '',
    customValues ? `自定义字段：${customValues}` : '',
  ].filter(Boolean).join('\n')
  const metadata = {
    kind: sourceType,
    targetId: sourceId,
    groupId,
    title,
    subtitle: `${row.subtitle ?? ''}`.trim(),
    snippet: textPreview(body),
    sourceLabel: `${row.source_label ?? ''}`.trim(),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
    itemType: `${row.item_type ?? ''}`.trim().toLowerCase(),
    tags,
    weight: Number(row.weight ?? 0),
    favorite: Number(row.favorite ?? 0) !== 0,
    pinned: Number(row.pinned ?? 0) !== 0,
  }
  const searchText = [title, body, metadataText, row.subtitle, row.source_label].filter(Boolean).join('\n')
  return {
    documentKey: `${sourceType}:${sourceId}`,
    sourceType,
    sourceId,
    sourceRevision: Math.max(1, Number(row.source_revision) || 1),
    contextVersion: `${row.context_version ?? ''}`,
    groupId,
    title,
    body,
    metadataText,
    searchText,
    metadata,
    contentHash: sha256(searchText),
  }
}

async function changedSourceRows(conn, sourceType, config) {
  // 中文注释：多读取一条仅用于判断本轮之后是否仍有源数据待投影，实际处理量仍受批次上限约束。
  const limit = boundedSearchSqlLimit(indexBatchSize(config) + 1, 101, '搜索索引扫描条数')
  if (sourceType === 'material') {
    const [rows] = await conn.execute(
      `SELECT i.id AS source_id, i.revision AS source_revision, i.group_id, i.item_type,
         COALESCE(i.title, '') AS title, i.value AS body, COALESCE(i.tags_json, '') AS tags_json,
         COALESCE(i.note, '') AS note, COALESCE(i.custom_fields_json, '') AS custom_fields_json,
         i.weight, i.favorite, i.pinned, g.name AS subtitle, g.name AS source_label,
         DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') AS context_version,
         DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
         DATE_FORMAT(i.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
       FROM material_items i
       INNER JOIN material_groups g ON g.id = i.group_id
       LEFT JOIN search_documents d ON d.source_type = 'material' AND d.source_id = i.id
       WHERE i.deleted_at IS NULL AND ${materialLeafGroupSql()}
         AND (d.id IS NULL OR d.source_revision <> i.revision
           OR d.context_version <> DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') OR d.document_version <> ?)
       ORDER BY i.id ASC
       LIMIT ${limit}`,
      [searchDocumentVersion(config)],
    )
    return rows
  }
  if (sourceType === 'quote') {
    const [rows] = await conn.execute(
      `SELECT q.id AS source_id, q.revision AS source_revision, q.group_id, 'quote' AS item_type,
         SUBSTRING(q.value, 1, 160) AS title, q.value AS body, COALESCE(q.tags_json, '') AS tags_json,
         '' AS note, '' AS custom_fields_json, q.weight, 0 AS favorite, q.pinned,
         g.name AS subtitle, g.name AS source_label,
         DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') AS context_version,
         DATE_FORMAT(q.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
         DATE_FORMAT(q.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
       FROM quote_items q
       INNER JOIN quote_groups g ON g.id = q.group_id
       LEFT JOIN search_documents d ON d.source_type = 'quote' AND d.source_id = q.id
       WHERE q.deleted_at IS NULL AND g.deleted_at IS NULL
         AND (d.id IS NULL OR d.source_revision <> q.revision
           OR d.context_version <> DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') OR d.document_version <> ?)
       ORDER BY q.id ASC
       LIMIT ${limit}`,
      [searchDocumentVersion(config)],
    )
    return rows
  }
  if (sourceType === 'history' && config.indexHistory) {
    const [rows] = await conn.execute(
      `SELECT h.id AS source_id, h.revision AS source_revision, h.group_id, 'history' AS item_type,
         COALESCE(h.result_name, h.source_label, '') AS title, h.result AS body, '' AS tags_json,
         '' AS note, '' AS custom_fields_json, 0 AS weight, h.favorite, 0 AS pinned,
         COALESCE(h.source_label, g.name, '生成历史') AS subtitle,
         COALESCE(h.source_label, g.name, '生成历史') AS source_label,
         COALESCE(DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s'), '') AS context_version,
         DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
         DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS updated_at
       FROM generation_history h
       LEFT JOIN material_groups g ON g.id = h.group_id
       LEFT JOIN search_documents d ON d.source_type = 'history' AND d.source_id = h.id
       WHERE h.deleted_at IS NULL
         AND (d.id IS NULL OR d.source_revision <> h.revision
           OR d.context_version <> COALESCE(DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s'), '')
           OR d.document_version <> ?)
       ORDER BY h.id ASC
       LIMIT ${limit}`,
      [searchDocumentVersion(config)],
    )
    return rows
  }
  return []
}

async function replaceDocumentProjection(conn, document, config, preparedChunks) {
  await conn.beginTransaction()
  try {
    await conn.execute(
      `INSERT INTO search_documents
        (document_key, source_type, source_id, source_revision, context_version, group_id, title, search_text,
         metadata_json, content_hash, document_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         source_revision = VALUES(source_revision), context_version = VALUES(context_version),
         group_id = VALUES(group_id), title = VALUES(title),
         search_text = VALUES(search_text), metadata_json = VALUES(metadata_json),
         content_hash = VALUES(content_hash), document_version = VALUES(document_version),
         updated_at = CURRENT_TIMESTAMP`,
      [
        document.documentKey,
        document.sourceType,
        document.sourceId,
        document.sourceRevision,
        document.contextVersion,
        document.groupId,
        document.title,
        document.searchText,
        JSON.stringify(document.metadata),
        document.contentHash,
        searchDocumentVersion(config),
      ],
    )
    const [[row]] = await conn.execute('SELECT id FROM search_documents WHERE document_key = ? LIMIT 1', [document.documentKey])
    const documentId = Number(row.id)
    await conn.execute('DELETE FROM search_chunks WHERE document_id = ?', [documentId])
    const chunks = preparedChunks ?? chunkSearchDocument(document, config)
    let values = []
    let batchBytes = 0
    const maximumBatchBytes = Number(config.indexWriteBatchMaxBytes) || SEARCH_CONFIG.indexWriteBatchMaxBytes
    const flush = async () => {
      if (!values.length) return
      await conn.query(
        `INSERT INTO search_chunks
          (document_id, chunk_key, ordinal, heading, chunk_text, embedding_text,
           start_offset, end_offset, token_count, content_hash)
         VALUES ?`,
        [values],
      )
      values = []
      batchBytes = 0
    }
    for (const chunk of chunks) {
      const contentHash = sha256(chunk.embeddingText)
      const row = [
        documentId,
        `${document.documentKey}:${chunk.ordinal}:${contentHash.slice(0, 16)}`,
        chunk.ordinal,
        chunk.heading || null,
        chunk.text,
        chunk.embeddingText,
        chunk.startOffset,
        chunk.endOffset,
        chunk.tokenCount,
        contentHash,
      ]
      // 中文注释：按条数与转义字节估计控制聚合；单行超预算时独立写入以保留兼容，并非 SQL 包硬上限。
      const rowBytes = row.reduce((total, value) => total + (typeof value === 'string' ? Buffer.byteLength(value) * 2 : 16), 64)
      if (values.length && (values.length >= SQL_BATCH_SIZE || batchBytes + rowBytes > maximumBatchBytes)) await flush()
      values.push(row)
      batchBytes += rowBytes
    }
    await flush()
    await conn.commit()
    return true
  } catch (error) {
    await conn.rollback()
    throw error
  }
}

async function deleteStaleDocuments(conn, sourceType, config) {
  const batchSize = indexBatchSize(config)
  const limit = boundedSearchSqlLimit(batchSize + 1, 101, '过期搜索投影条数')
  let activeSql
  if (sourceType === 'material') {
    activeSql = `SELECT 1 FROM material_items i INNER JOIN material_groups g ON g.id = i.group_id
      WHERE i.id = d.source_id AND i.deleted_at IS NULL AND ${materialLeafGroupSql()}`
  } else if (sourceType === 'quote') {
    activeSql = `SELECT 1 FROM quote_items q INNER JOIN quote_groups g ON g.id = q.group_id
      WHERE q.id = d.source_id AND q.deleted_at IS NULL AND g.deleted_at IS NULL`
  } else if (sourceType === 'history' && config.indexHistory) {
    activeSql = 'SELECT 1 FROM generation_history h WHERE h.id = d.source_id AND h.deleted_at IS NULL'
  } else {
    const [result] = await conn.execute('DELETE FROM search_documents WHERE source_type = ?', [sourceType])
    return { changed: Number(result.affectedRows ?? 0), pending: false }
  }
  const [rows] = await conn.execute(
    `SELECT d.id FROM search_documents d
     WHERE d.source_type = ? AND NOT EXISTS (${activeSql})
     ORDER BY d.id ASC LIMIT ${limit}`,
    [sourceType],
  )
  if (!rows.length) return { changed: 0, pending: false }
  const pending = rows.length > batchSize
  const ids = rows.slice(0, batchSize).map((row) => Number(row.id))
  const [result] = await conn.query(`DELETE FROM search_documents WHERE id IN (${ids.map(() => '?').join(',')})`, ids)
  return { changed: Number(result.affectedRows ?? 0), pending }
}

async function loadMissingEmbeddingBatch(conn, config) {
  const modelKey = searchModelKey(config)
  const limit = boundedSearchSqlLimit(config.embeddingBatchSize, 64, 'Embedding 批次')
  const [rows] = await conn.execute(
    `SELECT c.id, c.content_hash, c.embedding_text
     FROM search_chunks c
     LEFT JOIN search_chunk_embeddings e ON e.chunk_id = c.id AND e.model_key = ?
     WHERE e.chunk_id IS NULL
     ORDER BY c.id ASC
     LIMIT ${limit}`,
    [modelKey],
  )
  return rows.map((row) => ({
    id: Number(row.id),
    contentHash: `${row.content_hash ?? ''}`,
    embeddingText: `${row.embedding_text ?? ''}`,
  }))
}

async function inferEmbeddingBatch(rows, config, providerOverride) {
  if (!rows.length) {
    embeddingFailureCount = 0
    embeddingRetryAt = 0
    return { rows, vectors: [], error: null }
  }
  const provider = providerOverride === undefined ? createEmbeddingProvider(config) : providerOverride
  if (!provider) {
    embeddingRetryAt = Date.now() + 60_000
    return { rows, vectors: [], error: '未配置可用的 Embedding 模型' }
  }
  try {
    const vectors = await provider.embed(rows.map((row) => row.embeddingText), { inputType: 'passage' })
    if (!Array.isArray(vectors) || vectors.length !== rows.length) throw new Error('Embedding 返回数量与分块数量不一致')
    if (vectors.some((vector) => !vector?.length)) throw new Error('Embedding 返回了空向量')
    embeddingFailureCount = 0
    embeddingRetryAt = 0
    return { rows, vectors, error: null }
  } catch (error) {
    embeddingFailureCount += 1
    embeddingRetryAt = Date.now() + Math.min(60_000, 1_000 * (2 ** Math.min(6, embeddingFailureCount)))
    return { rows, vectors: [], error: `${error?.message ?? error}`.slice(0, 1000) }
  }
}

async function persistEmbeddingBatch(conn, config, embedding) {
  if (!embedding.vectors.length) return 0
  const ids = embedding.rows.map((row) => row.id)
  const modelKey = searchModelKey(config)
  // 中文注释：推理期间源数据可能变化，只保存仍对应当前分块内容的向量。
  const [currentRows] = await conn.query(
    `SELECT id, content_hash FROM search_chunks WHERE id IN (${ids.map(() => '?').join(',')})`,
    ids,
  )
  const currentHashes = new Map(currentRows.map((row) => [Number(row.id), `${row.content_hash ?? ''}`]))
  let embedded = 0
  for (const [index, row] of embedding.rows.entries()) {
    if (currentHashes.get(row.id) !== row.contentHash) continue
    const vector = embedding.vectors[index]
    await conn.execute(
      `INSERT INTO search_chunk_embeddings
        (chunk_id, model_key, dimensions, vector_blob, content_hash)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         dimensions = VALUES(dimensions), vector_blob = VALUES(vector_blob),
         content_hash = VALUES(content_hash), embedded_at = CURRENT_TIMESTAMP`,
      [row.id, modelKey, vector.length, encodeSearchVector(vector), row.contentHash],
    )
    embedded += 1
  }
  return embedded
}

async function ensureSearchIndexIdentity(conn) {
  const [[row]] = await conn.query('SELECT index_uid FROM search_index_status WHERE id = 1 LIMIT 1')
  if (`${row?.index_uid ?? ''}`.trim()) return
  await conn.execute('UPDATE search_index_status SET index_uid = ? WHERE id = 1', [randomUUID()])
}

async function pendingEmbeddingCount(conn, config) {
  if (config.embeddingProvider === 'disabled') return 0
  const [[row]] = await conn.query(
    `SELECT COUNT(*) AS total
     FROM search_chunks c
     LEFT JOIN search_chunk_embeddings e ON e.chunk_id = c.id AND e.model_key = ?
     WHERE e.chunk_id IS NULL`,
    [searchModelKey(config)],
  )
  return Number(row?.total ?? 0)
}

export async function loadSearchIndexStatus(conn, config = SEARCH_CONFIG, { countPending = true } = {}) {
  const [[row]] = await conn.query(
    `SELECT status, document_version, active_model_key, generation, pending_count,
       last_success_at, last_error, updated_at
     FROM search_index_status WHERE id = 1 LIMIT 1`,
  )
  return {
    status: `${row?.status ?? 'idle'}`,
    documentVersion: `${row?.document_version ?? searchDocumentVersion(config)}`,
    modelKey: `${row?.active_model_key ?? searchModelKey(config)}`,
    generation: Number(row?.generation ?? 0),
    // 搜索响应复用索引完成阶段持久化的小摘要；管理页仍可显式计算实时总数。
    pendingCount: countPending ? await pendingEmbeddingCount(conn, config) : Number(row?.pending_count ?? 0),
    lastSuccessAt: row?.last_success_at ?? null,
    lastError: row?.last_error ?? null,
    updatedAt: row?.updated_at ?? null,
  }
}

export async function loadSearchIndexOverview(conn, config = SEARCH_CONFIG) {
  const status = await loadSearchIndexStatus(conn, config)
  const [[counts]] = await conn.query(
    `SELECT
       (SELECT COUNT(*) FROM search_documents) AS document_count,
       (SELECT COUNT(*) FROM search_chunks) AS chunk_count,
       (SELECT COUNT(*) FROM search_chunk_embeddings WHERE model_key = ?) AS embedding_count`,
    [searchModelKey(config)],
  )
  return {
    ...status,
    enabled: config.enabled,
    embedding: {
      provider: config.embeddingProvider,
      model: config.embeddingModel,
      dimensions: config.embeddingDimensions,
      allowDownload: config.allowModelDownload,
    },
    rerank: {
      provider: config.rerankProvider,
      model: config.rerankModel,
    },
    indexHistory: config.indexHistory,
    maximumExactVectors: effectiveExactVectorLimit(config),
    counts: {
      documents: Number(counts?.document_count ?? 0),
      chunks: Number(counts?.chunk_count ?? 0),
      embeddings: Number(counts?.embedding_count ?? 0),
    },
  }
}

export async function resetSearchIndexConnection(conn, config = SEARCH_CONFIG) {
  markSearchIndexDirty()
  await conn.beginTransaction()
  try {
    // 中文注释：与索引完成事务保持相同锁顺序，先推进代际再清理投影，避免并发重建死锁。
    await conn.execute(
      `UPDATE search_index_status
       SET index_uid = ?, status = 'indexing', document_version = ?, active_model_key = ?,
         generation = generation + 1, pending_count = 0, last_success_at = NULL, last_error = NULL
       WHERE id = 1`,
      [randomUUID(), searchDocumentVersion(config), searchModelKey(config)],
    )
    await conn.execute('DELETE FROM search_documents')
    await conn.commit()
  } catch (error) {
    await conn.rollback()
    throw error
  }
  embeddingFailureCount = 0
  embeddingRetryAt = 0
  invalidateSearchVectorSnapshot()
  return loadSearchIndexOverview(conn, config)
}

export async function requestSearchIndexRebuild(config = SEARCH_CONFIG, { schedule = true } = {}) {
  if (!config.enabled) {
    const index = await withConfiguredConn((conn) => loadSearchIndexOverview(conn, config))
    return { started: false, message: '混合检索当前已关闭', index }
  }
  if (indexing) {
    const index = await withConfiguredConn((conn) => loadSearchIndexOverview(conn, config))
    return { started: false, message: '搜索索引正在构建，请稍后再试', index }
  }

  indexing = true
  let index
  try {
    index = await withConfiguredConn((conn) => resetSearchIndexConnection(conn, config))
  } finally {
    indexing = false
  }

  if (schedule) {
    const immediate = setImmediate(() => {
      maintenanceBarrier.runShared(
        () => runSearchIndexOnce(config),
        { skipIfBusy: true },
      ).catch((error) => console.warn(`[hybrid-search] ${error?.message ?? error}`))
    })
    immediate.unref?.()
  }
  return { started: true, message: '搜索索引已进入后台重建队列', index }
}

async function syncSearchProjectionConnection(conn, config, preparedSources) {
  const batchSize = indexBatchSize(config)
  await ensureSearchIndexIdentity(conn)
  await conn.query(
    `UPDATE search_index_status
     SET status = 'indexing', document_version = ?, active_model_key = ?, last_error = NULL
     WHERE id = 1`,
    [searchDocumentVersion(config), searchModelKey(config)],
  )
  let changed = 0
  let sourcePending = false
  for (const sourceType of ['material', 'quote', 'history']) {
    const sourceRows = preparedSources.get(sourceType) ?? []
    sourcePending ||= sourceRows.length > batchSize
    for (const { document, chunks } of sourceRows.slice(0, batchSize)) {
      changed += await replaceDocumentProjection(conn, document, config, chunks) ? 1 : 0
    }
    const stale = await deleteStaleDocuments(conn, sourceType, config)
    changed += stale.changed
    sourcePending ||= stale.pending
  }
  const [[status]] = await conn.query('SELECT index_uid FROM search_index_status WHERE id = 1 LIMIT 1')
  return { changed, sourcePending, indexUid: `${status?.index_uid ?? ''}` }
}

async function completeSearchIndexConnection(conn, config, projection, embedding) {
  await conn.beginTransaction()
  try {
    // 中文注释：完成阶段锁住代际；恢复或重建发生过时，旧推理结果必须直接丢弃。
    const lockSuffix = conn.driver === 'sqlite' ? '' : ' FOR UPDATE'
    const [[status]] = await conn.query(
      `SELECT index_uid FROM search_index_status WHERE id = 1 LIMIT 1${lockSuffix}`,
    )
    if (`${status?.index_uid ?? ''}` !== projection.indexUid) {
      await conn.rollback()
      embeddingFailureCount = 0
      embeddingRetryAt = 0
      return { changed: 0, pendingCount: 0, error: null, stale: true }
    }

    const embedded = await persistEmbeddingBatch(conn, config, embedding)
    const changed = projection.changed + embedded
    const pendingCount = await pendingEmbeddingCount(conn, config)
    await conn.execute(
      `UPDATE search_index_status
       SET status = ?, generation = generation + ?, pending_count = ?,
         last_success_at = CURRENT_TIMESTAMP, last_error = ?
       WHERE id = 1 AND index_uid = ?`,
      [
        embedding.error ? 'degraded' : projection.sourcePending || pendingCount ? 'indexing' : 'ready',
        changed ? 1 : 0,
        pendingCount,
        embedding.error,
        projection.indexUid,
      ],
    )
    await conn.commit()
    if (changed) invalidateSearchVectorSnapshot()
    return { changed, pendingCount, error: embedding.error, stale: false }
  } catch (error) {
    await conn.rollback()
    throw error
  }
}

export async function syncSearchIndex(config = SEARCH_CONFIG, runtime = {}) {
  const withWriteConn = runtime.withConfiguredConn ?? withConfiguredConn
  const withReadConn = runtime.withConfiguredReadConn ?? runtime.withConfiguredConn ?? withConfiguredReadConn
  const preparedSources = new Map()
  for (const sourceType of ['material', 'quote', 'history']) {
    const rows = await withReadConn((conn) => changedSourceRows(conn, sourceType, config))
    const prepared = []
    for (const row of rows) {
      const document = sourceDocument(row, sourceType)
      const chunks = await runDocumentTask({ operation: 'chunks', document, config: {
        targetChunkTokens: config.targetChunkTokens, maximumChunkTokens: config.maximumChunkTokens, overlapTokens: config.overlapTokens,
      } })
      prepared.push({ document, chunks })
    }
    preparedSources.set(sourceType, prepared)
  }
  const projection = await withWriteConn((conn) => syncSearchProjectionConnection(conn, config, preparedSources))
  let embedding = { rows: [], vectors: [], error: null }
  if (config.embeddingProvider !== 'disabled' && Date.now() >= embeddingRetryAt) {
    const rows = await withReadConn((conn) => loadMissingEmbeddingBatch(conn, config))
    // 中文注释：模型初始化、下载和推理必须在读写租约之外，不能阻塞普通保存与查询。
    embedding = await inferEmbeddingBatch(rows, config, runtime.providers?.embedding)
  }
  return withWriteConn((conn) => completeSearchIndexConnection(conn, config, projection, embedding))
}

export async function syncSearchIndexConnection(conn, config = SEARCH_CONFIG, providers = {}) {
  const withConnection = (handler) => handler(conn)
  return syncSearchIndex(config, {
    withConfiguredConn: withConnection,
    withConfiguredReadConn: withConnection,
    providers,
  })
}

export async function runSearchIndexOnce(config = SEARCH_CONFIG, runtime = {}) {
  if (!config.enabled || indexing) return false
  const configKey = `${searchDocumentVersion(config)}:${searchModelKey(config)}:${Boolean(config.indexHistory)}`
  if (runtime.skipUnchanged && checkedRevision === sourceRevision && checkedConfigKey === configKey && Date.now() < nextReconcileAt) return false
  const revision = sourceRevision
  const withWriteConn = runtime.withConfiguredConn ?? withConfiguredConn
  const withReadConn = runtime.withConfiguredReadConn ?? runtime.withConfiguredConn ?? withConfiguredReadConn
  indexing = true
  try {
    const historyChanged = config.indexHistory
      ? `OR EXISTS (
          SELECT 1 FROM generation_history h
          LEFT JOIN material_groups g ON g.id = h.group_id
          LEFT JOIN search_documents d ON d.source_type = 'history' AND d.source_id = h.id
          WHERE h.deleted_at IS NULL AND (d.id IS NULL OR d.source_revision <> h.revision
            OR d.context_version <> COALESCE(DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s'), '')
            OR d.document_version <> ?)
          LIMIT 1
        )`
      : ''
    const embeddingChanged = config.embeddingProvider === 'disabled' || Date.now() < embeddingRetryAt
      ? ''
      : `OR EXISTS (
          SELECT 1 FROM search_chunks c
          LEFT JOIN search_chunk_embeddings e ON e.chunk_id = c.id AND e.model_key = ?
          WHERE e.chunk_id IS NULL LIMIT 1
        )`
    const params = [searchDocumentVersion(config), searchDocumentVersion(config)]
    if (config.indexHistory) params.push(searchDocumentVersion(config))
    params.push(config.indexHistory ? 1 : 0)
    if (embeddingChanged) params.push(searchModelKey(config))
    const [[pending]] = await withReadConn((conn) => conn.query(
      `SELECT (
        EXISTS (
          SELECT 1 FROM material_items i
          INNER JOIN material_groups g ON g.id = i.group_id
          LEFT JOIN search_documents d ON d.source_type = 'material' AND d.source_id = i.id
          WHERE i.deleted_at IS NULL AND ${materialLeafGroupSql()}
            AND (d.id IS NULL OR d.source_revision <> i.revision
              OR d.context_version <> DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') OR d.document_version <> ?)
          LIMIT 1
        ) OR EXISTS (
          SELECT 1 FROM quote_items q
          INNER JOIN quote_groups g ON g.id = q.group_id
          LEFT JOIN search_documents d ON d.source_type = 'quote' AND d.source_id = q.id
          WHERE q.deleted_at IS NULL AND g.deleted_at IS NULL
            AND (d.id IS NULL OR d.source_revision <> q.revision
              OR d.context_version <> DATE_FORMAT(g.updated_at, '%Y-%m-%d %H:%i:%s') OR d.document_version <> ?)
          LIMIT 1
        ) ${historyChanged}
        OR EXISTS (
          SELECT 1 FROM search_documents d
          WHERE (d.source_type = 'material' AND NOT EXISTS (
              SELECT 1 FROM material_items i INNER JOIN material_groups g ON g.id = i.group_id
              WHERE i.id = d.source_id AND i.deleted_at IS NULL AND ${materialLeafGroupSql()}
            )) OR (d.source_type = 'quote' AND NOT EXISTS (
              SELECT 1 FROM quote_items q INNER JOIN quote_groups g ON g.id = q.group_id
              WHERE q.id = d.source_id AND q.deleted_at IS NULL AND g.deleted_at IS NULL
            )) OR (d.source_type = 'history' AND (? = 0 OR NOT EXISTS (
              SELECT 1 FROM generation_history h WHERE h.id = d.source_id AND h.deleted_at IS NULL
            )))
          LIMIT 1
        ) ${embeddingChanged}
      ) AS ready`,
      params,
    ))
    if (!Number(pending?.ready ?? 0)) {
      checkedRevision = revision
      checkedConfigKey = configKey
      const now = Date.now()
      nextReconcileAt = now + (config.reconcileMs ?? SEARCH_CONFIG.reconcileMs)
      // 模型退避结束仍需及时重试，不能被空闲对账间隔延后。
      if (config.embeddingProvider !== 'disabled' && embeddingRetryAt > now) nextReconcileAt = Math.min(nextReconcileAt, embeddingRetryAt)
      return false
    }
    const result = await syncSearchIndex(config, {
      ...runtime,
      withConfiguredConn: withWriteConn,
      withConfiguredReadConn: withReadConn,
    })
    return Boolean(result.changed || result.pendingCount)
  } catch (error) {
    await withWriteConn((conn) => conn.execute(
      "UPDATE search_index_status SET status = 'error', last_error = ? WHERE id = 1",
      [`${error?.message ?? error}`.slice(0, 1000)],
    )).catch(() => undefined)
    throw error
  } finally {
    indexing = false
  }
}