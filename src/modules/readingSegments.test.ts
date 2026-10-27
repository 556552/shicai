import { describe, expect, it, vi } from 'vitest'
import type { ReadingAnnotation } from './reading'
import { annotatedTextSegments } from './readingSegments'

function annotation(id: number, startOffset: number, endOffset: number, annotationType: ReadingAnnotation['annotationType'] = 'highlight'): ReadingAnnotation {
  return { id, itemId: 1, annotationType, startOffset, endOffset, excerpt: '', note: '', color: '', createdMaterialItemId: null, createdHistoryId: null, createdAt: '', updatedAt: '' }
}

// 直接扫描作为小数据的参考实现，覆盖边界裁剪与重叠优先级。
function reference(text: string, annotations: ReadingAnnotation[]) {
  const ranged = annotations.filter((a) => a.annotationType !== 'bookmark' && a.endOffset > a.startOffset)
    .map((a) => ({ ...a, startOffset: Math.max(0, Math.min(text.length, a.startOffset)), endOffset: Math.max(0, Math.min(text.length, a.endOffset)) }))
  const boundaries = [...new Set([0, text.length, ...ranged.flatMap((a) => [a.startOffset, a.endOffset])])].sort((a, b) => a - b)
  return boundaries.slice(0, -1).map((start, index) => {
    const end = boundaries[index + 1]
    const active = ranged.filter((a) => a.startOffset <= start && a.endOffset >= end)
      .sort((a, b) => Number(b.annotationType === 'note') - Number(a.annotationType === 'note') || b.id - a.id)[0] ?? null
    return { key: `${start}:${end}:${active?.id ?? 0}`, text: text.slice(start, end), annotation: active }
  })
}

describe('annotated text segments', () => {
  it('preserves boundaries, clipping, note priority, id ties and bookmarks', () => {
    const entries = [annotation(1, -5, 6), annotation(3, 2, 9), annotation(2, 4, 7, 'note'), annotation(4, 7, 20, 'note'), annotation(5, 2, 2, 'bookmark'), annotation(6, 11, 15)]
    expect(annotatedTextSegments('abcdefghij', entries)).toEqual(reference('abcdefghij', entries))
  })

  it('matches the reference across overlapping and empty ranges', () => {
    let seed = 17
    const random = () => { seed = (seed * 16807) % 2147483647; return seed }
    for (let round = 0; round < 60; round++) {
      const entries = Array.from({ length: 60 }, (_, index) => annotation(index + 1, random() % 120 - 10, random() % 120 - 10, (['highlight', 'note', 'bookmark'] as const)[random() % 3]))
      expect(annotatedTextSegments('x'.repeat(100), entries)).toEqual(reference('x'.repeat(100), entries))
    }
  })

  it('preserves stable ties and clipping across seeded duplicate IDs and empty text', () => {
    let seed = 1729
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32 }
    for (let sample = 0; sample < 250; sample += 1) {
      const text = '文章 abc 😀'.repeat(sample % 23)
      const entries = Array.from({ length: sample % 80 }, (_, index) => {
        const start = Math.floor(random() * (text.length + 20)) - 10
        return annotation(index % 19, start, start + Math.floor(random() * 45) - 5, (['note', 'highlight', 'bookmark'] as const)[index % 3])
      })
      expect(annotatedTextSegments(text, entries)).toEqual(reference(text, entries))
    }
  })

  it('does not scan every annotation again for each text boundary', () => {
    const entries = Array.from({ length: 300 }, (_, index) => annotation(index + 1, index * 10, index * 10 + 5))
    let predicateCalls = 0
    const filter = Array.prototype.filter
    const spy = vi.spyOn(Array.prototype, 'filter').mockImplementation(function (this: unknown[], callback, thisArg) {
      return filter.call(this, (value: unknown, index: number, array: unknown[]) => {
        predicateCalls += 1
        return callback.call(thisArg, value, index, array)
      }) as unknown[]
    })
    try { annotatedTextSegments('x'.repeat(3001), entries) } finally { spy.mockRestore() }
    expect(predicateCalls).toBeLessThan(entries.length * 10)
  })

  it('handles many boundaries without losing text', () => {
    const entries = Array.from({ length: 20_000 }, (_, index) => annotation(index + 1, index * 2, index * 2 + 1))
    const text = 'x'.repeat(40_000)
    const segments = annotatedTextSegments(text, entries)
    expect(segments).toHaveLength(40_000)
    expect(segments.map((segment) => segment.text).join('')).toBe(text)
  })
})