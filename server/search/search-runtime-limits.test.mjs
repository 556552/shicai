import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { SEARCH_CONFIG } from './config.mjs'
import { createRerankProvider } from './model-providers.mjs'

async function moduleUnderTest(name) {
  const url = new URL(name, import.meta.url)
  if (!process.env.PERF_TEST_BASELINE) return import(url.href)
  const source = execFileSync('git', ['show', `HEAD:server/search/${name.slice(2)}`], { encoding: 'utf8' })
    .replace(/from '(\.\.?\/[^']+)'/g, (_match, relative) => `from '${new URL(relative, url).href}'`)
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)
}
const { runHybridGlobalSearch } = await moduleUnderTest('./hybrid-search.mjs')
const { searchExactVectors, invalidateSearchVectorSnapshot, encodeSearchVector } = await moduleUnderTest('./vector-store.mjs')
const config = { ...SEARCH_CONFIG, embeddingDimensions: 2, embeddingModel: 'runtime-test', maximumExactVectors: 2, vectorCandidates: 2 }
const parsed = { terms: ['query'], kinds: [], tags: [] }
const lexical = { groups: [{ kind: 'material', label: '素材', items: [{ kind: 'material', targetId: 1, title: 'query', snippet: 'text' }] }] }

test('lexical and hybrid searches read the small persisted status without counting the vector index', async () => {
  for (const mode of ['lexical', 'hybrid']) {
    let fullCounts = 0
    const conn = { query: async (sql) => {
      if (sql.includes('COUNT(*)')) fullCounts++
      return [[{ status: 'ready', pending_count: 0 }]]
    }, execute: async () => [[]] }
    const result = await runHybridGlobalSearch({ conn, parsed, limit: 5, mode, loadLexical: async () => lexical, config })
    assert.deepEqual(result.groups[0].items, lexical.groups[0].items)
    assert.equal(fullCounts, 0)
  }
})

test('outer rerank deadline aborts the underlying HTTP request before returning fallback results', async (t) => {
  let signal
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    signal = init.signal
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  })
  const settings = { ...config, rerankProvider: 'http-json', rerankEndpoint: 'https://models.invalid/rerank', rerankTimeoutMs: 10 }
  const keepAlive = setTimeout(() => {}, 1000)
  try {
    const result = await runHybridGlobalSearch({ conn: { query: async () => [[{}]], execute: async () => [[{ available: 1 }]] },
      parsed, limit: 5, mode: 'hybrid', loadLexical: async () => lexical, config: settings,
      providers: { embedding: { embed: async () => [[1, 0]] }, rerank: createRerankProvider(settings),
        vectorSearch: async () => ({ results: [{ source_type: 'material', source_id: 1, chunk_id: 1, metadata: { title: 'query' }, score: 1 }] }) } })
    assert.equal(result.retrieval.reranked, false)
    assert.equal(signal.aborted, true)
  } finally { clearTimeout(keepAlive) }
})

test('cold vector requests share one bounded snapshot and return equivalent ranked results', async () => {
  invalidateSearchVectorSnapshot()
  let release
  const gate = new Promise((resolve) => { release = resolve })
  let loads = 0
  const conn = { driver: 'mysql', query: async (sql) => sql.includes('index_uid') ? [[{ index_uid: 'singleflight', generation: 1 }]] : [[{ chunk_id: 1 }, { chunk_id: 2 }]],
    execute: async (sql) => {
      loads++
      assert.match(sql, /LIMIT 3$/)
      await gate
      return [[1, 2, 3].map((id) => ({ source_type: 'material', source_id: id, chunk_id: id, dimensions: 2,
        vector_blob: encodeSearchVector([id === 1 ? 1 : 0, id === 1 ? 0 : 1]), metadata_json: '{}' }))]
    } }
  const pending = Array.from({ length: 8 }, () => searchExactVectors(conn, [1, 0], parsed, config))
  await new Promise((resolve) => setImmediate(resolve)); release()
  const results = await Promise.all(pending)
  assert.equal(loads, 1)
  assert.ok(results.every((result) => result.truncated && result.results.length === 2 && result.results[0].source_id === 1))
  for (const result of results) assert.deepEqual(result, results[0])
})

test('a stale load cannot replace an invalidated vector generation and failed loads can retry', async () => {
  invalidateSearchVectorSnapshot()
  let generation = 1, releaseOld, loads = 0, fail = false
  const oldGate = new Promise((resolve) => { releaseOld = resolve })
  const conn = { driver: 'mysql', query: async () => [[{ index_uid: 'generation', generation }]], execute: async () => {
    loads++
    const current = generation
    if (current === 1) await oldGate
    if (fail) throw new Error('unavailable')
    return [[]]
  } }
  const old = searchExactVectors(conn, [1, 0], parsed, config)
  await new Promise((resolve) => setImmediate(resolve))
  invalidateSearchVectorSnapshot(); generation = 2
  await searchExactVectors(conn, [1, 0], parsed, config)
  releaseOld(); await old
  await searchExactVectors(conn, [1, 0], parsed, config)
  assert.equal(loads, 2)
  invalidateSearchVectorSnapshot(); fail = true
  await assert.rejects(searchExactVectors(conn, [1, 0], parsed, config), /unavailable/)
  fail = false
  await searchExactVectors(conn, [1, 0], parsed, config)
  assert.equal(loads, 4)
})