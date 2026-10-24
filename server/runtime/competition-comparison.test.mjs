import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_COMPETITION_INPUT, generateCompetition } from '../../shared/competition.mjs'
import { advanceCompetition } from '../../shared/competitionEvolution.mjs'
import { compareCompetitionReport } from '../../shared/competitionComparison.mjs'

test('fixed comparison changes ranks without rerolling people, grades, events or persistent state', () => {
  const baseline = generateCompetition(DEFAULT_COMPETITION_INPUT)
  const second = advanceCompetition(baseline, baseline.input, { cohortId: 'comparison-fixture', round: 2 })
  const original = JSON.stringify(second)
  const input = { ...second.input, title: '修正本轮成绩', sections: second.input.sections.map((section) => ({ ...section, score: section.maxScore })) }
  const comparison = compareCompetitionReport(second, input)
  assert.equal(comparison.evolution.round, 2)
  assert.equal(comparison.evolution.cohortId, second.evolution.cohortId)
  assert.equal(comparison.evolution.userDelta, comparison.userTotal - second.evolution.previousUserTotal)
  const previous = new Map(second.opponents.map((opponent) => [opponent.id, opponent]))
  for (const opponent of comparison.opponents) {
    const saved = previous.get(opponent.id)
    assert.equal(opponent.total, saved.total)
    assert.equal(opponent.name, saved.name)
    assert.deepEqual(opponent.sectionScores, saved.sectionScores)
    assert.deepEqual(opponent.evolution.state, saved.evolution.state)
    assert.deepEqual(opponent.evolution.events, saved.evolution.events)
    assert.deepEqual(opponent.evolution.components, saved.evolution.components)
    assert.equal(opponent.evolution.rankDelta, saved.evolution.previousRank - opponent.rank)
  }
  assert.equal(JSON.stringify(second), original)
  assert.throws(() => compareCompetitionReport(second, { ...input, seed: 'changed-people' }), /保留/)
})

test('standalone comparisons preserve the complete or sampled basis without inventing an earlier round', () => {
  const baseline = generateCompetition(DEFAULT_COMPETITION_INPUT)
  const comparison = compareCompetitionReport(baseline, baseline.input)
  assert.equal(comparison.evolution, undefined)
  assert.equal(comparison.exact, baseline.exact)
  assert.deepEqual(comparison.opponents, baseline.opponents)
})