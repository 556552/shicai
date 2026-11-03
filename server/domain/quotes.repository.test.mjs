import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { mutationRequestHash } from '../runtime/idempotency.mjs'
import { loadQuoteItems, quoteGroupExists, quoteGroupId } from '../runtime/app-data.mjs'
import { loadQuoteSnapshots } from '../runtime/material-helpers.mjs'
import { softDeleteRows } from '../runtime/recycle-bin.mjs'
import { SCHEMA_MIGRATIONS } from '../runtime/schema.mjs'
import { nonEmptyName, parseLines } from '../utils/names.mjs'
import { createQuotesRepository } from './quotes.repository.mjs'

function createRepository(connection, overrides = {}) {
  return createQuotesRepository({
    actorLabel: () => 'test',
    appData: async () => ({}),
    extractTags: () => [],
    historyLikePattern: (value) => `%${value}%`,
    loadQuoteSnapshots,
    nonEmptyName,
    normalizeTags: (tags) => [...new Set(tags)],
    normalizedWeight: (value) => Math.max(0, Number(value) || 0),
    parseLines,
    quoteGroupExists,
    quoteGroupId,
    saveQuoteSpotlightPreference: async () => undefined,
    sha256: (value) => value,
    softDeleteRows: async () => 1,
    sourceDeviceLabel: () => 'test',
    syncItemTags: async () => undefined,
    syncItemTagsBatch: async () => undefined,
    withConfiguredConn: (handler) => handler(connection),
    withConfiguredReadConn: (handler) => handler(connection),
    writeDataVersion: async () => undefined,
    writeDataVersions: async () => undefined,
    writeOperationJournal: async () => undefined,
    ...overrides,
  })
}

async function openDatabase() {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
  const [groupResult] = await connection.execute('INSERT INTO quote_groups (name) VALUES (?)', ['语录测试库'])
  return { connection, groupId: Number(groupResult.insertId) }
}

async function insertQuote(connection, groupId, value, { enabled = 1, weight = 1, revision = 1 } = {}) {
  const [result] = await connection.execute(
    'INSERT INTO quote_items (group_id, value, enabled, weight, revision) VALUES (?, ?, ?, ?, ?)',
    [groupId, value, enabled, weight, revision],
  )
  return Number(result.insertId)
}

// 让置顶组跨越页边界，并用相同时间和权重覆盖最终 ID 降序兜底。
for (const [sortMode, order] of [
  [undefined, [2, 1, 0, 5, 3, 4]],
  ['created_desc', [2, 1, 0, 5, 3, 4]],
  ['updated_desc', [0, 1, 2, 4, 5, 3]],
  ['weight_desc', [1, 2, 0, 4, 5, 3]],
  ['weight_asc', [0, 1, 2, 5, 3, 4]],
  ['pinned_first', [0, 1, 2, 4, 5, 3]],
]) {
  test(`quote pages keep pins first and stable cursor order for ${sortMode ?? 'default'}`, async () => {
    const { connection, groupId } = await openDatabase()
    try {
      const ids = []
      for (const [pinned, createdDay, updatedDay, weight] of [
        [1, 1, 3, 1], [1, 2, 2, 3], [1, 2, 1, 3],
        [0, 3, 1, 1], [0, 2, 3, 3], [0, 3, 1, 1],
      ]) {
        const id = await insertQuote(connection, groupId, `排序语录 ${ids.length}`, { weight })
        await connection.execute(
          'UPDATE quote_items SET pinned = ?, created_at = ?, updated_at = ? WHERE id = ?',
          [pinned, `2026-10-0${createdDay} 10:00:00`, `2026-10-0${updatedDay} 10:00:00`, id],
        )
        ids.push(id)
      }
      const repository = createRepository(connection)
      const query = { groupId, limit: 2, offset: 0, ...(sortMode ? { sortMode } : {}) }
      const loaded = []
      let cursor
      for (let pageIndex = 0; pageIndex < 3; pageIndex += 1) {
        const page = await repository.load_quote_page({ ...query, ...(cursor ? { cursor } : {}) })
        assert.equal(page.offset, pageIndex * 2)
        assert.equal(page.total, ids.length)
        assert.equal(page.hasMore, pageIndex < 2)
        loaded.push(...page.items.map((item) => item.id))
        cursor = page.nextCursor
        if (page.hasMore) assert.ok(cursor)
      }
      assert.deepEqual(loaded, order.map((index) => ids[index]))
    } finally {
      await connection.end()
    }
  })
}

test('pinning and unpinning a quote restores its place in the default newest-first order', async () => {
  const { connection, groupId } = await openDatabase()
  try {
    const olderId = await insertQuote(connection, groupId, '较早添加')
    const newerId = await insertQuote(connection, groupId, '最近添加')
    await connection.execute('UPDATE quote_items SET created_at = ?, updated_at = ? WHERE id = ?',
      ['2026-10-01 10:00:00', '2026-10-03 10:00:00', olderId])
    await connection.execute('UPDATE quote_items SET created_at = ?, updated_at = ? WHERE id = ?',
      ['2026-10-02 10:00:00', '2026-10-02 10:00:00', newerId])
    const repository = createRepository(connection)
    const loadIds = async () => (await repository.load_quote_page({ groupId, limit: 20, offset: 0 })).items.map((item) => item.id)
    assert.deepEqual(await loadIds(), [newerId, olderId])
    for (const pinned of [true, false]) {
      await repository.update_quote({ id: olderId, value: '较早添加', enabled: true, weight: 1, pinned }, {})
      assert.deepEqual(await loadIds(), pinned ? [olderId, newerId] : [newerId, olderId])
    }
  } finally {
    await connection.end()
  }
})

test('fixed spotlight accepts zero-weight quotes and reports a missing fixed target as null', async () => {
  const { connection, groupId } = await openDatabase()
  try {
    const fixedQuoteId = await insertQuote(connection, groupId, '固定但不参与随机', { weight: 0 })
    await insertQuote(connection, groupId, '随机候选', { weight: 10 })
    const queries = []
    const tracked = {
      execute: (...args) => connection.execute(...args),
      query: async (sql, params) => {
        queries.push(sql)
        return connection.query(sql, params)
      },
    }
    const repository = createRepository(tracked)

    const fixed = await repository.pick_quote_spotlight({ groupId, mode: 'fixed', fixedQuoteId })
    assert.equal(fixed?.id, fixedQuoteId)
    assert.equal(fixed?.weight, 0)

    await connection.execute('UPDATE quote_items SET enabled = 0 WHERE id = ?', [fixedQuoteId])
    queries.length = 0
    const missing = await repository.pick_quote_spotlight({ groupId, mode: 'fixed', fixedQuoteId })
    assert.equal(missing, null)
    assert.equal(queries.length, 1)
    assert.doesNotMatch(queries[0], /SUM\(q\.weight\) OVER/)

    queries.length = 0
    assert.equal(await repository.pick_quote_spotlight({ groupId, mode: 'fixed', fixedQuoteId: null }), null)
    assert.equal(queries.length, 0)
  } finally {
    await connection.end()
  }
})

test('daily spotlight calculates total and threshold from one database snapshot', async () => {
  const { connection, groupId } = await openDatabase()
  try {
    await insertQuote(connection, groupId, '第一条', { weight: 1 })
    await insertQuote(connection, groupId, '第二条', { weight: 3 })
    const weightedQueries = []
    const tracked = {
      execute: (...args) => connection.execute(...args),
      query: async (sql, params) => {
        if (sql.includes('SUM(q.weight) OVER')) weightedQueries.push({ sql, params })
        return connection.query(sql, params)
      },
    }
    const selected = await createRepository(tracked).pick_quote_spotlight({
      groupId,
      mode: 'daily',
      dayKey: '2026-08-30',
      recentIds: [],
    })

    assert.ok(selected?.id)
    assert.equal(weightedQueries.length, 1)
    assert.match(weightedQueries[0].sql, /SUM\(q\.weight\) OVER \(\) AS total_weight/)
    assert.doesNotMatch(weightedQueries[0].sql, /SELECT COALESCE\(SUM/)
  } finally {
    await connection.end()
  }
})

test('quote export keeps text compatibility and emits a stable archival JSON document', async () => {
  const { connection, groupId } = await openDatabase()
  try {
    const firstId = await insertQuote(connection, groupId, '第一行\n第二行', { enabled: 0, weight: 2.5, revision: 7 })
    const secondId = await insertQuote(connection, groupId, '第二条')
    await connection.execute(
      `UPDATE quote_items
       SET tags_json = ?, pinned = 1, click_count = 4, last_clicked_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [JSON.stringify(['手工', '多行']), firstId],
    )
    const repository = createRepository(connection)

    const textExport = await repository.export_quote_group({ groupId })
    assert.deepEqual(textExport, { content: '第一行\n第二行\n第二条', total: 2 })

    const jsonExport = await repository.export_quote_group({ groupId, format: 'json' })
    assert.equal(jsonExport.total, 2)
    const document = JSON.parse(jsonExport.content)
    assert.equal(document.version, 1)
    assert.equal(document.format, 'shicai.quote-library')
    assert.ok(Number.isFinite(Date.parse(document.exportedAt)))
    assert.deepEqual(document.group, { id: groupId, name: '语录测试库', itemCount: 2 })
    assert.deepEqual(document.items.map((item) => item.id), [firstId, secondId])
    assert.deepEqual(document.items[0].tags, ['手工', '多行'])
    assert.equal(document.items[0].value, '第一行\n第二行')
    assert.equal(document.items[0].enabled, false)
    assert.equal(document.items[0].weight, 2.5)
    assert.equal(document.items[0].pinned, true)
    assert.equal(document.items[0].revision, 7)
    assert.equal(document.items[0].clickCount, 4)
    assert.ok(document.items[0].lastClickedAt)
    assert.ok(document.items[0].createdAt)
    assert.ok(document.items[0].updatedAt)
  } finally {
    await connection.end()
  }
})

test('add_quotes bounds exact deduplication, inserts and snapshots by batch', async () => {
  const { connection, groupId } = await openDatabase()
  try {
    await insertQuote(connection, groupId, '已存在')
    await insertQuote(connection, groupId, 'Case')
    const newValues = Array.from({ length: 401 }, (_item, index) => `新增-${index}`)
    const rawValues = ['已存在', 'case', ...newValues, '新增-0', '已存在']
    const calls = []
    const tracked = {
      beginTransaction: () => connection.beginTransaction(),
      commit: () => connection.commit(),
      rollback: () => connection.rollback(),
      execute: async (sql, params) => {
        calls.push({ method: 'execute', sql, params })
        return connection.execute(sql, params)
      },
      query: async (sql, params) => {
        calls.push({ method: 'query', sql, params })
        return connection.query(sql, params)
      },
    }
    const result = await createRepository(tracked).add_quotes({
      groupId,
      rawText: rawValues.join('\n'),
      autoDeduplicate: true,
    }, {})

    assert.equal(result.message, '已新增 402 条语录')
    assert.equal(result.insertedIds.length, 402)
    assert.deepEqual(result.insertedValues, ['case', ...newValues])
    const dedupQueries = calls.filter((call) => call.sql.includes('SELECT DISTINCT HEX(q.value)'))
    assert.equal(dedupQueries.length, 3)
    assert.ok(dedupQueries.every((call) => call.sql.includes('HEX(q.value) IN (')))
    assert.ok(dedupQueries.every((call) => call.params.length <= 201))
    const insertQueries = calls.filter((call) => call.sql.startsWith('INSERT INTO quote_items'))
    assert.equal(insertQueries.length, 3)
    assert.ok(insertQueries.every((call) => call.params[0].length <= 200))
    const snapshotQueries = calls.filter((call) => call.sql.includes('SELECT q.id, q.revision') && call.sql.includes('WHERE q.id IN'))
    assert.equal(snapshotQueries.length, 3)
    assert.ok(snapshotQueries.every((call) => call.params.length <= 200))

    const [rows] = await connection.query(
      'SELECT value FROM quote_items WHERE group_id = ? AND deleted_at IS NULL ORDER BY id ASC',
      [groupId],
    )
    assert.equal(rows.filter((row) => row.value === '已存在').length, 1)
    assert.equal(rows.filter((row) => row.value === '新增-0').length, 1)
    assert.ok(rows.some((row) => row.value === 'Case'))
    assert.ok(rows.some((row) => row.value === 'case'))

    const duplicate = await createRepository(tracked).add_quotes({
      groupId,
      rawText: rawValues.join('\n'),
      autoDeduplicate: true,
    }, {})
    assert.deepEqual(duplicate.insertedIds, [])
    assert.deepEqual(duplicate.insertedValues, [])
  } finally {
    await connection.end()
  }
})

test('initial quote data includes the persisted optimistic revision', async () => {
  const { connection, groupId } = await openDatabase()
  try {
    const quoteId = await insertQuote(connection, groupId, '有版本的语录', { revision: 7 })
    const loaded = await loadQuoteItems(connection)
    assert.equal(loaded.items.find((item) => item.id === quoteId)?.revision, 7)
  } finally {
    await connection.end()
  }
})

test('structured quote items preserve multiline values, tags and random metadata', async () => {
  const { connection, groupId } = await openDatabase()
  try {
    const repository = createRepository(connection, {
      extractTags: (value) => [...`${value}`.matchAll(/(?:^|\s)#([\p{L}\p{N}_-]+)/gu)].map((match) => match[1].toLowerCase()),
      normalizeTags: (tags) => [...new Set(tags.map((tag) => `${tag}`.trim().toLowerCase()).filter(Boolean))],
    })
    const result = await repository.add_quotes({
      groupId,
      rawText: '该字段在结构化 items 存在时不会被混入',
      items: [
        {
          value: '  第一行\n第二行 #正文  ',
          tags: ['手工'],
          enabled: false,
          weight: 2.5,
          pinned: true,
        },
        { value: '使用安全默认值' },
      ],
      autoDeduplicate: false,
    }, {})

    assert.deepEqual(result.insertedValues, ['  第一行\n第二行 #正文  ', '使用安全默认值'])
    const [rows] = await connection.query(
      `SELECT value, tags_json, enabled, weight, pinned
       FROM quote_items WHERE group_id = ? ORDER BY id ASC`,
      [groupId],
    )
    assert.deepEqual(rows.map((row) => row.value), ['  第一行\n第二行 #正文  ', '使用安全默认值'])
    assert.deepEqual(JSON.parse(rows[0].tags_json), ['手工', '正文'])
    assert.equal(Number(rows[0].enabled), 0)
    assert.equal(Number(rows[0].weight), 2.5)
    assert.equal(Number(rows[0].pinned), 1)
    assert.deepEqual(JSON.parse(rows[1].tags_json), [])
    assert.equal(Number(rows[1].enabled), 1)
    assert.equal(Number(rows[1].weight), 1)
    assert.equal(Number(rows[1].pinned), 0)
  } finally {
    await connection.end()
  }
})

test('quote updates distinguish omitted tags from explicit structured tags and hash the explicit set', async () => {
  const { connection, groupId } = await openDatabase()
  try {
    const quoteId = await insertQuote(connection, groupId, '旧正文 #旧')
    await connection.execute(
      'UPDATE quote_items SET tags_json = ? WHERE id = ?',
      [JSON.stringify(['手工', '旧']), quoteId],
    )
    const syncedTags = []
    const repository = createRepository(connection, {
      extractTags: (value) => [...`${value}`.matchAll(/(?:^|\s)#([\p{L}\p{N}_-]+)/gu)].map((match) => match[1].toLowerCase()),
      normalizeTags: (tags) => [...new Set(tags.map((tag) => `${tag}`.trim().toLowerCase()).filter(Boolean))],
      syncItemTags: async (_conn, _targetType, _itemId, tags) => { syncedTags.push(tags) },
    })

    await repository.update_quote({
      id: quoteId,
      value: '新正文 #新',
      enabled: true,
      weight: 1,
      pinned: false,
    }, {})
    let [rows] = await connection.execute('SELECT revision, tags_json FROM quote_items WHERE id = ?', [quoteId])
    assert.equal(Number(rows[0].revision), 2)
    assert.deepEqual(JSON.parse(rows[0].tags_json), ['手工', '新'])

    const explicitValue = '  无损正文\n#正文  '
    const requestId = 'quote-update-tags-1'
    await repository.update_quote({
      id: quoteId,
      value: explicitValue,
      tags: ['显式'],
      enabled: false,
      weight: 3,
      pinned: true,
      expectedRevision: 2,
      requestId,
    }, {})
    ;[rows] = await connection.execute(
      'SELECT revision, value, tags_json, enabled, weight, pinned FROM quote_items WHERE id = ?',
      [quoteId],
    )
    assert.equal(Number(rows[0].revision), 3)
    assert.equal(rows[0].value, explicitValue)
    assert.deepEqual(JSON.parse(rows[0].tags_json), ['显式', '正文'])
    assert.equal(Number(rows[0].enabled), 0)
    assert.equal(Number(rows[0].weight), 3)
    assert.equal(Number(rows[0].pinned), 1)
    assert.deepEqual(syncedTags, [['手工', '新'], ['显式', '正文']])

    const [requestRows] = await connection.execute(
      'SELECT request_hash FROM mutation_requests WHERE request_id = ?',
      [requestId],
    )
    assert.equal(requestRows[0]?.request_hash, mutationRequestHash({
      id: quoteId,
      value: explicitValue,
      enabled: 0,
      weight: 3,
      pinned: 1,
      revision: 2,
      tags: ['显式', '正文'],
    }))
  } finally {
    await connection.end()
  }
})

test('quote update, click and delete lock only after their transaction starts', async () => {
  const events = []
  const connection = {
    beginTransaction: async () => { events.push('begin') },
    commit: async () => { events.push('commit') },
    rollback: async () => { events.push('rollback') },
    execute: async (sql) => {
      if (sql.includes('click_count') && sql.trimStart().startsWith('SELECT')) {
        events.push('select')
        return [[{ id: 9, click_count: 2, last_clicked_at: '2026-08-30 12:00:00' }], []]
      }
      events.push(sql.startsWith('UPDATE quote_items') ? 'update' : 'execute')
      return [{ affectedRows: 1 }, []]
    },
  }
  let snapshotCount = 0
  const repository = createRepository(connection, {
    loadQuoteSnapshots: async () => {
      snapshotCount += 1
      events.push(`snapshot-${snapshotCount}`)
      return [{ id: 9, revision: snapshotCount, value: snapshotCount === 1 ? '旧内容' : '新内容', tags: [] }]
    },
    quoteGroupId: async (_conn, _id, options) => {
      events.push('lock')
      assert.equal(options?.forUpdate, true)
      return 1
    },
    softDeleteRows: async () => {
      events.push('delete')
      return 1
    },
    syncItemTags: async () => { events.push('tags') },
    writeDataVersion: async () => { events.push('version') },
    writeOperationJournal: async () => { events.push('journal') },
  })

  await repository.update_quote({ id: 9, value: '新内容', enabled: true, weight: 1, pinned: false }, {})
  assert.deepEqual(events.slice(0, 5), ['begin', 'lock', 'snapshot-1', 'update', 'tags'])

  events.length = 0
  const click = await repository.record_quote_click({ id: 9 })
  assert.equal(click.clickCount, 2)
  assert.deepEqual(events, ['begin', 'lock', 'update', 'select', 'commit'])

  events.length = 0
  snapshotCount = 0
  await repository.delete_quote({ id: 9 }, {})
  assert.deepEqual(events.slice(0, 4), ['begin', 'lock', 'snapshot-1', 'delete'])
})

test('delete_quote rejects stale revisions and treats an identical request retry as applied', async () => {
  const { connection, groupId } = await openDatabase()
  try {
    const quoteId = await insertQuote(connection, groupId, '待幂等删除', { revision: 4 })
    const repository = createRepository(connection, { softDeleteRows })
    const requestId = `delete-quote-${quoteId}`

    await assert.rejects(
      repository.delete_quote({ id: quoteId, expectedRevision: 3, requestId }, {}),
      (error) => error?.code === 'REVISION_CONFLICT' && error?.details?.currentRevision === 4,
    )
    const [activeRows] = await connection.execute(
      'SELECT deleted_at, revision FROM quote_items WHERE id = ?',
      [quoteId],
    )
    assert.equal(activeRows[0]?.deleted_at, null)
    assert.equal(Number(activeRows[0]?.revision), 4)

    const payload = { id: quoteId, expectedRevision: 4, requestId }
    const deleted = await repository.delete_quote(payload, {})
    assert.equal(deleted.message, '语录已移入回收站')
    const retried = await repository.delete_quote(payload, {})
    assert.equal(retried.message, '语录删除请求已处理')

    const [requestRows] = await connection.execute(
      'SELECT command_name, request_hash FROM mutation_requests WHERE request_id = ?',
      [requestId],
    )
    assert.equal(requestRows.length, 1)
    assert.equal(requestRows[0]?.command_name, 'delete_quote')
    assert.equal(requestRows[0]?.request_hash, mutationRequestHash({ id: quoteId, revision: 4 }))
    await assert.rejects(
      repository.delete_quote({ ...payload, expectedRevision: 5 }, {}),
      /保存请求编号已被不同内容使用/,
    )
  } finally {
    await connection.end()
  }
})

test('quote page summaries exclude rows if the parent group is deleted between reads', async () => {
  const { connection, groupId } = await openDatabase()
  try {
    await insertQuote(connection, groupId, '不会泄漏到汇总')
    let groupChecked = false
    const tracked = {
      query: (...args) => connection.query(...args),
      execute: async (sql, params) => {
        const result = await connection.execute(sql, params)
        if (!groupChecked && sql.includes('SELECT COUNT(*) AS count FROM quote_groups')) {
          groupChecked = true
          await connection.execute('UPDATE quote_groups SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [groupId])
        }
        return result
      },
    }

    const page = await createRepository(tracked).load_quote_page({
      groupId,
      searchTerm: '',
      statusFilter: 'all',
      tagFilter: '',
      sortMode: 'updated_desc',
      limit: 20,
      offset: 0,
    })
    assert.equal(groupChecked, true)
    assert.deepEqual(page.items, [])
    assert.equal(page.total, 0)
    assert.equal(page.groupTotal, 0)
    assert.equal(page.enabledCount, 0)
  } finally {
    await connection.end()
  }
})

test('quote writes reject values that exceed the MySQL TEXT byte limit before opening a transaction', async () => {
  let transactionStarted = false
  const repository = createRepository({
    beginTransaction: async () => { transactionStarted = true },
  })
  const oversizedValue = '文'.repeat(21_846)

  await assert.rejects(
    repository.add_quotes({ groupId: 1, rawText: oversizedValue, autoDeduplicate: false }, {}),
    /65535 字节/,
  )
  await assert.rejects(
    repository.update_quote({ id: 1, value: oversizedValue, enabled: true, weight: 1, pinned: false }, {}),
    /65535 字节/,
  )
  assert.equal(transactionStarted, false)
})