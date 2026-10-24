import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { DEFAULT_COMPETITION_INPUT, generateCompetition } from '../../shared/competition.mjs'
import {
  advanceCompetition, describeEvolutionEvent, normalizeEvolutionConfig, normalizeRoundInput,
} from '../../shared/competitionEvolution.mjs'

function baseline(patch = {}) {
  const input = structuredClone(DEFAULT_COMPETITION_INPUT)
  return generateCompetition({ ...input, ...patch, population: { ...input.population, ...patch.population } })
}

function advance(previous, config, extra = {}) {
  return advanceCompetition(previous, previous.input, {
    cohortId: 'test-cohort', round: (previous.evolution?.round ?? 1) + 1,
    config, intervalDays: 7, ...extra,
  })
}

function performance(report) {
  return [...report.opponents].sort((left, right) => left.id.localeCompare(right.id)).map(({ id, name, gender, age, occupation, total, sectionScores, evolution }) => ({
    id, name, gender, age, occupation, total, sectionScores,
    state: evolution.state, events: evolution.events, components: evolution.components, delta: evolution.delta,
  }))
}

test('continuous rounds freeze identities, preserve old reports and reproduce independently of user scores', () => {
  const previous = baseline()
  const original = structuredClone(previous)
  const next = advance(previous)
  assert.deepEqual(previous, original)
  assert.deepEqual(next, advance(previous))
  assert.equal(next.evolution.round, 2)
  assert.equal(next.modelVersion, 'competition-evolution-v1')
  const improvedInput = { ...previous.input, title: '我的新成绩', sections: previous.input.sections.map((section) => ({ ...section, score: section.maxScore })) }
  const improved = advanceCompetition(previous, improvedInput, { cohortId: 'test-cohort', round: 2 })
  assert.deepEqual(performance(improved), performance(next))
  assert.ok(improved.userRank <= next.userRank)
  const byId = new Map(previous.opponents.map((opponent) => [opponent.id, opponent]))
  for (const opponent of next.opponents) {
    const old = byId.get(opponent.id)
    assert.deepEqual([opponent.name, opponent.gender, opponent.age, opponent.occupation], [old.name, old.gender, old.age, old.occupation])
    assert.equal(opponent.evolution.previousTotal, old.total)
    assert.equal(opponent.evolution.rankDelta, old.rank - opponent.rank)
  }
  const third = advance(next)
  assert.equal(third.evolution.round, 3)
  assert.deepEqual(third.opponents.map((opponent) => opponent.id).sort(), previous.opponents.map((opponent) => opponent.id).sort())
})

test('no event and no ordinary fluctuation leave a baseline cohort unchanged', () => {
  const previous = baseline()
  const next = advance(previous, { eventProbability: 0, noiseRate: 0 })
  assert.equal(next.evolution.summary.unchanged, previous.opponents.length)
  assert.equal(next.evolution.summary.events, 0)
  assert.ok(next.opponents.every((opponent) => opponent.evolution.delta === 0 && opponent.evolution.events.length === 0))
})

test('events cause actual quantized changes and their contributions exactly explain each score delta', () => {
  const previous = baseline({ sections: [
    { id: 'a', name: '小数甲', maxScore: 1.5, score: 0.5, step: 0.1 },
    { id: 'b', name: '小数乙', maxScore: 10, score: 5, step: 0.5 },
  ] })
  const next = advance(previous, { eventProbability: 1, positiveRatio: 1, longTermRatio: 1, minImpactRate: 0.1, maxImpactRate: 0.1, noiseRate: 0, retention: 1 })
  assert.equal(next.evolution.summary.events, next.opponents.length)
  assert.ok(next.evolution.summary.improved > 0)
  for (const opponent of next.opponents) {
    const change = opponent.evolution
    assert.equal(change.events[0].code, 'practice')
    assert.ok(change.events[0].impact >= 0)
    assert.equal(change.events[0].impact, change.components.event)
    assert.equal(Math.round((change.components.carry + change.components.event + change.components.noise) * 1000), Math.round(change.delta * 1000))
    assert.equal(Math.round(Object.values(change.sectionDeltas).reduce((sum, value) => sum + value, 0) * 1000), Math.round(change.delta * 1000))
    assert.equal(change.components.carry, 0)
    assert.equal(change.components.noise, 0)
    for (const [index, section] of next.input.sections.entries()) {
      const units = Math.round(opponent.sectionScores[section.id] * 1000)
      assert.equal(units % Math.round(section.step * 1000), 0)
      assert.equal(units, change.state.baseline[index] + change.state.growth[index] + change.state.temporary[index])
    }
    assert.ok(describeEvolutionEvent(change.events[0]).includes('本轮实际'))
  }
})

test('temporary effects expire before the next event and are visible as carry recovery', () => {
  const config = { eventProbability: 1, positiveRatio: 1, longTermRatio: 0, minImpactRate: 0.05, maxImpactRate: 0.05, noiseRate: 0, retention: 1 }
  const second = advance(baseline(), config)
  const third = advance(second)
  const old = new Map(second.opponents.map((opponent) => [opponent.id, opponent]))
  for (const opponent of third.opponents) {
    const previous = old.get(opponent.id)
    assert.equal(Math.round(opponent.evolution.components.carry * 1000), (-previous.evolution.state.temporary.reduce((sum, value) => sum + value, 0)) || 0)
    assert.equal(opponent.evolution.events[0].term, 'temporary')
  }
})

test('full and zero scores show clipped event impact as zero and never exceed legal boundaries', () => {
  for (const positive of [true, false]) {
    const previous = baseline({ totalOnly: true,
      sections: [{ id: 'total', name: '总分', maxScore: 100, score: 70, step: 1 }],
      population: { meanRate: positive ? 1 : 0, spread: 0, volatility: 0 },
    })
    const next = advance(previous, { eventProbability: 1, positiveRatio: positive ? 1 : 0, longTermRatio: 1, minImpactRate: 0.1, maxImpactRate: 0.1, noiseRate: 0 })
    assert.ok(next.opponents.every((opponent) => opponent.total === (positive ? 100 : 0)
      && opponent.evolution.delta === 0 && opponent.evolution.events[0].impact === 0))
    assert.deepEqual(next.sections, [])
  }
})

test('sustained gains stay bounded over many rounds and interval lengths', () => {
  const config = { eventProbability: 1, positiveRatio: 1, longTermRatio: 1, minImpactRate: 0.15, maxImpactRate: 0.15, noiseRate: 0, retention: 1 }
  let report = baseline()
  for (let round = 2; round <= 20; round++) report = advance(report, config, { intervalDays: 365 })
  for (const opponent of report.opponents) {
    for (const [index, section] of report.input.sections.entries()) {
      assert.ok(opponent.evolution.state.growth[index] <= section.maxScore * 1000 * 0.2)
      assert.ok(opponent.sectionScores[section.id] <= section.maxScore)
    }
  }
})

test('new evolution preserves 5000 unique identities within the existing snapshot capacity', () => {
  const previous = baseline({ population: { size: 5001 } })
  const next = advance(previous)
  assert.equal(next.opponents.length, 5000)
  assert.equal(new Set(next.opponents.map((opponent) => opponent.name)).size, 5000)
  assert.ok(Buffer.byteLength(JSON.stringify(next)) < 4 * 1024 * 1024)
  assert.equal(Object.values(next.evolution.summary).slice(0, 3).reduce((sum, value) => sum + value, 0), 5000)
})

test('a full round can use 5000 distinct reasons even when all events share one category', () => {
  const previous = baseline({ population: { size: 5001 } })
  const next = advance(previous, { eventProbability: 1, positiveRatio: 1, longTermRatio: 1 })
  const events = next.opponents.flatMap((opponent) => opponent.evolution.events)
  assert.equal(next.evolution.eventCatalogVersion, 2)
  assert.equal(events.length, 5000)
  assert.ok(events.every((event) => event.code === 'practice'))
  assert.equal(new Set(events.map((event) => event.reasonId)).size, 5000)
  assert.equal(new Set(events.map((event) => describeEvolutionEvent(event, 2).split('（')[0])).size, 5000)
  assert.deepEqual(next, advance(previous, { eventProbability: 1, positiveRatio: 1, longTermRatio: 1 }))
  assert.ok(Buffer.byteLength(JSON.stringify(next)) < 4 * 1024 * 1024)
})

test('expanded reasons preserve the existing event and score random sequences', () => {
  const previous = baseline({ seed: 'reason-score-regression' })
  const next = advance(previous, undefined, { cohortId: 'reason-regression' })
  const scores = next.opponents.map((person) => [person.id, person.total, person.sectionScores,
    person.evolution.state, person.evolution.components, person.evolution.events.map((event) => ({
      code: event.code, sectionId: event.sectionId, term: event.term, impact: event.impact,
    }))])
  // 中文注释：词库扩充前记录的同种子结果，文案随机抽取不能改变事件概率或计分。
  assert.equal(createHash('sha256').update(JSON.stringify(scores)).digest('hex'), '00013937590e6ed5b5e80886ac9e2e44f7e8d382e616425584f03578332e8767')
  const legacy = { code: 'focused', sectionId: 'a', term: 'temporary', impact: 0 }
  assert.equal(describeEvolutionEvent(legacy, 1), '本轮注意力状态较好（本轮临时影响，本轮实际0 分）')
})

test('incompatible input, invalid state, changed rules and out-of-order rounds are rejected', () => {
  const previous = baseline()
  for (const patch of [
    { seed: 'another-person-world' }, { population: { ...previous.input.population, size: 80 } },
    { sections: previous.input.sections.map((section) => ({ ...section, name: '不同试卷结构' })) },
  ]) assert.throws(() => normalizeRoundInput(previous, { ...previous.input, ...patch }), /保留/)
  for (const options of [{ round: 1 }, { round: 3 }, { cohortId: '' }, { intervalDays: 0 }, { intervalDays: 1.5 }]) {
    assert.throws(() => advance(previous, undefined, options))
  }
  const second = advance(previous)
  assert.throws(() => advance(second, { eventProbability: 0 }), /固定/)
  assert.throws(() => advance(second, undefined, { cohortId: 'another-cohort' }), /群体/)
  const invalid = structuredClone(second)
  invalid.opponents[0].evolution.state.baseline[0] += 1
  assert.throws(() => advance(invalid), /不一致/)
  assert.throws(() => advance({ ...previous, modelVersion: 'future' }), /不正确/)
  for (const config of [{ eventProbability: null }, { mode: 'other' }, { minImpactRate: 0.1, maxImpactRate: 0.01 }, { noiseRate: 0.16 }]) assert.throws(() => normalizeEvolutionConfig(config))
})