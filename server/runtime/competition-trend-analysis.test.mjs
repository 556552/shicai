import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeCompetitionTrend } from '../../shared/competitionTrend.mjs'

function point(round, score, rank, patch = {}) {
  return { runId: round, round, title: `第${round}轮`, createdAt: '2026-10-24T00:00:00.000Z',
    userTotal: score, userRank: rank, rankInterval: [rank, rank], maxTotal: 100, exact: true, populationSize: 60, sampleSize: 59,
    sections: [{ id: 'a', name: '甲部分', score: score / 2, maxScore: 50 }],
    opponent: { id: 'opponent-1', name: '固定对手', gender: '女', age: 18, occupation: '学生', total: 90, rank: 2, sectionScores: { a: 40 } }, ...patch }
}

test('trend statistics deduplicate corrections and describe observed variation without changing snapshots', () => {
  const rounds = [point(3, 80, 8), point(1, 60, 20), point(2, 65, 18), point(2, 70, 12, { runId: 4 })]
  const original = JSON.stringify(rounds)
  const { points, user, opponent } = analyzeCompetitionTrend(rounds)
  assert.deepEqual(points.map((item) => [item.round, item.userScore]), [[1, 60], [2, 70], [3, 80]])
  assert.equal(user.count, 3)
  assert.equal(user.netChange, 20)
  assert.equal(user.rankGain, 12)
  assert.equal(user.mean, 70)
  assert.equal(user.scoreStdDev, 8.164966)
  assert.equal(user.range, 20)
  assert.equal(user.averageAbsoluteChange, 10)
  assert.equal(user.improvedIntervals, 2)
  assert.equal(opponent.scoreStdDev, 0)
  assert.equal(opponent.unchangedIntervals, 2)
  assert.equal(JSON.stringify(rounds), original)
})

test('paged baseline and deleted gaps keep cumulative progress separate from window stability', () => {
  const { user } = analyzeCompetitionTrend([point(5, 80, 10), point(3, 70, 20)], '', point(1, 50, 30))
  assert.equal(user.baselineRound, 1)
  assert.equal(user.netChange, 30)
  assert.equal(user.rankGain, 20)
  assert.equal(user.count, 2)
  assert.equal(user.mean, 75)
  assert.equal(user.scoreStdDev, 5)
  assert.equal(user.adjacentIntervals, 0)
  assert.equal(user.averageAbsoluteChange, null)
})

test('section scores retain total ranks and one round cannot establish a stability estimate', () => {
  const { points, user } = analyzeCompetitionTrend([point(2, 70, 12)], 'a')
  assert.equal(points[0].maxScore, 50)
  assert.equal(points[0].userScore, 35)
  assert.equal(points[0].userRank, 12)
  assert.equal(user.scoreStdDev, null)
  assert.equal(user.netChange, 0)
  assert.equal(user.baselineRound, 2)
  assert.deepEqual(analyzeCompetitionTrend([point(1, 70, 12)], 'missing').points, [])
  assert.deepEqual(analyzeCompetitionTrend([]), { points: [], user: null, opponent: null })
})

test('missing opponent observations remain gaps rather than invented zero scores', () => {
  const rounds = [point(1, 60, 30), point(2, 70, 20, { opponent: undefined }), point(3, 80, 10)]
  const analysis = analyzeCompetitionTrend(rounds)
  assert.equal(analysis.points[1].opponentScore, null)
  assert.equal(analysis.opponent.count, 2)
  assert.equal(analysis.opponent.adjacentIntervals, 0)
})