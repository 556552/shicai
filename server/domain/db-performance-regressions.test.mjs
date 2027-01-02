import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { runSchemaMigrations, validateSchemaMigrationImplementations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createMysqlConnection } from '../db/connection.mjs'

const dataRoot = await mkdtemp(path.join(tmpdir(), 'shicai-db-performance-'))
process.env.APP_DATA_DIR = dataRoot
const { createServerCommandContext } = await import('../runtime/core.mjs')
const { SCHEMA_MIGRATIONS } = await import('../runtime/schema.mjs')
const { createMaterialsRepository } = await import('./materials.repository.mjs')
const { createAccessRepository } = await import('./access.repository.mjs')
const { createQuotesRepository } = await import('./quotes.repository.mjs')
const { createRandomRepository } = await import('./random.repository.mjs')
const { createRelationsRepository } = await import('./relations.repository.mjs')
const { createAnalyticsRepository } = await import('./analytics.repository.mjs')
const { createImportsRepository } = await import('./imports.repository.mjs')
const { createHistoryRepository } = await import('./history.repository.mjs')
const { restoreBackupHistory } = await import('../runtime/backup-restore-history.mjs')
const { copyMaterialGroupItems } = await import('../runtime/material-group-copy.mjs')
const { clearRandomCandidateCache } = await import('../runtime/random-candidate-cache.mjs')
const { syncMaterialGroupTags } = await import('../runtime/tags.mjs')
test.after(() => rm(dataRoot, { recursive: true, force: true }))

async function database(migrations = SCHEMA_MIGRATIONS) {
  let conn
  if (process.env.MYSQL_TEST_PORT) {
    const database = `shicai_perf_test_${process.pid}_${Date.now()}`
    const config = { driver: 'mysql', host: process.env.MYSQL_TEST_HOST || '127.0.0.1',
      port: Number(process.env.MYSQL_TEST_PORT), user: process.env.MYSQL_TEST_USER || 'root',
      password: process.env.MYSQL_TEST_PASSWORD || '', database }
    const admin = await createMysqlConnection(config, false)
    await admin.query(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
    try { conn = await createMysqlConnection(config) }
    catch (error) { await admin.query(`DROP DATABASE \`${database}\``); await admin.end(); throw error }
    const end = conn.end.bind(conn)
    conn.end = async () => { try { await end(); await admin.query(`DROP DATABASE \`${database}\``) } finally { await admin.end() } }
  } else conn = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await runSchemaMigrations(conn, migrations)
  await conn.query("INSERT INTO material_groups (name) VALUES ('performance')")
  return conn
}

function context(conn, overrides = {}) {
  return { ...createServerCommandContext(), withConfiguredConn: (fn) => fn(conn),
    withConfiguredReadConn: (fn) => fn(conn), appData: async (activeGroupId) => ({ activeGroupId }),
    actorLabel: () => 'test', sourceDeviceLabel: () => 'test',
    writeOperationJournal: async () => {}, writeDataVersion: async () => {}, ...overrides }
}

function trackedConnection(conn, onRead) {
  return { driver: conn.driver, beginTransaction: () => conn.beginTransaction(), commit: () => conn.commit(), rollback: () => conn.rollback(),
    ...Object.fromEntries(['query', 'execute'].map((method) => [method, async (sql, params) => {
      const result = await conn[method](sql, params)
      if (/^\s*SELECT/.test(sql)) onRead(sql, result[0], params)
      return result
    }])),
  }
}

test('field, complex and bookmark inserts retain tags without rebuilding existing group items', async () => {
  const conn = await database()
  try {
    await conn.query("INSERT INTO material_items (group_id, value, tags_json) VALUES (1, '#original', '[\"original\"]')")
    await syncMaterialGroupTags(conn, 1)
    const before = (await conn.query('SELECT * FROM item_tags WHERE item_id = 1'))[0]
    const ctx = context(conn, { syncMaterialGroupTags: () => { throw new Error('unbounded group tag rebuild') } })
    const materials = createMaterialsRepository(ctx)
    await materials.add_items_with_fields({ groupId: 1, entries: [{ title: '#title', value: '#field', customFields: {} }] }, {})
    await materials.add_complex_items({ groupId: 1, entries: [{ title: '#complex', text: '#body', tags: ['manual'] }] }, {})
    await createAccessRepository(ctx).bookmark_save({ groupId: 1, title: '#bookmark', text: '#webbody', url: 'https://example.invalid', tags: ['saved'] }, {})
    assert.deepEqual((await conn.query('SELECT * FROM item_tags WHERE item_id = 1'))[0], before)
    const indexed = (await conn.query('SELECT item_id, tag_id FROM item_tags ORDER BY item_id, tag_id'))[0]
    await syncMaterialGroupTags(conn, 1)
    assert.deepEqual((await conn.query('SELECT item_id, tag_id FROM item_tags ORDER BY item_id, tag_id'))[0], indexed)
  } finally { await conn.end() }
})

test('weighted spotlight matches the original window while keeping text outside the window', async () => {
  const conn = await database()
  try {
    await conn.query("INSERT INTO quote_groups (name) VALUES ('quote')")
    await conn.query('INSERT INTO quote_items (group_id, value, weight, enabled, deleted_at) VALUES ?', [
      Array.from({ length: 70 }, (_, i) => [1, `quote ${i} ${'正文'.repeat(500)}`, i % 7 / 3, i % 11 ? 1 : 0, i % 13 ? null : '2025-01-01']),
    ])
    const captured = []
    const connTracked = trackedConnection(conn, (sql, rows, params) => { if (sql.includes('SUM(q.weight) OVER')) captured.push({ sql, params, rows }) })
    const repository = createQuotesRepository(context(connTracked))
    for (let day = 0; day < 80; day++) {
      captured.length = 0
      const result = await repository.pick_quote_spotlight({ groupId: 1, mode: 'daily', dayKey: `day-${day}` })
      const { sql, params } = captured[0]
      const [reference] = await conn.query(`SELECT ranked.* FROM (
        SELECT q.*, SUM(q.weight) OVER (ORDER BY q.id ASC) AS cumulative_weight,
          SUM(q.weight) OVER () AS total_weight
        FROM quote_items q INNER JOIN quote_groups g ON g.id = q.group_id
        WHERE q.group_id = ? AND q.enabled = 1 AND q.weight > 0 AND q.deleted_at IS NULL AND g.deleted_at IS NULL
      ) ranked WHERE ranked.cumulative_weight > ranked.total_weight * ? ORDER BY ranked.id ASC LIMIT 1`, params)
      assert.equal(result.id, reference[0].id)
      assert.equal(result.value, reference[0].value)
      const window = sql.slice(sql.indexOf('SELECT ranked.id'))
      assert.match(window, /SELECT q\.id,\s*SUM/)
      assert.doesNotMatch(window, /q\.(value|tags_json)/)
    }
    const originalRandom = Math.random
    try {
      Math.random = () => 0.42
      const first = await repository.pick_quote_spotlight({ groupId: 1, mode: 'random', recentIds: [] })
      const next = await repository.pick_quote_spotlight({ groupId: 1, mode: 'random', recentIds: [first.id] })
      assert.notEqual(next.id, first.id)
      const all = (await conn.query('SELECT id FROM quote_items'))[0].map((row) => row.id)
      assert.equal((await repository.pick_quote_spotlight({ groupId: 1, mode: 'random', recentIds: all })).id, first.id)
    } finally { Math.random = originalRandom }
  } finally { await conn.end() }
})

test('copy group bounds body reads and copies all asset/source revisions with matching tags', async () => {
  const conn = await database()
  try {
    await conn.query('INSERT INTO material_items (group_id, value, tags_json, custom_fields_json) VALUES ?', [
      Array.from({ length: 405 }, (_, i) => [1, `${i} #copy ${'正文'.repeat(100)}`, '["manual"]', '{"sample":"value"}']),
    ])
    await conn.query("INSERT INTO material_assets (item_id, asset_type, file_name, file_path, mime_type, file_size, sort_order) VALUES (1, 'image', 'image.png', 'shared/image.png', 'image/png', 10, 2)")
    await conn.query('INSERT INTO material_source_artifacts (item_id, revision, schema_version, source_kind, primary_mime_type, manifest_sha256, byte_length, artifact_json) VALUES ?', [
      [1, 2, 3].map((revision) => [1, revision, 1, 'text', 'text/plain', `hash-${revision}`, 10, `{"revision":${revision}}`]),
    ])
    const bodyReads = []
    const tracked = trackedConnection(conn, (sql, rows) => {
      if (/FROM material_items/.test(sql) && /\bvalue\b/.test(sql)) bodyReads.push(rows.length)
      assert.ok(!/FROM material_source_artifacts/.test(sql), 'source snapshots stay inside INSERT SELECT')
    })
    const result = await createMaterialsRepository(context(tracked)).copy_group({ id: 1, name: 'copied' }, {})
    const target = result.data.activeGroupId
    const [source] = await conn.query('SELECT value, tags_json, custom_fields_json FROM material_items WHERE group_id = 1 ORDER BY id')
    const [copied] = await conn.query('SELECT value, tags_json, custom_fields_json FROM material_items WHERE group_id = ? ORDER BY id', [target])
    assert.deepEqual(copied, source)
    assert.ok(bodyReads.length >= 3 && bodyReads.every((count) => count <= 200))
    const [artifacts] = await conn.query('SELECT a.revision, a.artifact_json FROM material_source_artifacts a JOIN material_items i ON i.id = a.item_id WHERE i.group_id = ? ORDER BY a.revision', [target])
    assert.deepEqual(artifacts.map((row) => row.revision), [1, 2, 3])
    const [assets] = await conn.query('SELECT a.file_path FROM material_assets a JOIN material_items i ON i.id = a.item_id WHERE i.group_id = ?', [target])
    assert.deepEqual(assets.map((row) => row.file_path), ['shared/image.png'])
  } finally { await conn.end() }
})

test('generation projects recent IDs and falls back for legacy histories without reading unrelated settings', async (t) => {
  const conn = await database()
  try {
    clearRandomCandidateCache()
    const [added] = await conn.query("INSERT INTO material_items (group_id, value) VALUES (1, 'first')")
    const first = Number(added.insertId)
    const [secondRow] = await conn.query("INSERT INTO material_items (group_id, value) VALUES (1, 'second')")
    const second = Number(secondRow.insertId)
    const body = 'x'.repeat(256 * 1024)
    const payload = (sequence) => JSON.stringify({ sequence, body })
    const history = [
      [1, 1, 0, 'lines', 0, 'legacy', payload([second, 'invalid']), null],
      [1, 1, 0, 'lines', 0, 'projected', payload([first, first]), JSON.stringify([first, first])],
      [1, 1, 0, 'lines', 0, 'damaged legacy', '{bad', null],
      [1, 1, 0, 'lines', 0, 'damaged projection', payload([second]), '{bad'],
      [1, 1, 0, 'lines', 0, 'scalar projection', payload([second]), '42'],
      [1, 1, 0, 'lines', 0, 'object projection', payload([second]), '{}'],
    ]
    await conn.query('INSERT INTO generation_history (group_id, count_requested, allow_repeat, output_format, include_index, result, result_payload, result_sequence_json) VALUES ?', [history])
    let bytes = 0, settingsReads = 0, selectedIds
    const tracked = trackedConnection(conn, (sql, rows) => {
      if (sql.includes('FROM generation_history h')) bytes += Buffer.byteLength(JSON.stringify(rows))
    })
    const repo = createRandomRepository(context(tracked, {
      loadSettings: async () => { settingsReads++; return { defaultGroupId: 1 } },
      generateRandomSelectionAsync: async (_rule, _candidates, previous) => {
        selectedIds = previous.selectedItemIds
        return { itemIds: [], meta: {}, diagnostics: {} }
      },
    }))
    await repo.generate_random_selection({ groupId: 1, recentHistoryLimit: 6, compact: true })
    assert.deepEqual(selectedIds, [second, first])
    assert.equal(settingsReads, 0)
    assert.ok(bytes > 0 && bytes < history.reduce((total, row) => total + Buffer.byteLength(row[6]), 0))
    t.diagnostic(`排除近期历史：原始快照 ${history.reduce((total, row) => total + Buffer.byteLength(row[6]), 0)} 字节，SQL 返回行 JSON ${bytes} 字节`)
    await conn.query("UPDATE generation_history SET result_sequence_json = '[]'")
    bytes = 0
    await repo.generate_random_selection({ groupId: 1, recentHistoryLimit: 6, compact: true })
    assert.ok(bytes > 0 && bytes < 512)
    await repo.generate_random_selection({ compact: true })
    assert.equal(settingsReads, 2, '默认库在抽样前解析，返回前重新核对')
  } finally { clearRandomCandidateCache(); await conn.end() }
})

test('random computation runs after its preparation lease is released', async () => {
  const conn = await database()
  try {
    clearRandomCandidateCache()
    let leases = 0
    const withLease = async (fn) => { leases++; try { return await fn(conn) } finally { leases-- } }
    await conn.query("INSERT INTO material_items (id, group_id, value) VALUES (1, 1, 'candidate')")
    const candidates = [{ id: 1, groupId: 1, value: 'candidate', weight: 1 }]
    const repository = createRandomRepository(context(conn, { withConfiguredConn: withLease, withConfiguredReadConn: withLease,
      loadItems: async () => candidates, materialRandomCandidates: (items) => items,
      normalizeRandomRulePayload: (rule) => rule, normalizeRandomPreviousPayload: () => ({}),
      generateRandomSelectionAsync: async () => { assert.equal(leases, 0); return { itemIds: [1], meta: {}, diagnostics: {} } },
    }))
    assert.deepEqual((await repository.generate_random_selection({ groupId: 1, rule: {}, compact: true })).itemIds, [1])
  } finally { await conn.end() }
})

for (const command of ['load_material_graph', 'find_material_relation_path', 'load_material_group_graph']) {
  test(`${command} releases its lease during Neo4j I/O and preserves SQL fallback`, async () => {
    const conn = await database()
    try {
      let leases = 0
      const withLease = async (fn) => { leases++; try { return await fn(conn) } finally { leases-- } }
      const remote = async () => { assert.equal(leases, 0); throw new Error('remote temporarily unavailable') }
      const repo = createRelationsRepository(context(conn, { withConfiguredConn: () => { throw new Error('unexpected write lease') }, withConfiguredReadConn: withLease,
        graphQueries: { enabled: () => true, ready: async () => true, neighborhood: remote, path: remote },
      }))
      const result = await repo[command]({ itemId: 1, rootItemId: 1, sourceItemId: 1, targetItemId: 2, depth: 1, maxDepth: 1, limit: 10 })
      assert.equal(result.engine, 'sql')
      assert.equal(result.fallbackReason, 'remote temporarily unavailable')
    } finally { await conn.end() }
  })
}

test('history migration and analytics retain old hit semantics without reading snapshot bodies', async () => {
  const conn = await database(SCHEMA_MIGRATIONS.filter((migration) => migration.version < 84))
  try {
    validateSchemaMigrationImplementations(SCHEMA_MIGRATIONS)
    await conn.query("INSERT INTO material_items (group_id, value) VALUES (1, 'first'), (1, 'second')")
    await conn.query('INSERT INTO generation_history (group_id, count_requested, allow_repeat, output_format, include_index, result, result_payload) VALUES ?', [
      Array.from({ length: 405 }, () => [1, 3, 1, 'lines', 0, 'history', JSON.stringify({ sequence: [1, 1, '2', 0, 'bad'], items: { 1: { text: '正文'.repeat(1000) } } })]),
    ])
    await conn.query("INSERT INTO generation_history (group_id, count_requested, allow_repeat, output_format, include_index, result, result_payload) VALUES (1, 1, 0, 'lines', 0, 'malformed', '{bad'), (1, 1, 0, 'lines', 0, 'missing sequence', '{}')")
    await runSchemaMigrations(conn, SCHEMA_MIGRATIONS)
    const [projection] = await conn.query('SELECT result_sequence_json FROM generation_history LIMIT 1')
    assert.deepEqual(JSON.parse(projection[0].result_sequence_json), [1, 1, '2', 0, 'bad'])
    const reads = []
    const tracked = trackedConnection(conn, (sql, rows) => {
      if (sql.includes('result_sequence_json')) reads.push(rows.length)
      assert.ok(!/SELECT[^;]*\bresult_payload\b/.test(sql), 'analytics must not transfer snapshots')
    })
    const report = await createAnalyticsRepository(context(tracked, { loadProductBehaviorReport: async () => ({}) })).load_analytics_report({ days: 90 })
    assert.deepEqual(report.randomHits.map((item) => [item.itemId, item.hitCount]), [[1, 810], [2, 405]])
    assert.deepEqual(reads, [200, 200, 7])
    await conn.query('UPDATE generation_history SET deleted_at = CURRENT_TIMESTAMP WHERE id = 1')
    assert.equal((await createAnalyticsRepository(context(conn, { loadProductBehaviorReport: async () => ({}) })).load_analytics_report()).randomHits[0].hitCount, 808)
  } finally { await conn.end() }
})

test('import preview pages select thumbnails, preserve original access and reject oversized legacy responses before I/O', async () => {
  const conn = await database()
  try {
    await conn.query("INSERT INTO import_sessions (session_key, target_group_id) VALUES ('assets', 1)")
    await conn.query("INSERT INTO import_items (session_id, client_item_id) VALUES (1, 'item')")
    await conn.query('INSERT INTO import_item_assets (item_id, session_id, client_item_id, asset_index, file_name, mime_type, file_size, content_hash, staging_file_path, thumbnail_staging_file_path, thumbnail_mime_type, thumbnail_size) VALUES ?', [
      [0, 1, 2, 3].map((i) => [1, 1, 'item', i, `${i}.png`, 'image/png', 10 * 1024 * 1024, `${i}`, `original-${i}`, i === 2 ? null : `thumb-${i}`, 'image/webp', 5]),
    ])
    const files = []
    const repo = createImportsRepository(context(conn, { readFile: async (file) => { files.push(file); return Buffer.from('image') }, resolveImportStagingPath: (file) => file }))
    const first = await repo.get_import_item_asset({ sessionId: 1, clientItemId: 'item', offset: 0, limit: 1, variant: 'thumbnail' })
    assert.deepEqual(files, ['thumb-0'])
    assert.equal(first.hasMore, true); assert.equal(first.nextOffset, 1); assert.equal(first.assets[0].mimeType, 'image/webp')
    const original = await repo.get_import_item_asset({ sessionId: 1, clientItemId: 'item', offset: 2, limit: 1, variant: 'original' })
    assert.equal(original.assets[0].assetIndex, 2); assert.equal(files.at(-1), 'original-2')
    const fallback = await repo.get_import_item_asset({ sessionId: 1, clientItemId: 'item', offset: 2, limit: 1, variant: 'thumbnail' })
    assert.equal(fallback.assets[0].variant, 'original')
    files.length = 0
    await assert.rejects(repo.get_import_item_asset({ sessionId: 1, clientItemId: 'item' }), /limit.*offset/)
    assert.equal(files.length, 0)
  } finally { await conn.end() }
})
for (const command of ['enqueue_import_session', 'retry_failed_import_items', 'retry_import_item']) {
  test(`${command} checks staging files outside leases and revalidates metadata before committing`, async () => {
    const conn = await database()
    try {
      await conn.query("INSERT INTO import_sessions (session_key, target_group_id, total_count, status) VALUES ('ready', 1, 1, 'failed')")
      await conn.query("INSERT INTO import_items (session_id, client_item_id, item_type, status) VALUES (1, 'ready-item', 'image', 'failed')")
      await conn.query("INSERT INTO import_item_assets (item_id, session_id, client_item_id, file_name, mime_type, file_size, content_hash, staging_file_path) VALUES (1, 1, 'ready-item', 'file.png', 'image/png', 5, 'hash', 'original')")
      let leases = 0
      let changed = false
      let mutate = true
      const withLease = async (fn) => { leases++; try { return await fn(conn) } finally { leases-- } }
      const repository = createImportsRepository(context(conn, {
        withConfiguredConn: withLease, withConfiguredReadConn: withLease, resolveImportStagingPath: (value) => value,
        stat: async () => {
          assert.equal(leases, 0)
          if (mutate && !changed) {
            changed = true
            await conn.execute("UPDATE import_item_assets SET staging_file_path = 'replacement' WHERE id = 1")
          }
          return { isFile: () => true, size: 5 }
        },
      }))
      await assert.rejects(repository[command]({ sessionId: 1, itemId: 1 }), /暂存信息已变化/)
      assert.equal((await conn.query('SELECT status FROM import_sessions WHERE id = 1'))[0][0].status, 'failed')
      mutate = false
      assert.equal((await repository[command]({ sessionId: 1, itemId: 1 })).status, 'queued')
    } finally { await conn.end() }
  })
}

test('history save and backup restore materialize sequences from the actual snapshot IDs', async () => {
  const conn = await database()
  try {
    await conn.query("INSERT INTO material_items (group_id, value) VALUES (1, 'first'), (1, 'second')")
    const repository = createHistoryRepository(context(conn, { loadSettings: async () => ({ memoryEnabled: false }) }))
    const saved = await repository.save_generation_history({ groupId: 1, result: 'first\nfirst\nsecond',
      countRequested: 3, allowRepeat: true, outputFormat: 'lines', resultItemIds: [1, 1, 2],
    })
    const [savedRows] = await conn.query('SELECT result_payload, result_sequence_json FROM generation_history WHERE id = ?', [saved.historyId])
    assert.deepEqual(JSON.parse(savedRows[0].result_sequence_json), [1, 1, 2])
    assert.deepEqual(JSON.parse(savedRows[0].result_payload).sequence, [1, 1, 2])
    await conn.query('DELETE FROM quote_groups')
    const restored = await restoreBackupHistory(conn, { version: 3, history: [{ backupId: 'restored', result: 'restored',
      countRequested: 2, media: { sequence: ['source', 'source'], items: [{ sourceKey: 'source', text: 'snapshot', assets: [] }] },
    }] }, { groupNameToId: new Map(), itemKeyToId: new Map(), restoredSettings: { memoryEnabled: false },
      writtenPaths: [], restoreFallbackDateTime: '2026-10-28 00:00:00', requireBackupAssetBuffer: async () => { throw new Error('unexpected asset') },
    })
    const [restoredRows] = await conn.query('SELECT result_payload, result_sequence_json FROM generation_history WHERE id = ?', [restored.historyKeyToId.get('restored')])
    const sequence = JSON.parse(restoredRows[0].result_payload).sequence
    assert.equal(sequence.length, 2)
    assert.deepEqual(JSON.parse(restoredRows[0].result_sequence_json), sequence)
  } finally { await conn.end() }
})

test('copy group splits long bodies by the shared byte budget as well as row count', async () => {
  const conn = await database()
  try {
    const [target] = await conn.query("INSERT INTO material_groups (name) VALUES ('byte-copy')")
    await conn.query('INSERT INTO material_items (group_id, value) VALUES ?', [Array.from({ length: 12 }, (_, i) => [1, `${i}-${'x'.repeat(1500)}`])])
    const batches = []
    const tracked = trackedConnection(conn, (sql, rows) => {
      if (sql.includes('SELECT id, group_id, item_type, title, value')) batches.push(rows.length)
    })
    const ids = await copyMaterialGroupItems(tracked, 1, Number(target.insertId), context(conn).syncItemTagsBatch, 4000)
    assert.equal(ids.length, 12)
    assert.deepEqual(batches, [2, 2, 2, 2, 2, 2])
  } finally { await conn.end() }
})