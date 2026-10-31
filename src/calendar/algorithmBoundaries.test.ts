import { describe, expect, it } from 'vitest'
import { calculateBazi } from './solver'
import { instantToCivil, NS_PER_SECOND } from './time'
import { intlTimeZoneOffsetSeconds } from './timezoneFacts'

describe('calendar subsecond boundaries before the Unix epoch', () => {
  it.each([['UTC', 0], ['Asia/Shanghai', 28800], ['America/New_York', -18000]] as const)(
    'keeps the actual %s offset for fractional seconds', (zone, expected) => {
      const start = BigInt(Date.UTC(1960, 0, 1, 15)) * 1_000_000n
      for (const fraction of [1n, NS_PER_SECOND / 2n, NS_PER_SECOND - 1n]) {
        expect(intlTimeZoneOffsetSeconds(zone, start + fraction)).toBe(expected)
      }
    },
  )

  it('keeps a fractional observed instant on the correct side of the Zi-hour boundary', async () => {
    const instant = BigInt(Date.UTC(1960, 0, 1, 15)) * 1_000_000n + NS_PER_SECOND / 2n
    expect(instantToCivil(instant, 'Asia/Shanghai')).toEqual({
      date: { year: 1960, month: 1, day: 1 }, time: { hour: 23, minute: 0, second: 0 },
    })
    const base = { date: { year: 1960, month: 1, day: 1 }, zoneId: 'Asia/Shanghai' }
    const second = await calculateBazi({ ...base, time: { kind: 'observed', time: { hour: 23, minute: 0, second: 0 }, resolution: 'second' } })
    const minute = await calculateBazi({ ...base, time: { kind: 'observed', time: { hour: 23, minute: 0, second: 0 }, resolution: 'minute' } })
    expect(second.candidates[0].pillars).toEqual(minute.candidates[0].pillars)
    expect(second.candidates[0].pillars.hour.branch).toBe('子')
  })
})