import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createTagsRepository } from './tags.repository.mjs'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { SCHEMA_MIGRATIONS } from '../runtime/schema.mjs'

// 中文注释：自动打标签要遍历全库内容，扫描已从「一次读全表」改为按主键游标分批。
// 这里锁定跨批次的正确性（不漏读、不重复）与各匹配模式的语义，避免分批引入静默的数据缺口。

function normalizeTags(tags) {
  return [...new Set((tags ?? []).map((tag) => `${tag ?? ''}`.trim()).filter(Boolean))]
}

async function openRepository(tagAssignments) {
  const connection = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  await runSchemaMigrations(connection, SCHEMA_MIGRATIONS)
  const repository = createTagsRepository({
    actorLabel: () => 'test',
    appData: async () => ({}),
    normalizeTags,
    sourceDeviceLabel: () => 'test',
    syncItemTagsBatch: async (_conn, assignments) => { tagAssignments.push(...assignments) },
    withConfiguredConn: (handler) => handler(connection),
    writeDataVersion: async () => undefined,
    writeOperationJournal: async () => undefined,
  })
  return { connection, repository }
}

async function seedMaterials(connection, values) {
  const [group] = await connection.execute('INSERT INTO material_groups (name) VALUES (?)', ['自动标签'])
  const groupId = Number(group.insertId)
  const ids = []
  for (const value of values) {
    const [item] = await connection.execute(
      "INSERT INTO material_items (group_id, item_type, value) VALUES (?, 'text', ?)",
      [groupId, value],
    )
    ids.push(Number(item.insertId))
  }
  return { groupId, ids }
}

async function addRule(repository, rule) {
  await repository.save_auto_tag_rule({
    name: rule.name,
    sourceType: rule.sourceType ?? 'material',
    matchMode: rule.matchMode ?? 'contains',
    pattern: rule.pattern ?? '',
    targetTags: rule.targetTags,
    enabled: true,
    priority: rule.priority ?? 1,
  }, {})
}

test('auto tag scanning covers every row across cursor batches without gaps or repeats', async () => {
  const tagAssignments = []
  const { connection, repository } = await openRepository(tagAssignments)
  try {
    // 超过单批 500 条，强制走多轮游标扫描。
    const total = 1201
    const values = Array.from({ length: total }, (_, index) => `内容-${index}-命中`)
    await seedMaterials(connection, values)
    await addRule(repository, { name: '全量命中', pattern: '命中', targetTags: ['auto'] })

    const result = await repository.apply_auto_tag_rules({}, {})

    assert.match(result.message, new RegExp(`自动打标签已应用到 ${total} 条内容`))
    const [tagged] = await connection.query(
      "SELECT COUNT(*) AS n FROM material_items WHERE tags_json LIKE '%auto%'",
      [],
    )
    // 每一行都被扫描到，分批没有漏掉边界上的记录。
    assert.equal(Number(tagged[0].n), total)
    // 批量标签同步覆盖全部行，且没有把同一行提交两次。
    assert.equal(tagAssignments.length, total)
    assert.equal(new Set(tagAssignments.map((assignment) => assignment.itemId)).size, total)
  } finally {
    await connection.end()
  }
})

test('auto tag rules honour every match mode against the prepared lowercase text', async () => {
  const { connection, repository } = await openRepository([])
  try {
    const { ids } = await seedMaterials(connection, ['Alpha Beta', 'Gamma Alpha', 'exact', '无关内容'])
    // 匹配文本是 `${title}\n${value}`，因此前缀匹配只有在标题存在时才有意义（见下一条用例）。
    await connection.execute('UPDATE material_items SET title = ? WHERE id = ?', ['Alpha 开头', ids[0]])
    await addRule(repository, { name: '前缀', matchMode: 'starts_with', pattern: 'ALPHA', targetTags: ['starts'] })
    await addRule(repository, { name: '后缀', matchMode: 'ends_with', pattern: 'alpha', targetTags: ['ends'] })
    await addRule(repository, { name: '相等', matchMode: 'equals', pattern: 'Exact', targetTags: ['eq'] })

    await repository.apply_auto_tag_rules({}, {})

    const [rows] = await connection.query('SELECT value, tags_json FROM material_items ORDER BY id ASC', [])
    const tagsOf = (value) => JSON.parse(rows.find((row) => row.value === value).tags_json ?? '[]')
    // 模式与内容都按小写比较，大小写差异不影响命中。
    assert.deepEqual(tagsOf('Alpha Beta'), ['starts'])
    assert.deepEqual(tagsOf('Gamma Alpha'), ['ends'])
    assert.deepEqual(tagsOf('exact'), ['eq'])
    assert.deepEqual(tagsOf('无关内容'), [])
  } finally {
    await connection.end()
  }
})

// 中文注释：匹配文本是 `${title}\n${value}` 拼出来的，标题为空时字符串以换行符开头。
// starts_with 曾因此永远不成立（语录的 title 恒为 NULL，该模式对语录完全无效）。
// 现在三种边界敏感模式统一按 trim 后的文本比对，这几条用例锁定修复不再回退。
test('starts_with fires on a row that has no title', async () => {
  const { connection, repository } = await openRepository([])
  try {
    await seedMaterials(connection, ['Alpha 开头但没有标题', '不以关键词开头的内容'])
    await addRule(repository, { name: '前缀', matchMode: 'starts_with', pattern: 'alpha', targetTags: ['starts'] })

    await repository.apply_auto_tag_rules({}, {})

    const [rows] = await connection.query('SELECT value, tags_json FROM material_items ORDER BY id ASC', [])
    assert.deepEqual(JSON.parse(rows[0].tags_json ?? '[]'), ['starts'])
    // 前缀模式不能退化成「任意位置包含」。
    assert.deepEqual(JSON.parse(rows[1].tags_json ?? '[]'), [])
  } finally {
    await connection.end()
  }
})

test('starts_with and ends_with work on quotes, whose title is always null', async () => {
  const { connection, repository } = await openRepository([])
  try {
    const [quoteGroup] = await connection.execute('INSERT INTO quote_groups (name) VALUES (?)', ['语录'])
    const groupId = Number(quoteGroup.insertId)
    for (const value of ['开头命中的语录', '语录结尾命中']) {
      await connection.execute('INSERT INTO quote_items (group_id, value) VALUES (?, ?)', [groupId, value])
    }
    await addRule(repository, { name: '前缀', sourceType: 'quote', matchMode: 'starts_with', pattern: '开头', targetTags: ['q-starts'] })
    await addRule(repository, { name: '后缀', sourceType: 'quote', matchMode: 'ends_with', pattern: '命中', targetTags: ['q-ends'] })

    await repository.apply_auto_tag_rules({}, {})

    const [rows] = await connection.query('SELECT value, tags_json FROM quote_items ORDER BY id ASC', [])
    assert.deepEqual(JSON.parse(rows[0].tags_json ?? '[]'), ['q-starts'])
    assert.deepEqual(JSON.parse(rows[1].tags_json ?? '[]'), ['q-ends'])
  } finally {
    await connection.end()
  }
})

test('boundary modes ignore surrounding whitespace on both ends', async () => {
  const { connection, repository } = await openRepository([])
  try {
    // 正文首尾带空白：修复前 starts_with 与 ends_with 都会因为空白而失配。
    await seedMaterials(connection, ['  \t前后都有空白的内容\n  '])
    await addRule(repository, { name: '前缀', matchMode: 'starts_with', pattern: '前后', targetTags: ['starts'] })
    await addRule(repository, { name: '后缀', matchMode: 'ends_with', pattern: '内容', targetTags: ['ends'] })

    await repository.apply_auto_tag_rules({}, {})

    const [rows] = await connection.query('SELECT tags_json FROM material_items', [])
    assert.deepEqual(JSON.parse(rows[0].tags_json ?? '[]'), ['starts', 'ends'])
  } finally {
    await connection.end()
  }
})

test('tagless rules only fire on untagged rows and re-running adds nothing new', async () => {
  const { connection, repository } = await openRepository([])
  try {
    const { ids } = await seedMaterials(connection, ['没有标签', '已有标签'])
    await connection.execute('UPDATE material_items SET tags_json = ? WHERE id = ?', [JSON.stringify(['已存在']), ids[1]])
    await addRule(repository, { name: '补标签', matchMode: 'tagless', pattern: '', targetTags: ['未分类'] })

    const first = await repository.apply_auto_tag_rules({}, {})
    assert.match(first.message, /自动打标签已应用到 1 条内容/)

    // 第二次执行时该行已有标签，规则不再命中，不应产生重复写入。
    const second = await repository.apply_auto_tag_rules({}, {})
    assert.match(second.message, /自动打标签已应用到 0 条内容/)

    const [rows] = await connection.query('SELECT value, tags_json FROM material_items ORDER BY id ASC', [])
    assert.deepEqual(JSON.parse(rows[0].tags_json), ['未分类'])
    assert.deepEqual(JSON.parse(rows[1].tags_json), ['已存在'])
  } finally {
    await connection.end()
  }
})

test('source type keeps quote-only rules away from material rows', async () => {
  const { connection, repository } = await openRepository([])
  try {
    await seedMaterials(connection, ['共享关键词'])
    const [quoteGroup] = await connection.execute('INSERT INTO quote_groups (name) VALUES (?)', ['语录'])
    await connection.execute(
      'INSERT INTO quote_items (group_id, value) VALUES (?, ?)',
      [Number(quoteGroup.insertId), '共享关键词'],
    )
    await addRule(repository, { name: '仅语录', sourceType: 'quote', pattern: '共享', targetTags: ['quote-only'] })

    await repository.apply_auto_tag_rules({}, {})

    const [materials] = await connection.query('SELECT tags_json FROM material_items', [])
    const [quotes] = await connection.query('SELECT tags_json FROM quote_items', [])
    assert.deepEqual(JSON.parse(materials[0].tags_json ?? '[]'), [])
    assert.deepEqual(JSON.parse(quotes[0].tags_json ?? '[]'), ['quote-only'])
  } finally {
    await connection.end()
  }
})

test('auto tag writes skip concurrently revised quotes and only sync successful rows', async () => {
  const tagAssignments = []
  const { connection, repository } = await openRepository(tagAssignments)
  try {
    const [quoteGroup] = await connection.execute('INSERT INTO quote_groups (name) VALUES (?)', ['并发语录'])
    const [quote] = await connection.execute(
      'INSERT INTO quote_items (group_id, value, tags_json) VALUES (?, ?, ?)',
      [Number(quoteGroup.insertId), '需要自动标签', '[]'],
    )
    const quoteId = Number(quote.insertId)
    await addRule(repository, { name: '并发规则', sourceType: 'quote', pattern: '自动', targetTags: ['auto'] })

    const originalExecute = connection.execute.bind(connection)
    let concurrentWriteInjected = false
    connection.execute = async (sql, params) => {
      if (!concurrentWriteInjected && `${sql}`.includes('UPDATE quote_items') && `${sql}`.includes('CASE id')) {
        concurrentWriteInjected = true
        await originalExecute(
          'UPDATE quote_items SET tags_json = ?, revision = revision + 1 WHERE id = ?',
          [JSON.stringify(['manual']), quoteId],
        )
      }
      return originalExecute(sql, params)
    }
    const conflicted = await repository.apply_auto_tag_rules({}, {})
    connection.execute = originalExecute

    assert.equal(concurrentWriteInjected, true)
    assert.match(conflicted.message, /自动打标签已应用到 0 条内容/)
    let [rows] = await connection.execute('SELECT revision, tags_json FROM quote_items WHERE id = ?', [quoteId])
    assert.equal(Number(rows[0].revision), 2)
    assert.deepEqual(JSON.parse(rows[0].tags_json), ['manual'])
    assert.deepEqual(tagAssignments, [])

    const retried = await repository.apply_auto_tag_rules({}, {})
    assert.match(retried.message, /自动打标签已应用到 1 条内容/)
    ;[rows] = await connection.execute('SELECT revision, tags_json FROM quote_items WHERE id = ?', [quoteId])
    assert.equal(Number(rows[0].revision), 3)
    assert.deepEqual(JSON.parse(rows[0].tags_json), ['manual', 'auto'])
    assert.deepEqual(tagAssignments.map((assignment) => assignment.itemId), [quoteId])
  } finally {
    await connection.end()
  }
})

test('auto tag scanning reads in bounded batches instead of one full-table query', async () => {
  const { connection, repository } = await openRepository([])
  try {
    await seedMaterials(connection, Array.from({ length: 1100 }, (_, index) => `批次-${index}`))
    await addRule(repository, { name: '不命中', pattern: '永不匹配的词', targetTags: ['none'] })

    const scanQueries = []
    const originalQuery = connection.query.bind(connection)
    connection.query = (sql, params) => {
      if (`${sql}`.includes('FROM material_items')) scanQueries.push(`${sql}`)
      return originalQuery(sql, params)
    }
    await repository.apply_auto_tag_rules({}, {})
    connection.query = originalQuery

    // 1100 行按 500 一批读取，应发生多轮而不是一次性全表载入。
    assert.ok(scanQueries.length >= 3, `期望多轮游标读取，实际 ${scanQueries.length} 次`)
    for (const sql of scanQueries) {
      assert.match(sql, /LIMIT 500/)
      assert.match(sql, /i\.id > \?/)
    }
  } finally {
    await connection.end()
  }
})
