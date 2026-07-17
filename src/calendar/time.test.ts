import { describe, expect, it } from 'vitest'
import {
  addDays,
  civilDateToEpochDay,
  civilDateToOrdinal,
  civilToInstants,
  compareDate,
  epochDayToCivilDate,
  formatZonedInstant,
  NS_PER_SECOND,
  ordinalToCivilDate,
  resolveLocalInterval,
} from './time'

describe('calendar civil time', () => {
  it('converts Gregorian dates with a stable integer epoch', () => {
    expect(civilDateToEpochDay({ year: 1970, month: 1, day: 1 })).toBe(0)
    expect(epochDayToCivilDate(0)).toEqual({ year: 1970, month: 1, day: 1 })
    expect(epochDayToCivilDate(civilDateToEpochDay({ year: 2000, month: 2, day: 29 })))
      .toEqual({ year: 2000, month: 2, day: 29 })
    expect(civilDateToOrdinal({ year: 1970, month: 1, day: 1 })).toBe(0)
    expect(ordinalToCivilDate(0)).toEqual({ year: 1970, month: 1, day: 1 })
    expect(addDays({ year: 2000, month: 1, day: 1 }, 365)).toEqual({ year: 2000, month: 12, day: 31 })
    expect(compareDate({ year: 2000, month: 1, day: 2 }, { year: 2000, month: 1, day: 1 })).toBe(1)
  })

  it('resolves ordinary local time and retains its IANA zone', () => {
    const instants = civilToInstants(
      { year: 1990, month: 1, day: 1 },
      { hour: 12, minute: 30, second: 0 },
      'Asia/Shanghai',
    )
    expect(instants).toHaveLength(1)
    expect(formatZonedInstant(instants[0], 'Asia/Shanghai')).toBe('1990-01-01T12:30:00+08:00[Asia/Shanghai]')
  })

  it('returns both real instants in a daylight-saving overlap', () => {
    const instants = civilToInstants(
      { year: 2024, month: 11, day: 3 },
      { hour: 1, minute: 30, second: 0 },
      'America/New_York',
    )
    expect(instants).toHaveLength(2)
    expect(instants.map((instant) => formatZonedInstant(instant, 'America/New_York'))).toEqual([
      '2024-11-03T01:30:00-04:00[America/New_York]',
      '2024-11-03T01:30:00-05:00[America/New_York]',
    ])
  })

  it('keeps minute intervals exact at both daylight-saving transitions', () => {
    const date = { year: 2024, month: 11, day: 3 }
    const repeated = resolveLocalInterval(
      date,
      { hour: 1, minute: 59, second: 0 },
      date,
      { hour: 2, minute: 0, second: 0 },
      'America/New_York',
    )
    expect(repeated).toHaveLength(2)
    expect(repeated.every((range) => range.end - range.start === 60n * NS_PER_SECOND)).toBe(true)

    const springDate = { year: 2024, month: 3, day: 10 }
    const spring = resolveLocalInterval(
      springDate,
      { hour: 1, minute: 59, second: 0 },
      springDate,
      { hour: 2, minute: 0, second: 0 },
      'America/New_York',
    )
    expect(spring).toHaveLength(1)
    expect(spring[0].end - spring[0].start).toBe(60n * NS_PER_SECOND)
  })
})
