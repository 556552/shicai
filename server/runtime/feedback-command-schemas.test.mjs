import assert from 'node:assert/strict'
import test from 'node:test'
import { FEEDBACK_COMMAND_PAYLOAD_SCHEMAS } from '../../shared/feedbackCommandSchemas.mjs'

function watchAction(occurredAt) {
  return {
    context: 'work',
    id: 'watch-action-1',
    kind: 'signal',
    loopId: 'loop-1',
    occurredAt,
    value: 'blocked',
  }
}

test('feedback schemas reject invalid or implausibly future device timestamps', () => {
  const schema = FEEDBACK_COMMAND_PAYLOAD_SCHEMAS.sync_feedback_watch_actions
  assert.throws(() => schema({ actions: [watchAction('not-a-date')] }), /时间不正确/)
  assert.throws(() => schema({
    actions: [watchAction(new Date(Date.now() + 25 * 60 * 60 * 1_000).toISOString())],
  }), /设备时钟偏差/)
  assert.throws(() => schema({
    actions: [],
    diagnostics: { oldestPendingAt: 'not-a-date' },
  }), /最早待同步时间不正确/)
})

test('feedback schemas accept bounded clock skew from offline devices', () => {
  const occurredAt = new Date(Date.now() + 23 * 60 * 60 * 1_000).toISOString()
  const payload = FEEDBACK_COMMAND_PAYLOAD_SCHEMAS.sync_feedback_watch_actions({
    actions: [watchAction(occurredAt)],
  })

  assert.equal(payload.actions[0].occurredAt, occurredAt)
})
