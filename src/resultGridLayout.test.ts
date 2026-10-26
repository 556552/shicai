import { describe, expect, it, vi } from 'vitest'
import { initialResultGridWidth, resultGridColumnCount } from './resultGridLayout'

describe('fullscreen result layout', () => {
  it('caps the preview stage to the design width on wide screens', () => {
    vi.stubGlobal('window', { innerWidth: 1920 })
    expect(initialResultGridWidth(true)).toBe(1280)
    expect(initialResultGridWidth(false)).toBe(0)
    vi.unstubAllGlobals()
  })

  it.each([
    ['standard', 1280, 2], ['comfortable', 1280, 2],
    ['compact', 1280, 3], ['presentation', 1280, 1],
    ['standard', 1920, 2], ['compact', 1920, 3],
    ['standard', 632, 1], ['compact', 416, 1],
  ] as const)('keeps %s virtual rows aligned at %ipx', (density, width, expected) => {
    expect(resultGridColumnCount(true, 'card', density, width)).toBe(expected)
  })

  it('keeps reader and inline results in a single logical column', () => {
    expect(resultGridColumnCount(true, 'document', 'compact', 1280)).toBe(1)
    expect(resultGridColumnCount(false, 'card', 'compact', 1280)).toBe(1)
    expect(resultGridColumnCount(true, 'card', 'compact', 0)).toBe(1)
  })
})