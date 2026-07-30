import { DEFAULT_CALENDAR_FACT_PROVIDER } from './facts'
import { calendarError } from './errors'
import { calculateFourPillars, pillarsKey } from './pillars'
import { validateBaziRuleProfile } from './rules'
import {
  formatTrueSolarInstant,
  instantToTrueSolarCivil,
  trueSolarCivilToInstant,
  trueSolarCorrectionMinutes,
  validateLongitude,
} from './solarTime'
import {
  NS_PER_SECOND,
  addCivilDays,
  civilToInstants,
  compareCivilTime,
  epochNanosecondsToNaiveCivil,
  formatInstant,
  formatZonedInstant,
  instantToCivil,
  naiveCivilToEpochNanoseconds,
  resolveLocalInterval,
  timeZoneExists,
  timezoneTransitions,
  validateCivilDate,
  validateCivilTime,
} from './time'
import {
  BAZI_JIE_NAMES,
  MIDNIGHT_BAZI_RULE,
  STANDARD_BAZI_RULE,
  TRUE_SOLAR_BAZI_RULE,
  TRUE_SOLAR_MIDNIGHT_BAZI_RULE,
  type BaziCandidate,
  type BaziRuleProfile,
  type CalendarEngineResult,
  type CalendarFactProvider,
  type CalendarInput,
  type EvidenceAssessment,
  type EpochNanoseconds,
  type FourPillars,
  type InstantRange,
  type SolarTermFact,
  type TraceBoundaryType,
} from './types'

const MAX_SEGMENTS = 256
const EMPTY_TIME = { hour: 0, minute: 0, second: 0 }
const BOUNDARY_ORDER: TraceBoundaryType[] = ['INPUT', 'TIMEZONE', 'SOLAR_TERM', 'DAY', 'HOUR']

type BoundaryRecord = {
  instant: EpochNanoseconds
  types: Set<TraceBoundaryType>
  labels: Set<string>
}

type CalculatedSegment = {
  start: EpochNanoseconds
  end: EpochNanoseconds
  pillars: FourPillars
}

function addNaiveSeconds(date: CalendarInput['date'], time: { hour: number; minute: number; second: number }, seconds: number) {
  return epochNanosecondsToNaiveCivil(naiveCivilToEpochNanoseconds(date, time) + BigInt(seconds) * NS_PER_SECOND)
}

function normalizeInputRanges(input: CalendarInput, facts: CalendarFactProvider): InstantRange[] {
  const { date, time, zoneId } = input
  if (time.kind === 'unknown') {
    return mergeRanges(resolveLocalInterval(date, EMPTY_TIME, addCivilDays(date, 1), EMPTY_TIME, zoneId, facts))
  }
  if (time.kind === 'observed') {
    validateCivilTime(time.time)
    const resolutionSeconds = time.resolution === 'hour' ? 3600 : time.resolution === 'minute' ? 60 : 1
    const end = addNaiveSeconds(date, time.time, resolutionSeconds)
    return mergeRanges(resolveLocalInterval(date, time.time, end.date, end.time, zoneId, facts))
  }
  validateCivilTime(time.start)
  validateCivilTime(time.end)
  const comparison = compareCivilTime(time.end, time.start)
  if (comparison === 0) {
    throw calendarError('INVALID_TIME_RANGE', '最早时间与最晚时间不能相同；全天未知请使用“时辰未知”。')
  }
  const endDate = comparison < 0 ? addCivilDays(date, 1) : date
  return mergeRanges(resolveLocalInterval(date, time.start, endDate, time.end, zoneId, facts))
}

function mergeRanges(ranges: InstantRange[]) {
  const sorted = [...ranges].sort((left, right) => left.start < right.start ? -1 : 1)
  const merged: InstantRange[] = []
  for (const range of sorted) {
    const previous = merged.at(-1)
    if (previous && range.start <= previous.end) {
      if (range.end > previous.end) previous.end = range.end
    } else {
      merged.push({ ...range })
    }
  }
  return merged
}

function putBoundary(
  boundaries: Map<string, BoundaryRecord>,
  instant: EpochNanoseconds,
  type: TraceBoundaryType,
  label: string,
) {
  const key = String(instant)
  const boundary = boundaries.get(key) ?? { instant, types: new Set(), labels: new Set() }
  boundary.types.add(type)
  boundary.labels.add(label)
  boundaries.set(key, boundary)
}

function basisCivil(
  instant: EpochNanoseconds,
  input: CalendarInput,
  rule: BaziRuleProfile,
  facts: CalendarFactProvider,
) {
  if (rule.timeBasis === 'true_solar_time') {
    return instantToTrueSolarCivil(instant, validateLongitude(input.birthplace?.longitude ?? Number.NaN))
  }
  return instantToCivil(instant, input.zoneId, facts)
}

function localDatesAroundRange(
  range: InstantRange,
  input: CalendarInput,
  rule: BaziRuleProfile,
  facts: CalendarFactProvider,
) {
  const first = basisCivil(range.start, input, rule, facts).date
  const last = basisCivil(range.end - 1n, input, rule, facts).date
  const dates = []
  for (let date = addCivilDays(first, -1); ; date = addCivilDays(date, 1)) {
    dates.push(date)
    if (date.year === last.year && date.month === last.month && date.day === last.day) break
    if (dates.length > 5) throw calendarError('INVALID_TIME_RANGE', '输入时间范围过长。')
  }
  dates.push(addCivilDays(last, 1))
  return dates
}

function basisBoundaryInstants(
  date: CalendarInput['date'],
  time: { hour: number; minute: number; second: number },
  input: CalendarInput,
  rule: BaziRuleProfile,
  facts: CalendarFactProvider,
) {
  return rule.timeBasis === 'true_solar_time'
    ? [trueSolarCivilToInstant(date, time, validateLongitude(input.birthplace?.longitude ?? Number.NaN))]
    : civilToInstants(date, time, input.zoneId, facts)
}

function collectBoundaries(
  input: CalendarInput,
  rule: BaziRuleProfile,
  ranges: InstantRange[],
  terms: SolarTermFact[],
  facts: CalendarFactProvider,
) {
  const boundaries = new Map<string, BoundaryRecord>()
  for (const range of ranges) {
    putBoundary(boundaries, range.start, 'INPUT', '输入范围开始')
    putBoundary(boundaries, range.end, 'INPUT', '输入范围结束')
    for (const transition of timezoneTransitions(input.zoneId, range, facts)) {
      putBoundary(boundaries, transition, 'TIMEZONE', '时区偏移变化')
    }
    for (const term of terms) {
      if (term.instant >= range.start && term.instant <= range.end) {
        putBoundary(boundaries, term.instant, 'SOLAR_TERM', term.name)
      }
    }
    for (const date of localDatesAroundRange(range, input, rule, facts)) {
      const dayHour = 0
      for (const instant of basisBoundaryInstants(date, { hour: dayHour, minute: 0, second: 0 }, input, rule, facts)) {
        if (instant >= range.start && instant <= range.end) putBoundary(boundaries, instant, 'DAY', '午夜换日')
      }
      for (let hour = 1; hour <= 23; hour += 2) {
        for (const instant of basisBoundaryInstants(date, { hour, minute: 0, second: 0 }, input, rule, facts)) {
          if (instant < range.start || instant > range.end) continue
          const prefix = rule.timeBasis === 'true_solar_time' ? '真太阳时 ' : ''
          putBoundary(boundaries, instant, 'HOUR', `${prefix}${hour.toString().padStart(2, '0')}:00 时辰交界`)
          if (hour === 23) putBoundary(boundaries, instant, 'DAY', '子初换日')
        }
      }
    }
  }
  return boundaries
}

function calculateSegments(
  input: CalendarInput,
  rule: BaziRuleProfile,
  ranges: InstantRange[],
  boundaries: Map<string, BoundaryRecord>,
  terms: SolarTermFact[],
  facts: CalendarFactProvider,
) {
  const segments: CalculatedSegment[] = []
  for (const range of ranges) {
    const points = [...boundaries.values()]
      .map((boundary) => boundary.instant)
      .filter((instant) => instant >= range.start && instant <= range.end)
      .sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
    for (let index = 0; index < points.length - 1; index += 1) {
      const start = points[index]
      const end = points[index + 1]
      if (end <= start) continue
      const sample = start + (end - start) / 2n
      segments.push({
        start,
        end,
        pillars: calculateFourPillars(sample, input.zoneId, terms, rule, facts, input.birthplace?.longitude),
      })
      if (segments.length > MAX_SEGMENTS) {
        throw calendarError('CANDIDATE_LIMIT_EXCEEDED', `候选分段超过安全上限 ${MAX_SEGMENTS}。`, {
          limit: MAX_SEGMENTS,
        })
      }
    }
  }
  return segments
}

function candidatesFromSegments(
  segments: CalculatedSegment[],
  zoneId: string,
  facts: CalendarFactProvider,
): BaziCandidate[] {
  const grouped = new Map<string, BaziCandidate>()
  for (const segment of segments) {
    const key = pillarsKey(segment.pillars)
    const candidate = grouped.get(key) ?? {
      id: `candidate-${grouped.size + 1}`,
      pillars: segment.pillars,
      intervals: [],
    }
    const start = formatInstant(segment.start)
    const previous = candidate.intervals.at(-1)
    if (previous?.end === start) {
      previous.end = formatInstant(segment.end)
      previous.localEnd = formatZonedInstant(segment.end, zoneId, facts)
    } else {
      candidate.intervals.push({
        start,
        end: formatInstant(segment.end),
        localStart: formatZonedInstant(segment.start, zoneId, facts),
        localEnd: formatZonedInstant(segment.end, zoneId, facts),
      })
    }
    grouped.set(key, candidate)
  }
  return [...grouped.values()]
}

function certaintyForInput(input: CalendarInput): EvidenceAssessment {
  const inputTime = input.time.kind === 'unknown'
    ? 'unknown'
    : input.time.kind === 'range' || input.time.resolution !== 'second' ? 'approximate' : 'exact'
  const historicalTimezone = input.date.year < 1970 ? 'uncertain' : 'verified'
  const confidence = historicalTimezone === 'uncertain' || inputTime === 'unknown'
    ? 'medium'
    : inputTime === 'exact' ? 'high' : 'medium'
  return {
    calculation: inputTime === 'exact' ? 'verified' : 'bounded',
    inputTime,
    historicalTimezone,
    confidence,
  }
}

/** RFC 8785-inspired subset used by the V1 fingerprint contract. */
export function canonicalCalendarJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => item === undefined ? 'null' : canonicalCalendarJson(item)).join(',')}]`
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalCalendarJson(record[key])}`)
      .join(',')}}`
  }
  const serialized = JSON.stringify(value)
  if (serialized === undefined) {
    throw calendarError('DATA_PACK_INVALID', '计算指纹包含无法序列化的数据。', {}, false)
  }
  return serialized
}

async function sha256(value: unknown) {
  if (!globalThis.crypto?.subtle) {
    throw calendarError('CRYPTO_UNAVAILABLE', '当前环境不支持 SHA-256 计算指纹。', {}, false)
  }
  const bytes = new TextEncoder().encode(canonicalCalendarJson(value))
  try {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  } catch {
    throw calendarError('CRYPTO_UNAVAILABLE', '当前环境无法完成 SHA-256 计算指纹。', {}, false)
  }
}

function alternateRule(rule: BaziRuleProfile) {
  if (rule.timeBasis === 'true_solar_time') {
    return rule.dayBoundary === 'zi_start_next_day' ? TRUE_SOLAR_MIDNIGHT_BAZI_RULE : TRUE_SOLAR_BAZI_RULE
  }
  return rule.dayBoundary === 'zi_start_next_day' ? MIDNIGHT_BAZI_RULE : STANDARD_BAZI_RULE
}

function loadSolarTerms(year: number, facts: CalendarFactProvider) {
  return [year - 1, year, year + 1].flatMap((solarYear) => {
    const terms = facts.getSolarTerms(solarYear)
    const names = new Set(terms.map((term) => term.name))
    const instants = new Set(terms.map((term) => String(term.instant)))
    const valid = terms.length === BAZI_JIE_NAMES.length &&
      instants.size === BAZI_JIE_NAMES.length &&
      BAZI_JIE_NAMES.every((name) => names.has(name)) &&
      terms.every((term) => term.solarYear === solarYear &&
        typeof term.instant === 'bigint' &&
        typeof term.sourceCivilTime === 'string')
    if (!valid) {
      throw calendarError('DATA_PACK_INVALID', `${solarYear} 年节气事实不符合 V1 数据契约。`, {
        count: terms.length,
        solarYear,
      }, false)
    }
    return terms
  }).sort((left, right) => left.instant < right.instant ? -1 : 1)
}

function loadDataVersion(facts: CalendarFactProvider) {
  const snapshot = facts.getDataVersion()
  const fields = ['engine', 'astronomy', 'timezone', 'rules'] as const
  if (!snapshot || fields.some((field) => typeof snapshot[field] !== 'string' || !snapshot[field].trim())) {
    throw calendarError('DATA_PACK_INVALID', '事实提供器缺少完整的数据版本。', {}, false)
  }
  return snapshot
}

export async function calculateBazi(
  input: CalendarInput,
  rule: BaziRuleProfile = STANDARD_BAZI_RULE,
  facts: CalendarFactProvider = DEFAULT_CALENDAR_FACT_PROVIDER,
): Promise<CalendarEngineResult> {
  const validatedRule = validateBaziRuleProfile(rule)
  validateCivilDate(input.date)
  if (!timeZoneExists(input.zoneId, facts)) {
    throw calendarError('UNKNOWN_TIME_ZONE', `未知时区：${input.zoneId}`, { zoneId: input.zoneId })
  }
  if (validatedRule.timeBasis === 'true_solar_time') {
    validateLongitude(input.birthplace?.longitude ?? Number.NaN)
  }
  const ranges = normalizeInputRanges(input, facts)
  const terms = loadSolarTerms(input.date.year, facts)
  const boundaries = collectBoundaries(input, validatedRule, ranges, terms, facts)
  const segments = calculateSegments(input, validatedRule, ranges, boundaries, terms, facts)
  if (!segments.length) throw calendarError('INVALID_TIME_RANGE', '输入范围没有可计算区间。')
  const candidates = candidatesFromSegments(segments, input.zoneId, facts)
  const otherRule = alternateRule(validatedRule)
  const otherSegments = calculateSegments(input, otherRule, ranges, boundaries, terms, facts)
  const currentKeys = new Set(candidates.map((candidate) => pillarsKey(candidate.pillars)))
  const otherKeys = new Set(candidatesFromSegments(otherSegments, input.zoneId, facts).map((candidate) => pillarsKey(candidate.pillars)))
  const warnings: string[] = []
  if (ranges.length > 1) warnings.push('当地时间落在夏令时重复区间，结果保留了两个真实时间分支。')
  if (input.date.year < 1970) warnings.push('1970 年以前的地区时区记录可能来自推定数据，请结合出生证明核验。')
  if (currentKeys.size !== otherKeys.size || [...currentKeys].some((key) => !otherKeys.has(key))) {
    warnings.push(`采用“${otherRule.label}”时日柱或时柱会变化，已按当前规则“${validatedRule.label}”计算。`)
  }
  if ([...boundaries.values()].some((boundary) => boundary.types.has('SOLAR_TERM'))) {
    warnings.push('输入范围跨越节气边界，因此年柱或月柱存在多个候选。')
  }
  if (validatedRule.timeBasis === 'true_solar_time') {
    warnings.push('时柱与换日已按出生地经度和均时差换算为真太阳时；节气仍按同一绝对时刻判定。')
  }
  const snapshot = loadDataVersion(facts)
  const traceBoundaries = [...boundaries.values()]
    .sort((left, right) => left.instant < right.instant ? -1 : 1)
    .map((boundary) => ({
      instant: formatInstant(boundary.instant),
      types: BOUNDARY_ORDER.filter((type) => boundary.types.has(type)),
      label: [...boundary.labels].join(' · '),
    }))
  const trace = {
    normalizedRanges: ranges.map((range) => ({ start: formatInstant(range.start), end: formatInstant(range.end) })),
    boundaries: traceBoundaries,
    segments: segments.map((segment) => ({
      start: formatInstant(segment.start),
      end: formatInstant(segment.end),
      localStart: formatZonedInstant(segment.start, input.zoneId, facts),
      localEnd: formatZonedInstant(segment.end, input.zoneId, facts),
      pillars: pillarsKey(segment.pillars),
    })),
  }
  const trueSolarTime = validatedRule.timeBasis === 'true_solar_time'
    ? {
        longitude: input.birthplace!.longitude,
        model: 'noaa_equation_of_time_v1' as const,
        ranges: ranges.map((range) => ({
          legalStart: formatZonedInstant(range.start, input.zoneId, facts),
          legalEnd: formatZonedInstant(range.end, input.zoneId, facts),
          solarStart: formatTrueSolarInstant(range.start, input.birthplace!.longitude),
          solarEnd: formatTrueSolarInstant(range.end, input.birthplace!.longitude),
          correctionMinutesAtStart: trueSolarCorrectionMinutes(
            range.start,
            input.zoneId,
            input.birthplace!.longitude,
            facts,
          ),
          correctionMinutesAtEnd: trueSolarCorrectionMinutes(
            range.end,
            input.zoneId,
            input.birthplace!.longitude,
            facts,
          ),
        })),
      }
    : undefined
  const certainty = certaintyForInput(input)
  const fingerprint = await sha256({
    version: 'calendar-fingerprint-v1',
    input,
    rule: validatedRule,
    dataVersion: snapshot,
    result: { candidates, certainty, trace, trueSolarTime, warnings },
  })
  return {
    input,
    rule: validatedRule,
    candidates,
    certainty,
    warnings,
    trace,
    trueSolarTime,
    snapshot,
    fingerprint,
    createdAt: new Date().toISOString(),
  }
}
