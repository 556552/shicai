import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { runSearchIndexOnce, markSearchIndexDirty } from './indexer.mjs'
import { SEARCH_CONFIG } from './config.mjs'
import { runHybridGlobalSearch } from './hybrid-search.mjs'
import { createRerankProvider } from './model-providers.mjs'
import { searchExactVectors, invalidateSearchVectorSnapshot } from './vector-store.mjs'

const row = { source_type: 'material', source_id: 1, chunk_id: 1, group_id: 1, chunk_text: 'sample', metadata: { title: 'sample' }, score: 1 }
const conn = { query: async () => [[{ status: 'ready', generation: 1, pending_count: 0 }]], execute: async () => [[{ available: 1 }]] }

test('rerank deadline cancels the actual HTTP request and frees its capacity', async () => {
  let closed, received
  const disconnected = new Promise((resolve) => { closed = resolve })
  const connected = new Promise((resolve) => { received = resolve })
  const server = http.createServer((req, res) => { req.resume(); res.once('close', closed); received() })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const config = { ...SEARCH_CONFIG, rerankProvider: 'http-json', rerankEndpoint: `http://127.0.0.1:${server.address().port}`,
      rerankTimeoutMs: 100, modelRequestTimeoutMs: 10_000 }
    // 先确认真实连接存在，再检验短期限；主机繁忙时不把连接建立时间误当取消失败。
    const requestAbort = new AbortController()
    const request = createRerankProvider(config).rerank('hello', ['sample'], { signal: requestAbort.signal })
    request.catch(() => undefined)
    await Promise.race([connected, request])
    const result = await runHybridGlobalSearch({ conn, parsed: { terms: ['hello'] }, limit: 10, mode: 'hybrid',
      loadLexical: async () => ({ groups: [] }), config, providers: {
        embedding: { embed: async () => [new Float32Array([1, 0])] },
        vectorSearch: async () => ({ results: [row] }), rerank: { rerank(_query, _documents, { signal } = {}) {
          signal?.addEventListener('abort', () => requestAbort.abort(signal.reason), { once: true })
          return request
        } },
      } })
    assert.equal(result.retrieval.degraded, true)
    let timer
    try { await Promise.race([disconnected, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('request still running')), 500) })]) }
    finally { clearTimeout(timer) }
  } finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)) }
})

test('parallel cold vector queries share one snapshot load and invalidation reloads it', async () => {
  invalidateSearchVectorSnapshot()
  let reads = 0
  const database = {
    driver: 'test', query: async (sql) => sql.includes('index_uid') ? [[{ index_uid: 'parallel', generation: 1 }]] : [[row]],
    execute: async () => {
      reads += 1
      await new Promise(setImmediate)
      return [[{ ...row, metadata_json: '{}', dimensions: 2, vector_blob: Buffer.from(new Float32Array([1, 0]).buffer) }]]
    },
  }
  const results = await Promise.all(Array.from({ length: 4 }, () => searchExactVectors(database, new Float32Array([1, 0]), {}, SEARCH_CONFIG)))
  assert.equal(reads, 1)
  for (const result of results) assert.equal(result.results[0].source_id, 1)
  invalidateSearchVectorSnapshot()
  await searchExactVectors(database, new Float32Array([1, 0]), {}, SEARCH_CONFIG)
  assert.equal(reads, 2)
})

test('lexical search status uses persisted count without scanning all search chunks', async () => {
  const sql = []
  const database = { query: async (statement) => { sql.push(statement); return [[{ pending_count: 7 }]] } }
  const result = await runHybridGlobalSearch({ conn: database, parsed: { terms: ['x'] }, mode: 'lexical', limit: 5,
    loadLexical: async () => ({ groups: [] }) })
  assert.equal(result.retrieval.index.pendingCount, 7)
  assert.equal(sql.some((statement) => /FROM search_chunks/.test(statement)), false)
})

test('idle polling skips full reconciliation until a mutation or the configured deadline', async (t) => {
  let queries = 0, now = 1_000_000
  t.mock.method(Date, 'now', () => now)
  const runtime = { skipUnchanged: true, withConfiguredReadConn: async (handler) => handler({ query: async () => { queries += 1; return [[{ ready: 0 }]] } }) }
  markSearchIndexDirty()
  await runSearchIndexOnce(SEARCH_CONFIG, runtime)
  await runSearchIndexOnce(SEARCH_CONFIG, runtime)
  assert.equal(queries, 1)
  markSearchIndexDirty()
  await runSearchIndexOnce(SEARCH_CONFIG, runtime)
  assert.equal(queries, 2)
  now += SEARCH_CONFIG.reconcileMs + 1
  await runSearchIndexOnce(SEARCH_CONFIG, runtime)
  assert.equal(queries, 3)
})
test('vector decoding and scoring release read leases while retaining exact results', async () => {
  invalidateSearchVectorSnapshot()
  let active = false, yields = 0
  const vector = new Float32Array([1, 0])
  const rows = Array.from({ length: 2048 }, (_, index) => ({ ...row, source_id: index + 1, chunk_id: index + 1, metadata_json: '{}', dimensions: 2, vector_blob: Buffer.from(vector.buffer) }))
  const database = { driver: 'test', query: async (sql) => sql.includes('index_uid') ? [[{ index_uid: 'lease-test', generation: 1 }]] : [rows], execute: async () => [rows] }
  const withReadConn = async (run) => { active = true; try { return await run(database) } finally { active = false } }
  let running = true
  const observe = () => { if (running) { assert.equal(active, false); yields++; setImmediate(observe) } }
  setImmediate(observe)
  try {
    const result = await searchExactVectors(withReadConn, vector, {}, SEARCH_CONFIG)
    assert.equal(result.results.length, SEARCH_CONFIG.vectorCandidates)
    assert.ok(result.results.every((entry) => entry.score === 1))
    assert.ok(yields > 0)
  } finally { running = false; invalidateSearchVectorSnapshot() }
})