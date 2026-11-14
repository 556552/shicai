export type ReadingStatus = 'unread' | 'reading' | 'read'
export type ReadingAnnotationType = 'highlight' | 'note' | 'bookmark'

export type ReadingState = {
  status: ReadingStatus
  progress: number
  positionOffset: number
  positionLabel: string
  summary: string
  reviewQuestions: string[]
  insightsHash: string | null
  lastReadAt: string | null
  completedAt: string | null
  updatedAt: string | null
}

export type ReadingAnnotation = {
  id: number
  itemId: number
  annotationType: ReadingAnnotationType
  startOffset: number
  endOffset: number
  excerpt: string
  note: string
  color: string
  createdMaterialItemId: number | null
  createdHistoryId: number | null
  createdAt: string
  updatedAt: string
}

export type ReadingWorkspace = {
  itemId: number
  textLength: number
  insightsStale: boolean
  state: ReadingState
  annotations: ReadingAnnotation[]
}

export type ReadingAnnotationDraft = Pick<
  ReadingAnnotation,
  'annotationType' | 'startOffset' | 'endOffset' | 'note' | 'color'
> & { id?: number | null }

export type ReadingInsightsResult = {
  summary: string
  reviewQuestions: string[]
  generated: boolean
}

export function readingWorkspaceMatches(workspace: { itemId: number } | null | undefined, itemId: number) {
  return workspace?.itemId === itemId
}

export function withReadingInsights<T extends { itemId: number; insightsStale: boolean; state: { summary: string; reviewQuestions: string[] } }>(
  workspace: T | null,
  itemId: number,
  insights: { summary: string; reviewQuestions: string[] },
): T | null {
  if (!workspace || !readingWorkspaceMatches(workspace, itemId)) return workspace
  return {
    ...workspace,
    insightsStale: false,
    state: {
      ...workspace.state,
      summary: insights.summary,
      reviewQuestions: insights.reviewQuestions,
    },
  }
}
