import { describe, expect, it } from 'vitest'
import { intlTimeZoneTransitions } from './timezoneFacts'
import { calculateBazi } from './solver'
import { civilToInstants, formatInstant, instantToCivil } from './time'

describe('historical short-lived timezone offsets', () => {
  it('detects both changes even when daylight saving lasted less than a week', () => {
    const start = BigInt(Date.parse('2000-10-08T03:30:00Z')) * 1_000_000n
    const end = start + 14n * 86_400_000_000_000n
    expect(intlTimeZoneTransitions('America/Boa_Vista', { start, end })).toHaveLength(2)
  })

  it.each([
    ['America/Argentina/Tucuman', { year: 2004, month: 6, day: 2 }, '2004-06-02T16:00:00Z'],
    ['Pacific/Honolulu', { year: 1933, month: 5, day: 1 }, '1933-05-01T21:30:00Z'],
    ['America/Cambridge_Bay', { year: 2000, month: 11, day: 1 }, '2000-11-01T17:00:00Z'],
  ] as const)('resolves the actual offset in %s even when it lasted less than a month', (zoneId, date, expected) => {
    const time = { hour: 12, minute: 0, second: 0 }
    const matches = civilToInstants(date, time, zoneId)
    expect(matches.map(formatInstant)).toEqual([expected])
    expect(instantToCivil(matches[0], zoneId)).toEqual({ date, time })
  })
})

describe('unknown birth time covers the real local date', () => {
  it.each([
    ['America/Sao_Paulo', { year: 2018, month: 11, day: 4 }, '2018-11-04T03:00:00Z', '2018-11-05T02:00:00Z'],
    ['America/Havana', { year: 2024, month: 3, day: 10 }, '2024-03-10T05:00:00Z', '2024-03-11T04:00:00Z'],
    ['America/Havana', { year: 2024, month: 11, day: 3 }, '2024-11-03T04:00:00Z', '2024-11-04T05:00:00Z'],
    ['Pacific/Kwajalein', { year: 1969, month: 9, day: 30 }, '1969-09-29T13:00:00Z', '1969-10-01T12:00:00Z'],
    ['America/New_York', { year: 2024, month: 3, day: 10 }, '2024-03-10T05:00:00Z', '2024-03-11T04:00:00Z'],
    ['America/New_York', { year: 2024, month: 11, day: 3 }, '2024-11-03T04:00:00Z', '2024-11-04T05:00:00Z'],
    ['Asia/Shanghai', { year: 2100, month: 12, day: 31 }, '2100-12-30T16:00:00Z', '2100-12-31T16:00:00Z'],
  ] as const)('enumerates %s without dropping valid hours or manufacturing gap hours', async (zoneId, date, start, end) => {
    const result = await calculateBazi({ date, zoneId, time: { kind: 'unknown' } })
    expect(result.trace.normalizedRanges).toEqual([{ start, end }])
    for (const segment of result.trace.segments) {
      const middle = (BigInt(Date.parse(segment.start)) + BigInt(Date.parse(segment.end))) * 500_000n
      expect(instantToCivil(middle, zoneId).date).toEqual(date)
    }
  })

  it('rejects a completely skipped date and keeps explicit nonexistent observations invalid', async () => {
    await expect(calculateBazi({ date: { year: 2011, month: 12, day: 30 }, zoneId: 'Pacific/Apia', time: { kind: 'unknown' } }))
      .rejects.toMatchObject({ code: 'NONEXISTENT_LOCAL_TIME' })
    await expect(calculateBazi({ date: { year: 2018, month: 11, day: 4 }, zoneId: 'America/Sao_Paulo',
      time: { kind: 'observed', time: { hour: 0, minute: 30, second: 0 }, resolution: 'minute' } }))
      .rejects.toMatchObject({ code: 'NONEXISTENT_LOCAL_TIME' })
  })
})