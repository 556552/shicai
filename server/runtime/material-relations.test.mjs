import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createSqliteConnection } from '../db/sqlite.mjs'
import { createRelationsRepository } from '../domain/relations.repository.mjs'
import { SCHEMA_MIGRATIONS } from './schema.mjs'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'
import {
  loadMaterialRelationBackup,
  resetMaterialRelationBackupData,
  restoreMaterialRelationBackup,
} from './material-relation-backup.mjs'

test('validates relation commands and rejects self-invalid type keys', () => {
  assert.deepEqual(
    validateCommandPayload('load_material_graph', { itemId: 3 }),
    { itemId: 3, depth: 2, limit: 160 },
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
    const migration = SCHEMA_MIGRATIONS.find((entry) => entry.name === 'material_relation_graph')
    await migration.up(conn)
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
    await repository.delete_material_relation({ id: restored[0].id, expectedRevision: restored[0].revision })
    assert.equal((await repository.load_material_relations({ itemId: itemIds[0], limit: 20 })).length, 0)
  } finally {
    await conn.close()
    await rm(directory, { recursive: true, force: true })
  }
})
