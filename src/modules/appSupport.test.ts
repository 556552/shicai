import { describe, expect, it } from 'vitest'
import { normalizedWeight } from './appSupport'

describe('app support random helpers', () => {
  it('normalizes material weights into a bounded finite range', () => {
    expect(normalizedWeight(1.23456)).toBe(1.235)
    expect(normalizedWeight(Number.POSITIVE_INFINITY)).toBe(0)
    expect(normalizedWeight(Number.NaN)).toBe(0)
    expect(normalizedWeight(-1)).toBe(0)
    expect(normalizedWeight(2_000_000)).toBe(1_000_000)
    expect(normalizedWeight(Symbol('bad-weight'))).toBe(0)
    expect(normalizedWeight({ valueOf: () => { throw new Error('bad weight') } })).toBe(0)
  })
})
