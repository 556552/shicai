import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'

const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-hierarchy-generation-'))
process.env.APP_DATA_DIR = directory
after(() => rm(directory, { recursive: true, force: true }))
const { SqliteConnection } = await import('../db/sqlite.mjs')
const { runSchemaMigrations } = await import('../db/migrations.mjs')
const { SCHEMA_MIGRATIONS } = await import('./schema.mjs')
const { createServerCommandContext } = await import('./core.mjs')
const { createRandomRepository } = await import('../domain/random.repository.mjs')
const { createBackupData } = await import('./backup-create.mjs')
const { restoreBackupData } = await import('./backup-restore.mjs')
const { saveSettingsToDb, loadSettings } = await import('../db/settings.mjs')
const { GENERATION_COMMAND_PAYLOAD_SCHEMAS: schemas } = await import('../../shared/generationCommandSchemas.mjs')
const { MAX_GENERATION_COUNT } = await import('../../shared/commandSchemaUtils.mjs')

async function fixture(t) {
  const db = new SqliteConnection(new DatabaseSync(':memory:'), ':memory:')
  t.after(() => db.end())
  await runSchemaMigrations(db, SCHEMA_MIGRATIONS)
  const insert = async (sql, params) => Number((await db.execute(sql, params))[0].insertId)
  const categoryId = await insert('INSERT INTO material_categories (name) VALUES (?)', ['分类'])
  const childCategoryId = await insert('INSERT INTO material_categories (name, parent_id) VALUES (?, ?)', ['子分类', categoryId])
  const direct = await insert('INSERT INTO material_groups (name, category_id) VALUES (?, ?)', ['普通库', categoryId])
  const library = await insert('INSERT INTO material_groups (name, category_id, content_mode) VALUES (?, ?, ?)', ['模块库', childCategoryId, 'modules'])
  const module = await insert('INSERT INTO material_groups (name, category_id, parent_group_id) VALUES (?, ?, ?)', ['第一模块', childCategoryId, library])
  const otherModule = await insert('INSERT INTO material_groups (name, category_id, parent_group_id) VALUES (?, ?, ?)', ['第二模块', childCategoryId, library])
  const unrelated = await insert('INSERT INTO material_groups (name) VALUES (?)', ['其他库'])
  const directItem = await insert('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [direct, '普通素材'])
  const item = await insert('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [module, '模块素材'])
  const secondItem = await insert('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [otherModule, '第二模块素材'])
  const unrelatedItem = await insert('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [unrelated, '无关素材'])
  const context = { ...createServerCommandContext(), withConfiguredConn: (run) => run(db), withConfiguredReadConn: (run) => run(db) }
  const commands = createRandomRepository(context)
  const draw = (payload) => commands.generate_material_node_selection(schemas.generate_material_node_selection(payload))
  const generate = (source, filters) => commands.generate_random_selection({ source, rule: { count: 1, allowRepeat: false, seed: 'hierarchy', filters } })
  return { db, context, categoryId, childCategoryId, direct, library, module, otherModule, unrelated, directItem, item, secondItem, unrelatedItem, draw, generate, insert }
}

test('generation history accepts as many material occurrences as generation can produce', () => {
  const resultItemIds = Array.from({ length: MAX_GENERATION_COUNT }, () => 1)
  const payload = { countRequested: MAX_GENERATION_COUNT, result: '重复抽取结果', resultItemIds }
  assert.deepEqual(schemas.save_generation_history(payload).resultItemIds, resultItemIds)
  assert.throws(() => schemas.save_generation_history({ ...payload, resultItemIds: [...resultItemIds, 1] }), /结果素材列表/)
})

test('category/library/module stages stay inside their parent and never turn an empty selection into all', async (t) => {
  const f = await fixture(t)
  const beforeStats = (await f.db.query('SELECT * FROM random_item_stats ORDER BY item_id'))[0]
  const libraries = await f.draw({ target: 'library', source: { kind: 'category', categoryId: f.categoryId }, count: 1, seed: 'library' })
  assert.deepEqual(libraries.nodes.map((node) => node.id), [f.library])
  assert.equal(libraries.meta.target, 'library')
  const all = await f.draw({ target: 'library', source: { kind: 'category', categoryId: f.categoryId, contentMode: 'all' }, count: 2, seed: 'all' })
  assert.deepEqual(new Set(all.nodes.map((node) => node.id)), new Set([f.direct, f.library]))
  const request = { target: 'module', source: { kind: 'library', groupId: f.library }, count: 2, seed: 'module' }
  assert.deepEqual((await f.draw(request)).nodes.map((node) => node.id), (await f.draw(request)).nodes.map((node) => node.id))
  await assert.rejects(f.draw({ ...request, candidateIds: [] }), /没有可用模块/)
  await assert.rejects(f.draw({ ...request, candidateIds: [f.direct] }), /不属于当前范围/)
  await assert.rejects(f.draw({ target: 'library', source: { kind: 'category', categoryId: f.categoryId, includeDescendants: false }, count: 1 }), /没有可用素材库/)
  assert.equal((await f.db.query('SELECT COUNT(*) AS n FROM generation_history'))[0][0].n, 0)
  assert.deepEqual((await f.db.query('SELECT * FROM random_item_stats ORDER BY item_id'))[0], beforeStats)
})

test('category draws include empty top-level libraries without expanding module or content pools', async (t) => {
  const f = await fixture(t)
  const emptyDirect = await f.insert('INSERT INTO material_groups (name, category_id) VALUES (?, ?)', ['空普通库', f.categoryId])
  const emptyContainer = await f.insert('INSERT INTO material_groups (name, category_id, content_mode) VALUES (?, ?, ?)', ['空模块式库', f.childCategoryId, 'modules'])
  const emptyModule = await f.insert('INSERT INTO material_groups (name, category_id, parent_group_id) VALUES (?, ?, ?)', ['空模块', f.childCategoryId, f.library])
  const archived = await f.insert('INSERT INTO material_groups (name, category_id, archived) VALUES (?, ?, 1)', ['归档库', f.categoryId])
  const deleted = await f.insert('INSERT INTO material_groups (name, category_id, deleted_at) VALUES (?, ?, ?)', ['已删除库', f.categoryId, '2026-11-04 10:00:00'])
  const source = { kind: 'category', categoryId: f.categoryId, contentMode: 'all' }
  const request = { target: 'library', source, count: 4, seed: 'empty-libraries' }
  const drawn = await f.draw(request)
  assert.deepEqual(new Set(drawn.nodes.map((node) => node.id)), new Set([f.direct, f.library, emptyDirect, emptyContainer]))
  assert.deepEqual((await f.draw(request)).nodes.map((node) => node.id), drawn.nodes.map((node) => node.id))
  assert.deepEqual(new Set((await f.draw({ ...request, source: { ...source, includeDescendants: false }, count: 2 })).nodes.map((node) => node.id)), new Set([f.direct, emptyDirect]))
  assert.deepEqual(new Set((await f.draw({ ...request, source: { ...source, contentMode: 'modules' }, count: 2 })).nodes.map((node) => node.id)), new Set([f.library, emptyContainer]))
  const explicit = await f.draw({ ...request, candidateIds: [emptyDirect, emptyContainer], count: 2 })
  assert.deepEqual(new Set(explicit.nodes.map((node) => node.id)), new Set([emptyDirect, emptyContainer]))
  for (const id of [f.module, archived, deleted]) {
    await assert.rejects(f.draw({ ...request, candidateIds: [id], count: 1 }), /不属于当前范围/)
  }
  await assert.rejects(f.draw({ ...request, candidateIds: [], count: 1 }), /没有可用素材库/)
  await assert.rejects(f.draw({ target: 'module', source: { kind: 'library', groupId: emptyContainer }, count: 1 }), /没有可用模块/)
  await assert.rejects(f.draw({ target: 'module', source: { kind: 'library', groupId: f.library }, candidateIds: [emptyModule], count: 1 }), /没有可用素材/)
  await assert.rejects(f.generate({ kind: 'group', groupId: emptyDirect,
    selectionPath: { categoryId: f.categoryId, libraryId: emptyDirect } }), /没有可随机抽取的素材/)
})

test('selected categories are drawn as categories before descending to libraries', async (t) => {
  const f = await fixture(t)
  const request = { target: 'category', source: { kind: 'categories', categoryIds: [f.categoryId, f.childCategoryId, f.categoryId] }, count: 2, seed: 'categories' }
  const result = await f.draw(request)
  assert.deepEqual(new Set(result.nodes.map((node) => node.id)), new Set([f.categoryId, f.childCategoryId]))
  assert.ok(result.nodes.every((node) => node.nodeKind === 'category'))
  assert.equal(result.meta.candidateCount, 2)
  assert.deepEqual((await f.draw(request)).nodes.map((node) => node.id), result.nodes.map((node) => node.id))
  await assert.rejects(f.draw({ ...request, source: { kind: 'categories', categoryIds: [] }, count: 1 }), /选择一个可用分类/)
  await assert.rejects(f.draw({ ...request, source: { kind: 'categories', categoryIds: [f.categoryId, 999999] } }), /分类.*不可用/)
  assert.throws(() => schemas.generate_material_node_selection({ ...request, target: 'library' }), /不匹配/)
  assert.throws(() => schemas.generate_material_node_selection({ ...request, source: { kind: 'categories', categoryIds: [null] } }), /分类/)
})

test('explicit library and cross-parent module sources stay at the selected level', async (t) => {
  const f = await fixture(t)
  const anotherLibrary = await f.insert('INSERT INTO material_groups (name, content_mode) VALUES (?, ?)', ['另一父库', 'modules'])
  const anotherModule = await f.insert('INSERT INTO material_groups (name, parent_group_id) VALUES (?, ?)', ['另一子库', anotherLibrary])
  await f.insert('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [anotherModule, '另库素材'])
  const roots = { target: 'library', source: { kind: 'selection', target: 'library', groupIds: [f.library, anotherLibrary] }, count: 2, seed: 'selected' }
  assert.deepEqual(new Set((await f.draw(roots)).nodes.map((node) => node.id)), new Set([f.library, anotherLibrary]))
  const modules = { target: 'module', source: { kind: 'selection', target: 'module', groupIds: [f.module, anotherModule] }, count: 2 }
  assert.deepEqual(new Set((await f.draw(modules)).nodes.map((node) => node.id)), new Set([f.module, anotherModule]))
  assert.deepEqual((await f.generate({ kind: 'group', groupId: anotherModule, selectionPath: { categoryId: null, libraryId: anotherLibrary, moduleId: anotherModule, moduleCandidateIds: [f.module, anotherModule] } })).itemIds.length, 1)
  await assert.rejects(f.draw({ ...roots, source: { ...roots.source, groupIds: [f.module] } }), /层级不匹配/)
  await assert.rejects(f.draw({ ...modules, source: { ...modules.source, groupIds: [f.direct] } }), /层级不匹配/)
  await assert.rejects(f.draw({ ...roots, source: { ...roots.source, groupIds: [] }, count: 1 }), /没有可用素材库/)
  await f.db.execute('UPDATE material_groups SET archived = 1 WHERE id = ?', [anotherLibrary])
  await assert.rejects(f.draw(modules), /不可用/)
  await assert.rejects(f.draw(roots), /不可用/)
  assert.throws(() => schemas.generate_material_node_selection({ ...roots, target: 'module' }), /不匹配/)
})

test('selected node draws reject source changes during asynchronous sampling', async (t) => {
  const f = await fixture(t)
  const commands = createRandomRepository({ ...f.context, generateRandomSelectionAsync: async (...args) => {
    const result = f.context.generateRandomSelection(...args)
    await f.db.execute('UPDATE material_categories SET name = ? WHERE id = ?', ['已变更', f.categoryId])
    return result
  } })
  await assert.rejects(commands.generate_material_node_selection(schemas.generate_material_node_selection({ target: 'category', source: { kind: 'categories', categoryIds: [f.categoryId] }, count: 1 })), /结构已变化/)
})

test('adding material during category sampling does not invalidate the library draw', async (t) => {
  const f = await fixture(t)
  const commands = createRandomRepository({ ...f.context, generateRandomSelectionAsync: async (...args) => {
    const result = f.context.generateRandomSelection(...args)
    await f.db.execute('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [f.direct, '抽库期间新增素材'])
    return result
  } })
  const request = schemas.generate_material_node_selection({ target: 'library',
    source: { kind: 'category', categoryId: f.categoryId, contentMode: 'direct' }, count: 1, seed: 'unchanged-pool' })
  const before = await f.draw(request)
  const after = await commands.generate_material_node_selection(request)
  assert.deepEqual(after.nodes.map((node) => [node.id, node.itemCount, node.enabledCount]), [[f.direct, 2, 2]])
  assert.equal(after.meta.sourceSignature, before.meta.sourceSignature)
  assert.equal(after.meta.poolHash, before.meta.poolHash)
})

test('legacy category pools stay direct, explicit expansion and selected items preserve scope checks', async (t) => {
  const f = await fixture(t)
  assert.deepEqual((await f.generate({ kind: 'category', categoryId: f.categoryId })).itemIds, [f.directItem])
  const expanded = await f.generate({ kind: 'category', categoryId: f.categoryId, includeModules: true }, { itemIds: [f.item] })
  assert.deepEqual(expanded.itemIds, [f.item])
  const selected = { kind: 'group', groupId: f.module, categoryId: f.childCategoryId, itemSelection: { mode: 'selected', itemIds: [f.item] },
    selectionPath: { categoryId: f.categoryId, libraryId: f.library, moduleId: f.module } }
  assert.deepEqual((await f.generate(selected)).itemIds, [f.item])
  await assert.rejects(f.generate({ ...selected, itemSelection: { mode: 'selected', itemIds: [] } }), /至少选择一条/)
  await assert.rejects(f.generate({ ...selected, itemSelection: { mode: 'selected', itemIds: [f.unrelatedItem] } }), /不属于当前范围/)
  await f.db.execute("UPDATE material_groups SET archived = 1, updated_at = '2030-01-01 00:00:00' WHERE id = ?", [f.library])
  await assert.rejects(f.generate(selected), /来源素材库/)
  await assert.rejects(f.generate({ kind: 'group', groupId: f.module }, { itemIds: [f.item] }), /不属于当前范围/)
  await assert.rejects(f.draw({ target: 'module', source: { kind: 'library', groupId: f.library }, count: 1 }), /父素材库不可用/)
})

test('hierarchy, selected candidates and stage traces survive backup with new database IDs', async (t) => {
  const f = await fixture(t)
  const [secondLibrary] = await f.db.execute('INSERT INTO material_groups (name, content_mode) VALUES (?, ?)', ['同名模块的另一父库', 'modules'])
  await f.db.execute('INSERT INTO material_groups (name, parent_group_id) VALUES (?, ?)', ['第一模块', secondLibrary.insertId])
  const source = { kind: 'group', groupId: f.module, categoryId: f.childCategoryId,
    itemSelection: { mode: 'selected', itemIds: [f.item] }, selectionPath: {
      categoryId: f.childCategoryId, libraryCategoryId: f.categoryId, libraryIncludeDescendants: true, libraryContentMode: 'modules', libraryId: f.library, moduleId: f.module, librarySeed: 'a', moduleSeed: 'b',
      libraryDrawnIds: [f.library, f.library], libraryCount: 2, libraryAllowRepeat: true, moduleDrawnIds: [f.module], librarySelection: 'random', moduleSelection: 'manual',
    } }
  await saveSettingsToDb(f.db, { ...(await loadSettings(f.db)), generationSourceScope: source })
  assert.deepEqual((await loadSettings(f.db)).generationSourceScope, source)
  await f.db.execute(`INSERT INTO generation_presets (name, count_requested, allow_repeat, output_format, output_template, include_index, source_scope_json) VALUES (?, 1, 0, ?, '', 0, ?)`, ['模块规则', 'lines', JSON.stringify(source)])
  await f.db.execute('INSERT INTO generation_history (group_id, count_requested, allow_repeat, output_format, include_index, result, rule_snapshot) VALUES (?, 1, 0, ?, 0, ?, ?)', [f.module, 'lines', '模块素材', JSON.stringify({ groupId: f.module, sourceScope: source })])
  await f.db.execute('INSERT INTO generation_history (group_id, source_label, count_requested, allow_repeat, output_format, include_index, result, rule_snapshot) VALUES (?, ?, 1, 0, ?, 0, ?, ?)', [
    f.module, '正文随机', 'lines', '段落', JSON.stringify({ groupId: f.module, sourceMeta: { source: 'material-detail-sections', materialId: f.item, contentFingerprint: 'kept' } }),
  ])
  const backup = await createBackupData(f.db, { assetMode: 'omit' })
  const backedModule = backup.groups.find((group) => group.name === '第一模块')
  assert.equal(backedModule.parentGroupBackupId, `group-${f.library}`)
  assert.deepEqual(backup.settings.generationSourceScope.itemSelection.itemBackupIds, [`item-${f.item}`])
  await restoreBackupData(f.db, backup)
  const [[library]] = await f.db.query('SELECT id FROM material_groups WHERE name = ?', ['模块库'])
  const [modules] = await f.db.query('SELECT id, parent_group_id FROM material_groups WHERE name = ?', ['第一模块'])
  assert.equal(modules.length, 2)
  const module = modules.find((entry) => Number(entry.parent_group_id) === Number(library.id))
  const [[item]] = await f.db.query('SELECT id FROM material_items WHERE group_id = ?', [module.id])
  assert.equal(Number(module.parent_group_id), Number(library.id))
  assert.notEqual(Number(module.id), f.module)
  const restored = (await loadSettings(f.db)).generationSourceScope
  assert.equal(restored.groupId, Number(module.id))
  assert.deepEqual(restored.itemSelection.itemIds, [Number(item.id)])
  assert.equal(restored.selectionPath.libraryId, Number(library.id))
  const [[category]] = await f.db.query('SELECT parent_id FROM material_categories WHERE id = ?', [restored.categoryId])
  assert.equal(restored.selectionPath.libraryCategoryId, Number(category.parent_id))
  assert.deepEqual(restored.selectionPath.moduleDrawnIds, [Number(module.id)])
  assert.deepEqual(restored.selectionPath.libraryDrawnIds, [Number(library.id), Number(library.id)])
  const [[preset]] = await f.db.query('SELECT source_scope_json FROM generation_presets WHERE name = ?', ['模块规则'])
  const [[history]] = await f.db.query('SELECT rule_snapshot FROM generation_history')
  assert.deepEqual(JSON.parse(preset.source_scope_json), restored)
  assert.deepEqual(JSON.parse(history.rule_snapshot).sourceScope, restored)
  const [[sections]] = await f.db.query('SELECT group_id, rule_snapshot FROM generation_history WHERE source_label = ?', ['正文随机'])
  assert.equal(Number(sections.group_id), Number(module.id))
  assert.deepEqual(JSON.parse(sections.rule_snapshot).sourceMeta, { source: 'material-detail-sections', materialId: Number(item.id), contentFingerprint: 'kept' })
})

test('invalid module parent chains fail before a destructive restore', async (t) => {
  const f = await fixture(t)
  await assert.rejects(restoreBackupData(f.db, { groups: [{ backupId: 'module', name: '坏模块', parentGroupBackupId: 'missing', items: [] }] }), /父链不正确/)
  assert.equal((await f.db.query('SELECT COUNT(*) AS n FROM material_items'))[0][0].n, 4)
})

test('cached semantic search and index reconciliation exclude descendants of unavailable libraries', async (t) => {
  const f = await fixture(t)
  const { SEARCH_CONFIG } = await import('../search/config.mjs')
  const { syncSearchIndexConnection } = await import('../search/indexer.mjs')
  const { searchExactVectors, invalidateSearchVectorSnapshot } = await import('../search/vector-store.mjs')
  t.after(invalidateSearchVectorSnapshot)
  const config = { ...SEARCH_CONFIG, embeddingProvider: 'http-json', embeddingModel: 'hierarchy-search', embeddingDimensions: 2 }
  const provider = { embedding: { embed: async (texts) => texts.map(() => [1, 0]) } }
  await syncSearchIndexConnection(f.db, config, provider)
  const before = await searchExactVectors(f.db, [1, 0], {}, config)
  assert.ok(before.results.some((row) => Number(row.source_id) === f.item))
  await f.db.execute('UPDATE material_groups SET archived = 1 WHERE id = ?', [f.library])
  const cached = await searchExactVectors(f.db, [1, 0], {}, config)
  assert.ok(!cached.results.some((row) => [f.item, f.secondItem].includes(Number(row.source_id))))
  assert.ok(cached.results.some((row) => Number(row.source_id) === f.directItem))
  await syncSearchIndexConnection(f.db, config, provider)
  const [[remaining]] = await f.db.query("SELECT COUNT(*) AS n FROM search_documents WHERE source_type = 'material' AND source_id IN (?, ?)", [f.item, f.secondItem])
  assert.equal(Number(remaining.n), 0)
})

test('material generation revalidates the original category ancestry after asynchronous sampling', async (t) => {
  const f = await fixture(t)
  const commands = createRandomRepository({ ...f.context, generateRandomSelectionAsync: async (...args) => {
    const result = f.context.generateRandomSelection(...args)
    await f.db.execute('UPDATE material_categories SET parent_id = NULL WHERE id = ?', [f.childCategoryId])
    return result
  } })
  await assert.rejects(commands.generate_random_selection({
    source: { kind: 'group', groupId: f.module, selectionPath: { categoryId: f.childCategoryId, libraryCategoryId: f.categoryId,
      libraryIncludeDescendants: true, libraryId: f.library, moduleId: f.module } },
    rule: { count: 1, allowRepeat: false },
  }), /抽库来源分类已变化/)
})

test('mixed trees keep self, legacy children and recursive content pools distinct and deduplicated', async (t) => {
  const f = await fixture(t)
  const root = await f.insert('INSERT INTO material_groups (name, content_mode) VALUES (?, ?)', ['混合根', 'mixed'])
  const branch = await f.insert('INSERT INTO material_groups (name, content_mode, parent_group_id) VALUES (?, ?, ?)', ['中间容器', 'modules', root])
  const mixed = await f.insert('INSERT INTO material_groups (name, content_mode, parent_group_id) VALUES (?, ?, ?)', ['深层混合库', 'mixed', branch])
  const leaf = await f.insert('INSERT INTO material_groups (name, parent_group_id) VALUES (?, ?)', ['末端库', mixed])
  const values = []
  for (const id of [root, mixed, leaf]) values.push(await f.insert('INSERT INTO material_items (group_id, value) VALUES (?, ?)', [id, `自身素材 ${id}`]))
  const commands = createRandomRepository(f.context)
  const generate = (source, count = 1) => commands.generate_random_selection(schemas.generate_random_selection({ source, rule: { count, allowRepeat: false, seed: 'deep-tree' } }))
  assert.deepEqual((await generate({ kind: 'group', groupId: root, version: 2, contentScope: 'self' })).itemIds, [values[0]])
  assert.deepEqual((await generate({ kind: 'group', groupId: root, includeModules: true })).itemIds, [values[0]])
  assert.deepEqual(new Set((await generate({ kind: 'group', groupId: root, version: 2, contentScope: 'subtree' }, 3)).itemIds), new Set(values))
  const overlap = await generate({ kind: 'custom', groupIds: [root, mixed, leaf], version: 2, contentScope: 'subtree' }, 3)
  assert.equal(overlap.meta.candidateCount, 3)
  assert.deepEqual(new Set(overlap.itemIds), new Set(values))
  const node = await f.draw({ target: 'module', source: { kind: 'library', groupId: branch }, count: 1 })
  assert.deepEqual(node.nodes.map((entry) => entry.id), [mixed])
  assert.equal(node.nodes[0].aggregateEnabledCount, 2)
  const trace = { version: 2, categoryId: null, libraryId: root, moduleId: mixed, steps: [
    { groupId: root, parentGroupId: null, selection: 'manual' }, { groupId: branch, parentGroupId: root, selection: 'manual' },
    { groupId: mixed, parentGroupId: branch, selection: 'random', candidateIds: [mixed], drawnIds: [mixed], seed: 'step' },
  ] }
  assert.deepEqual((await generate({ kind: 'group', groupId: mixed, version: 2, contentScope: 'self', selectionPath: trace })).itemIds, [values[1]])
  await f.db.execute('UPDATE material_groups SET parent_group_id = ? WHERE id = ?', [root, mixed])
  await assert.rejects(generate({ kind: 'group', groupId: mixed, version: 2, contentScope: 'self', selectionPath: trace }), /路径已变化/)
  await f.db.execute('UPDATE material_groups SET archived = 1 WHERE id = ?', [root])
  await assert.rejects(generate({ kind: 'group', groupId: leaf, version: 2, contentScope: 'self' }), /父级已失效/)
})