import { calendarError } from './errors'
import { CALENDAR_SUPPORTED_RANGE } from './types'
import type { CivilDate, CivilTime, EpochNanoseconds } from './types'

export const NS_PER_SECOND = 1_000_000_000n
export const NS_PER_MILLISECOND = 1_000_000n
export const SECONDS_PER_DAY = 86_400

function floorDiv(value: bigint, divisor: bigint) {
  let quotient = value / divisor
  if (value < 0n && value % divisor !== 0n) quotient -= 1n
  return quotient
}

export function isLeapYear(year: number) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}

export function daysInMonth(year: number, month: number) {
  if (month === 2) return isLeapYear(year) ? 29 : 28
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

export function validateCivilDate(date: CivilDate) {
  validateGregorianDate(date)
  if (date.year < CALENDAR_SUPPORTED_RANGE.minYear || date.year > CALENDAR_SUPPORTED_RANGE.maxYear) {
    throw calendarError(
      'DATA_OUT_OF_RANGE',
      `当前历法数据支持 ${CALENDAR_SUPPORTED_RANGE.minYear} 至 ${CALENDAR_SUPPORTED_RANGE.maxYear} 年。`,
      { year: date.year },
    )
  }
}

/** Gregorian validity is separate from the narrower V1 birth-input range. */
export function validateGregorianDate(date: CivilDate) {
  if (!Number.isInteger(date.year)) {
    throw calendarError('INVALID_DATE', '年份无效。', { year: date.year })
  }
  if (!Number.isInteger(date.month) || date.month < 1 || date.month > 12) {
    throw calendarError('INVALID_DATE', '月份无效。', { month: date.month })
  }
  if (!Number.isInteger(date.day) || date.day < 1 || date.day > daysInMonth(date.year, date.month)) {
    throw calendarError('INVALID_DATE', '日期无效。', { day: date.day, month: date.month, year: date.year })
  }
}

export function validateCivilTime(time: CivilTime) {
  if (!Number.isInteger(time.hour) || time.hour < 0 || time.hour > 23) {
    throw calendarError('INVALID_TIME', '小时无效。', { hour: time.hour })
  }
  if (!Number.isInteger(time.minute) || time.minute < 0 || time.minute > 59) {
    throw calendarError('INVALID_TIME', '分钟无效。', { minute: time.minute })
  }
  if (!Number.isInteger(time.second) || time.second < 0 || time.second > 59) {
    throw calendarError('INVALID_TIME', '秒数无效。', { second: time.second })
  }
}

/** Proleptic Gregorian date to Unix epoch day, without relying on the host Date implementation. */
export function civilDateToEpochDay(date: CivilDate) {
  let year = date.year
  const month = date.month
  year -= month <= 2 ? 1 : 0
  const era = Math.floor(year / 400)
  const yearOfEra = year - era * 400
  const shiftedMonth = month + (month > 2 ? -3 : 9)
  const dayOfYear = Math.floor((153 * shiftedMonth + 2) / 5) + date.day - 1
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear
  return era * 146_097 + dayOfEra - 719_468
}

export function epochDayToCivilDate(epochDay: number): CivilDate {
  const z = epochDay + 719_468
  const era = Math.floor(z / 146_097)
  const dayOfEra = z - era * 146_097
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36_524) - Math.floor(dayOfEra / 146_096)) / 365)
  let year = yearOfEra + era * 400
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100))
  const shiftedMonth = Math.floor((5 * dayOfYear + 2) / 153)
  const day = dayOfYear - Math.floor((153 * shiftedMonth + 2) / 5) + 1
  const month = shiftedMonth + (shiftedMonth < 10 ? 3 : -9)
  year += month <= 2 ? 1 : 0
  return { year, month, day }
}

export function addCivilDays(date: CivilDate, days: number) {
  return epochDayToCivilDate(civilDateToEpochDay(date) + days)
}

export function compareCivilDate(left: CivilDate, right: CivilDate) {
  return civilDateToEpochDay(left) - civilDateToEpochDay(right)
}

/** Frozen V1 names; ordinal 0 is 1970-01-01 in the proleptic Gregorian calendar. */
export function civilDateToOrdinal(date: CivilDate) {
  return civilDateToEpochDay(date)
}

export function ordinalToCivilDate(ordinal: number) {
  return epochDayToCivilDate(ordinal)
}

export function addDays(date: CivilDate, days: number) {
  return addCivilDays(date, days)
}

export function compareDate(left: CivilDate, right: CivilDate) {
  return compareCivilDate(left, right)
}

export function civilTimeToSecond(time: CivilTime) {
  return time.hour * 3600 + time.minute * 60 + time.second
}

export function secondToCivilTime(secondOfDay: number): CivilTime {
  return {
    hour: Math.floor(secondOfDay / 3600),
    minute: Math.floor((secondOfDay % 3600) / 60),
    second: secondOfDay % 60,
  }
}

export function naiveCivilToEpochNanoseconds(date: CivilDate, time: CivilTime) {
  return (BigInt(civilDateToEpochDay(date)) * BigInt(SECONDS_PER_DAY) + BigInt(civilTimeToSecond(time))) * NS_PER_SECOND
}

export function epochNanosecondsToNaiveCivil(instant: EpochNanoseconds) {
  const epochSecond = floorDiv(instant, NS_PER_SECOND)
  const epochDay = floorDiv(epochSecond, BigInt(SECONDS_PER_DAY))
  const secondOfDay = Number(epochSecond - epochDay * BigInt(SECONDS_PER_DAY))
  return { date: epochDayToCivilDate(Number(epochDay)), time: secondToCivilTime(secondOfDay) }
}

export function compareCivilTime(left: CivilTime, right: CivilTime) {
  return civilTimeToSecond(left) - civilTimeToSecond(right)
}

function pad(value: number, width = 2) {
  return String(value).padStart(width, '0')
}

export function formatCivil(date: CivilDate, time?: CivilTime) {
  const dateText = `${pad(date.year, 4)}-${pad(date.month)}-${pad(date.day)}`
  return time ? `${dateText} ${pad(time.hour)}:${pad(time.minute)}:${pad(time.second)}` : dateText
}

export function formatInstant(instant: EpochNanoseconds) {
  const civil = epochNanosecondsToNaiveCivil(instant)
  return `${formatCivil(civil.date, civil.time).replace(' ', 'T')}Z`
}

export function parseCivilDate(value: string): CivilDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) throw calendarError('INVALID_DATE', '请输入完整出生日期。', { value })
  const date = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }
  validateCivilDate(date)
  return date
}

export function parseCivilTime(value: string): CivilTime {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value)
  if (!match) throw calendarError('INVALID_TIME', '请输入有效时间。', { value })
  const time = { hour: Number(match[1]), minute: Number(match[2]), second: Number(match[3] ?? 0) }
  validateCivilTime(time)
  return time
}
