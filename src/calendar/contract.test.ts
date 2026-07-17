import { describe, expect, it } from 'vitest'
import { CalendarEngineError } from './errors'
import { DEFAULT_CALENDAR_FACT_PROVIDER } from './facts'
import { calculateBazi, canonicalCalendarJson } from './solver'
import { civilToInstants, formatZonedInstant } from './time'
import { STANDARD_BAZI_RULE, type CalendarFactProvider, type CalendarInput } from './types'

const validInput: CalendarInput = {
  date: { year: 2000, month: 1, day: 7 },
  time: { kind: 'observed', time: { hour: 12, minute: 0, second: 0 }, resolution: 'second' },
  zoneId: 'Asia/Shanghai',
}

async function expectCalendarError(promise: Promise<unknown>, code: CalendarEngineError['code']) {
  try {
    await promise
    throw new Error(`Expected ${code}`)
  } catch (error) {
    expect(error).toBeInstanceOf(CalendarEngineError)
    expect((error as CalendarEngineError).code).toBe(code)
  }
}

describe('Calendar Engine V1 contract', () => {
  it('returns stable machine-readable input and rule errors', async () => {
    await expectCalendarError(calculateBazi({ ...validInput, date: { year: 2000, month: 2, day: 30 } }), 'INVALID_DATE')
    await expectCalendarError(calculateBazi({ ...validInput, zoneId: 'Mars/Olympus_Mons' }), 'UNKNOWN_TIME_ZONE')
    await expectCalendarError(calculateBazi(validInput, {
      ...STANDARD_BAZI_RULE,
      label: 'tampered',
    }), 'RULE_PROFILE_INVALID')
    await expectCalendarError(calculateBazi({
      date: { year: 2024, month: 3, day: 10 },
      time: { kind: 'observed', time: { hour: 2, minute: 30, second: 0 }, resolution: 'minute' },
      zoneId: 'America/New_York',
    }), 'NONEXISTENT_LOCAL_TIME')
  })

  it('routes timezone facts through an injected provider', async () => {
    let offsetReads = 0
    const facts: CalendarFactProvider = {
      ...DEFAULT_CALENDAR_FACT_PROVIDER,
      getTimezoneOffsetSeconds: (zoneId, instant) => {
        offsetReads += 1
        return DEFAULT_CALENDAR_FACT_PROVIDER.getTimezoneOffsetSeconds(zoneId, instant)
      },
      getDataVersion: () => ({
        ...DEFAULT_CALENDAR_FACT_PROVIDER.getDataVersion(),
        timezone: 'fixture-tzdb@1',
      }),
    }
    const result = await calculateBazi(validInput, STANDARD_BAZI_RULE, facts)
    expect(offsetReads).toBeGreaterThan(0)
    expect(result.snapshot.timezone).toBe('fixture-tzdb@1')
  })

  it('rejects incomplete solar-term providers', async () => {
    const facts: CalendarFactProvider = {
      ...DEFAULT_CALENDAR_FACT_PROVIDER,
      getSolarTerms: () => [],
    }
    await expectCalendarError(calculateBazi(validInput, STANDARD_BAZI_RULE, facts), 'DATA_PACK_INVALID')
  })

  it('rejects providers without a complete version snapshot', async () => {
    const facts: CalendarFactProvider = {
      ...DEFAULT_CALENDAR_FACT_PROVIDER,
      getDataVersion: () => ({
        ...DEFAULT_CALENDAR_FACT_PROVIDER.getDataVersion(),
        timezone: '',
      }),
    }
    await expectCalendarError(calculateBazi(validInput, STANDARD_BAZI_RULE, facts), 'DATA_PACK_INVALID')
  })

  it('canonicalizes object keys and undefined values deterministically', () => {
    expect(canonicalCalendarJson({ z: 1, a: undefined, b: [1, undefined, { d: 2, c: 1 }] }))
      .toBe('{"b":[1,null,{"c":1,"d":2}],"z":1}')
  })

  it('can resolve civil time using only the frozen provider contract', () => {
    const instants = civilToInstants(
      { year: 2024, month: 11, day: 3 },
      { hour: 1, minute: 30, second: 0 },
      'America/New_York',
      DEFAULT_CALENDAR_FACT_PROVIDER,
    )
    expect(instants).toHaveLength(2)
    expect(civilToInstants(
      { year: 1900, month: 1, day: 1 },
      { hour: 12, minute: 0, second: 0 },
      'Africa/Blantyre',
      DEFAULT_CALENDAR_FACT_PROVIDER,
    )).toHaveLength(1)
  })

  it('preserves historical second-level offsets in trace-ready text', () => {
    const [instant] = civilToInstants(
      { year: 1900, month: 1, day: 1 },
      { hour: 12, minute: 0, second: 0 },
      'Africa/Blantyre',
      DEFAULT_CALENDAR_FACT_PROVIDER,
    )
    expect(formatZonedInstant(instant, 'Africa/Blantyre')).toBe('1900-01-01T12:00:00+02:10:18[Africa/Blantyre]')
  })

  it('supports the complete first and last V1 birth dates', async () => {
    const first = await calculateBazi({ ...validInput, date: { year: 1900, month: 1, day: 1 } })
    const last = await calculateBazi({
      ...validInput,
      date: { year: 2100, month: 12, day: 31 },
      time: { kind: 'unknown' },
    })
    expect(first.candidates).toHaveLength(1)
    expect(last.candidates.length).toBeGreaterThan(1)
  })
})
