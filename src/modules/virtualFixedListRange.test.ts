import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VirtualFixedList } from './VirtualFixedList'
import { virtualFixedListRange, virtualFixedListSpacers, type ExpandedVirtualRow } from './virtualFixedListRange'

describe('virtual list expanded row', () => {
  it('includes an offscreen expanded row in the initial spacer', () => {
    const markup = renderToStaticMarkup(createElement(VirtualFixedList<number>, {
      items: Array.from({ length: 100 }, (_, index) => index),
      threshold: 0,
      rowHeight: 49,
      overscan: 0,
      className: 'test-list',
      expandedRow: { index: 99, extraHeight: 16 },
      renderRow: (item) => createElement('div', { key: item }, item),
    }))
    expect(markup).toContain('height:4083px')
  })
})

const options = { total: 20, rowHeight: 49, overscan: 0, viewportHeight: 98, scrollTop: 0 }

// 逐行累加作独立参照；生产实现不能为一次滚动遍历整个列表。
function referenceRange(total: number, rowHeight: number, overscan: number, viewportHeight: number, scrollTop: number, expandedRow?: ExpandedVirtualRow) {
  const heights = Array.from({ length: total }, (_, index) => rowHeight + (expandedRow?.index === index ? expandedRow.extraHeight : 0))
  let offset = 0
  let firstVisible = total
  for (let index = 0; index < total; index += 1) {
    if (Math.max(0, scrollTop) < offset + heights[index]) {
      firstVisible = index
      break
    }
    offset += heights[index]
  }
  const visible = Math.ceil(viewportHeight / rowHeight) + overscan * 2
  const start = Math.min(Math.max(0, firstVisible - overscan), Math.max(0, total - visible))
  const end = Math.min(total, start + visible)
  const sum = (values: number[]) => values.reduce((totalHeight, height) => totalHeight + height, 0)
  return { start, end, before: sum(heights.slice(0, start)), after: sum(heights.slice(end)) }
}

describe('expanded row range and spacers', () => {
  it('assigns the extra height above, within and below the visible window', () => {
    expect(virtualFixedListRange({ ...options, scrollTop: 114, expandedRow: { index: 0, extraHeight: 16 } })).toEqual({ start: 2, end: 4, before: 114, after: 784 })
    expect(virtualFixedListRange({ ...options, expandedRow: { index: 1, extraHeight: 16 } })).toEqual({ start: 0, end: 2, before: 0, after: 882 })
    expect(virtualFixedListRange({ ...options, expandedRow: { index: 10, extraHeight: 16 } })).toEqual({ start: 0, end: 2, before: 0, after: 898 })
  })

  it('keeps scrolling inside the added height on the expanded row', () => {
    const expandedRow = { index: 3, extraHeight: 16 }
    expect(virtualFixedListRange({ ...options, scrollTop: 200, expandedRow }).start).toBe(3)
    expect(virtualFixedListRange({ ...options, scrollTop: 211.9, expandedRow }).start).toBe(3)
    expect(virtualFixedListRange({ ...options, scrollTop: 212, expandedRow })).toEqual({ start: 4, end: 6, before: 212, after: 686 })
  })

  it('includes the expanded last row without a trailing spacer', () => {
    expect(virtualFixedListRange({ ...options, viewportHeight: 49, scrollTop: 947, expandedRow: { index: 19, extraHeight: 16 } })).toEqual({ start: 19, end: 20, before: 931, after: 0 })
  })

  it('drops removed or invalid expansion and clamps a shortened list', () => {
    const shortened = { ...options, total: 4, scrollTop: 900 }
    const fixed = virtualFixedListRange(shortened)
    for (const expandedRow of [
      { index: 4, extraHeight: 16 }, { index: -1, extraHeight: 16 },
      { index: 1.5, extraHeight: 16 }, { index: NaN, extraHeight: 16 },
      { index: 1, extraHeight: 0 }, { index: 1, extraHeight: -16 },
      { index: 1, extraHeight: Infinity }, { index: 1, extraHeight: NaN },
    ]) expect(virtualFixedListRange({ ...shortened, expandedRow })).toEqual(fixed)
    expect(fixed).toEqual({ start: 2, end: 4, before: 98, after: 0 })
  })

  it('immediately reallocates spacers when the selected index moves or disappears', () => {
    const viewport = { ...options, scrollTop: 490 }
    expect(virtualFixedListRange({ ...viewport, expandedRow: { index: 2, extraHeight: 16 } }).before).toBe(457)
    expect(virtualFixedListRange({ ...viewport, expandedRow: { index: 15, extraHeight: 16 } })).toEqual({ start: 10, end: 12, before: 490, after: 408 })
    expect(virtualFixedListRange(viewport)).toEqual({ start: 10, end: 12, before: 490, after: 392 })
  })

  it('derives spacers from the current expansion before the next scroll measurement', () => {
    const bounds = { start: 10, end: 12 }
    expect(virtualFixedListSpacers(20, 49, bounds, { index: 2, extraHeight: 16 })).toEqual({ before: 506, after: 392 })
    expect(virtualFixedListSpacers(20, 49, bounds, { index: 15, extraHeight: 16 })).toEqual({ before: 490, after: 408 })
    expect(virtualFixedListSpacers(20, 49, bounds)).toEqual({ before: 490, after: 392 })
  })

  it('matches independent cumulative heights across scroll and overscan boundaries', () => {
    for (const total of [1, 3, 20, 100]) {
      for (const index of [0, Math.floor(total / 2), total - 1]) {
        const expandedRow = { index, extraHeight: 16 }
        for (const overscan of [0, 1, 3]) {
          for (const viewportHeight of [1, 49, 98, 210, 800]) {
            for (const scrollTop of [-5, 0, 48.9, 49, index * 49 + 48, index * 49 + 49, index * 49 + 64.9, index * 49 + 65, total * 49 + 16]) {
              const input = { total, rowHeight: 49, overscan, viewportHeight, scrollTop, expandedRow }
              expect(virtualFixedListRange(input)).toEqual(referenceRange(total, 49, overscan, viewportHeight, scrollTop, expandedRow))
            }
          }
        }
      }
    }
  })

  it('preserves the original fixed-row calculation without an expansion', () => {
    for (const total of [0, 1, 20, 100]) {
      for (const overscan of [0, 1, 3]) {
        for (const viewportHeight of [49, 98, 800]) {
          for (const scrollTop of [-5, 0, 49, 500, 10_000]) {
            const visible = Math.ceil(viewportHeight / 49) + overscan * 2
            const start = Math.min(Math.max(0, Math.floor(scrollTop / 49) - overscan), Math.max(0, total - visible))
            const end = Math.min(total, start + visible)
            expect(virtualFixedListRange({ total, rowHeight: 49, overscan, viewportHeight, scrollTop })).toEqual({ start, end, before: start * 49, after: Math.max(0, (total - end) * 49) })
          }
        }
      }
    }
  })
})