import assert from 'node:assert/strict'
import test from 'node:test'
import {
  COMPETITION_REASON_CATALOG_VERSION, COMPETITION_REASON_COUNT, COMPETITION_REASON_DIMENSIONS,
  getCompetitionReason, isCompetitionReason,
} from '../../shared/competitionReasonCatalog.mjs'

test('reason catalog provides 5000 stable distinct contexts for each compatible event type', () => {
  assert.equal(COMPETITION_REASON_CATALOG_VERSION, 2)
  assert.equal(COMPETITION_REASON_COUNT, 5000)
  assert.deepEqual(COMPETITION_REASON_DIMENSIONS, { focuses: 50, behaviors: 20, contexts: 5 })
  const all = new Set()
  for (const code of ['practice', 'review_gap', 'focused', 'distracted']) {
    const reasons = new Set()
    for (let id = 0; id < COMPETITION_REASON_COUNT; id += 1) {
      const reason = getCompetitionReason(code, id)
      assert.equal(isCompetitionReason(code, id), true)
      assert.equal(typeof reason, 'string')
      assert.ok(reason.startsWith(code === 'practice' || code === 'review_gap' ? '近期针对' : '本轮涉及'))
      assert.equal(reason, getCompetitionReason(code, id))
      // 事件在限幅或取整后可实际为零；原因不承诺一定涨分、扣分或名次变化。
      assert.doesNotMatch(reason, /涨分|扣分|得分提高|得分下降|名次上升|名次下降|必然/)
      reasons.add(reason)
      all.add(reason)
    }
    assert.equal(reasons.size, COMPETITION_REASON_COUNT)
  }
  assert.equal(all.size, 20000)
  assert.equal(getCompetitionReason('practice', 0), '近期针对题干中的限定条件，坚持先独立完成，再对照记录纠错；这类练习在间隔复习时也有延续。')
  assert.equal(getCompetitionReason('distracted', 4999), '本轮涉及作答过程中的细节衔接时，注意力短暂转向了尚未需要的信息；本轮作答收尾时注意力有所松散。')
})

test('reason catalog rejects unknown types and malformed or out-of-range identifiers', () => {
  for (const [code, id] of [
    ['unknown', 0], ['', 0], ['constructor', 0], ['__proto__', 0], [null, 0], [{}, 0],
    ['practice', -1], ['practice', 5000], ['practice', 0.1], ['practice', NaN], ['practice', Infinity],
    ['practice', '0'], ['practice', true], ['practice', null], ['practice', undefined],
  ]) {
    assert.equal(isCompetitionReason(code, id), false)
    assert.equal(getCompetitionReason(code, id), null)
  }
})