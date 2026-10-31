import assert from 'node:assert/strict'
import test from 'node:test'
import { READ_COMMAND_NAMES, RETRYABLE_COMMAND_NAMES } from '../../shared/commandMetadata.mjs'
import { commandHasSharedSchema, validateCommandPayload } from '../../shared/commandSchemas.mjs'
import { commandAllowedInReadOnly } from './access.mjs'
import { changeResourcesForCommand } from './change-events.mjs'

test('relation suggestions and health checks are read-only and safely retryable', () => {
  for (const command of ['load_material_relation_suggestions', 'load_material_relation_health']) {
    assert.equal(commandHasSharedSchema(command), true)
    assert.equal(commandAllowedInReadOnly(command), true)
    assert.ok(READ_COMMAND_NAMES.includes(command))
    assert.ok(RETRYABLE_COMMAND_NAMES.includes(command))
    assert.deepEqual(changeResourcesForCommand(command), [])
  }
})

test('accepting a suggestion retains the existing relation write permission and invalidation', () => {
  assert.equal(commandAllowedInReadOnly('save_material_relation'), false)
  assert.ok(changeResourcesForCommand('save_material_relation').some((resource) => resource.name === 'material-graph'))
  // 建议只提供素材和依据，真正写入必须显式提供用户选择的类型与两个端点。
  assert.throws(() => validateCommandPayload('save_material_relation', { itemId: 1, suggestionId: 2 }))
  const payload = validateCommandPayload('save_material_relation', {
    sourceItemId: 2, targetItemId: 1, typeKey: 'references', context: '用户确认', requestId: 'relation-confirm-001',
  })
  assert.equal(payload.sourceItemId, 2)
  assert.equal(payload.targetItemId, 1)
  assert.equal(payload.typeKey, 'references')
  assert.equal(payload.context, '用户确认')
  assert.equal(payload.requestId, 'relation-confirm-001')
})