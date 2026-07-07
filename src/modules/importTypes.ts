export type ImportCapacityResult = {
  ok: boolean
  freeBytes: number
  totalBytes: number
  materialBytes?: number
  stagingBytes: number
  requiredBytes: number
  watermarkBytes: number
  quotaBytes?: number
  warning: string
}

export type ImportSessionStatus =
  | 'pending'
  | 'preparing'
  | 'queued'
  | 'running'
  | 'paused'
  | 'cancelled'
  | 'failed'
  | 'completed'
  | 'rolled_back'

export type ImportItemStatus =
  | 'draft'
  | 'rendered'
  | 'compressed'
  | 'uploaded'
  | 'saved'
  | 'skipped'
  | 'failed'
  | 'rolled_back'

export type ImportTaskItem = {
  id: number
  sessionId: number
  clientItemId: string
  targetGroupId: number | null
  status: ImportItemStatus
  itemType: string
  title: string
  textPreview: string
  tags: string[]
  sourceMeta: Record<string, unknown> | null
  materialItemId: number | null
  stagingFilePath: string
  errorMessage: string
  retryCount: number
  sortOrder: number
  updatedAt: string
}

export type ImportTaskSession = {
  id: number
  sessionKey: string
  targetGroupId: number | null
  targetGroupName: string | null
  status: ImportSessionStatus
  sourceType: string
  sourceFileName: string
  sourceFileSize: number
  sourceFileHash: string
  config: Record<string, unknown> | null
  targetPolicy: Record<string, unknown> | null
  priority: number
  lockedBy: string | null
  lockedAt: string | null
  heartbeatAt: string | null
  nextRetryAt: string | null
  retryCount: number
  totalCount: number
  preparedCount: number
  uploadedCount: number
  savedCount: number
  skippedCount: number
  failedCount: number
  estimatedBytes: number
  checkpoint: Record<string, unknown> | null
  errorMessage: string
  startedAt: string | null
  completedAt: string | null
  deletedAt: string | null
  createdAt: string
  updatedAt: string
  items: ImportTaskItem[]
  itemsPartial?: boolean
  itemPreviewCount?: number
}

export type ImportReportFilter = 'all' | ImportItemStatus | 'pending'
export type ImportCleanupScope = 'finished' | 'failed' | 'all'
