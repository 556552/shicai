import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { runSchemaMigrations } from '../db/migrations.mjs'
import { SqliteConnection } from '../db/sqlite.mjs'
import { createMaterialsRepository } from '../domain/materials.repository.mjs'
import { createRandomRepository } from '../domain/random.repository.mjs'
import { clearRandomCandidateCache } from './random-candidate-cache.mjs'
import { createServerCommandContext } from './core.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'

// 真实项目 SQLite 兼容层与迁移；SQL 次数仅计业务操作，不包含夹具和 appData。
async function setup(t) {
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => db.end())
  await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
  const statements = []
  const conn = {
    driver: db.driver,
    query: (sql, params) => { statements.push(sql); return db.query(sql, params) },
    execute: (sql, params) => { statements.push(sql); return db.execute(sql, params) },
    beginTransaction: () => db.beginTransaction(), commit: () => db.commit(), rollback: () => db.rollback(),
  }
  const repo = createMaterialsRepository({ ...createServerCommandContext(), withConfiguredConn: (fn) => fn(conn),
    withConfiguredReadConn: (fn) => fn(conn), appData: async (activeGroupId) => ({ activeGroupId }), actorLabel: () => 'test' })
  return { db, repo, statements }
}

// 正式命令上限 500；501 只用于验证 repository 内部跨批边界。
test('501 个素材库归类保留全部前后版本并限制 SQL 往返', async (t) => {
  const { db, repo, statements } = await setup(t)
  const [category] = await db.execute('INSERT INTO material_categories (name) VALUES (?)', ['归类目标'])
  for (let start = 0; start < 501; start += 100) {
    await db.query('INSERT INTO material_groups (name) VALUES ?', [Array.from({ length: Math.min(100, 501 - start) }, (_, i) => [`库-${start + i}`])])
  }
  const [groups] = await db.query("SELECT id, name FROM material_groups WHERE name LIKE '库-%' ORDER BY id")
  const ids = groups.map((group) => Number(group.id))
  statements.length = 0
  await repo.assign_groups_to_category({ groupIds: ids, categoryId: Number(category.insertId) }, {})
  const count = statements.length
  const [changed] = await db.query("SELECT id, category_id FROM material_groups WHERE name LIKE '库-%' ORDER BY id")
  assert.equal(changed.length, 501)
  assert.ok(changed.every((group) => Number(group.category_id) === Number(category.insertId)))
  const [versions] = await db.query("SELECT target_id, target_label, before_json, after_json FROM data_versions WHERE action = 'assign_groups_to_category' ORDER BY target_id")
  assert.equal(versions.length, 501)
  for (const [index, version] of versions.entries()) {
    assert.equal(Number(version.target_id), ids[index])
    assert.equal(version.target_label, groups[index].name)
    assert.equal(JSON.parse(version.before_json).categoryId, null)
    assert.equal(JSON.parse(version.after_json).categoryId, Number(category.insertId))
  }
  assert.ok(count < 100, `501 个素材库实际 SQL 调用 ${count} 次，应分批而非逐库查询`)
  t.diagnostic(`501 个素材库：${count} 次 SQL（SQLite 兼容层调用数，不含准备数据）`)
})

test('复制超过一批素材时保留每条正文、标签、图片及来源工件', async (t) => {
  const { db, repo, statements } = await setup(t)
  const [group] = await db.execute('INSERT INTO material_groups (name, description) VALUES (?, ?)', ['原素材库', '说明'])
  const groupId = Number(group.insertId)
  for (let start = 0; start < 201; start += 100) {
    await db.query('INSERT INTO material_items (group_id, title, value, tags_json, weight) VALUES ?', [Array.from({ length: Math.min(100, 201 - start) }, (_, i) => {
      const index = start + i
      return [groupId, `标题-${index}`, `正文-${index}`, JSON.stringify([`标签-${index % 3}`]), index + 1]
    })])
  }
  const [source] = await db.query('SELECT id, title, value, tags_json, weight FROM material_items WHERE group_id = ? ORDER BY id', [groupId])
  for (const index of [0, 199, 200]) {
    const id = Number(source[index].id)
    await db.execute('INSERT INTO material_assets (item_id, file_name, file_path, mime_type, file_size, sort_order) VALUES (?, ?, ?, ?, ?, ?)', [id, `image-${index}.png`, `fixture/${index}.png`, 'image/png', index + 1, 0])
    await db.execute('INSERT INTO material_source_artifacts (item_id, revision, schema_version, source_kind, primary_mime_type, manifest_sha256, byte_length, artifact_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [id, 1, 1, 'clipboard', 'text/plain', 'a'.repeat(64), index + 1, JSON.stringify({ fixture: index })])
  }
  statements.length = 0
  const result = await repo.copy_group({ id: groupId, name: '副本' }, {})
  const count = statements.length
  const targetId = Number(result.data.activeGroupId)
  const [copies] = await db.query('SELECT id, title, value, tags_json, weight FROM material_items WHERE group_id = ? ORDER BY id', [targetId])
  assert.equal(copies.length, source.length)
  for (const [index, copy] of copies.entries()) {
    for (const key of ['title', 'value', 'tags_json', 'weight']) assert.equal(copy[key], source[index][key])
    const [tags] = await db.query('SELECT t.name FROM item_tags it JOIN tags t ON t.id = it.tag_id WHERE it.target_type = ? AND it.item_id = ? ORDER BY t.name', ['material', copy.id])
    assert.deepEqual(tags.map((tag) => tag.name), JSON.parse(source[index].tags_json))
  }
  for (const index of [0, 199, 200]) {
    const [assets] = await db.query('SELECT file_path, file_size FROM material_assets WHERE item_id = ?', [copies[index].id])
    assert.equal(assets.length, 1)
    assert.equal(assets[0].file_path, `fixture/${index}.png`)
    assert.equal(Number(assets[0].file_size), index + 1)
    const [artifacts] = await db.query('SELECT revision, artifact_json FROM material_source_artifacts WHERE item_id = ?', [copies[index].id])
    assert.equal(artifacts.length, 1)
    assert.equal(Number(artifacts[0].revision), 1)
    assert.deepEqual(JSON.parse(artifacts[0].artifact_json), { fixture: index })
  }
  assert.ok(count < 100, `201 条素材实际 SQL 调用 ${count} 次，应按批处理`)
  t.diagnostic(`201 条素材复制：${count} 次 SQL（SQLite 兼容层调用数，不含准备数据）`)
})


test('Web 抽取仅为命中素材附带一份有序媒体描述，紧凑响应和默认调用不增加读取', async (t) => {
  const { db, repo: materials } = await setup(t)
  clearRandomCandidateCache()
  t.after(() => clearRandomCandidateCache())
  const [group] = await db.execute('INSERT INTO material_groups (name) VALUES (?)', ['抽取图集'])
  const groupId = Number(group.insertId)
  const [item] = await db.execute('INSERT INTO material_items (group_id, item_type, value) VALUES (?, ?, ?)', [groupId, 'gallery', '图集'])
  const id = Number(item.insertId)
  for (const order of [2, 1]) {
    await db.execute('INSERT INTO material_assets (item_id, file_name, file_path, mime_type, file_size, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
      [id, `图${order}.png`, `fixture/${order}.png`, 'image/png', 64, order])
  }
  const ctx = createServerCommandContext()
  let mediaReads = 0
  const conn = { query: (sql, params) => {
    if (/FROM material_assets\s+WHERE (id|item_id) IN/.test(sql)) mediaReads++
    return db.query(sql, params)
  }, execute: db.execute.bind(db) }
  const repository = createRandomRepository({ ...ctx, withConfiguredReadConn: (fn) => fn(conn) })
  const payload = { groupId, rule: { count: 3, allowRepeat: true, seed: 'media' } }
  const baseline = await repository.generate_random_selection(payload)
  const compact = await repository.generate_random_selection({ ...payload, includeResultAssets: true, compact: true })
  assert.equal(mediaReads, 0)
  assert.equal(compact.assetsByItem, undefined)
  const result = await repository.generate_random_selection({ ...payload, includeResultAssets: true })
  assert.deepEqual(result.itemIds, [id, id, id])
  assert.deepEqual(result.itemIds, baseline.itemIds)
  assert.deepEqual(result.assetsByItem, { [id]: (await materials.get_material_detail({ id })).assets })
  assert.equal(mediaReads, 2)
  // 大于回包预算时仍然返回完整抽取，交给既有详情入口取图。
  await db.execute('UPDATE material_assets SET source_meta_json = ? WHERE item_id = ?', [JSON.stringify({ text: 'x'.repeat(3 * 1024 * 1024) }), id])
  const large = await repository.generate_random_selection({ ...payload, includeResultAssets: true })
  assert.deepEqual(large.itemIds, result.itemIds)
  assert.equal(large.assetsByItem, undefined)
  assert.equal(mediaReads, 3)
})

for (const [compact, mutation] of [false, true].flatMap((compact) => ['edit', 'delete', 'restore', 'disabled', 'default', 'tags', 'relation'].map((mutation) => [compact, mutation]))) {
  test(`随机计算期间素材变更时拒绝旧候选（compact=${compact}, ${mutation}）`, async (t) => {
    const { db } = await setup(t)
    clearRandomCandidateCache()
    t.after(() => clearRandomCandidateCache())
    const [group] = await db.execute('INSERT INTO material_groups (name) VALUES (?)', [`随机-${compact}`])
    const groupId = Number(group.insertId)
    const [item] = await db.execute('INSERT INTO material_items (group_id, title, value) VALUES (?, ?, ?)', [groupId, '旧标题', '旧正文'])
    let ready
    const started = new Promise((resolve) => { ready = resolve })
    let release
    const waiting = new Promise((resolve) => { release = resolve })
    const ctx = createServerCommandContext()
    let defaultGroupId = groupId
    const repo = createRandomRepository({ ...ctx, withConfiguredConn: (fn) => fn(db), withConfiguredReadConn: (fn) => fn(db),
      loadSettings: async () => ({ defaultGroupId }),
      generateRandomSelectionAsync: async (...args) => { ready(); await waiting; return ctx.generateRandomSelection(...args.slice(0, 4)) } })
    const operation = repo.generate_random_selection({ groupId: mutation === 'default' ? null : groupId, recentHistoryLimit: 0, compact, previous: {},
      rule: { count: 1, allowRepeat: false, seed: 'regression', weightMode: 'equal' } })
    await started
    if (mutation === 'default') defaultGroupId++
    else if (mutation === 'tags' || mutation === 'relation') {
      const column = mutation === 'tags' ? 'tags_json' : 'custom_fields_json'
      const value = mutation === 'tags' ? '["新标签"]' : '{"related_items":[9]}'
      await db.execute(`UPDATE material_items SET ${column} = ?, updated_at = updated_at WHERE id = ?`, [value, item.insertId])
    } else if (mutation === 'disabled') {
      await db.execute('UPDATE material_items SET enabled = 0, updated_at = updated_at WHERE id = ?', [item.insertId])
    } else if (mutation === 'restore') {
      // 恢复后相同 ID/时间/版本号也必须依靠数据集标识隔离。
      await db.execute('UPDATE clipboard_states SET scope_uid = ? WHERE id = 1', ['restored-dataset'])
    } else {
      if (mutation === 'edit') await db.execute('UPDATE material_items SET value = ? WHERE id = ?', ['新正文', item.insertId])
      else await db.execute('UPDATE material_items SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [item.insertId])
      // 同秒更新也通过正常版本记录使候选指纹变化。
      await db.execute('INSERT INTO data_versions (target_type, target_id, action) VALUES (?, ?, ?)', ['material_item', item.insertId, 'test-edit'])
    }
    release()
    await assert.rejects(operation, { code: 'RANDOM_SOURCE_CHANGED' })
  })
}