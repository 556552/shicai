import { describe, expect, it, vi } from 'vitest'
import { normalizeActionWords, selectActionWord } from './ActionClickEffect'

describe('shared action click effect', () => {
  it('normalizes configurable words without duplicates', () => {
    expect(normalizeActionWords(' 点击\n踩，踩, 践踏 ')).toEqual(['点击', '踩', '践踏'])
    expect(normalizeActionWords(['', ' A ', 'A'])).toEqual(['A'])
  })

  it('avoids an immediate repeat when alternatives exist', () => {
    const random = vi.fn(() => 0)
    expect(selectActionWord(['点击', '踩'], '', random)).toBe('点击')
    expect(selectActionWord(['点击', '踩'], '点击', random)).toBe('踩')
  })
})
