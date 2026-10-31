import { EVOLUTION_EVENT_CATALOG, EVOLUTION_EVENT_CATALOG_VERSION, normalizeEvolutionConfig } from '../../shared/competitionEvolution.mjs'
import { isCompetitionReason } from '../../shared/competitionReasonCatalog.mjs'

function invalid(label) { throw new Error(`备份模拟演化${label}不正确`) }
function finite(value, min, max) { return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max }
function integer(value, min, max) { return Number.isSafeInteger(value) && value >= min && value <= max }
function close(left, right) { return Math.abs(left - right) < 0.000001 }
export function competitionReference(value) { return typeof value === 'string' && /^[A-Za-z0-9._:-]{8,120}$/.test(value) }

export function validateCompetitionEvolution(report, input) {
  const evolution = report.evolution
  const rankLimit = report.exact ? report.populationSize : report.sampleSize + 1
  if (!evolution || typeof evolution !== 'object' || Array.isArray(evolution)
    || !competitionReference(evolution.cohortId) || !integer(evolution.round, 2, Number.MAX_SAFE_INTEGER)
    || !integer(evolution.intervalDays, 1, 365) || ![1, EVOLUTION_EVENT_CATALOG_VERSION].includes(evolution.eventCatalogVersion)
    || !competitionReference(evolution.previousRequestId) || !['advance', 'compare'].includes(evolution.operation)
    || !finite(evolution.previousUserTotal, 0, report.maxTotal)
    || !integer(evolution.previousUserRank, 1, report.populationSize)
    || !close(evolution.userDelta, report.userTotal - evolution.previousUserTotal)
    || evolution.userRankDelta !== evolution.previousUserRank - report.userRank) invalid('轮次')
  const config = normalizeEvolutionConfig(evolution.config)
  if (JSON.stringify(config) !== JSON.stringify(evolution.config)) invalid('配置')
  const summary = { improved: 0, declined: 0, unchanged: 0, events: 0, significant: 0 }
  const reasonIds = new Set()
  for (const opponent of report.opponents) {
    const state = opponent.evolution
    if (!state || typeof state !== 'object' || Array.isArray(state)
      || !finite(state.previousTotal, 0, report.maxTotal) || !integer(state.previousRank, 1, rankLimit)
      || !close(state.delta, opponent.total - state.previousTotal)
      || state.rankDelta !== state.previousRank - opponent.rank
      || !state.sectionDeltas || typeof state.sectionDeltas !== 'object' || Array.isArray(state.sectionDeltas)
      || !state.state || typeof state.state !== 'object' || Array.isArray(state.state)
      || !Array.isArray(state.events) || state.events.length > 1 || typeof state.significant !== 'boolean'
      || !state.components || typeof state.components !== 'object' || Array.isArray(state.components)) invalid('人物状态')
    let delta = 0
    for (const key of ['baseline', 'growth', 'temporary']) {
      if (!Array.isArray(state.state[key]) || state.state[key].length !== input.sections.length) invalid('状态向量')
    }
    input.sections.forEach((section, index) => {
      const maximum = Math.round(section.maxScore * 1000)
      const baseline = state.state.baseline[index]
      const growth = state.state.growth[index]
      const temporary = state.state.temporary[index]
      const difference = state.sectionDeltas[section.id]
      const differenceUnits = Math.round(difference * 1000)
      // 中文注释：按计分精度还原上一轮，避免 0.2 - (-0.1) 的浮点尾差越过满分。
      const previousUnits = Math.round(opponent.sectionScores[section.id] * 1000) - differenceUnits
      if (!integer(baseline, 0, maximum) || !integer(growth, -Math.round(maximum * 0.2), Math.round(maximum * 0.2))
        || !integer(temporary, -maximum * 2, maximum * 2)
        || baseline + growth + temporary !== Math.round(opponent.sectionScores[section.id] * 1000)
        || !finite(difference, -section.maxScore, section.maxScore)
        || !close(difference * 1000, differenceUnits) || !integer(previousUnits, 0, maximum)
        || previousUnits % Math.round(section.step * 1000) !== 0) invalid('分部状态')
      delta += difference
    })
    if (!close(delta, state.delta) || !['carry', 'event', 'noise'].every((key) => finite(state.components[key], -report.maxTotal, report.maxTotal))
      || !close(state.components.carry + state.components.event + state.components.noise, state.delta)) invalid('实际分差')
    for (const event of state.events) {
      const section = input.sections.find((item) => item.id === event?.sectionId)
      const term = ['practice', 'review_gap'].includes(event?.code) ? 'long' : 'temporary'
      if (!event || !Object.hasOwn(EVOLUTION_EVENT_CATALOG, event.code) || !section || event.term !== term
        || !finite(event.impact, -section.maxScore, section.maxScore) || !close(event.impact, state.components.event)
        || (['practice', 'focused'].includes(event.code) ? event.impact < 0 : event.impact > 0)) invalid('事件')
      if (evolution.eventCatalogVersion === 1) {
        if (event.reasonId !== undefined) invalid('历史原因版本')
      } else {
        if (!isCompetitionReason(event.code, event.reasonId) || reasonIds.has(event.reasonId)) invalid('原因词库编号')
        reasonIds.add(event.reasonId)
      }
    }
    if (!state.events.length && state.components.event !== 0) invalid('无事件影响')
    if (state.significant !== (Math.abs(state.delta) >= report.maxTotal * config.significantRate && state.delta !== 0)) invalid('显著变化')
    summary[state.delta > 0 ? 'improved' : state.delta < 0 ? 'declined' : 'unchanged'] += 1
    summary.events += state.events.length
    summary.significant += Number(state.significant)
  }
  if (!evolution.summary || Object.keys(summary).some((key) => evolution.summary[key] !== summary[key])) invalid('群体摘要')
}