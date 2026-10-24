import assert from 'node:assert/strict'
import test from 'node:test'
import { validateCommandPayload, commandHasSharedSchema } from '../../shared/commandSchemas.mjs'
import { READ_COMMAND_NAMES, RETRYABLE_COMMAND_NAMES } from '../../shared/commandMetadata.mjs'
import { changeResourcesForCommand } from './change-events.mjs'

test('competition envelopes validate identifiers and preserve input for authoritative domain validation', () => {
  const input = { title: '分部成绩', sections: [] }
  assert.deepEqual(validateCommandPayload('create_competition_run', { requestId: 'request-123', input }), { requestId: 'request-123', input })
  for (const requestId of ['', 'short', 'x'.repeat(121), 'request with spaces']) {
    assert.throws(() => validateCommandPayload('create_competition_run', { requestId, input }))
  }
  for (const value of [null, [], '成绩']) {
    assert.throws(() => validateCommandPayload('create_competition_run', { requestId: 'request-123', input: value }))
  }
  for (const command of ['get_competition_run', 'delete_competition_run']) {
    assert.deepEqual(validateCommandPayload(command, { id: 12 }), { id: 12 })
    for (const id of [undefined, null, '', false, [], [1], {}, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      assert.throws(() => validateCommandPayload(command, { id }))
    }
  }
})

test('round commands validate source, idempotency and time without loading the evolution engine into startup', () => {
  const input = { title: '下一轮成绩' }
  const requestId = 'round-request-123'
  assert.deepEqual(validateCommandPayload('advance_competition_round', { previousRunId: 1, requestId, input }), {
    previousRunId: 1, requestId, input, intervalDays: 7,
  })
  assert.deepEqual(validateCommandPayload('compare_competition_run', { sourceRunId: 2, requestId, input }), { sourceRunId: 2, requestId, input })
  assert.deepEqual(validateCommandPayload('load_competition_cohort', { runId: 2 }), { runId: 2 })
  for (const intervalDays of [0, 366, 1.5, null, [], false]) {
    assert.throws(() => validateCommandPayload('advance_competition_round', { previousRunId: 1, requestId, input, intervalDays }))
  }
  for (const command of ['advance_competition_round', 'compare_competition_run']) {
    assert.throws(() => validateCommandPayload(command, { previousRunId: 1, sourceRunId: 1, requestId: 'bad', input }))
    assert.equal(READ_COMMAND_NAMES.includes(command), false)
    assert.ok(changeResourcesForCommand(command).some((resource) => resource.name === 'competition'))
    assert.equal(RETRYABLE_COMMAND_NAMES.includes(command), true)
  }
  assert.equal(READ_COMMAND_NAMES.includes('load_competition_cohort'), true)
})

test('competition history uses bounded keyset pagination without coercing malformed integers', () => {
  assert.deepEqual(validateCommandPayload('list_competition_runs', {}), { limit: 20 })
  assert.deepEqual(validateCommandPayload('list_competition_runs', { limit: 50, beforeId: 8 }), { limit: 50, beforeId: 8 })
  for (const query of [{ limit: 51 }, { limit: 1.5 }, { limit: null }, { beforeId: 0 }, { beforeId: false }]) {
    assert.throws(() => validateCommandPayload('list_competition_runs', query))
  }
})

test('competition trends are bounded read queries with validated opponent and round cursors', () => {
  assert.deepEqual(validateCommandPayload('load_competition_trend', { runId: 2 }), { runId: 2, limit: 30 })
  assert.deepEqual(validateCommandPayload('load_competition_trend', { runId: 2, opponentId: 'opponent-12', limit: 50, beforeRound: 4 }),
    { runId: 2, opponentId: 'opponent-12', limit: 50, beforeRound: 4 })
  for (const patch of [{ runId: false }, { limit: 51 }, { beforeRound: null }, { beforeRound: 0 }, { opponentId: '' }, { opponentId: 'path[0]' }]) {
    assert.throws(() => validateCommandPayload('load_competition_trend', { runId: 2, ...patch }))
  }
  assert.equal(READ_COMMAND_NAMES.includes('load_competition_trend'), true)
  assert.equal(RETRYABLE_COMMAND_NAMES.includes('load_competition_trend'), true)
  assert.deepEqual(changeResourcesForCommand('load_competition_trend'), [])
})

test('competition writes invalidate their domain without refreshing unrelated learning data', () => {
  for (const command of ['create_competition_run', 'list_competition_runs', 'get_competition_run', 'delete_competition_run']) {
    assert.equal(commandHasSharedSchema(command), true)
  }
  for (const command of ['get_competition_run', 'list_competition_runs']) {
    assert.equal(READ_COMMAND_NAMES.includes(command), true)
    assert.equal(RETRYABLE_COMMAND_NAMES.includes(command), true)
    assert.deepEqual(changeResourcesForCommand(command), [])
  }
  for (const command of ['create_competition_run', 'delete_competition_run']) {
    assert.equal(READ_COMMAND_NAMES.includes(command), false)
    assert.deepEqual(changeResourcesForCommand(command).map((resource) => resource.name), ['competition', 'analytics'])
  }
  assert.equal(RETRYABLE_COMMAND_NAMES.includes('create_competition_run'), true)
  assert.ok(changeResourcesForCommand('restore_backup').some((resource) => resource.name === 'competition'))
})