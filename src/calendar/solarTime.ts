import {
  NS_PER_SECOND,
  civilDateToEpochDay,
  epochNanosecondsToNaiveCivil,
  formatCivil,
  naiveCivilToEpochNanoseconds,
} from './civil'
import { calendarError } from './errors'
import type { CalendarFactProvider, CivilDate, CivilTime, EpochNanoseconds } from './types'

const MINUTES_PER_DAY = 1440
const SEARCH_MARGIN_SECONDS = 20 * 60

export function validateLongitude(longitude: number) {
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw calendarError('INVALID_LOCATION', '出生地经度必须在 -180 至 180 之间。', { longitude })
  }
  return longitude
}

function dayOfYear(date: CivilDate) {
  return civilDateToEpochDay(date) - civilDateToEpochDay({ year: date.year, month: 1, day: 1 }) + 1
}

/** NOAA 的周期近似式，返回均时差（真太阳时减平太阳时）的分钟数。 */
export function equationOfTimeMinutes(instant: EpochNanoseconds) {
  const civil = epochNanosecondsToNaiveCivil(instant)
  const daysInYear = civil.date.year % 4 === 0 && (civil.date.year % 100 !== 0 || civil.date.year % 400 === 0) ? 366 : 365
  const fractionalHour = civil.time.hour + civil.time.minute / 60 + civil.time.second / 3600
  const gamma = (2 * Math.PI / daysInYear) * (dayOfYear(civil.date) - 1 + (fractionalHour - 12) / 24)
  return 229.18 * (
    0.000075 +
    0.001868 * Math.cos(gamma) -
    0.032077 * Math.sin(gamma) -
    0.014615 * Math.cos(2 * gamma) -
    0.040849 * Math.sin(2 * gamma)
  )
}

function trueSolarShiftSeconds(instant: EpochNanoseconds, longitude: number) {
  return Math.round((validateLongitude(longitude) * 4 + equationOfTimeMinutes(instant)) * 60)
}

export function instantToTrueSolarCivil(instant: EpochNanoseconds, longitude: number) {
  return epochNanosecondsToNaiveCivil(instant + BigInt(trueSolarShiftSeconds(instant, longitude)) * NS_PER_SECOND)
}

export function formatTrueSolarInstant(instant: EpochNanoseconds, longitude: number) {
  const civil = instantToTrueSolarCivil(instant, longitude)
  return `${formatCivil(civil.date, civil.time)} [真太阳时]`
}

export function trueSolarCorrectionMinutes(
  instant: EpochNanoseconds,
  zoneId: string,
  longitude: number,
  facts: CalendarFactProvider,
) {
  const legalOffsetMinutes = facts.getTimezoneOffsetSeconds(zoneId, instant) / 60
  return validateLongitude(longitude) * 4 + equationOfTimeMinutes(instant) - legalOffsetMinutes
}

function trueSolarEpochAt(instant: EpochNanoseconds, longitude: number) {
  return instant + BigInt(trueSolarShiftSeconds(instant, longitude)) * NS_PER_SECOND
}

/** 真太阳时单调递增；二分反解边界，精确到一秒，足以稳定判定时辰与换日归属。 */
export function trueSolarCivilToInstant(date: CivilDate, time: CivilTime, longitude: number) {
  const target = naiveCivilToEpochNanoseconds(date, time)
  const longitudeSeconds = Math.round(validateLongitude(longitude) * 4 * 60)
  const approximate = target - BigInt(longitudeSeconds) * NS_PER_SECOND
  let low = approximate - BigInt(SEARCH_MARGIN_SECONDS) * NS_PER_SECOND
  let high = approximate + BigInt(SEARCH_MARGIN_SECONDS) * NS_PER_SECOND
  while (high - low > NS_PER_SECOND) {
    const middle = low + (high - low) / 2n
    if (trueSolarEpochAt(middle, longitude) < target) low = middle + 1n
    else high = middle
  }
  return high
}

export function wrapSolarMinutes(minutes: number) {
  return ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
}
