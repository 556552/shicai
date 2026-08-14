import { describe, expect, it, vi } from 'vitest'
import {
  actionWordLengthClass,
  createActionBurstMotion,
  normalizeActionWords,
  selectActionBurstVariant,
  selectActionWord,
} from './ActionClickEffect'

describe('shared action click effect', () => {
  it('normalizes configurable words without duplicates', () => {
    expect(normalizeActionWords(' 点击\n踩，踩, 践踏 ')).toEqual(['点击', '踩', '践踏'])
    expect(normalizeActionWords('点击、踩；踩踏;践踏')).toEqual(['点击', '踩', '踩踏', '践踏'])
    expect(normalizeActionWords(['', ' A ', 'A'])).toEqual(['A'])
    expect(normalizeActionWords(Array.from({ length: 21 }, (_, index) => `动作${index}`))).toHaveLength(21)
  })

  it('avoids an immediate repeat when alternatives exist', () => {
    const random = vi.fn(() => 0)
    expect(selectActionWord(['点击', '踩'], '', random)).toBe('点击')
    expect(selectActionWord(['点击', '踩'], '点击', random)).toBe('踩')
  })

  it('directs edge impacts into the viewport and preserves their origin vector', () => {
    expect(createActionBurstMotion(12, 20, 390, 844, 1)).toMatchObject({
      left: 120,
      top: 120,
      originX: -108,
      originY: -100,
    })
    const bottomRight = createActionBurstMotion(380, 830, 390, 844, 2)
    expect(bottomRight.exitX).toBeLessThan(0)
    expect(bottomRight.exitY).toBeLessThan(0)
    expect(createActionBurstMotion(0, 0, 480, 800, 1).left).toBe(120)
    expect(createActionBurstMotion(0, 0, 481, 800, 1).left).toBe(150)
    expect(createActionBurstMotion(470, 20, 481, 800, 1, 'long').left).toBe(301)
  })

  it('directs repeatable variants and typography by word length', () => {
    expect(actionWordLengthClass('踩')).toBe('short')
    expect(actionWordLengthClass('多元冲击')).toBe('medium')
    expect(actionWordLengthClass('这是一个很长的动作词')).toBe('long')
    expect(selectActionBurstVariant(2, '踩', 3)).toBe('echo')
    expect(selectActionBurstVariant(2, '踩', 1)).toBe('punch')
  })
})
