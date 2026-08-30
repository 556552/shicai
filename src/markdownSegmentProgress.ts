export type MarkdownSegmentProgress = {
  revision: symbol
  visibleCount: number
}

export function createMarkdownSegmentProgress(revision: symbol): MarkdownSegmentProgress {
  return { revision, visibleCount: 1 }
}

export function markdownSegmentProgressForRevision(
  progress: MarkdownSegmentProgress,
  revision: symbol,
): MarkdownSegmentProgress {
  return progress.revision === revision ? progress : createMarkdownSegmentProgress(revision)
}

export function advanceMarkdownSegmentProgress(
  progress: MarkdownSegmentProgress,
  revision: symbol,
  segmentCount: number,
): MarkdownSegmentProgress {
  const current = markdownSegmentProgressForRevision(progress, revision)
  const visibleCount = Math.min(current.visibleCount + 1, Math.max(1, segmentCount))
  return visibleCount === current.visibleCount ? current : { revision, visibleCount }
}
