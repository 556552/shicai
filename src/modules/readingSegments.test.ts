import { describe, expect, it } from 'vitest'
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

  it('handles many boundaries without losing text', () => {
    const entries = Array.from({ length: 20_000 }, (_, index) => annotation(index + 1, index * 2, index * 2 + 1))
    const text = 'x'.repeat(40_000)
    const segments = annotatedTextSegments(text, entries)
    expect(segments).toHaveLength(40_000)
    expect(segments.map((segment) => segment.text).join('')).toBe(text)
  })
})