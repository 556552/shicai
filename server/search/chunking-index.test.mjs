import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from '../runtime/schema.mjs'
import { SEARCH_CONFIG, searchModelKey } from './config.mjs'
import { markSearchIndexDirty, runSearchIndexOnce, syncSearchIndexConnection } from './indexer.mjs'

test('indexing retains original source offsets and incrementally replaces old chunk versions', async (t) => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['分块回归'])
  const body = '   # 标题\r\n\r\n  ' + '正文。'.repeat(120) + '  '
  await conn.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [group.insertId, body])
  const config = { ...SEARCH_CONFIG, embeddingProvider: 'disabled', targetChunkTokens: 80, maximumChunkTokens: 100, overlapTokens: 20 }
  await syncSearchIndexConnection(conn, config)
  const [chunks] = await conn.query('SELECT chunk_text, start_offset, end_offset, token_count FROM search_chunks ORDER BY ordinal')
  for (const chunk of chunks) {
    assert.equal(body.slice(chunk.start_offset, chunk.end_offset), chunk.chunk_text)
    assert.ok(chunk.token_count <= 100)
  }
  await conn.execute("UPDATE search_documents SET document_version = 'search-document-v1'")
  await conn.execute("UPDATE search_chunks SET chunk_text = '旧分块', token_count = 999")
  const refreshed = await syncSearchIndexConnection(conn, config)
  assert.equal(refreshed.changed, 1)
  const [rebuilt] = await conn.query('SELECT chunk_text, start_offset, end_offset, token_count FROM search_chunks ORDER BY ordinal')
  assert.deepEqual(rebuilt, chunks)
})

test('chunk configuration changes rebuild unchanged sources within the existing batch budget', async (t) => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['配置回归'])
  for (let index = 0; index < 2; index += 1) {
    await conn.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [group.insertId, '正文。'.repeat(200)])
  }
  const config = { ...SEARCH_CONFIG, embeddingProvider: 'disabled', indexBatchSize: 1, targetChunkTokens: 100, maximumChunkTokens: 150, overlapTokens: 20 }
  await syncSearchIndexConnection(conn, config)
  await syncSearchIndexConnection(conn, config)
  assert.equal((await syncSearchIndexConnection(conn, config)).changed, 0)
  const [original] = await conn.query('SELECT id, source_revision, document_version FROM search_documents ORDER BY source_id')
  const smaller = { ...config, targetChunkTokens: 80, maximumChunkTokens: 80, overlapTokens: 10 }
  const runtime = { skipUnchanged: true, withConfiguredConn: (handler) => handler(conn) }
  markSearchIndexDirty()
  assert.equal(await runSearchIndexOnce(config, runtime), false)
  assert.equal(await runSearchIndexOnce(smaller, runtime), true, 'idle polling must notice configuration changes too')
  const [partial] = await conn.query('SELECT id, source_revision, document_version FROM search_documents ORDER BY source_id')
  assert.notEqual(partial[0].document_version, original[0].document_version)
  assert.deepEqual(partial[1], original[1], 'the second source must wait for the next bounded batch')
  assert.equal((await syncSearchIndexConnection(conn, smaller)).changed, 1)
  const [chunks] = await conn.query('SELECT token_count FROM search_chunks')
  assert.ok(chunks.every((chunk) => chunk.token_count <= 80))
  const [revisions] = await conn.query('SELECT source_revision FROM search_documents ORDER BY source_id')
  assert.deepEqual(revisions, original.map(({ source_revision }) => ({ source_revision })))
  // max 小于 target 时切块器实际使用 target，相同有效参数不应反复重建。
  assert.equal((await syncSearchIndexConnection(conn, { ...smaller, maximumChunkTokens: 40 })).changed, 0)
})

test('embedding configuration identities reindex prefixes, endpoints and untruncated model names', async (t) => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => conn.end())
  await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
  const [group] = await conn.execute('INSERT INTO material_groups (name) VALUES (?)', ['向量配置回归'])
  await conn.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [group.insertId, '一段无需改变来源版本的正文'])
  const config = { ...SEARCH_CONFIG, embeddingProvider: 'openai-compatible', embeddingDimensions: 2,
    embeddingModel: 'shared-model-name-'.repeat(20) + 'a', embeddingEndpoint: 'https://models.invalid/a', embeddingApiKey: 'private-api-key' }
  let calls = 0
  const embedding = { embed: async (texts) => { calls += 1; return texts.map(() => new Float32Array([1, 0])) } }
  await syncSearchIndexConnection(conn, config, { embedding })
  const variants = [{ ...config, embeddingDocumentPrefix: 'document: ' },
    { ...config, embeddingEndpoint: 'https://models.invalid/b' },
    { ...config, embeddingModel: 'shared-model-name-'.repeat(20) + 'b' }]
  const embedded = []
  const keys = [searchModelKey(config)]
  for (const variant of variants) {
    const previousCalls = calls
    await syncSearchIndexConnection(conn, variant, { embedding })
    embedded.push(calls - previousCalls)
    keys.push(searchModelKey(variant))
  }
  assert.deepEqual(embedded, [1, 1, 1])
  assert.equal(new Set(keys).size, 4)
  assert.ok(keys.every((key) => key.length <= 240 && !key.includes('private-api-key')))
  const last = variants.at(-1)
  const unchanged = await syncSearchIndexConnection(conn, { ...last, embeddingApiKey: 'rotated-api-key', embeddingQueryPrefix: 'question: ' }, { embedding })
  assert.equal(unchanged.changed, 0, 'credentials and query-only text must not rebuild persisted document vectors')
})