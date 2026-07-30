import { describe, expect, it } from 'vitest'
import { formatLunarDate, lunarToCivilDate } from './lunar'

describe('lunar input', () => {
  it('converts a regular lunar date to the shared civil-date contract', () => {
    const input = { year: 2024, month: 1, day: 1, leapMonth: false }
    expect(lunarToCivilDate(input)).toEqual({ year: 2024, month: 2, day: 10 })
    expect(formatLunarDate(input)).toBe('2024年正月初一')
  })

  it('rejects a leap month that does not exist in the selected year', () => {
    expect(() => lunarToCivilDate({ year: 2024, month: 1, day: 1, leapMonth: true }))
      .toThrow('该年可能没有所选闰月')
  })
})
