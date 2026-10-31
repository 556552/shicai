import { DEFAULT_CALENDAR_FACT_PROVIDER } from './facts'
import { calendarError } from './errors'
import {
  NS_PER_SECOND,
  addCivilDays,
  epochNanosecondsToNaiveCivil,
  formatCivil,
  naiveCivilToEpochNanoseconds,
  validateGregorianDate,
  validateCivilTime,
} from './civil'
import type { CalendarFactProvider, CivilDate, CivilTime, EpochNanoseconds, InstantRange } from './types'

export * from './civil'

// 支持年代内 IANA 偏移小于一天；沿用两天邻域，覆盖日界两侧及历史日期线变更。
const TIMEZONE_SEARCH_MARGIN = 2n * 24n * 3600n * NS_PER_SECOND

export function timeZoneExists(zoneId: string, facts: CalendarFactProvider = DEFAULT_CALENDAR_FACT_PROVIDER) {
  return facts.hasTimeZone(zoneId)
}

export function availableTimeZones(facts: CalendarFactProvider = DEFAULT_CALENDAR_FACT_PROVIDER) {
  return facts.listTimeZones()
}

export function timezoneDataVersion(facts: CalendarFactProvider = DEFAULT_CALENDAR_FACT_PROVIDER) {
  return facts.getDataVersion().timezone
}

function zoneOffsetSeconds(
  zoneId: string,
  instant: EpochNanoseconds,
  facts: CalendarFactProvider = DEFAULT_CALENDAR_FACT_PROVIDER,
) {
  if (!facts.hasTimeZone(zoneId)) throw calendarError('UNKNOWN_TIME_ZONE', `未知时区：${zoneId}`, { zoneId })
  const offset = facts.getTimezoneOffsetSeconds(zoneId, instant)
  if (!Number.isInteger(offset)) {
    throw calendarError('DATA_PACK_INVALID', `时区 ${zoneId} 的偏移量无效。`, { offset, zoneId }, false)
  }
  return offset
}

export function instantToCivil(
  instant: EpochNanoseconds,
  zoneId: string,
  facts: CalendarFactProvider = DEFAULT_CALENDAR_FACT_PROVIDER,
) {
  const offset = BigInt(zoneOffsetSeconds(zoneId, instant, facts)) * NS_PER_SECOND
  return epochNanosecondsToNaiveCivil(instant + offset)
}

function sameDate(left: CivilDate, right: CivilDate) {
  return left.year === right.year && left.month === right.month && left.day === right.day
}

function sameTime(left: CivilTime, right: CivilTime) {
  return left.hour === right.hour && left.minute === right.minute && left.second === right.second
}

/** Resolves a wall clock value to zero, one, or two instants, preserving DST gaps and overlaps. */
export function civilToInstants(
  date: CivilDate,
  time: CivilTime,
  zoneId: string,
  facts: CalendarFactProvider = DEFAULT_CALENDAR_FACT_PROVIDER,
): EpochNanoseconds[] {
  validateGregorianDate(date)
  validateCivilTime(time)
  if (!facts.hasTimeZone(zoneId)) throw calendarError('UNKNOWN_TIME_ZONE', `未知时区：${zoneId}`, { zoneId })
  const naive = naiveCivilToEpochNanoseconds(date, time)
  const candidateRange = {
    start: naive - TIMEZONE_SEARCH_MARGIN,
    end: naive + TIMEZONE_SEARCH_MARGIN,
  }
  const offsets = facts.getTimezoneOffsetCandidates(zoneId, candidateRange)
  if (!offsets.length || offsets.some((offset) => !Number.isInteger(offset))) {
    throw calendarError('DATA_PACK_INVALID', `时区 ${zoneId} 的候选偏移量无效。`, { zoneId }, false)
  }
  const matches = offsets
    .map((offset) => naive - BigInt(offset) * NS_PER_SECOND)
    .filter((instant) => {
      const resolved = instantToCivil(instant, zoneId, facts)
      return sameDate(resolved.date, date) && sameTime(resolved.time, time)
    })
    .sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
  return [...new Set(matches.map(String))].map(BigInt)
}

function transitionInstantsEndingAt(
  date: CivilDate,
  time: CivilTime,
  zoneId: string,
  facts: CalendarFactProvider,
) {
  const naive = naiveCivilToEpochNanoseconds(date, time)
  const searchRange = {
    start: naive - TIMEZONE_SEARCH_MARGIN,
    end: naive + TIMEZONE_SEARCH_MARGIN,
  }
  return facts.getTimezoneTransitions(zoneId, searchRange).flatMap((transition) => {
    if (typeof transition.instant !== 'bigint' ||
      !Number.isInteger(transition.offsetBeforeSeconds) ||
      !Number.isInteger(transition.offsetAfterSeconds)) {
      throw calendarError('DATA_PACK_INVALID', `时区 ${zoneId} 的跳变事实无效。`, { zoneId }, false)
    }
    const localBefore = epochNanosecondsToNaiveCivil(
      transition.instant + BigInt(transition.offsetBeforeSeconds) * NS_PER_SECOND,
    )
    return sameDate(localBefore.date, date) && sameTime(localBefore.time, time) ? [transition.instant] : []
  })
}

function resolveEndpoint(
  date: CivilDate,
  time: CivilTime,
  zoneId: string,
  includeTransitionEnd: boolean,
  facts: CalendarFactProvider,
) {
  const direct = civilToInstants(date, time, zoneId, facts)
  const transitionEnds = includeTransitionEnd ? transitionInstantsEndingAt(date, time, zoneId, facts) : []
  const matches = [...direct, ...transitionEnds]
    .sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
  if (matches.length) return [...new Set(matches.map(String))].map(BigInt)
  throw calendarError(
    'NONEXISTENT_LOCAL_TIME',
    `当地时间 ${formatCivil(date, time)} 位于时区跳变的空档中。`,
    { localTime: formatCivil(date, time), zoneId },
  )
}

/** 按固定时区偏移段反投影整天；午夜空档、重复日期和整日跳过均保留真实区间语义。 */
export function resolveLocalDay(date: CivilDate, zoneId: string, facts: CalendarFactProvider = DEFAULT_CALENDAR_FACT_PROVIDER): InstantRange[] {
  validateGregorianDate(date)
  const midnight = { hour: 0, minute: 0, second: 0 }
  const localStart = naiveCivilToEpochNanoseconds(date, midnight)
  const localEnd = naiveCivilToEpochNanoseconds(addCivilDays(date, 1), midnight)
  const search = { start: localStart - TIMEZONE_SEARCH_MARGIN, end: localEnd + TIMEZONE_SEARCH_MARGIN }
  const points = [...new Set([search.start, ...timezoneTransitions(zoneId, search, facts), search.end])]
    .filter((instant) => instant >= search.start && instant <= search.end)
    .sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
  const ranges: InstantRange[] = []
  for (let index = 0; index < points.length - 1; index += 1) {
    const offset = BigInt(zoneOffsetSeconds(zoneId, points[index], facts)) * NS_PER_SECOND
    const projectedStart = localStart - offset, projectedEnd = localEnd - offset
    const start = projectedStart > points[index] ? projectedStart : points[index]
    const end = projectedEnd < points[index + 1] ? projectedEnd : points[index + 1]
    if (start < end) ranges.push({ start, end })
  }
  if (!ranges.length) throw calendarError('NONEXISTENT_LOCAL_TIME', `当地日期 ${formatCivil(date)} 不存在有效时间。`, { zoneId })
  return ranges
}

export function resolveLocalInterval(
  date: CivilDate,
  startTime: CivilTime,
  endDate: CivilDate,
  endTime: CivilTime,
  zoneId: string,
  facts: CalendarFactProvider = DEFAULT_CALENDAR_FACT_PROVIDER,
): InstantRange[] {
  const starts = resolveEndpoint(date, startTime, zoneId, false, facts)
  const ends = resolveEndpoint(endDate, endTime, zoneId, true, facts)
  const expectedDuration = naiveCivilToEpochNanoseconds(endDate, endTime) - naiveCivilToEpochNanoseconds(date, startTime)
  const maximumDuration = (expectedDuration > 0n ? expectedDuration : 1n) + 4n * 3600n * NS_PER_SECOND
  const ranges = starts.flatMap((start) => {
    const validEnds = ends.filter((end) => end > start && end - start <= maximumDuration)
    if (starts.length < 2 || ends.length < 2 || validEnds.length < 2) {
      return validEnds.map((end) => ({ start, end }))
    }
    const nearest = validEnds.reduce((best, end) => {
      const distance = (end - start - expectedDuration) ** 2n
      const bestDistance = (best - start - expectedDuration) ** 2n
      return distance < bestDistance ? end : best
    })
    return [{ start, end: nearest }]
  })
  if (!ranges.length) {
    throw calendarError('INVALID_TIME_RANGE', '时间范围无效或跨越了无法解析的时区边界。', { zoneId })
  }
  return ranges
}

export function timezoneTransitions(
  zoneId: string,
  range: InstantRange,
  facts: CalendarFactProvider = DEFAULT_CALENDAR_FACT_PROVIDER,
) {
  return facts.getTimezoneTransitions(zoneId, range).map((transition) => {
    if (typeof transition.instant !== 'bigint' ||
      !Number.isInteger(transition.offsetBeforeSeconds) ||
      !Number.isInteger(transition.offsetAfterSeconds)) {
      throw calendarError('DATA_PACK_INVALID', `时区 ${zoneId} 的跳变事实无效。`, { zoneId }, false)
    }
    return transition.instant
  })
}

function pad(value: number, width = 2) {
  return String(value).padStart(width, '0')
}

export function formatZonedInstant(
  instant: EpochNanoseconds,
  zoneId: string,
  facts: CalendarFactProvider = DEFAULT_CALENDAR_FACT_PROVIDER,
) {
  const civil = instantToCivil(instant, zoneId, facts)
  const offsetSeconds = zoneOffsetSeconds(zoneId, instant, facts)
  const sign = offsetSeconds >= 0 ? '+' : '-'
  const absolute = Math.abs(offsetSeconds)
  const seconds = absolute % 60
  const offset = `${sign}${pad(Math.floor(absolute / 3600))}:${pad(Math.floor((absolute % 3600) / 60))}${seconds ? `:${pad(seconds)}` : ''}`
  return `${formatCivil(civil.date, civil.time).replace(' ', 'T')}${offset}[${zoneId}]`
}
