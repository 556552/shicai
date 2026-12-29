import { DEFAULT_CALENDAR_FACT_PROVIDER } from './facts'
import { calendarError } from './errors'
import { instantToTrueSolarCivil, validateLongitude } from './solarTime'
import { addCivilDays, civilDateToEpochDay, instantToCivil } from './time'
import type { BaziRuleProfile, CalendarFactProvider, EpochNanoseconds, FourPillars, Pillar, SolarTermFact } from './types'

export const HEAVENLY_STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const
export const EARTHLY_BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const

const MONTH_ORDINAL_BY_JIE = new Map([
  ['立春', 0], ['惊蛰', 1], ['清明', 2], ['立夏', 3], ['芒种', 4], ['小暑', 5],
  ['立秋', 6], ['白露', 7], ['寒露', 8], ['立冬', 9], ['大雪', 10], ['小寒', 11],
] as const)
const JIA_ZI_EPOCH_DAY = civilDateToEpochDay({ year: 2000, month: 1, day: 7 })

function modulo(value: number, divisor: number) {
  return ((value % divisor) + divisor) % divisor
}

function sexagenaryIndex(stemIndex: number, branchIndex: number) {
  for (let index = 0; index < 60; index += 1) {
    if (index % 10 === stemIndex && index % 12 === branchIndex) return index
  }
  throw calendarError('DATA_PACK_INVALID', '干支组合无效。', { branchIndex, stemIndex }, false)
}

function pillar(stemIndex: number, branchIndex: number, cycleIndex?: number): Pillar {
  const normalizedStem = modulo(stemIndex, 10)
  const normalizedBranch = modulo(branchIndex, 12)
  return {
    stem: HEAVENLY_STEMS[normalizedStem],
    branch: EARTHLY_BRANCHES[normalizedBranch],
    text: `${HEAVENLY_STEMS[normalizedStem]}${EARTHLY_BRANCHES[normalizedBranch]}`,
    cycleIndex: cycleIndex ?? sexagenaryIndex(normalizedStem, normalizedBranch),
  }
}

function latestTerm(instant: EpochNanoseconds, terms: SolarTermFact[], predicate?: (term: SolarTermFact) => boolean) {
  let term: SolarTermFact | undefined
  for (const candidate of terms) {
    if (candidate.instant > instant || (term && candidate.instant < term.instant)) continue
    if (!predicate || predicate(candidate)) term = candidate
  }
  if (!term) throw calendarError('DATA_PACK_INVALID', '计算范围外缺少节气边界。', {}, false)
  return term
}

export function calculateFourPillars(
  instant: EpochNanoseconds,
  zoneId: string,
  terms: SolarTermFact[],
  rule: BaziRuleProfile,
  facts: CalendarFactProvider = DEFAULT_CALENDAR_FACT_PROVIDER,
  longitude?: number,
): FourPillars {
  const local = rule.timeBasis === 'true_solar_time'
    ? instantToTrueSolarCivil(instant, validateLongitude(longitude ?? Number.NaN))
    : instantToCivil(instant, zoneId, facts)
  const liChun = latestTerm(instant, terms, (term) => term.name === '立春')
  const yearCycle = modulo(liChun.solarYear - 1984, 60)
  const year = pillar(yearCycle % 10, yearCycle % 12, yearCycle)

  const currentJie = latestTerm(instant, terms)
  const monthOrdinal = MONTH_ORDINAL_BY_JIE.get(currentJie.name)
  if (monthOrdinal === undefined) {
    throw calendarError('DATA_PACK_INVALID', `不支持的月界：${currentJie.name}`, { term: currentJie.name }, false)
  }
  const monthBranch = modulo(2 + monthOrdinal, 12)
  const monthStem = modulo((yearCycle % 10) * 2 + 2 + monthOrdinal, 10)
  const month = pillar(monthStem, monthBranch)

  const effectiveDate = rule.dayBoundary === 'zi_start_next_day' && local.time.hour >= 23
    ? addCivilDays(local.date, 1)
    : local.date
  const dayCycle = modulo(civilDateToEpochDay(effectiveDate) - JIA_ZI_EPOCH_DAY, 60)
  const day = pillar(dayCycle % 10, dayCycle % 12, dayCycle)

  const hourBranch = Math.floor(((local.time.hour + 1) % 24) / 2)
  const hourStem = modulo((dayCycle % 10) * 2 + hourBranch, 10)
  const hour = pillar(hourStem, hourBranch)
  return { year, month, day, hour }
}

export function pillarsKey(pillars: FourPillars) {
  return [pillars.year.text, pillars.month.text, pillars.day.text, pillars.hour.text].join(' ')
}
