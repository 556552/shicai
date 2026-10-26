import { describe, expect, it } from 'vitest'
import { formatCompetitionDetail, formatCompetitionNumber, formatCompetitionSummary } from './competitionDisplay'

describe('competition display precision', () => {
  it.each([
    [70.001, '70.001'], [70.002, '70.002'], [0.001, '0.001'], [-0.001, '-0.001'],
  ])('preserves configurable score precision for %s', (value, expected) => {
    expect(formatCompetitionNumber(value)).toBe(expected)
  })

  it.each([formatCompetitionNumber, formatCompetitionDetail, formatCompetitionSummary])('normalizes displayed negative zero', (format) => {
    expect(format(-0)).toBe('0')
    expect(format(-0.00001)).toBe('0')
  })

  it('keeps integer grouping and one-decimal samples concise', () => {
    expect(formatCompetitionNumber(12000)).toBe('12,000')
    expect(formatCompetitionNumber(72.5)).toBe('72.5')
    expect(formatCompetitionSummary(72.5)).toBe('72.5')
  })

  it('uses explicit precision for summary and detailed statistics', () => {
    expect(formatCompetitionNumber(72.123)).toBe('72.123')
    expect(formatCompetitionDetail(72.123)).toBe('72.12')
    expect(formatCompetitionSummary(72.123)).toBe('72.1')
    expect(formatCompetitionDetail(1.005)).toBe('1.01')
  })
})