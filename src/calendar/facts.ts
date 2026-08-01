import calendarFacts from './calendar-facts-v1.json'
import { NS_PER_SECOND } from './civil'
import { calendarError } from './errors'
import {
  intlTimeZoneExists,
  intlTimeZoneOffsetCandidates,
  intlTimeZoneOffsetSeconds,
  intlTimeZones,
  intlTimeZoneTransitions,
} from './timezoneFacts'
import { BAZI_JIE_NAMES } from './types'
import type {
  CalendarFactProvider,
  EngineSnapshot,
  SolarTermFact,
} from './types'

const termCache = new Map<number, SolarTermFact[]>()
const termFactsByYear = new Map(calendarFacts.years.map((entry) => [entry.year, entry.terms]))

/** Versioned solar-term facts reported in Beijing standard time by lunar-javascript. */
export function solarTermsForYear(year: number): SolarTermFact[] {
  const cached = termCache.get(year)
  if (cached) return cached
  const source = termFactsByYear.get(year)
  if (!source) throw calendarError('DATA_PACK_INVALID', `${year} 年节气数据读取失败。`, { year }, false)
  const facts = source.map((entry) => {
    if (!BAZI_JIE_NAMES.includes(entry.name as typeof BAZI_JIE_NAMES[number])) {
      throw calendarError('DATA_PACK_INVALID', `${year} 年节气数据无效。`, { year }, false)
    }
    return {
      name: entry.name as typeof BAZI_JIE_NAMES[number],
      solarYear: year,
      instant: BigInt(entry.instantEpochSeconds) * NS_PER_SECOND,
      sourceCivilTime: entry.sourceCivilTime,
    }
  }).sort((left, right) => left.instant < right.instant ? -1 : 1)
  termCache.set(year, facts)
  return facts
}

export function solarTermsAroundYear(year: number) {
  return [year - 1, year, year + 1].flatMap(solarTermsForYear)
    .sort((left, right) => left.instant < right.instant ? -1 : 1)
}

export function engineSnapshot(): EngineSnapshot {
  return {
    engine: 'shicai-calendar@1',
    astronomy: 'lunar-javascript@1.7.7',
    timezone: 'runtime-intl-tzdata@1',
    rules: 'bazi-rules@1',
  }
}

/** Default fact provider is the only adapter allowed to read third-party astronomy and timezone data. */
export const DEFAULT_CALENDAR_FACT_PROVIDER: CalendarFactProvider = Object.freeze({
  getSolarTerms: solarTermsForYear,
  getTimezoneOffsetCandidates: intlTimeZoneOffsetCandidates,
  getTimezoneOffsetSeconds: intlTimeZoneOffsetSeconds,
  getTimezoneTransitions: intlTimeZoneTransitions,
  getDataVersion: engineSnapshot,
  hasTimeZone: intlTimeZoneExists,
  listTimeZones: intlTimeZones,
})
