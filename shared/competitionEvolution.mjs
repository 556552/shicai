import { normalizeCompetitionInput, summarizeCompetition } from './competition.mjs'
import { createSeededRandom } from './seededRandom.mjs'
import { COMPETITION_REASON_CATALOG_VERSION, COMPETITION_REASON_COUNT, getCompetitionReason } from './competitionReasonCatalog.mjs'

export const COMPETITION_EVOLUTION_VERSION = 'competition-evolution-v1'
export const EVOLUTION_EVENT_CATALOG_VERSION = COMPETITION_REASON_CATALOG_VERSION
export const EVOLUTION_EVENT_CATALOG = Object.freeze({
  practice: '持续专项练习，形成较稳定的正向影响',
  review_gap: '复习间隔较长，部分掌握有所回落',
  focused: '本轮注意力状态较好',
  distracted: '本轮受到临时分心影响',
})
export const DEFAULT_EVOLUTION_CONFIG = Object.freeze({
  mode: 'stable', eventProbability: 0.55, positiveRatio: 0.5, longTermRatio: 0.45,
  minImpactRate: 0.01, maxImpactRate: 0.04, noiseRate: 0.01, retention: 0.85, significantRate: 0.04,
})
const SCALE = 1000
const MAX_GROWTH_RATE = 0.2
const MODEL_VERSIONS = new Set(['competition-factor-v1', 'competition-factor-v2', COMPETITION_EVOLUTION_VERSION])

function number(value, label, min, max, fallback) {
  const candidate = value === undefined ? fallback : value
  if ((typeof candidate !== 'number' && typeof candidate !== 'string') || candidate === '') throw new Error(`${label}必须是有效数字`)
  const result = Number(candidate)
  if (!Number.isFinite(result) || result < min || result > max) throw new Error(`${label}须在 ${min}–${max} 之间`)
  return result
}

export function normalizeEvolutionConfig(raw = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('演化配置格式不正确')
  const mode = raw.mode ?? DEFAULT_EVOLUTION_CONFIG.mode
  if (!['stable', 'growth'].includes(mode)) throw new Error('演化模式不正确')
  const result = { mode }
  for (const [key, label, maximum] of [
    ['eventProbability', '事件概率', 1], ['positiveRatio', '正向事件比例', 1],
    ['longTermRatio', '持续事件比例', 1], ['minImpactRate', '最小事件影响', 0.15],
    ['maxImpactRate', '最大事件影响', 0.15], ['noiseRate', '普通发挥波动', 0.15],
    ['retention', '长期影响保留率', 1], ['significantRate', '显著变化阈值', 1],
  ]) result[key] = number(raw[key], label, 0, maximum,
    key === 'positiveRatio' && mode === 'growth' ? 0.65 : DEFAULT_EVOLUTION_CONFIG[key])
  if (result.minImpactRate > result.maxImpactRate) throw new Error('最小事件影响不能大于最大事件影响')
  return result
}

export function describeEvolutionEvent(event, catalogVersion = event.reasonId === undefined ? 1 : EVOLUTION_EVENT_CATALOG_VERSION) {
  const label = (catalogVersion === 1 ? EVOLUTION_EVENT_CATALOG[event.code]
    : catalogVersion === COMPETITION_REASON_CATALOG_VERSION ? getCompetitionReason(event.code, event.reasonId) : null) ?? '未识别的模拟事件'
  return `${label}（${event.term === 'long' ? '持续影响' : '本轮临时影响'}，本轮实际${event.impact > 0 ? '+' : ''}${event.impact} 分）`
}

function schema(input) {
  return JSON.stringify({ ...input, title: '', sections: input.sections.map((section) => ({ ...section, score: 0 })) })
}

function normal(random) {
  return Math.sqrt(-2 * Math.log(Math.max(random(), 1 / 0x100000000))) * Math.cos(2 * Math.PI * random())
}

function quantize(units, maximum, step) {
  return Math.max(0, Math.min(maximum, Math.round(units / step) * step))
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0)
}

function validState(state, sections) {
  return state && ['baseline', 'growth', 'temporary'].every((key) => Array.isArray(state[key])
    && state[key].length === sections.length && state[key].every(Number.isSafeInteger))
}

export function normalizeRoundInput(previousReport, raw) {
  if (!previousReport || !MODEL_VERSIONS.has(previousReport.modelVersion)
    || !Array.isArray(previousReport.opponents) || !previousReport.opponents.length) throw new Error('上一轮模拟报告不正确')
  const input = normalizeCompetitionInput(raw)
  const previousInput = normalizeCompetitionInput(previousReport.input)
  if (schema(input) !== schema(previousInput)) throw new Error('连续考试须保留对手群体、种子及试卷结构；只能修改考试名称和自己的得分')
  return input
}

/** 中文注释：事件先生成再进入分数计算；每个阶段取整和限幅后的实际差额构成解释，保证解释总和等于分差。 */
export function advanceCompetition(previousReport, raw, options) {
  const input = normalizeRoundInput(previousReport, raw)
  const { cohortId, round } = options ?? {}
  if (typeof cohortId !== 'string' || !cohortId.trim() || cohortId.length > 120) throw new Error('竞争群体编号不正确')
  const previousEvolution = previousReport.evolution
  if (!Number.isSafeInteger(round) || round !== (previousEvolution?.round ?? 1) + 1
    || (previousEvolution && previousEvolution.cohortId !== cohortId)) throw new Error('下一轮编号或竞争群体不正确')
  const intervalDays = number(options.intervalDays, '考试间隔天数', 1, 365, 7)
  if (!Number.isInteger(intervalDays)) throw new Error('考试间隔天数必须为整数')
  const config = normalizeEvolutionConfig(options.config ?? previousEvolution?.config)
  if (previousEvolution && JSON.stringify(config) !== JSON.stringify(normalizeEvolutionConfig(previousEvolution.config))) throw new Error('连续群体的演化规则已固定，请新建群体后修改规则')
  const time = Math.min(4, intervalDays / 7)
  const noiseTime = Math.min(2, Math.sqrt(intervalDays / 7))
  // 中文注释：原因文案独立抽签，不占用计分随机流；同轮最多 5,000 名对手无放回使用情境。
  const reasonIds = Array.from({ length: COMPETITION_REASON_COUNT }, (_, index) => index)
  const reasonRandom = createSeededRandom(`${input.seed}:cohort:${cohortId}:round:${round}:reasons:v${EVOLUTION_EVENT_CATALOG_VERSION}`)
  const opponents = previousReport.opponents.map((previous) => {
    const seed = `${input.seed}:cohort:${cohortId}:person:${previous.id}:round:${round}`
    const eventRandom = createSeededRandom(`${seed}:event`)
    const event = eventRandom() < config.eventProbability ? {
      positive: eventRandom() < config.positiveRatio,
      long: eventRandom() < config.longTermRatio,
      sectionIndex: Math.floor(eventRandom() * input.sections.length),
      rate: config.minImpactRate + eventRandom() * (config.maxImpactRate - config.minImpactRate),
    } : null
    let reasonId
    if (event) {
      if (!reasonIds.length) throw new Error('本轮模拟事件超过原因词库容量')
      const index = Math.floor(reasonRandom() * reasonIds.length)
      reasonId = reasonIds[index]
      reasonIds[index] = reasonIds[reasonIds.length - 1]
      reasonIds.pop()
    }
    const previousState = previous.evolution?.state
    if (previous.evolution && !validState(previousState, input.sections)) throw new Error('上一轮人物演化状态不正确')
    const state = { baseline: [], growth: [], temporary: [] }
    const sectionScores = Object.create(null)
    const sectionDeltas = Object.create(null)
    const componentsUnits = { carry: 0, event: 0, noise: 0 }
    const events = []
    for (const [index, section] of input.sections.entries()) {
      const old = Math.round(previous.sectionScores[section.id] * SCALE)
      const maximum = Math.round(section.maxScore * SCALE)
      const step = Math.round(section.step * SCALE)
      const baseline = previousState?.baseline[index] ?? old
      if (!Number.isSafeInteger(old) || old < 0 || old > maximum || old % step
        || baseline < 0 || baseline > maximum
        || (previousState && baseline + previousState.growth[index] + previousState.temporary[index] !== old)) throw new Error('上一轮人物分部状态与成绩不一致')
      const retained = Math.round((previousState?.growth[index] ?? 0) * config.retention ** time)
      let growth = Math.max(-Math.round(maximum * MAX_GROWTH_RATE), Math.min(Math.round(maximum * MAX_GROWTH_RATE), retained))
      const afterCarry = quantize(baseline + growth, maximum, step)
      let temporary = 0
      if (event?.sectionIndex === index) {
        const impact = Math.round(maximum * event.rate * (event.positive ? 1 : -1) * (event.long ? time : noiseTime))
        if (event.long) growth = Math.max(Math.max(-Math.round(maximum * MAX_GROWTH_RATE), -baseline), Math.min(Math.min(Math.round(maximum * MAX_GROWTH_RATE), maximum - baseline), growth + impact))
        else temporary = impact
      }
      const afterEvent = quantize(baseline + growth + temporary, maximum, step)
      const noise = Math.round(Math.max(-3, Math.min(3, normal(createSeededRandom(`${seed}:noise:${section.id}`)))) * maximum * config.noiseRate * noiseTime)
      const final = quantize(baseline + growth + temporary + noise, maximum, step)
      state.baseline.push(baseline)
      state.growth.push(growth)
      state.temporary.push(final - baseline - growth)
      sectionScores[section.id] = final / SCALE
      sectionDeltas[section.id] = (final - old) / SCALE
      componentsUnits.carry += afterCarry - old
      componentsUnits.event += afterEvent - afterCarry
      componentsUnits.noise += final - afterEvent
      if (event?.sectionIndex === index) events.push({
        code: event.long ? event.positive ? 'practice' : 'review_gap' : event.positive ? 'focused' : 'distracted',
        sectionId: section.id, term: event.long ? 'long' : 'temporary', impact: (afterEvent - afterCarry) / SCALE, reasonId,
      })
    }
    const total = sum(Object.values(sectionScores).map((score) => Math.round(score * SCALE))) / SCALE
    const delta = Math.round((total - previous.total) * SCALE) / SCALE
    return {
      id: previous.id, name: previous.name, gender: previous.gender, age: previous.age, occupation: previous.occupation,
      total, rank: 0, sectionScores,
      evolution: {
        previousTotal: previous.total, previousRank: previous.rank, delta, rankDelta: 0, sectionDeltas, state, events,
        components: Object.fromEntries(Object.entries(componentsUnits).map(([key, value]) => [key, value / SCALE])),
        significant: Math.abs(delta) >= previousReport.maxTotal * config.significantRate && delta !== 0,
      },
    }
  })
  const report = summarizeCompetition(input, opponents, { exact: previousReport.exact, modelVersion: COMPETITION_EVOLUTION_VERSION })
  const summary = { improved: 0, declined: 0, unchanged: 0, events: 0, significant: 0 }
  for (const opponent of report.opponents) {
    const evolution = opponent.evolution
    evolution.rankDelta = evolution.previousRank - opponent.rank
    summary[evolution.delta > 0 ? 'improved' : evolution.delta < 0 ? 'declined' : 'unchanged'] += 1
    summary.events += evolution.events.length
    summary.significant += Number(evolution.significant)
  }
  report.evolution = {
    cohortId, round, intervalDays, config, eventCatalogVersion: EVOLUTION_EVENT_CATALOG_VERSION,
    previousUserTotal: previousReport.userTotal, previousUserRank: previousReport.userRank,
    userDelta: Math.round((report.userTotal - previousReport.userTotal) * SCALE) / SCALE,
    userRankDelta: previousReport.userRank - report.userRank, summary,
  }
  return report
}