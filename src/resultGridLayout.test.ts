import { describe, expect, it, vi } from 'vitest'
import { initialResultGridWidth, resultGridColumnCount } from './resultGridLayout'

describe('fullscreen result layout', () => {
  it('uses the available stage width only for compact fullscreen results', () => {
    vi.stubGlobal('window', { innerWidth: 1920 })
    expect(initialResultGridWidth(true)).toBe(1280)
    expect(initialResultGridWidth(true, 'compact')).toBe(1760)
    expect(initialResultGridWidth(true, 'presentation')).toBe(1280)
    expect(initialResultGridWidth(false)).toBe(0)
    expect(initialResultGridWidth(false, 'compact')).toBe(0)
    vi.unstubAllGlobals()
  })

  it.each([
    ['standard', 1280, 2], ['comfortable', 1280, 2],
    ['compact', 1280, 11], ['presentation', 1280, 1],
    ['standard', 1920, 2], ['compact', 1920, 17],
    ['compact', 2560, 23], ['compact', 3440, 30],
    ['compact', 207, 1], ['compact', 208, 2], ['compact', 390, 3],
    ['standard', 632, 1], ['compact', 96, 1],
  ] as const)('keeps %s virtual rows aligned at %ipx', (density, width, expected) => {
    expect(resultGridColumnCount(true, 'card', density, width)).toBe(expected)
  })

  it.each([10, 20, 30, 40, 50])('honors %i fixed columns across viewport widths', (columns) => {
    for (const width of [0, 390, 1280, 2560, 5080]) {
      expect(resultGridColumnCount(true, 'card', 'compact', width, columns)).toBe(columns)
    }
    expect(resultGridColumnCount(true, 'document', 'compact', 1280, columns)).toBe(1)
    expect(resultGridColumnCount(false, 'card', 'compact', 1280, columns)).toBe(1)
  })

  it('falls back to compact automatic columns for invalid overrides', () => {
    for (const columns of [0, -1, 1.5, NaN, Infinity, undefined]) {
      expect(resultGridColumnCount(true, 'card', 'compact', 2560, columns)).toBe(23)
    }
  })

  it('keeps reader and inline results in a single logical column', () => {
    expect(resultGridColumnCount(true, 'document', 'compact', 1280)).toBe(1)
    expect(resultGridColumnCount(false, 'card', 'compact', 1280)).toBe(1)
    expect(resultGridColumnCount(true, 'card', 'compact', 0)).toBe(1)
  })
})