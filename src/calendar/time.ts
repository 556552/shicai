import { DEFAULT_CALENDAR_FACT_PROVIDER } from './facts'
import { calendarError } from './errors'
import {
  NS_PER_SECOND,
  epochNanosecondsToNaiveCivil,
  formatCivil,
  naiveCivilToEpochNanoseconds,
  validateGregorianDate,
  validateCivilTime,
} from './civil'
import type { CalendarFactProvider, CivilDate, CivilTime, EpochNanoseconds, InstantRange } from './types'

export * from './civil'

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
    start: naive - 370n * 24n * 3600n * NS_PER_SECOND,
    end: naive + 370n * 24n * 3600n * NS_PER_SECOND,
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
    start: naive - 2n * 24n * 3600n * NS_PER_SECOND,
    end: naive + 2n * 24n * 3600n * NS_PER_SECOND,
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
