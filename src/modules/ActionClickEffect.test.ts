import { describe, expect, it, vi } from 'vitest'
import {
  actionWordLengthClass,
  createActionBurstMotion,
  normalizeActionWords,
  selectActionBurstVariant,
  selectActionWord,
} from './ActionClickEffect'
import { createSpiderVerseGeometry } from './spiderVerseGeometry'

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

  it('keeps action motion finite for degenerate browser metrics', () => {
    const motion = createActionBurstMotion(Number.NaN, Number.POSITIVE_INFINITY, Number.NaN, Number.NaN, Number.NaN)
    for (const value of Object.values(motion)) expect(Number.isFinite(value)).toBe(true)
  })

  it('directs repeatable variants and typography by word length', () => {
    expect(actionWordLengthClass('踩')).toBe('short')
    expect(actionWordLengthClass('多元冲击')).toBe('medium')
    expect(actionWordLengthClass('这是一个很长的动作词')).toBe('long')
    expect(selectActionBurstVariant(2, '踩', 3)).toBe('echo')
    expect(selectActionBurstVariant(2, '踩', 1)).toBe('punch')
  })

  it('builds a viewport-wide web sling toward the opposite edge', () => {
    const fromLeft = createSpiderVerseGeometry(80, 42, 1200, 800, 1)
    expect(fromLeft).toMatchObject({
      pointerX: 80,
      pointerY: 42,
      anchorX: 1134,
      viewportHeight: 800,
      viewportWidth: 1200,
    })
    expect(fromLeft.primaryPath).toMatch(/^M 80 42 Q /)
    expect(fromLeft.crossPath).toContain(' 936 704')

    const fromRight = createSpiderVerseGeometry(1120, 42, 1200, 800, 2)
    expect(fromRight.anchorX).toBe(66)
    expect(fromRight.secondaryAnchorX).toBe(264)
  })

  it('clamps web origins and anchors for tiny or out-of-range viewports', () => {
    const geometry = createSpiderVerseGeometry(-40, 999, 180, 120, 3)
    expect(geometry.pointerX).toBe(0)
    expect(geometry.pointerY).toBe(120)
    expect(geometry.anchorX).toBe(162)
    expect(geometry.anchorY).toBeGreaterThanOrEqual(18)
    expect(geometry.anchorY).toBeLessThanOrEqual(102)
    expect(geometry.primaryPath).not.toMatch(/NaN|Infinity/)
    expect(geometry.echoPath).not.toMatch(/NaN|Infinity/)
  })

  it('keeps degenerate viewport inputs finite and inside the viewport', () => {
    const geometry = createSpiderVerseGeometry(Number.NaN, Number.POSITIVE_INFINITY, 1, 1, Number.NaN)
    expect(geometry).toMatchObject({
      pointerX: 0.5,
      pointerY: 0.5,
      viewportHeight: 1,
      viewportWidth: 1,
    })
    for (const value of [
      geometry.anchorX,
      geometry.anchorY,
      geometry.crossControlX,
      geometry.crossControlY,
      geometry.pointerX,
      geometry.pointerY,
      geometry.secondaryAnchorX,
      geometry.secondaryAnchorY,
    ]) {
      expect(Number.isFinite(value)).toBe(true)
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThanOrEqual(1)
    }
    expect(geometry.primaryPath).not.toMatch(/NaN|Infinity/)
    expect(geometry.crossPath).not.toMatch(/NaN|Infinity/)
  })
})
