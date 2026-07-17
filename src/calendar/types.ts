export type EpochNanoseconds = bigint

export const CALENDAR_SUPPORTED_RANGE = Object.freeze({ minYear: 1900, maxYear: 2100 })

export type CivilDate = {
  year: number
  month: number
  day: number
}

export type CivilTime = {
  hour: number
  minute: number
  second: number
}

export type CalendarTimeInput =
  | { kind: 'unknown' }
  | { kind: 'observed'; time: CivilTime; resolution: 'hour' | 'minute' | 'second' }
  | { kind: 'range'; start: CivilTime; end: CivilTime }

export type CalendarEvidence = {
  source?: string
  note?: string
}

export type CalendarInput = {
  date: CivilDate
  time: CalendarTimeInput
  zoneId: string
  evidence?: CalendarEvidence
}

export type DayBoundaryStrategy = 'zi_start_next_day' | 'civil_midnight'
export type BaziRuleProfileId = 'standard_bazi_v1' | 'midnight_day_v1'

export type BaziRuleProfile = {
  id: BaziRuleProfileId
  label: string
  dayBoundary: DayBoundaryStrategy
  boundaryPolicy: 'half_open_next'
  yearBoundary: 'li_chun'
  monthBoundary: 'jie'
  timeBasis: 'civil_time'
}

export const STANDARD_BAZI_RULE: BaziRuleProfile = Object.freeze({
  id: 'standard_bazi_v1',
  label: '子初换日',
  dayBoundary: 'zi_start_next_day',
  boundaryPolicy: 'half_open_next',
  yearBoundary: 'li_chun',
  monthBoundary: 'jie',
  timeBasis: 'civil_time',
})

export const MIDNIGHT_BAZI_RULE: BaziRuleProfile = Object.freeze({
  id: 'midnight_day_v1',
  label: '午夜换日',
  dayBoundary: 'civil_midnight',
  boundaryPolicy: 'half_open_next',
  yearBoundary: 'li_chun',
  monthBoundary: 'jie',
  timeBasis: 'civil_time',
})

export type Pillar = {
  stem: string
  branch: string
  text: string
  cycleIndex: number
}

export type FourPillars = {
  year: Pillar
  month: Pillar
  day: Pillar
  hour: Pillar
}

export const BAZI_JIE_NAMES = [
  '小寒', '立春', '惊蛰', '清明', '立夏', '芒种',
  '小暑', '立秋', '白露', '寒露', '立冬', '大雪',
] as const

export type JieName = typeof BAZI_JIE_NAMES[number]

export type SolarTermFact = {
  name: JieName
  instant: EpochNanoseconds
  solarYear: number
  sourceCivilTime: string
}

export type EngineSnapshot = {
  engine: string
  astronomy: string
  timezone: string
  rules: string
}

export type TimezoneTransitionFact = {
  instant: EpochNanoseconds
  offsetBeforeSeconds: number
  offsetAfterSeconds: number
}

export type CalendarFactProvider = {
  getSolarTerms: (solarYear: number) => SolarTermFact[]
  getTimezoneOffsetCandidates: (zoneId: string) => number[]
  getTimezoneOffsetSeconds: (zoneId: string, instant: EpochNanoseconds) => number
  getTimezoneTransitions: (zoneId: string, range?: InstantRange) => TimezoneTransitionFact[]
  getDataVersion: () => EngineSnapshot
  hasTimeZone: (zoneId: string) => boolean
  listTimeZones: () => string[]
}

export type InstantRange = {
  start: EpochNanoseconds
  end: EpochNanoseconds
}

export type TraceBoundaryType = 'INPUT' | 'HOUR' | 'DAY' | 'SOLAR_TERM' | 'TIMEZONE'

export type TraceBoundary = {
  instant: string
  types: TraceBoundaryType[]
  label: string
}

export type TraceSegment = {
  start: string
  end: string
  localStart: string
  localEnd: string
  pillars: string
}

export type CalculationTrace = {
  normalizedRanges: Array<{ start: string; end: string }>
  boundaries: TraceBoundary[]
  segments: TraceSegment[]
}

export type CandidateInterval = {
  start: string
  end: string
  localStart: string
  localEnd: string
}

export type BaziCandidate = {
  id: string
  pillars: FourPillars
  intervals: CandidateInterval[]
}

export type EvidenceAssessment = {
  calculation: 'verified' | 'bounded'
  inputTime: 'exact' | 'approximate' | 'unknown'
  historicalTimezone: 'verified' | 'uncertain'
  confidence: 'high' | 'medium' | 'low'
}

export type CalendarEngineResult = {
  input: CalendarInput
  rule: BaziRuleProfile
  candidates: BaziCandidate[]
  certainty: EvidenceAssessment
  warnings: string[]
  trace: CalculationTrace
  snapshot: EngineSnapshot
  fingerprint: string
  createdAt: string
}
