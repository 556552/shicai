import assert from 'node:assert/strict'
import test from 'node:test'
import { createMaterialsRepository } from '../domain/materials.repository.mjs'

function repositoryContext(conn, overrides = {}) {
  return {
    actorLabel: () => 'test',
    appData: async () => ({ activeGroupId: 1 }),
    groupExists: async () => true,
    itemGroupId: async () => 1,
    loadMaterialSnapshots: async () => [{
      id: 7,
      groupId: 1,
      revision: 1,
      value: '素材',
      customFields: { difficulty: '困难' },
    }],
    parseJsonObject: (value) => {
      try {
        return JSON.parse(value || '{}')
      } catch {
        return {}
      }
    },
    syncMaterialGroupTags: async () => undefined,
    syncMaterialItemsTags: async () => undefined,
    uniquePositiveIds: (values) => [...new Set(values.map(Number).filter((value) => value > 0))],
    withConfiguredConn: async (handler) => handler(conn),
    writeDataVersion: async () => undefined,
    writeOperationJournal: async () => undefined,
    ...overrides,
  }
}

test('custom field updates use request ids to make retries idempotent', async () => {
  let storedRequest = null
  let updateCount = 0
  let revision = 1
  const conn = {
    beginTransaction: async () => undefined,
    commit: async () => undefined,
    rollback: async () => undefined,
    execute: async (sql, params) => {
      if (sql.includes('SELECT field_schema_json')) {
        return [[{ field_schema_json: JSON.stringify({ fields: [{ id: 'difficulty', name: '难度', type: 'text' }] }) }], []]
      }
      if (sql.includes('INSERT IGNORE INTO mutation_requests')) {
        if (storedRequest) return [{ affectedRows: 0 }, []]
        storedRequest = { commandName: params[1], requestHash: params[2] }
        return [{ affectedRows: 1 }, []]
      }
      if (sql.includes('SELECT command_name, request_hash FROM mutation_requests')) {
        return [[{ command_name: storedRequest.commandName, request_hash: storedRequest.requestHash }], []]
      }
      if (sql.includes('UPDATE material_items')) {
        updateCount += 1
        revision += 1
        return [{ affectedRows: 1 }, []]
      }
      throw new Error(`unexpected execute: ${sql}`)
    },
    query: async (sql) => {
      if (sql.includes('DELETE FROM mutation_requests')) return [{ affectedRows: 0 }, []]
      throw new Error(`unexpected query: ${sql}`)
    },
  }
  const commands = createMaterialsRepository(repositoryContext(conn, {
    loadMaterialSnapshots: async () => [{
      id: 7,
      groupId: 1,
      revision,
      value: '素材',
      customFields: { difficulty: '困难' },
    }],
  }))
  const payload = {
    id: 7,
    customFields: { difficulty: '困难' },
    expectedRevision: 1,
    requestId: 'request-0001',
  }

  await commands.update_item_custom_fields(payload, {})
  const retried = await commands.update_item_custom_fields(payload, {})

  assert.equal(updateCount, 1)
  assert.equal(retried.revision, 2)
})

test('moving items applies the source-group predicate before field remapping', async () => {
  const updatedItemIds = []
  const conn = {
    beginTransaction: async () => undefined,
    commit: async () => undefined,
    rollback: async () => undefined,
    execute: async (sql) => {
      if (sql.includes('SELECT field_schema_json')) return [[{ field_schema_json: '{"fields":[]}' }], []]
      if (sql.includes('UPDATE material_groups SET field_schema_json')) return [{ affectedRows: 1 }, []]
      if (sql.includes('DELETE FROM material_custom_field_index_state')) return [{ affectedRows: 0 }, []]
      throw new Error(`unexpected execute: ${sql}`)
    },
    query: async (sql, params) => {
      if (sql.includes('material_hierarchy_write_ancestors')) {
        return [[{ id: 2, parent_group_id: null, content_mode: 'direct', archived: 0, deleted_at: null }], []]
      }
      if (sql.includes('SELECT id, group_id')) {
        assert.match(sql, /AND group_id = \?/)
        assert.deepEqual(params, [10, 20, 1])
        return [[{ id: 10, group_id: 1 }], []]
      }
      if (sql.includes('UPDATE material_items')) {
        updatedItemIds.push(...params.slice(1))
        return [{ affectedRows: 1 }, []]
      }
      throw new Error(`unexpected query: ${sql}`)
    },
  }
  const commands = createMaterialsRepository(repositoryContext(conn))

  const receipt = await commands.move_items({ ids: [10, 20], groupId: 1, targetGroupId: 2 }, {})

  assert.deepEqual(updatedItemIds, [10])
  assert.equal(receipt.movedCount, 1)
  assert.equal(receipt.targetGroupId, 2)
})
