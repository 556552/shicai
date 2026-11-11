import { describe, expect, it, vi } from 'vitest'
import { buildDisplayItem } from './displayEngine'
import { initialResultGridWidth, resultGridColumnCount, resultGridContentMinWidth } from './resultGridLayout'

describe('fullscreen result layout', () => {
  it('uses the available stage width for every fullscreen density', () => {
    vi.stubGlobal('window', { innerWidth: 1920 })
    expect(initialResultGridWidth(true)).toBe(1872)
    expect(initialResultGridWidth(false)).toBe(0)
    vi.stubGlobal('window', { innerWidth: 390 })
    expect(initialResultGridWidth(true)).toBe(342)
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

  it.each([10, 20, 30, 40, 50])('keeps narrow screens readable with up to %i requested columns', (columns) => {
    for (const [width, maximum] of [[390, 9], [1280, 29], [1752, 40], [2192, 50], [2560, 58], [5080, 115]]) {
      expect(resultGridColumnCount(true, 'card', 'compact', width, columns)).toBe(Math.min(columns, maximum))
    }
    // 服务端渲染还没有容器宽度，首次客户端测量后再按实际空间收敛。
    expect(resultGridColumnCount(true, 'card', 'compact', 0, columns)).toBe(columns)
    expect(resultGridColumnCount(true, 'document', 'compact', 1280, columns)).toBe(1)
    expect(resultGridColumnCount(false, 'card', 'compact', 1280, columns)).toBe(1)
  })

  it.each([
    ['短数字', ['7', '2'], false, 36, 40],
    ['普通短句', ['这是一段需要完整展示的普通短句内容'], false, 180, 13],
    ['长正文', ['完整正文'.repeat(60)], false, 360, 6],
    ['富文本', ['# 正文标题\n\n- 完整内容'], false, 360, 6],
    ['混合长短文', ['7', '完整正文'.repeat(60)], false, 360, 6],
    ['待分析图片', ['7'], true, 360, 6],
  ] as const)('keeps %s readable with the same columns in normal and virtual grids', (_label, sources, hasMedia, minimum, columns) => {
    const items = sources.map((text, index) => buildDisplayItem({ id: String(index), index, text, itemType: 'text' }))
    const contentMinWidth = resultGridContentMinWidth(items, hasMedia)
    expect(contentMinWidth).toBe(minimum)
    expect(resultGridColumnCount(true, 'card', 'compact', 2560, 40, contentMinWidth)).toBe(columns)
    expect(resultGridColumnCount(true, 'card', 'compact', 320, 40, contentMinWidth)).toBe(minimum === 36 ? 7 : 1)
  })

  it.each(['standard', 'comfortable', 'compact', 'presentation'] as const)('preserves marker hit areas in %s normal and virtual grids', (density) => {
    for (const scale of [1, 2]) {
      const target = 44 * scale
      const insetAndBorder = 8 * scale + 2
      const gap = 8 * scale
      for (const width of [180, 272, 320, 390, 1280, 2560]) {
        for (const requested of [10, 20, 30, 40, 50]) {
          const columns = resultGridColumnCount(true, 'card', density, width, requested, 36, { minWidth: target + insetAndBorder, gap })
          const cardWidth = (width - (columns - 1) * gap) / columns
          expect(cardWidth - insetAndBorder).toBeGreaterThanOrEqual(target)
          expect(columns).toBeLessThanOrEqual(requested)
        }
      }
    }
  })

  it.each(['standard', 'comfortable', 'compact', 'presentation'] as const)('uses actual CSS gaps without imposing marker width on unmarked %s cards', (density) => {
    expect(resultGridColumnCount(true, 'card', density, 390, 40, 36, { minWidth: 0, gap: 8 })).toBe(9)
    expect(resultGridColumnCount(true, 'card', density, 390, 40, 36, { minWidth: 0, gap: 16 })).toBe(7)
    expect(resultGridColumnCount(true, 'card', density, 390, 40, 36, { minWidth: 0, gap: 0 })).toBe(10)
    expect(resultGridColumnCount(true, 'card', density, 1280, undefined, 36, { minWidth: 0, gap: 16 })).toBe(resultGridColumnCount(true, 'card', density, 1280))
    expect(resultGridColumnCount(true, 'card', density, 390, 40, 36, { minWidth: NaN, gap: NaN })).toBe(9)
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