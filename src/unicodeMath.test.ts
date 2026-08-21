import { describe, expect, it } from 'vitest'
import { hasUnicodeMathSignal, unicodeMathToTex } from './unicodeMath'

describe('unicode math recovery', () => {
  it('turns copied page formulas back into TeX', () => {
    expect(hasUnicodeMathSignal('x² + ½')).toBe(true)
    expect(unicodeMathToTex('x² + ½')).toBe('x^{2} + \\frac{1}{2}')
    expect(unicodeMathToTex('∑nᵢ')).toBe('\\sum n_{i}')
    expect(unicodeMathToTex('a × b')).toBe('a \\times b')
    expect(unicodeMathToTex('\\times')).toBe('\\times')
  })
})
