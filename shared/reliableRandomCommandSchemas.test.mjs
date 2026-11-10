import assert from 'node:assert/strict'
import test from 'node:test'
import { validateCommandPayload, commandHasSharedSchema } from './commandSchemas.mjs'
import { READ_COMMAND_NAMES, RETRYABLE_COMMAND_NAMES } from './commandMetadata.mjs'
import { changeResourcesForCommand } from '../server/runtime/change-events.mjs'

test('reliable commands have shared envelopes, safe retry metadata and read-only replay', () => {
  const reads = ['list_reliable_random_sessions', 'get_reliable_random_session', 'list_reliable_random_draws', 'replay_reliable_random_draw']
  const writes = ['create_reliable_random_session', 'draw_reliable_random', 'close_reliable_random_session']
  for (const name of [...reads, ...writes]) {
    assert.equal(commandHasSharedSchema(name), true)
    assert.equal(RETRYABLE_COMMAND_NAMES.includes(name), true)
    assert.equal(READ_COMMAND_NAMES.includes(name), reads.includes(name))
  }
  assert.deepEqual(changeResourcesForCommand('replay_reliable_random_draw'), [])
  assert.ok(changeResourcesForCommand('draw_reliable_random').some(resource => resource.name === 'reliable-random'))
  assert.deepEqual(validateCommandPayload('draw_reliable_random', { sessionId: 1, requestId: 'valid-request' }), { sessionId: 1, requestId: 'valid-request' })
  assert.throws(() => validateCommandPayload('draw_reliable_random', { sessionId: 1, requestId: 'valid-request', seed: 'fixed' }))
  assert.throws(() => validateCommandPayload('list_reliable_random_draws', { sessionId: 1, limit: 100 }))
  assert.throws(() => validateCommandPayload('get_reliable_random_session', { id: true }))
})