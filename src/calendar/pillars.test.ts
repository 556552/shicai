import { describe, expect, it } from 'vitest'
import { solarTermsAroundYear } from './facts'
import { calculateFourPillars } from './pillars'
import { STANDARD_BAZI_RULE } from './types'

describe('four pillars', () => {
  it('assigns the exact Li Chun instant to the next year and month', () => {
    const terms = solarTermsAroundYear(2026)
    const liChun = terms.find((term) => term.name === '立春' && term.solarYear === 2026)
    expect(liChun).toBeDefined()
    const before = calculateFourPillars(liChun!.instant - 1n, 'Asia/Shanghai', terms, STANDARD_BAZI_RULE)
    const after = calculateFourPillars(liChun!.instant, 'Asia/Shanghai', terms, STANDARD_BAZI_RULE)
    expect(calculateFourPillars(liChun!.instant, 'Asia/Shanghai', [...terms].reverse(), STANDARD_BAZI_RULE)).toEqual(after)
    expect([before.year.text, before.month.text]).toEqual(['乙巳', '己丑'])
    expect([after.year.text, after.month.text]).toEqual(['丙午', '庚寅'])
  })
})
