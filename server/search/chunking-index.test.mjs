import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from '../runtime/schema.mjs'
import { SEARCH_CONFIG } from './config.mjs'
import { syncSearchIndexConnection } from './indexer.mjs'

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