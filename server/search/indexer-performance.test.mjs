import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import mysql from 'mysql2'
import { createMysqlConnection } from '../db/connection.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SQL_BATCH_SIZE } from '../utils/sql-batch.mjs'
import { chunkSearchDocument } from './chunking.mjs'
import { SEARCH_CONFIG, searchDocumentVersion } from './config.mjs'

const config = { targetChunkTokens: 40, maximumChunkTokens: 80, overlapTokens: 8 }
const sha256 = (value) => createHash('sha256').update(`${value ?? ''}`).digest('hex')

// 中文注释：保留逐行写入的原函数作为差分参照；不要随批量实现一起改写。
// 配置版本回归只对齐 document_version 标记，逐行 SQL 和事务逻辑仍保持原样。
async function referenceReplaceDocumentProjection(conn, document, config) {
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
    const chunks = chunkSearchDocument(document, config)
    for (const chunk of chunks) {
      const contentHash = sha256(chunk.embeddingText)
      await conn.execute(
        `INSERT INTO search_chunks
          (document_id, chunk_key, ordinal, heading, chunk_text, embedding_text,
           start_offset, end_offset, token_count, content_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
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
        ],
      )
    }
    await conn.commit()
    return true
  } catch (error) {
    await conn.rollback()
    throw error
  }
}

async function currentProjection() {
  const source = await readFile(new URL('./indexer.mjs', import.meta.url), 'utf8')
  const offset = source.indexOf('async function replaceDocumentProjection(')
  const body = source.slice(offset, source.indexOf('async function deleteStaleDocuments(', offset)).trim()
  return new Function('sha256', 'searchDocumentVersion', 'chunkSearchDocument', 'SEARCH_CONFIG', 'SQL_BATCH_SIZE', `return (${body})`)(
    sha256, searchDocumentVersion, chunkSearchDocument, SEARCH_CONFIG, SQL_BATCH_SIZE,
  )
}

async function createTables(conn) {
  await conn.query(`CREATE TABLE search_documents (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, document_key VARCHAR(160) UNIQUE,
    source_type VARCHAR(40), source_id BIGINT, source_revision BIGINT, context_version VARCHAR(100),
    group_id BIGINT, title TEXT, search_text LONGTEXT, metadata_json LONGTEXT,
    content_hash VARCHAR(64), document_version VARCHAR(100), updated_at TIMESTAMP NULL,
    PRIMARY KEY (id)
  )`)
  await conn.query(`CREATE TABLE search_chunks (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, document_id BIGINT UNSIGNED NOT NULL,
    chunk_key VARCHAR(200) UNIQUE, ordinal INT, heading TEXT, chunk_text LONGTEXT, embedding_text LONGTEXT,
    start_offset INT, end_offset INT, token_count INT, content_hash VARCHAR(64),
    PRIMARY KEY (id),
    FOREIGN KEY (document_id) REFERENCES search_documents(id) ON DELETE CASCADE
  )`)
  await conn.query(`CREATE TABLE search_chunk_embeddings (
    chunk_id BIGINT UNSIGNED PRIMARY KEY, vector_blob BLOB,
    FOREIGN KEY (chunk_id) REFERENCES search_chunks(id) ON DELETE CASCADE
  )`)
}

function document(body, revision = 1) {
  return {
    documentKey: 'material:1', sourceType: 'material', sourceId: 1, sourceRevision: revision,
    contextVersion: '2026-09-13', groupId: 1, title: 'Search projection', body,
    metadataText: 'tags: audit', searchText: body, metadata: { title: 'Search projection', tags: ['audit'] },
    contentHash: sha256(body),
  }
}

function countedConnection(conn, { failAtInsert = 0 } = {}) {
  const counts = { statements: 0, inserts: 0, largestBatch: 0, largestStatementBytes: 0 }
  const track = (method) => async (sql, params) => {
    counts.statements += 1
    if (/INSERT INTO search_chunks/.test(sql)) {
      counts.inserts += 1
      counts.largestBatch = Math.max(counts.largestBatch, Array.isArray(params?.[0]) ? params[0].length : 1)
      counts.largestStatementBytes = Math.max(counts.largestStatementBytes, Buffer.byteLength(mysql.format(sql, params)))
      if (counts.inserts === failAtInsert) throw new Error('injected chunk insert failure')
    }
    return conn[method](sql, params)
  }
  return {
    counts,
    conn: {
      driver: conn.driver, query: track('query'), execute: track('execute'),
      beginTransaction: () => conn.beginTransaction(), commit: () => conn.commit(), rollback: () => conn.rollback(),
    },
  }
}

async function snapshot(conn) {
  const [documents] = await conn.query(`SELECT document_key, source_type, source_id, source_revision,
    context_version, group_id, title, search_text, metadata_json, content_hash, document_version
    FROM search_documents ORDER BY id`)
  const [chunks] = await conn.query(`SELECT document_id, chunk_key, ordinal, heading, chunk_text, embedding_text,
    start_offset, end_offset, token_count, content_hash FROM search_chunks ORDER BY ordinal`)
  const [embeddings] = await conn.query('SELECT chunk_id, vector_blob FROM search_chunk_embeddings ORDER BY chunk_id')
  return { documents, chunks, embeddings }
}

const longBody = Array.from({ length: 500 }, (_, index) => `section ${index}: ${'正文'.repeat(30)}`).join('\n\n')

test('batched search projection matches the original document and chunk contents across replacements', async () => {
  const before = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  const after = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await createTables(before)
    await createTables(after)
    const project = await currentProjection()
    let seed = 47
    const samples = ['', 'plain text', '# Heading\n\nFirst paragraph\n\n## Next\n\nSecond paragraph', longBody]
    const tokens = ['word ', '正文', '\n\n', '\t', '。', 'line\r\n', 'x'.repeat(40)]
    for (let sample = 0; sample < 40; sample += 1) {
      let body = ''
      for (let index = 0; index < sample * 5; index += 1) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        body += tokens[seed % tokens.length]
      }
      samples.push(body)
    }
    for (const [index, body] of samples.entries()) {
      const input = document(body, index + 1)
      assert.equal(await referenceReplaceDocumentProjection(before, input, config), await project(after, input, config))
      assert.deepEqual(await snapshot(after), await snapshot(before), `sample ${index}`)
    }
  } finally {
    await before.end()
    await after.end()
  }
})

test('long search documents use bounded chunk inserts and roll back partial batches atomically', async () => {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await createTables(connection)
    const project = await currentProjection()
    const tracked = countedConnection(connection)
    await project(tracked.conn, document(longBody), config)
    await connection.query('INSERT INTO search_chunk_embeddings (chunk_id, vector_blob) SELECT id, ? FROM search_chunks LIMIT 1', [Buffer.from([1, 2, 3])])
    const saved = await snapshot(connection)
    assert.ok(saved.chunks.length > SQL_BATCH_SIZE)
    assert.equal(tracked.counts.inserts, Math.ceil(saved.chunks.length / SQL_BATCH_SIZE))
    assert.ok(tracked.counts.largestBatch <= SQL_BATCH_SIZE)
    const failing = countedConnection(connection, { failAtInsert: 2 })
    await assert.rejects(project(failing.conn, document(longBody.replaceAll('正文', '修订'), 2), config), /injected/)
    assert.deepEqual(await snapshot(connection), saved)
  } finally {
    await connection.end()
  }
})

test('search insert batches respect their configured byte budget for large escaped metadata', async () => {
  const conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await createTables(conn)
    const project = await currentProjection()
    const tracked = countedConnection(conn)
    const budget = 64 * 1024
    await project(tracked.conn, {
      ...document(longBody.split('\n\n').slice(0, 10).join('\n\n')),
      metadataText: "quoted ' \\ metadata ".repeat(1_000),
    }, { ...config, indexWriteBatchMaxBytes: budget })
    assert.ok(tracked.counts.inserts > 1)
    assert.ok(tracked.counts.largestStatementBytes <= budget)
  } finally {
    await conn.end()
  }
})

test('search byte budgets keep oversized rows separate without rejecting existing projections', async () => {
  const before = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  const after = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  try {
    await createTables(before)
    await createTables(after)
    const project = await currentProjection()
    const budget = 64 * 1024
    const projectionConfig = { ...config, maximumChunkTokens: 4_096, indexWriteBatchMaxBytes: budget }
    // 中文注释：中间正文块单行超预算，前后小块仍可合批；不能把聚合预算变成旧文档拒绝条件。
    const body = ['正文'.repeat(30), '邻接'.repeat(30), 'x'.repeat(40_000), '后续'.repeat(30), '末尾'.repeat(30)].join('\n\n')
    const batches = []
    const tracked = countedConnection(after)
    const connection = {
      ...tracked.conn,
      query(sql, params) {
        if (/INSERT INTO search_chunks/.test(sql)) {
          batches.push({ ordinals: params[0].map((row) => row[2]), bytes: Buffer.byteLength(mysql.format(sql, params)) })
        }
        return tracked.conn.query(sql, params)
      },
    }
    const input = document(body)
    await referenceReplaceDocumentProjection(before, input, projectionConfig)
    await project(connection, input, projectionConfig)
    assert.deepEqual(await snapshot(after), await snapshot(before))
    assert.deepEqual(batches.map((batch) => batch.ordinals), [[0, 1], [2], [3, 4]])
    assert.ok(batches[0].bytes <= budget)
    assert.ok(batches[1].bytes > budget)
    assert.ok(batches[2].bytes <= budget)

    // 中文注释：元数据不受正文分块 token 限制，每行均超预算时也保留逐行写入与内容等价。
    batches.length = 0
    const largeMetadataInput = { ...document(body, 2), metadataText: 'm'.repeat(100_000) }
    await referenceReplaceDocumentProjection(before, largeMetadataInput, projectionConfig)
    await project(connection, largeMetadataInput, projectionConfig)
    assert.deepEqual(await snapshot(after), await snapshot(before))
    assert.deepEqual(batches.map((batch) => batch.ordinals), [[0], [1], [2], [3], [4]])
    assert.ok(batches.every((batch) => batch.bytes > budget))
  } finally {
    await before.end()
    await after.end()
  }
})

test('MySQL batched search writes preserve chunk data and transactional rollback', { skip: !process.env.MYSQL_TEST_PORT }, async (t) => {
  const database = `shicai_search_audit_${process.pid}_${Date.now()}`
  const databaseConfig = {
    driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1', port: Number(process.env.MYSQL_TEST_PORT),
    user: process.env.MYSQL_TEST_USER || 'root', password: process.env.MYSQL_TEST_PASSWORD || '', database,
  }
  const admin = await createMysqlConnection(databaseConfig, false)
  let conn
  try {
    await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    conn = await createMysqlConnection(databaseConfig)
    await createTables(conn)
    const project = await currentProjection()
    const reports = []
    let expected
    for (const [label, implementation] of [['before', referenceReplaceDocumentProjection], ['after', project]]) {
      const tracked = countedConnection(conn)
      const startedAt = performance.now()
      await implementation(tracked.conn, document(longBody), config)
      const elapsedMs = performance.now() - startedAt
      const actual = await snapshot(conn)
      if (!expected) expected = actual
      else assert.deepEqual(actual, expected)
      reports.push({ label, ...tracked.counts, elapsedMs: Math.round(elapsedMs * 100) / 100 })
    }
    assert.equal(reports[0].inserts, 500)
    assert.equal(reports[1].inserts, 3)
    t.diagnostic(JSON.stringify({ environment: 'local MySQL', chunks: 500, reports }))
    await conn.query('INSERT INTO search_chunk_embeddings (chunk_id, vector_blob) SELECT id, ? FROM search_chunks LIMIT 1', [Buffer.from([1, 2, 3])])
    const saved = await snapshot(conn)
    const failing = countedConnection(conn, { failAtInsert: 2 })
    await assert.rejects(project(failing.conn, document(longBody.replaceAll('正文', '修订'), 2), config), /injected/)
    assert.deepEqual(await snapshot(conn), saved)
  } finally {
    await conn?.end().catch(() => undefined)
    await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
    await admin.end()
  }
})