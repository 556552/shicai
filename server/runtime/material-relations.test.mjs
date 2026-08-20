import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createSqliteConnection } from '../db/sqlite.mjs'
import { createRelationsRepository } from '../domain/relations.repository.mjs'
import { readFileSync } from 'node:fs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import {
  loadMaterialRelationBackup,
  resetMaterialRelationBackupData,
  restoreMaterialRelationBackup,
} from './material-relation-backup.mjs'

test('loads item relations with query instead of execute LIMIT', () => {
  const source = readFileSync(new URL('./relation-helpers.mjs', import.meta.url), 'utf8')
  const fn = source.match(/export async function loadRelationsForItem[\s\S]*?\n\}\n/)?.[0] ?? ''
  assert.match(fn, /conn\.query\(/)
  assert.doesNotMatch(fn, /conn\.execute\(/)
})

test('validates relation commands and rejects self-invalid type keys', () => {
  assert.deepEqual(
    validateCommandPayload('load_material_graph', { itemId: 3 }),
    { itemId: 3, depth: 2, limit: 160, groupId: null, typeKeys: [] },
  )
  assert.throws(
    () => validateCommandPayload('save_material_relation_type', {
      key: '中文类型',
      forwardName: '引用',
      reverseName: '被引用',
    }),
    /关系类型标识/,
  )
})

test('stores bidirectional relations and traverses the SQL graph', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'rts-material-relations-'))
  const conn = await createSqliteConnection({ path: path.join(directory, 'relations.sqlite3') })
  try {
    await conn.query(`
      CREATE TABLE material_groups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        field_schema_json TEXT NULL,
        deleted_at TEXT NULL
      )
    `)
    await conn.query(`
      CREATE TABLE material_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        group_id INTEGER NOT NULL,
        item_type TEXT NOT NULL DEFAULT 'text',
        title TEXT NULL,
        value TEXT NOT NULL,
        custom_fields_json TEXT NULL,
        deleted_at TEXT NULL
      )
    `)
    await conn.query(`
      CREATE TABLE mutation_requests (
        request_id TEXT PRIMARY KEY,
        command_name TEXT NOT NULL,
        request_hash TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `)
    await SCHEMA_MIGRATIONS.find((entry) => entry.name === 'material_relation_graph').up(conn)
    await SCHEMA_MIGRATIONS.find((entry) => entry.name === 'material_relation_learning_backfill').up(conn)
    const [group] = await conn.execute(
      "INSERT INTO material_groups (name, field_schema_json) VALUES ('资料库', '{}')",
    )
    const itemIds = []
    for (const title of ['甲', '乙', '丙']) {
      const [result] = await conn.execute(
        "INSERT INTO material_items (group_id, item_type, title, value) VALUES (?, 'text', ?, ?)",
        [Number(group.insertId), title, `${title}正文`],
      )
      itemIds.push(Number(result.insertId))
    }
    const repository = createRelationsRepository({
      actorLabel: () => 'test',
      withConfiguredConn: (handler) => handler(conn),
      writeOperationJournal: async () => undefined,
    })
    await repository.save_material_relation({
      id: null,
      sourceItemId: itemIds[0],
      targetItemId: itemIds[1],
      typeKey: 'references',
      context: '第一处引用',
      requestId: 'relation-test-0001',
    })
    await repository.save_material_relation({
      id: null,
      sourceItemId: itemIds[1],
      targetItemId: itemIds[2],
      typeKey: 'supports',
      context: '',
      requestId: 'relation-test-0002',
    })

    const relations = await repository.load_material_relations({ itemId: itemIds[1], limit: 20 })
    assert.equal(relations.length, 2)
    assert.equal(relations[0].source.groupName, '资料库')
    const graph = await repository.load_material_graph({ itemId: itemIds[0], depth: 2, limit: 30 })
    assert.equal(graph.engine, 'sql')
    assert.deepEqual(new Set(graph.nodes.map((node) => node.id)), new Set(itemIds))
    const pathResult = await repository.find_material_relation_path({
      sourceItemId: itemIds[0],
      targetItemId: itemIds[2],
      maxDepth: 4,
    })
    assert.equal(pathResult.found, true)
    assert.deepEqual(pathResult.itemIds, itemIds)
    const summary = await repository.load_material_relation_summary({ itemId: itemIds[1] })
    assert.equal(summary.total, 2)
    const plan = await repository.load_material_relation_learning_plan({ itemId: itemIds[0], strategy: 'path' })
    assert.equal(plan.pairs.length > 0, true)
    const groupGraph = await repository.load_material_group_graph({
      groupId: Number(group.insertId),
      limit: 30,
      depth: 2,
      typeKeys: [],
    })
    assert.ok(groupGraph.nodes.length >= 2)
    const itemIdToBackupId = new Map(itemIds.map((id) => [id, `item-${id}`]))
    const relationBackup = await loadMaterialRelationBackup(conn, itemIdToBackupId)
    await resetMaterialRelationBackupData(conn)
    await restoreMaterialRelationBackup(conn, relationBackup, {
      itemKeyToId: new Map(itemIds.map((id) => [`item-${id}`, id])),
      pendingItemCustomFields: [],
      restoredFieldSchemas: new Map(),
    })
    const restored = await repository.load_material_relations({ itemId: itemIds[0], limit: 20 })
    assert.equal(restored.length, 1)
    assert.equal(restored[0].context, '第一处引用')
    const restoredTypes = await repository.list_material_relation_types({ includeDisabled: true })
    assert.equal(restoredTypes.find((type) => type.key === 'references')?.learningRole, 'path')
    assert.equal(restoredTypes.find((type) => type.key === 'contradicts')?.learningRole, 'contradiction')
    await repository.delete_material_relation({ id: restored[0].id, expectedRevision: restored[0].revision })
    assert.equal((await repository.load_material_relations({ itemId: itemIds[0], limit: 20 })).length, 0)
  } finally {
    await conn.close()
    await rm(directory, { recursive: true, force: true })
  }
})
