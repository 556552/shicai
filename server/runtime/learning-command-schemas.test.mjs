import assert from 'node:assert/strict'
import test from 'node:test'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'

test('learning session commands normalize the portable method contract', () => {
  const payload = validateCommandPayload('start_learning_session', {
    methodId: 'feynman',
    methodVersion: 1,
    sourceType: 'material',
    sourceId: 12,
    reviewSessionId: 8,
    sourceTitle: '测试概念',
    goal: 'understand',
    durationMinutes: 20,
    steps: [
      { key: 'explain', action: 'explain', title: '先解释', prompt: '用自己的话说明。' },
    ],
  })
  assert.equal(payload.sourceId, 12)
  assert.equal(payload.reviewSessionId, 8)
  assert.equal(payload.steps[0].action, 'explain')
  assert.throws(
    () => validateCommandPayload('start_learning_session', { ...payload, steps: [] }),
    /至少需要一个步骤/,
  )
})

test('learning attempts keep score, confidence and error classification bounded', () => {
  const payload = validateCommandPayload('advance_learning_session', {
    sessionId: 3,
    stepKey: 'answer',
    actionType: 'answer',
    response: '我的回答',
    score: 0.5,
    confidence: 3,
    usedHint: false,
    errorType: 'concept',
    durationMs: 1_200,
    feedback: {},
    nextStep: 1,
    completed: false,
  })
  assert.equal(payload.score, 0.5)
  assert.equal(payload.confidence, 3)
  assert.throws(
    () => validateCommandPayload('advance_learning_session', { ...payload, score: 1.2 }),
    /0-1/,
  )
})

test('learning source lookup is scoped to a valid session', () => {
  assert.deepEqual(validateCommandPayload('load_learning_source', { sessionId: '7' }), { sessionId: 7 })
  assert.throws(
    () => validateCommandPayload('load_learning_source', { sessionId: 0 }),
    /学习会话 ID/,
  )
})
