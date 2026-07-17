import { describe, expect, it } from 'vitest'
import { calculateBazi } from './solver'
import { MIDNIGHT_BAZI_RULE, STANDARD_BAZI_RULE, type CalendarInput } from './types'

const unknownTimeInput: CalendarInput = {
  date: { year: 1990, month: 1, day: 1 },
  time: { kind: 'unknown' },
  zoneId: 'Asia/Shanghai',
}

describe('candidate solver', () => {
  it('enumerates the whole day by events and preserves the Zi-hour day boundary', async () => {
    const result = await calculateBazi(unknownTimeInput, STANDARD_BAZI_RULE)
    expect(result.candidates).toHaveLength(13)
    expect(result.trace.segments).toHaveLength(13)
    expect(result.trace.boundaries.some((boundary) => boundary.label.includes('子初换日'))).toBe(true)
    expect(result.fingerprint).toMatch(/^[a-f0-9]{64}$/)
  })

  it('groups non-adjacent Zi-hour intervals under the midnight rule', async () => {
    const result = await calculateBazi(unknownTimeInput, MIDNIGHT_BAZI_RULE)
    expect(result.candidates).toHaveLength(12)
    expect(result.candidates.some((candidate) => candidate.intervals.length === 2)).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('子初换日'))).toBe(true)
  })

  it('keeps a minute-resolution observation as one bounded candidate', async () => {
    const result = await calculateBazi({
      ...unknownTimeInput,
      time: { kind: 'observed', time: { hour: 12, minute: 30, second: 0 }, resolution: 'minute' },
    })
    expect(result.candidates).toHaveLength(1)
    expect(result.certainty.inputTime).toBe('approximate')
    expect(result.trace.segments).toHaveLength(1)
  })

  it('rejects a zero-length approximate range instead of treating it as a full day', async () => {
    await expect(calculateBazi({
      ...unknownTimeInput,
      time: {
        kind: 'range',
        start: { hour: 9, minute: 0, second: 0 },
        end: { hour: 9, minute: 0, second: 0 },
      },
    })).rejects.toThrow('最早时间与最晚时间不能相同')
  })
})
