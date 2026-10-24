import assert from 'node:assert/strict'
import test from 'node:test'
import {
  COMPETITION_SAMPLE_LIMIT,
  COMPETITION_EXACT_LIMIT,
  DEFAULT_COMPETITION_INPUT,
  generateCompetition,
  normalizeCompetitionInput,
} from '../../shared/competition.mjs'
import { createSeededRandom } from '../../shared/seededRandom.mjs'
import { competitionNamePool } from '../../shared/competitionNames.mjs'

function input(patch = {}) {
  const defaults = structuredClone(DEFAULT_COMPETITION_INPUT)
  return { ...defaults, ...patch, population: { ...defaults.population, ...patch.population } }
}

function scores(report) {
  return [...report.opponents].sort((left, right) => left.id.localeCompare(right.id))
    .map(({ id, total, sectionScores }) => ({ id, total, sectionScores }))
}

test('competition freezes deterministic results and does not mutate input', () => {
  const source = input()
  const snapshot = structuredClone(source)
  const first = generateCompetition(source)
  assert.deepEqual(first, generateCompetition(source))
  assert.deepEqual(source, snapshot)
  assert.equal(first.populationSize, 60)
  assert.equal(first.sampleSize, 59)
  assert.equal(first.opponents.length, 59)
  assert.equal(first.userTotal, 70)
  assert.equal(first.maxTotal, 100)
  assert.equal(first.exact, true)
  assert.equal(first.rankBasis, 'population')
})

test('user score and identity configuration cannot change the cohort performance', () => {
  const baseline = generateCompetition(input())
  const improved = generateCompetition(input({
    title: '改名与提分',
    sections: DEFAULT_COMPETITION_INPUT.sections.map((section) => ({ ...section, score: section.maxScore })),
    population: { ageMin: 40, ageMax: 60, femaleRatio: 1, occupations: ['教师'], surnames: ['张'], givenNames: ['测试'] },
  }))
  assert.deepEqual(scores(baseline), scores(improved))
  assert.ok(improved.userRank <= baseline.userRank)
  assert.ok(improved.opponents.every((opponent) => opponent.gender === '女'
    && opponent.name === '张测试' && opponent.age >= 40 && opponent.age <= 60 && opponent.occupation === '教师'))
  const renamed = generateCompetition(input({
    sections: DEFAULT_COMPETITION_INPUT.sections.map((section) => ({ ...section, name: `更名 ${section.name}` })),
  }))
  assert.deepEqual(scores(baseline), scores(renamed))
})

test('section streams survive reordering and adding identity fields', () => {
  const baseline = generateCompetition(input())
  const reordered = generateCompetition(input({ sections: [...DEFAULT_COMPETITION_INPUT.sections].reverse() }))
  assert.deepEqual(scores(baseline), scores(reordered))
  const changedSeed = generateCompetition(input({ seed: 'another-cohort' }))
  assert.notDeepEqual(scores(baseline), scores(changedSeed))
})

test('expanded default names support 5000 distinct opponents with deterministic names and complete ranks', () => {
  const source = input({ seed: 'five-thousand-names', population: { size: 5_001 } })
  assert.equal(competitionNamePool(source.population).length, 16_000)
  const report = generateCompetition(source)
  assert.equal(report.exact, true)
  assert.equal(report.sampleSize, 5_000)
  assert.equal(new Set(report.opponents.map((opponent) => opponent.name)).size, 5_000)
  assert.deepEqual(report.rankInterval, [report.userRank, report.userRank])
  assert.deepEqual(generateCompetition(source), report)
  const small = generateCompetition({ ...source, population: { ...source.population, size: 60 } })
  const people = new Map(report.opponents.map((opponent) => [opponent.id, opponent]))
  for (const opponent of small.opponents) {
    assert.equal(opponent.name, people.get(opponent.id).name)
    assert.equal(opponent.total, people.get(opponent.id).total)
  }
  const larger = generateCompetition(input({ population: { size: COMPETITION_EXACT_LIMIT + 1 } }))
  assert.equal(larger.exact, false)
  assert.equal(larger.sampleSize, COMPETITION_SAMPLE_LIMIT)
})

test('custom composite names are deduplicated as full names and reused only after the pool is exhausted', () => {
  const source = input({ population: { size: 4, surnames: ['欧', '欧阳'], givenNames: ['阳宁', '宁'] } })
  assert.equal(competitionNamePool(source.population).length, 3)
  const complete = generateCompetition(source)
  assert.equal(new Set(complete.opponents.map((opponent) => opponent.name)).size, 3)
  const exhausted = generateCompetition({ ...source, population: { ...source.population, size: 8 } })
  assert.equal(exhausted.opponents.length, 7)
  assert.equal(new Set(exhausted.opponents.map((opponent) => opponent.name)).size, 3)
})

test('quantized fractional scores sum as integer units and retain valid bounds', () => {
  const report = generateCompetition(input({
    sections: [
      { id: 'a', name: '小数甲', maxScore: 0.3, score: 0.1, step: 0.1 },
      { id: 'b', name: '小数乙', maxScore: 1.5, score: 0.2, step: 0.1 },
      { id: 'c', name: '小数丙', maxScore: 2.5, score: 1.5, step: 0.5 },
    ],
    population: { spread: 1, volatility: 1 },
  }))
  assert.equal(report.userTotal, 1.8)
  assert.equal(report.maxTotal, 4.3)
  for (const opponent of report.opponents) {
    let sum = 0
    for (const section of report.input.sections) {
      const score = opponent.sectionScores[section.id]
      assert.ok(score >= 0 && score <= section.maxScore)
      assert.equal(Math.round(score * 1_000) % Math.round(section.step * 1_000), 0)
      sum += Math.round(score * 1_000)
    }
    assert.equal(opponent.total, sum / 1_000)
  }
})

test('competition ranking handles ties, zero and full score without forcing a target place', () => {
  const population = { meanRate: 0, spread: 0, volatility: 0, size: 8 }
  const tied = generateCompetition(input({
    totalOnly: true,
    sections: [{ id: 'total', name: '总分', maxScore: 100, score: 0, step: 1 }], population,
  }))
  assert.equal(tied.userRank, 1)
  assert.equal(tied.ties, 7)
  assert.equal(tied.percentile, 0)
  assert.deepEqual(tied.sections, [])
  assert.ok(tied.opponents.every((opponent) => opponent.rank === 1 && opponent.total === 0))
  const full = generateCompetition(input({
    totalOnly: true,
    sections: [{ id: 'total', name: '总分', maxScore: 100, score: 100, step: 1 }], population,
  }))
  assert.equal(full.userRank, 1)
  assert.equal(full.ties, 0)
  assert.equal(full.percentile, 100)
  assert.ok(full.opponents.every((opponent) => opponent.rank === 2))
  const behind = generateCompetition(input({
    totalOnly: true,
    sections: [{ id: 'total', name: '总分', maxScore: 100, score: 0, step: 1 }],
    population: { ...population, meanRate: 1 },
  }))
  assert.equal(behind.userRank, 8)
  assert.ok(behind.opponents.every((opponent) => opponent.rank === 1 && opponent.total === 100))
})

test('large populations keep bounded representative samples and explicit uncertainty', () => {
  const report = generateCompetition(input({ population: { size: 100_000_000 } }))
  assert.equal(report.exact, false)
  assert.equal(report.rankBasis, 'sample')
  assert.equal(report.sampleSize, COMPETITION_SAMPLE_LIMIT)
  assert.equal(report.opponents.length, COMPETITION_SAMPLE_LIMIT)
  assert.ok(report.userRank >= report.rankInterval[0] && report.userRank <= report.rankInterval[1])
  assert.ok(report.rankInterval[1] > report.rankInterval[0])
  assert.ok(report.opponents.every((opponent) => opponent.rank <= report.sampleSize + 1))
  const improved = generateCompetition(input({
    population: { size: 100_000_000 },
    sections: DEFAULT_COMPETITION_INPUT.sections.map((section) => ({ ...section, score: section.maxScore })),
  }))
  assert.ok(improved.userRank <= report.userRank)
})

test('validation rejects missing/blank scores, inconsistent units and unbounded payloads', () => {
  for (const score of ['', null, undefined, NaN, Infinity, -1, 101, true]) {
    assert.throws(() => normalizeCompetitionInput(input({ sections: [{ id: 'a', name: '甲', maxScore: 100, step: 1, score }] })))
  }
  for (const patch of [
    { seed: '' },
    { sections: [] },
    { sections: Array.from({ length: 17 }, (_, index) => ({ id: `s${index}`, name: '甲', maxScore: 1, step: 1, score: 1 })) },
    { sections: [{ id: '__proto__', name: '甲', maxScore: 1, step: 1, score: 1 }] },
    { sections: [{ id: 'a', name: '甲', maxScore: 1, step: 0.3, score: 0.3 }] },
    { sections: [{ id: 'a', name: '甲', maxScore: 1, step: 0.0001, score: 0 }] },
    { sections: [{ id: 'a', name: '甲', maxScore: 1, step: 0.1, score: 0.25 }] },
    { totalOnly: true },
    { population: { size: 1 } },
    { population: { size: 100_000_001 } },
    { population: { size: 2.5 } },
    { population: { meanRate: 1.01 } },
    { population: { ageMin: 20, ageMax: 10 } },
    { population: { occupations: [] } },
    { population: { givenNames: Array(201).fill('测试') } },
  ]) assert.throws(() => normalizeCompetitionInput(input(patch)))
  const duplicate = input()
  duplicate.sections[1].id = duplicate.sections[0].id
  assert.throws(() => normalizeCompetitionInput(duplicate))
})

test('single-opponent cohorts and extreme settings retain finite diagnostics', () => {
  const report = generateCompetition(input({ population: { size: 2, meanRate: 0, spread: 0, volatility: 0 } }))
  assert.equal(report.sampleSize, 1)
  assert.equal(report.userRank, 1)
  assert.ok(report.sections.every((section) => Number.isFinite(section.peerMean)
    && Number.isFinite(section.mean) && section.recoverableScore >= 0))
})

test('configured center, spread, correlation and exam noise shape the independent cohort', () => {
  const sections = [
    { id: 'a', name: '甲', maxScore: 1_000, score: 500, step: 1 },
    { id: 'b', name: '乙', maxScore: 1_000, score: 500, step: 1 },
  ]
  const population = { size: 2_000, meanRate: 0.5, spread: 0.1, correlation: 0, volatility: 0 }
  const baseline = generateCompetition(input({ sections, population }))
  const correlated = generateCompetition(input({ sections, population: { ...population, correlation: 0.9 } }))
  const higher = generateCompetition(input({ sections, population: { ...population, meanRate: 0.7 } }))
  const dispersed = generateCompetition(input({ sections, population: { ...population, spread: 0.2 } }))
  const noisy = generateCompetition(input({ sections, population: { ...population, volatility: 0.2 } }))
  function moments(report) {
    const xs = report.opponents.map((opponent) => opponent.sectionScores.a)
    const ys = report.opponents.map((opponent) => opponent.sectionScores.b)
    const xMean = xs.reduce((sum, value) => sum + value, 0) / xs.length
    const yMean = ys.reduce((sum, value) => sum + value, 0) / ys.length
    let xx = 0
    let yy = 0
    let xy = 0
    for (let index = 0; index < xs.length; index += 1) {
      xx += (xs[index] - xMean) ** 2
      yy += (ys[index] - yMean) ** 2
      xy += (xs[index] - xMean) * (ys[index] - yMean)
    }
    return { mean: xMean, deviation: Math.sqrt(xx / xs.length), correlation: xy / Math.sqrt(xx * yy) }
  }
  const base = moments(baseline)
  assert.ok(Math.abs(base.mean - 500) < 15)
  assert.ok(Math.abs(base.correlation) < 0.15)
  assert.ok(moments(correlated).correlation > 0.8)
  assert.ok(moments(higher).mean > base.mean + 180)
  assert.ok(moments(dispersed).deviation > base.deviation * 1.8)
  assert.ok(moments(noisy).deviation > base.deviation * 1.8)
})

test('shared seeded RNG preserves the original素材 engine sequence', () => {
  function legacy(seed) {
    let state = 0x811c9dc5
    for (let index = 0; index < seed.length; index += 1) {
      state ^= seed.charCodeAt(index)
      state = Math.imul(state, 0x01000193)
    }
    state ||= 0x9e3779b9
    return () => {
      state = (state + 0x6d2b79f5) | 0
      let value = Math.imul(state ^ (state >>> 15), 1 | state)
      value ^= value + Math.imul(value ^ (value >>> 7), 61 | value)
      return ((value ^ (value >>> 14)) >>> 0) / 0x100000000
    }
  }
  for (const seed of ['', '复现种子', 'a'.repeat(160), '😀', 'competition-default']) {
    const expected = legacy(seed)
    const actual = createSeededRandom(seed)
    for (let index = 0; index < 1_000; index += 1) assert.equal(actual(), expected())
  }
})