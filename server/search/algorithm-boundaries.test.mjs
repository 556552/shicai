import assert from 'node:assert/strict'
import test from 'node:test'
import { chunkSearchDocument, estimateSearchTokens } from './chunking.mjs'
import { SEARCH_CONFIG } from './config.mjs'
import { reciprocalRankFusion, runHybridGlobalSearch } from './hybrid-search.mjs'
import { invalidateSearchVectorSnapshot, searchExactVectors } from './vector-store.mjs'

test('RRF counts a document once per ranking and excludes disabled ranking sources', () => {
  const first = { kind: 'material', targetId: 1 }
  const second = { kind: 'material', targetId: 2 }
  assert.deepEqual(reciprocalRankFusion([[first, first, second]]), reciprocalRankFusion([[first, second]]))
  assert.deepEqual(reciprocalRankFusion([[first], [second]], { weights: [0, 1] }).map(({ item }) => item.targetId), [2])
})

test('search chunks respect the token cap for mixed scripts and small configured windows', () => {
  const config = { targetChunkTokens: 80, maximumChunkTokens: 100, overlapTokens: 20 }
  for (const body of ['中'.repeat(500), 'word '.repeat(300) + '中'.repeat(500), '😀'.repeat(300) + '中'.repeat(500)]) {
    const chunks = chunkSearchDocument({ body }, config)
    assert.ok(chunks.length > 1)
    assert.ok(chunks.length < 30, 'overlap must not degenerate into one-character advances')
    assert.ok(chunks.every(({ text }) => estimateSearchTokens(text) <= 100), 'each actual chunk must respect the configured token estimate')
    assert.ok(chunks.every(({ text }) => text.isWellFormed()), 'windows must preserve complete Unicode characters')
  }
})

test('chunk offsets identify the exact source text across indentation, CRLF and overlapping windows', () => {
  const body = '  # 标题\r\n\r\n   首段文字。  \r\n\r\n' + '  第二段文字。'.repeat(80) + '  '
  const chunks = chunkSearchDocument({ body }, { targetChunkTokens: 80, maximumChunkTokens: 100, overlapTokens: 20 })
  for (const chunk of chunks) assert.equal(body.slice(chunk.startOffset, chunk.endOffset), chunk.text)
  assert.equal(chunks[0].heading, '标题')
  assert.equal(chunks.at(-1).endOffset, body.trimEnd().length)
})

test('a single CRLF stays one line break instead of creating a paragraph boundary', () => {
  const config = { targetChunkTokens: 40, maximumChunkTokens: 100, overlapTokens: 10 }
  for (const newline of ['\n', '\r\n', '\r']) {
    const body = '甲'.repeat(30) + newline + '乙'.repeat(30)
    const chunks = chunkSearchDocument({ body }, config)
    assert.equal(chunks.length, 1)
    assert.equal(chunks[0].text, body)
  }
})

test('exact vector search discards corrupt or zero vectors before Top-K selection', async () => {
  invalidateSearchVectorSnapshot()
  const rows = [[NaN, 1], [0, 0], [-1, 0], [1, 0], [Infinity, 0]].map((vector, index) => ({
    source_type: 'material', source_id: index + 1, chunk_id: index + 1, dimensions: 2,
    metadata_json: '{}', vector_blob: Buffer.from(new Float32Array(vector).buffer),
  }))
  const conn = {
    driver: 'test',
    query: async (sql) => sql.includes('index_uid') ? [[{ index_uid: 'invalid-vectors', generation: 1 }]] : [rows],
    execute: async () => [rows],
  }
  const result = await searchExactVectors(conn, new Float32Array([1, 0]), {}, { ...SEARCH_CONFIG, vectorCandidates: 2 })
  assert.deepEqual(result.results.map((row) => row.source_id), [4, 3])
  assert.ok(result.results.every((row) => Number.isFinite(row.score)))
  await assert.rejects(searchExactVectors(conn, new Float32Array([0, 0]), {}, SEARCH_CONFIG), /向量/)
})

test('vector Top-K preserves document order for equal scores across candidate budgets', async () => {
  invalidateSearchVectorSnapshot()
  const rows = [[0, 1], [0, 1], [1, 0]].map((vector, index) => ({
    source_type: 'material', source_id: index + 1, chunk_id: index + 1, dimensions: 2,
    metadata_json: '{}', vector_blob: Buffer.from(new Float32Array(vector).buffer),
  }))
  const conn = {
    driver: 'test',
    query: async (sql) => sql.includes('index_uid') ? [[{ index_uid: 'vector-ties', generation: 1 }]] : [rows],
    execute: async () => [rows],
  }
  for (const vectorCandidates of [1, 2, 3]) {
    const result = await searchExactVectors(conn, new Float32Array([1, 0]), {}, { ...SEARCH_CONFIG, vectorCandidates })
    assert.deepEqual(result.results.map((row) => row.source_id), [3, 1, 2].slice(0, vectorCandidates))
  }
})

test('reranking compares model scores only within the selected cohort and rejects invalid scores', async () => {
  const conn = { query: async () => [[{ status: 'ready', generation: 1, pending_count: 0 }]], execute: async () => [[{ available: 1 }]] }
  const options = {
    conn, parsed: { terms: ['query'] }, limit: 3, mode: 'semantic', loadLexical: async () => ({ groups: [] }),
    config: { ...SEARCH_CONFIG, rerankCandidates: 2 },
    providers: {
      embedding: { embed: async () => [new Float32Array([1, 0])] },
      vectorSearch: async () => ({ results: [1, 2, 3].map((id) => ({ source_type: 'material', source_id: id, chunk_id: id, metadata: {}, score: 1 / id })) }),
      rerank: { rerank: async () => [-2, -1] },
    },
  }
  const result = await runHybridGlobalSearch(options)
  assert.deepEqual(result.groups.find((group) => group.kind === 'material').items.map((item) => item.targetId), [2, 1, 3])
  const invalid = await runHybridGlobalSearch({ ...options, providers: { ...options.providers, rerank: { rerank: async () => [NaN, 1] } } })
  assert.equal(invalid.retrieval.reranked, false)
  assert.equal(invalid.retrieval.degraded, true)
  assert.deepEqual(invalid.groups.find((group) => group.kind === 'material').items.map((item) => item.targetId), [1, 2, 3])
})