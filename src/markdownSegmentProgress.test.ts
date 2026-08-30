import { describe, expect, it } from 'vitest'
import {
  advanceMarkdownSegmentProgress,
  createMarkdownSegmentProgress,
  markdownSegmentProgressForRevision,
} from './markdownSegmentProgress'

describe('markdown segment progress', () => {
  it('drops old multi-segment progress when the next document has one segment', () => {
    const longDocument = Symbol('long-document')
    let progress = createMarkdownSegmentProgress(longDocument)
    progress = advanceMarkdownSegmentProgress(progress, longDocument, 8)
    progress = advanceMarkdownSegmentProgress(progress, longDocument, 8)
    expect(progress.visibleCount).toBe(3)

    const shortDocument = Symbol('short-document')
    progress = markdownSegmentProgressForRevision(progress, shortDocument)
    expect(progress).toEqual({ revision: shortDocument, visibleCount: 1 })

    const nextLongDocument = Symbol('next-long-document')
    progress = markdownSegmentProgressForRevision(progress, nextLongDocument)
    expect(progress).toEqual({ revision: nextLongDocument, visibleCount: 1 })
  })
})
