import { describe, expect, it } from 'vitest'
import { outlineListScrollDelta, syncOutlineListToActive } from './materialOutlineScroll'

describe('outlineListScrollDelta keeps nearest visibility', () => {
  const list = { top: 100, bottom: 300 }

  it('does not move an item that is already fully visible', () => {
    expect(outlineListScrollDelta(list, { top: 100, bottom: 140 })).toBe(0)
    expect(outlineListScrollDelta(list, { top: 180, bottom: 220 })).toBe(0)
    expect(outlineListScrollDelta(list, { top: 260, bottom: 300 })).toBe(0)
  })

  it('scrolls up when the item starts above the list viewport', () => {
    expect(outlineListScrollDelta(list, { top: 40, bottom: 80 })).toBe(-60)
  })

  it('scrolls down when the item extends past the list viewport', () => {
    expect(outlineListScrollDelta(list, { top: 280, bottom: 330 })).toBe(30)
  })

  it('aligns to the top when the item is taller than the list', () => {
    expect(outlineListScrollDelta(list, { top: 40, bottom: 400 })).toBe(-60)
  })
})

describe('syncOutlineListToActive writes only the list scrollTop', () => {
  function fakeList(scrollTop: number, top: number, bottom: number) {
    return {
      scrollTop,
      getBoundingClientRect: () => ({ top, bottom }),
    }
  }

  it('ignores missing nodes', () => {
    const list = fakeList(12, 100, 300)
    syncOutlineListToActive(null, { getBoundingClientRect: () => ({ top: 40, bottom: 80 }) })
    syncOutlineListToActive(list, null)
    expect(list.scrollTop).toBe(12)
  })

  it('leaves scrollTop unchanged when the active item is already visible', () => {
    const list = fakeList(80, 100, 300)
    syncOutlineListToActive(list, { getBoundingClientRect: () => ({ top: 160, bottom: 200 }) })
    expect(list.scrollTop).toBe(80)
  })

  it('applies the nearest delta onto the existing scrollTop', () => {
    const list = fakeList(80, 100, 300)
    syncOutlineListToActive(list, { getBoundingClientRect: () => ({ top: 40, bottom: 80 }) })
    expect(list.scrollTop).toBe(20)
    syncOutlineListToActive(list, { getBoundingClientRect: () => ({ top: 280, bottom: 330 }) })
    expect(list.scrollTop).toBe(50)
  })
})
