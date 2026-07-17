import { Solar } from 'lunar-javascript'
import moment from 'moment-timezone'
import { naiveCivilToEpochNanoseconds, NS_PER_MILLISECOND, NS_PER_SECOND } from './civil'
import { calendarError, isCalendarEngineError } from './errors'
import { BAZI_JIE_NAMES } from './types'
import type {
  CalendarFactProvider,
  EngineSnapshot,
  EpochNanoseconds,
  InstantRange,
  SolarTermFact,
  TimezoneTransitionFact,
} from './types'

const BEIJING_STANDARD_OFFSET_SECONDS = 8 * 3600
const termCache = new Map<number, SolarTermFact[]>()

function requireTimeZone(zoneId: string) {
  const zone = moment.tz.zone(zoneId)
  if (!zone) throw calendarError('UNKNOWN_TIME_ZONE', `未知时区：${zoneId}`, { zoneId })
  return zone
}

function offsetSeconds(offsetMinutesWest: number) {
  return Math.round(-offsetMinutesWest * 60)
}

/** Versioned solar-term facts reported in Beijing standard time by lunar-javascript. */
export function solarTermsForYear(year: number): SolarTermFact[] {
  const cached = termCache.get(year)
  if (cached) return cached
  try {
    const table = Solar.fromYmdHms(year, 7, 1, 12, 0, 0).getLunar().getJieQiTable()
    const facts = BAZI_JIE_NAMES.map((name) => {
      const solar = table[name]
      if (!solar || solar.getYear() !== year) {
        throw calendarError('DATA_PACK_INVALID', `缺少 ${year} 年${name}数据。`, { name, year }, false)
      }
      const date = { year: solar.getYear(), month: solar.getMonth(), day: solar.getDay() }
      const time = { hour: solar.getHour(), minute: solar.getMinute(), second: solar.getSecond() }
      return {
        name,
        solarYear: year,
        instant: naiveCivilToEpochNanoseconds(date, time) - BigInt(BEIJING_STANDARD_OFFSET_SECONDS) * NS_PER_SECOND,
        sourceCivilTime: solar.toYmdHms(),
      }
    }).sort((left, right) => left.instant < right.instant ? -1 : 1)
    termCache.set(year, facts)
    return facts
  } catch (error) {
    if (isCalendarEngineError(error)) throw error
    throw calendarError('DATA_PACK_INVALID', `${year} 年节气数据读取失败。`, { year }, false)
  }
}

export function solarTermsAroundYear(year: number) {
  return [year - 1, year, year + 1].flatMap(solarTermsForYear)
    .sort((left, right) => left.instant < right.instant ? -1 : 1)
}

export function engineSnapshot(): EngineSnapshot {
  return {
    engine: 'shicai-calendar@1',
    astronomy: 'lunar-javascript@1.7.7',
    timezone: `moment-timezone@${moment.tz.version}/${moment.tz.dataVersion}`,
    rules: 'bazi-rules@1',
  }
}

function timezoneTransitions(zoneId: string, range?: InstantRange): TimezoneTransitionFact[] {
  const zone = requireTimeZone(zoneId)
  return zone.untils.flatMap((until, index) => {
    if (!Number.isFinite(until)) return []
    const instant = BigInt(Math.trunc(until)) * NS_PER_MILLISECOND
    if (range && (instant <= range.start || instant >= range.end)) return []
    const offsetBeforeSeconds = offsetSeconds(zone.offsets[index])
    const offsetAfterSeconds = offsetSeconds(zone.offsets[index + 1])
    if (!Number.isFinite(offsetBeforeSeconds) || !Number.isFinite(offsetAfterSeconds)) {
      throw calendarError('DATA_PACK_INVALID', `时区 ${zoneId} 的跳变数据无效。`, { zoneId }, false)
    }
    return [{ instant, offsetBeforeSeconds, offsetAfterSeconds }]
  })
}

/** Default fact provider is the only adapter allowed to read third-party astronomy and timezone data. */
export const DEFAULT_CALENDAR_FACT_PROVIDER: CalendarFactProvider = Object.freeze({
  getSolarTerms: solarTermsForYear,
  getTimezoneOffsetCandidates: (zoneId: string) => [
    ...new Set(requireTimeZone(zoneId).offsets.map(offsetSeconds)),
  ],
  getTimezoneOffsetSeconds: (zoneId: string, instant: EpochNanoseconds) => {
    const milliseconds = Number(instant / NS_PER_MILLISECOND)
    return offsetSeconds(requireTimeZone(zoneId).utcOffset(milliseconds))
  },
  getTimezoneTransitions: timezoneTransitions,
  getDataVersion: engineSnapshot,
  hasTimeZone: (zoneId: string) => Boolean(moment.tz.zone(zoneId)),
  listTimeZones: () => moment.tz.names(),
})
