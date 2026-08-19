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

// 中文注释：记录既有语义缺口——匹配文本恒为 `${title}\n${value}`，标题为空时开头就是换行符，
// starts_with 因此永远不成立；语录的 title 恒为 NULL，该模式对语录完全失效。
// 这属于功能缺陷而非性能问题，修它会改变既有库的打标结果，故此处只锁定现状、不在性能改造里顺手改。
test('known gap: starts_with never fires when the row has no title', async () => {
  const { connection, repository } = await openRepository([])
  try {
    await seedMaterials(connection, ['Alpha 开头但没有标题'])
    await addRule(repository, { name: '前缀', matchMode: 'starts_with', pattern: 'alpha', targetTags: ['starts'] })

    const result = await repository.apply_auto_tag_rules({}, {})

    assert.match(result.message, /自动打标签已应用到 0 条内容/)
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
