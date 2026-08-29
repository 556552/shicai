import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createSqliteConnection } from '../db/sqlite.mjs'
import { defaultDbConfig } from '../db/config.mjs'
import { ensureDatabase } from './schema.mjs'
import { chunkSearchDocument, estimateSearchTokens } from '../search/chunking.mjs'
import { SEARCH_CONFIG, effectiveExactVectorLimit } from '../search/config.mjs'
import { runHybridGlobalSearch, reciprocalRankFusion } from '../search/hybrid-search.mjs'
import { evaluateSearchRankings } from '../search/evaluation.mjs'
import {
  loadSearchIndexOverview,
  resetSearchIndexConnection,
  syncSearchIndex,
} from '../search/indexer.mjs'
import {
  boundedSearchSqlLimit,
  cosineSearchScore,
  decodeSearchVector,
  encodeSearchVector,
  invalidateSearchVectorSnapshot,
  searchExactVectors,
} from '../search/vector-store.mjs'

const TEST_SEARCH_CONFIG = Object.freeze({
  ...SEARCH_CONFIG,
  embeddingProvider: 'local',
  embeddingModel: 'test-embedding',
  embeddingDimensions: 3,
  rerankProvider: 'local',
  indexHistory: false,
  indexBatchSize: 20,
  embeddingBatchSize: 20,
  targetChunkTokens: 12,
  overlapTokens: 2,
  maximumChunkTokens: 18,
  lexicalCandidates: 12,
  vectorCandidates: 12,
  rerankCandidates: 12,
  maximumExactVectors: 1_000,
  rerankTimeoutMs: 2_000,
})

function testVector(text) {
  if (`${text}`.includes('汽车')) return Float32Array.from([1, 0, 0])
  if (`${text}`.includes('literal')) return Float32Array.from([0, 1, 0])
  return Float32Array.from([0, 0, 1])
}

const embeddingProvider = {
  async embed(texts, options = {}) {
    if (options.inputType === 'query') return [Float32Array.from([1, 0, 0])]
    return texts.map(testVector)
  },
}

function syncSearchIndexForConnection(conn, config, providers = {}) {
  const withConnection = (handler) => handler(conn)
  return syncSearchIndex(config, {
    withConfiguredConn: withConnection,
    withConfiguredReadConn: withConnection,
    providers,
  })
}

test('embedding inference runs after SQLite read and writer leases are released', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-studio-search-lease-'))
  const config = defaultDbConfig({ driver: 'sqlite', path: path.join(directory, 'search.sqlite3') })
  await ensureDatabase(config)
  const conn = await createSqliteConnection(config)
  let writerActive = false
  let readerActive = false
  let embeddingCalls = 0
  try {
    const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['租约隔离测试库'])
    await conn.execute(
      'INSERT INTO material_items (group_id, title, value, revision) VALUES (?, ?, ?, 1)',
      [group.insertId, '租约隔离素材', '汽车 embedding 租约隔离'],
    )

    const withConfiguredConn = async (handler) => {
      assert.equal(writerActive, false)
      writerActive = true
      try {
        return await handler(conn)
      } finally {
        writerActive = false
      }
    }
    const withConfiguredReadConn = async (handler) => {
      assert.equal(writerActive, false)
      readerActive = true
      try {
        return await handler(conn)
      } finally {
        readerActive = false
      }
    }
    const result = await syncSearchIndex(TEST_SEARCH_CONFIG, {
      withConfiguredConn,
      withConfiguredReadConn,
      providers: {
        embedding: {
          async embed(texts) {
            embeddingCalls += 1
            assert.equal(writerActive, false)
            assert.equal(readerActive, false)
            return texts.map(testVector)
          },
        },
      },
    })

    assert.equal(embeddingCalls, 1)
    assert.equal(result.pendingCount, 0)
    const [[stored]] = await conn.query('SELECT COUNT(*) AS total FROM search_chunk_embeddings')
    assert.ok(Number(stored.total) > 0)
  } finally {
    await conn.end()
    await rm(directory, { recursive: true, force: true })
  }
})

test('index reset during embedding inference discards the stale generation', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-studio-search-reset-race-'))
  const config = defaultDbConfig({ driver: 'sqlite', path: path.join(directory, 'search.sqlite3') })
  await ensureDatabase(config)
  const syncConn = await createSqliteConnection(config)
  const resetConn = await createSqliteConnection(config)
  let notifyInferenceStarted
  let releaseInference
  const inferenceStarted = new Promise((resolve) => { notifyInferenceStarted = resolve })
  const inferenceRelease = new Promise((resolve) => { releaseInference = resolve })
  let syncPromise
  try {
    const [group] = await syncConn.execute('INSERT INTO material_groups (name) VALUES (?)', ['恢复竞态测试库'])
    await syncConn.execute(
      'INSERT INTO material_items (group_id, title, value, revision) VALUES (?, ?, ?, 1)',
      [group.insertId, '恢复竞态素材', '推理完成后不应写回旧索引代际'],
    )
    const withSyncConn = (handler) => handler(syncConn)
    syncPromise = syncSearchIndex(TEST_SEARCH_CONFIG, {
      withConfiguredConn: withSyncConn,
      withConfiguredReadConn: withSyncConn,
      providers: {
        embedding: {
          async embed(texts) {
            notifyInferenceStarted()
            await inferenceRelease
            return texts.map(testVector)
          },
        },
      },
    })

    await inferenceStarted
    const [[beforeReset]] = await resetConn.query(
      'SELECT index_uid, generation FROM search_index_status WHERE id = 1 LIMIT 1',
    )
    await resetSearchIndexConnection(resetConn, TEST_SEARCH_CONFIG)
    const [[afterReset]] = await resetConn.query(
      'SELECT index_uid, generation, status, last_success_at FROM search_index_status WHERE id = 1 LIMIT 1',
    )
    assert.notEqual(afterReset.index_uid, beforeReset.index_uid)

    releaseInference()
    const result = await syncPromise
    assert.equal(result.stale, true)
    const [[afterCompletion]] = await resetConn.query(
      'SELECT index_uid, generation, status, last_success_at FROM search_index_status WHERE id = 1 LIMIT 1',
    )
    assert.deepEqual(afterCompletion, afterReset)
    const overview = await loadSearchIndexOverview(resetConn, TEST_SEARCH_CONFIG)
    assert.equal(overview.status, 'indexing')
    assert.equal(overview.lastSuccessAt, null)
    assert.deepEqual(overview.counts, { documents: 0, chunks: 0, embeddings: 0 })
  } finally {
    releaseInference()
    await syncPromise?.catch(() => undefined)
    await syncConn.end()
    await resetConn.end()
    await rm(directory, { recursive: true, force: true })
  }
})

test('结构化分块保留标题、偏移和可控 token 上限', () => {
  const body = '# 第一节\n\n这是第一段中文内容，用来验证结构化分块。\n\n## 第二节\n\n这是第二段，并且包含更多文字用于触发分块。'
  const chunks = chunkSearchDocument({ title: '分块测试', body, metadataText: '标签：测试' }, TEST_SEARCH_CONFIG)
  assert.ok(chunks.length >= 2)
  assert.equal(chunks[0].heading, '第一节')
  assert.ok(chunks.every((chunk) => chunk.endOffset > chunk.startOffset))
  assert.ok(chunks.every((chunk) => chunk.embeddingText.includes('分块测试')))
  assert.ok(estimateSearchTokens('中文 token test') >= 4)
})

test('Float32 向量可无损持久化并计算真实余弦相似度', () => {
  const source = Float32Array.from([0.25, -0.5, 0.75])
  const restored = decodeSearchVector(encodeSearchVector(source), source.length)
  assert.deepEqual([...restored], [...source])
  assert.ok(cosineSearchScore(source, restored) > 0.9999)
  assert.equal(cosineSearchScore(source, Float32Array.from([-0.25, 0.5, -0.75])), -1)
})

test('MySQL 搜索 LIMIT 使用有界整数字面量', async () => {
  assert.equal(boundedSearchSqlLimit(7.9, 64), 7)
  assert.equal(boundedSearchSqlLimit(-10, 64), 1)
  assert.equal(boundedSearchSqlLimit(1_000, 64), 64)
  assert.throws(() => boundedSearchSqlLimit('1; DROP TABLE search_documents', 64), /有界数值/)

  const statements = []
  const record = async (sql, params = []) => {
    statements.push({ sql, params })
    if (/SELECT index_uid, generation/.test(sql)) return [[{ generation: 1, index_uid: 'snapshot-test' }], []]
    if (/SELECT index_uid FROM/.test(sql)) return [[{ index_uid: 'indexer-test' }], []]
    return [[], []]
  }
  const conn = {
    driver: 'mysql',
    execute: record,
    query: record,
    beginTransaction: async () => undefined,
    commit: async () => undefined,
    rollback: async () => undefined,
  }
  const config = {
    ...TEST_SEARCH_CONFIG,
    embeddingBatchSize: 7,
    indexBatchSize: 2,
    indexHistory: true,
    maximumExactVectors: 9,
  }

  await syncSearchIndexForConnection(conn, config, { embedding: { embed: async () => [] } })
  invalidateSearchVectorSnapshot()
  await searchExactVectors(conn, Float32Array.from([1, 0, 0]), {
    kinds: [],
    tags: [],
    typeFilter: null,
    weight: null,
  }, config)

  assert.equal(statements.filter(({ sql }) => /LIMIT\s+3\b/i.test(sql)).length, 6)
  const embeddingBatch = statements.find(({ sql }) => /FROM search_chunks c[\s\S]*LIMIT\s+7\b/i.test(sql))
  const vectorSnapshot = statements.find(({ sql }) => /FROM search_chunk_embeddings e[\s\S]*LIMIT\s+10\b/i.test(sql))
  assert.equal(embeddingBatch?.params.length, 1)
  assert.equal(vectorSnapshot?.params.length, 1)
  assert.ok(statements.every(({ sql }) => !/LIMIT\s+\?/i.test(sql)))
})

test('精确向量快照同时受数量和内存预算约束', () => {
  assert.equal(effectiveExactVectorLimit({
    embeddingDimensions: 384,
    maximumExactVectors: 100_000,
    vectorCacheMaxBytes: 64 * 1024 * 1024,
  }), 15_420)
  assert.equal(effectiveExactVectorLimit({
    embeddingDimensions: 3,
    maximumExactVectors: 1_000,
    vectorCacheMaxBytes: 64 * 1024 * 1024,
  }), 1_000)
})

test('RRF 使用排名融合不同分值体系', () => {
  const first = [{ kind: 'material', targetId: 1 }, { kind: 'material', targetId: 2 }]
  const second = [{ kind: 'material', targetId: 2 }, { kind: 'material', targetId: 3 }]
  const result = reciprocalRankFusion([first, second], { constant: 60, weights: [1, 1] })
  assert.equal(result[0].item.targetId, 2)
  assert.deepEqual(result[0].ranks, [2, 1])
})

test('搜索评测统一计算 Recall、MRR 和 NDCG', () => {
  const report = evaluateSearchRankings([
    { id: 'first', relevant: ['2', '3'], ranked: ['1', '2', '4'] },
    { id: 'second', relevant: ['5'], ranked: ['5', '6'] },
  ], { k: 3 })
  assert.equal(report.cases, 2)
  assert.equal(report.recall, 0.75)
  assert.equal(report.mrr, 0.75)
  assert.ok(report.ndcg > 0.6 && report.ndcg < 1)
})

test('分批同步在仍有源数据或过期投影时保持索引中状态', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-studio-search-batch-'))
  const config = defaultDbConfig({ driver: 'sqlite', path: path.join(directory, 'search.sqlite3') })
  const searchConfig = { ...TEST_SEARCH_CONFIG, embeddingProvider: 'disabled', indexBatchSize: 2 }
  await ensureDatabase(config)
  const conn = await createSqliteConnection(config)
  try {
    const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['分批索引测试库'])
    for (let index = 1; index <= 5; index += 1) {
      await conn.execute(
        'INSERT INTO material_items (group_id, title, value, revision) VALUES (?, ?, ?, 1)',
        [group.insertId, `分批素材 ${index}`, `分批内容 ${index}`],
      )
    }

    const first = await syncSearchIndexForConnection(conn, searchConfig)
    assert.equal(first.changed, 2)
    let overview = await loadSearchIndexOverview(conn, searchConfig)
    assert.equal(overview.counts.documents, 2)
    assert.equal(overview.pendingCount, 0)
    assert.equal(overview.status, 'indexing')

    await syncSearchIndexForConnection(conn, searchConfig)
    overview = await loadSearchIndexOverview(conn, searchConfig)
    assert.equal(overview.counts.documents, 4)
    assert.equal(overview.status, 'indexing')

    await syncSearchIndexForConnection(conn, searchConfig)
    overview = await loadSearchIndexOverview(conn, searchConfig)
    assert.equal(overview.counts.documents, 5)
    assert.equal(overview.status, 'ready')

    await conn.execute('UPDATE material_items SET deleted_at = CURRENT_TIMESTAMP')
    await syncSearchIndexForConnection(conn, searchConfig)
    overview = await loadSearchIndexOverview(conn, searchConfig)
    assert.equal(overview.counts.documents, 3)
    assert.equal(overview.status, 'indexing')

    await syncSearchIndexForConnection(conn, searchConfig)
    overview = await loadSearchIndexOverview(conn, searchConfig)
    assert.equal(overview.counts.documents, 1)
    assert.equal(overview.status, 'indexing')

    await syncSearchIndexForConnection(conn, searchConfig)
    overview = await loadSearchIndexOverview(conn, searchConfig)
    assert.equal(overview.counts.documents, 0)
    assert.equal(overview.status, 'ready')
  } finally {
    await conn.end()
    await rm(directory, { recursive: true, force: true })
  }
})

test('增量索引、模型向量、混合召回和 Cross-Encoder 重排形成完整闭环', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-studio-hybrid-search-'))
  const config = defaultDbConfig({ driver: 'sqlite', path: path.join(directory, 'search.sqlite3') })
  await ensureDatabase(config)
  const conn = await createSqliteConnection(config)
  try {
    const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['检索测试库'])
    const [semantic] = await conn.execute(
      `INSERT INTO material_items (group_id, title, value, tags_json, revision)
       VALUES (?, ?, ?, ?, 1)`,
      [group.insertId, '汽车维护手册', '汽车出现故障时应先检查电源和发动机。', '["维修"]'],
    )
    const [literal] = await conn.execute(
      `INSERT INTO material_items (group_id, title, value, tags_json, revision)
       VALUES (?, ?, ?, ?, 1)`,
      [group.insertId, 'literal entry', 'literal keyword only', '[]'],
    )

    const indexed = await syncSearchIndexForConnection(conn, TEST_SEARCH_CONFIG, { embedding: embeddingProvider })
    assert.equal(indexed.pendingCount, 0)
    const [[documentCount]] = await conn.query('SELECT COUNT(*) AS total FROM search_documents')
    const [[embeddingCount]] = await conn.query('SELECT COUNT(*) AS total FROM search_chunk_embeddings')
    assert.equal(Number(documentCount.total), 2)
    assert.ok(Number(embeddingCount.total) >= 2)
    const overview = await loadSearchIndexOverview(conn, TEST_SEARCH_CONFIG)
    assert.equal(overview.counts.documents, 2)
    assert.equal(overview.counts.embeddings, Number(embeddingCount.total))
    assert.equal(overview.embedding.model, 'test-embedding')

    const parsed = {
      query: '修理车辆',
      terms: ['修理车辆'],
      tags: [],
      kinds: [],
      typeFilter: null,
      weight: null,
    }
    const lexical = {
      query: parsed.query,
      total: 1,
      syntax: { terms: parsed.terms, tags: [], kinds: [], typeFilter: null, weight: null },
      groups: [
        {
          kind: 'material',
          label: '素材',
          count: 1,
          items: [{
            id: `material:${literal.insertId}`,
            kind: 'material',
            title: 'literal entry',
            subtitle: '检索测试库',
            snippet: 'literal keyword only',
            sourceLabel: '检索测试库',
            targetId: Number(literal.insertId),
            groupId: Number(group.insertId),
            createdAt: null,
            updatedAt: null,
          }],
        },
        ...['quote', 'history', 'import', 'tag'].map((kind) => ({ kind, label: kind, count: 0, items: [] })),
      ],
    }
    const result = await runHybridGlobalSearch({
      conn,
      parsed,
      limit: 8,
      mode: 'hybrid',
      loadLexical: async () => lexical,
      config: TEST_SEARCH_CONFIG,
      providers: {
        embedding: embeddingProvider,
        rerank: {
          async rerank(_query, documents) {
            return documents.map((document) => document.includes('汽车') ? 0.95 : 0.1)
          },
        },
      },
    })
    const materials = result.groups.find((entry) => entry.kind === 'material')
    assert.equal(materials.items[0].targetId, Number(semantic.insertId))
    assert.equal(result.retrieval.modeUsed, 'hybrid')
    assert.equal(result.retrieval.reranked, true)
    assert.equal(result.retrieval.degraded, false)
    assert.match(materials.items[0].evidence.text, /汽车/)

    await conn.execute("UPDATE material_groups SET name = ?, updated_at = '2099-01-01 00:00:00' WHERE id = ?", [
      '重命名检索库',
      group.insertId,
    ])
    await syncSearchIndexForConnection(conn, TEST_SEARCH_CONFIG, { embedding: embeddingProvider })
    const [[renamed]] = await conn.execute(
      "SELECT metadata_json FROM search_documents WHERE source_type = 'material' AND source_id = ?",
      [semantic.insertId],
    )
    assert.equal(JSON.parse(renamed.metadata_json).sourceLabel, '重命名检索库')

    await conn.execute('UPDATE material_items SET value = ?, revision = revision + 1 WHERE id = ?', [
      '汽车维护内容已经更新。',
      semantic.insertId,
    ])
    await syncSearchIndexForConnection(conn, TEST_SEARCH_CONFIG, { embedding: embeddingProvider })
    const [[updated]] = await conn.execute(
      "SELECT source_revision, search_text FROM search_documents WHERE source_type = 'material' AND source_id = ?",
      [semantic.insertId],
    )
    assert.equal(Number(updated.source_revision), 2)
    assert.match(updated.search_text, /已经更新/)

    await conn.execute('UPDATE material_items SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [semantic.insertId])
    await syncSearchIndexForConnection(conn, TEST_SEARCH_CONFIG, { embedding: embeddingProvider })
    const [[removed]] = await conn.execute(
      "SELECT COUNT(*) AS total FROM search_documents WHERE source_type = 'material' AND source_id = ?",
      [semantic.insertId],
    )
    assert.equal(Number(removed.total), 0)

    const reset = await resetSearchIndexConnection(conn, TEST_SEARCH_CONFIG)
    assert.equal(reset.status, 'indexing')
    assert.deepEqual(reset.counts, { documents: 0, chunks: 0, embeddings: 0 })
    await syncSearchIndexForConnection(conn, TEST_SEARCH_CONFIG, { embedding: embeddingProvider })
    const rebuilt = await loadSearchIndexOverview(conn, TEST_SEARCH_CONFIG)
    assert.equal(rebuilt.counts.documents, 1)
    assert.ok(rebuilt.counts.embeddings >= 1)
  } finally {
    await conn.end()
    await rm(directory, { recursive: true, force: true })
  }
})

test('embedding failures leave the index degraded without holding the writer lease', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-studio-search-failure-'))
  const config = defaultDbConfig({ driver: 'sqlite', path: path.join(directory, 'search.sqlite3') })
  await ensureDatabase(config)
  const conn = await createSqliteConnection(config)
  let writerActive = false
  try {
    const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['推理失败测试库'])
    await conn.execute(
      'INSERT INTO material_items (group_id, title, value, revision) VALUES (?, ?, ?, 1)',
      [group.insertId, '推理失败素材', '需要生成向量的素材'],
    )
    const withConfiguredConn = async (handler) => {
      writerActive = true
      try {
        return await handler(conn)
      } finally {
        writerActive = false
      }
    }
    const result = await syncSearchIndex(TEST_SEARCH_CONFIG, {
      withConfiguredConn,
      withConfiguredReadConn: (handler) => handler(conn),
      providers: {
        embedding: {
          async embed() {
            assert.equal(writerActive, false)
            throw new Error('模拟 Embedding 推理失败')
          },
        },
      },
    })

    assert.match(result.error, /模拟 Embedding 推理失败/)
    const overview = await loadSearchIndexOverview(conn, TEST_SEARCH_CONFIG)
    assert.equal(overview.status, 'degraded')
    assert.ok(overview.pendingCount > 0)
  } finally {
    await resetSearchIndexConnection(conn, TEST_SEARCH_CONFIG).catch(() => undefined)
    await conn.end()
    await rm(directory, { recursive: true, force: true })
  }
})
