import {
  documentOcrQualitySummaryText,
  summarizeDocumentOcrQuality,
  type DocumentOcrItemLike,
} from '../documentOcr'
import type {
  ImportItemStatus,
  ImportReportFilter,
  ImportSessionStatus,
  ImportTaskItem,
  ImportTaskSession,
} from './importTypes'

export const MAX_COMPLEX_IMAGE_BATCH_ITEMS = 120
export const IMPORT_PRIORITY_OPTIONS = [
  { value: 0, label: '普通' },
  { value: 10, label: '高' },
  { value: 50, label: '紧急' },
]
export const IMPORT_PENDING_ITEM_STATUSES = new Set<ImportItemStatus>(['draft', 'rendered', 'compressed', 'uploaded'])

type MaterialSourceItem = {
  sourceMeta?: Record<string, unknown> | null
  importSessionId?: number | null
}

export function importSessionReportPayload(session: ImportTaskSession, items = session.items) {
  return {
    id: session.id,
    sessionKey: session.sessionKey,
    status: session.status,
    sourceFileName: session.sourceFileName,
    sourceFileSize: session.sourceFileSize,
    sourceFileHash: session.sourceFileHash,
    targetGroupId: session.targetGroupId,
    targetGroupName: session.targetGroupName,
    priority: session.priority,
    retryCount: session.retryCount,
    lockedBy: session.lockedBy,
    lockedAt: session.lockedAt,
    heartbeatAt: session.heartbeatAt,
    nextRetryAt: session.nextRetryAt,
    totalCount: session.totalCount,
    preparedCount: session.preparedCount,
    uploadedCount: session.uploadedCount,
    savedCount: session.savedCount,
    skippedCount: session.skippedCount,
    failedCount: session.failedCount,
    estimatedBytes: session.estimatedBytes,
    errorMessage: session.errorMessage,
    checkpoint: session.checkpoint,
    config: session.config,
    targetPolicy: session.targetPolicy,
    startedAt: session.startedAt,
    completedAt: session.completedAt,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    items: items.map((item) => ({
      id: item.id,
      clientItemId: item.clientItemId,
      status: item.status,
      itemType: item.itemType,
      title: item.title,
      targetGroupId: item.targetGroupId,
      materialItemId: item.materialItemId,
      retryCount: item.retryCount,
      errorMessage: item.errorMessage,
      sourceMeta: item.sourceMeta,
      textPreview: item.textPreview.slice(0, 500),
      stagingFilePath: item.stagingFilePath,
      updatedAt: item.updatedAt,
    })),
  }
}

export function importSessionReportCsv(session: ImportTaskSession, items: ImportTaskItem[]) {
  const rows = [
    [
      'sessionId',
      'sessionKey',
      'sourceFileName',
      'clientItemId',
      'status',
      'itemType',
      'title',
      'targetGroupId',
      'materialItemId',
      'retryCount',
      'errorMessage',
      'pageNumber',
      'updatedAt',
      'textPreview',
    ],
    ...items.map((item) => [
      session.id,
      session.sessionKey,
      session.sourceFileName,
      item.clientItemId,
      importItemStatusLabel(item.status),
      item.itemType,
      item.title,
      item.targetGroupId ?? '',
      item.materialItemId ?? '',
      item.retryCount,
      item.errorMessage,
      importItemPageNumber(item.sourceMeta),
      item.updatedAt,
      item.textPreview.slice(0, 500),
    ]),
  ]
  return rows.map((row) => row.map(csvCell).join(',')).join('\n')
}

export function csvCell(value: unknown) {
  const text = spreadsheetSafeCell(
    (value && typeof value === 'object' ? safeJsonStringify(value) : safeText(value)).replace(/\r\n|\r|\n/g, ' '),
  )
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function spreadsheetSafeCell(value: string) {
  return /^[\t ]*[=+\-@]/.test(value) ? `'${value}` : value
}

export function importTaskStatusLabel(status: ImportSessionStatus) {
  const labels: Record<ImportSessionStatus, string> = {
    pending: '等待中',
    preparing: '准备中',
    queued: '排队中',
    running: '进行中',
    paused: '已暂停',
    cancelled: '已取消',
    failed: '失败',
    completed: '已完成',
    rolled_back: '已撤回',
  }
  return labels[status] ?? status
}

export function importItemStatusLabel(status: ImportItemStatus) {
  const labels: Record<ImportItemStatus, string> = {
    draft: '待准备',
    rendered: '已渲染',
    compressed: '已压缩',
    uploaded: '已暂存',
    saved: '已保存',
    skipped: '已跳过',
    failed: '失败',
    rolled_back: '已撤回',
  }
  return labels[status] ?? status
}

export function importReportFilterMatches(item: ImportTaskItem, filter: ImportReportFilter) {
  if (filter === 'all') return true
  if (filter === 'pending') return IMPORT_PENDING_ITEM_STATUSES.has(item.status)
  return item.status === filter
}

export function importTaskSearchMatches(session: ImportTaskSession, term: string) {
  const keyword = normalizeSearchTerm(term)
  if (!keyword) return true
  const source = [
    session.id,
    session.sessionKey,
    session.status,
    session.sourceType,
    session.sourceFileName,
    session.sourceFileHash,
    session.targetGroupId,
    session.targetGroupName,
    session.errorMessage,
    JSON.stringify(session.config ?? {}),
    JSON.stringify(session.targetPolicy ?? {}),
    ...session.items.slice(0, 80).flatMap(importTaskItemSearchParts),
  ].join(' ')
  return source.toLowerCase().includes(keyword)
}

export function importReportSearchMatches(item: ImportTaskItem, term: string) {
  const keyword = normalizeSearchTerm(term)
  if (!keyword) return true
  return importTaskItemSearchParts(item).join(' ').toLowerCase().includes(keyword)
}

export function materialSourceSearchText(item: MaterialSourceItem) {
  return [
    item.importSessionId,
    materialSourceLabel(item),
    JSON.stringify(item.sourceMeta ?? {}),
  ].filter((value) => value !== undefined && value !== null).join(' ')
}

export function materialSourceLabel(item: MaterialSourceItem) {
  const meta = item.sourceMeta && typeof item.sourceMeta === 'object' && !Array.isArray(item.sourceMeta)
    ? item.sourceMeta
    : {}
  const sourceLabel = safeText(meta.sourceLabel).trim()
  if (sourceLabel) return sourceLabel
  const sourceFileName = safeText(meta.sourceFileName).trim()
  if (sourceFileName) return sourceFileName
  const fileName = safeText(meta.fileName).trim()
  if (fileName) return fileName
  if (item.importSessionId) return `导入任务 #${item.importSessionId}`
  return '手动添加'
}

export function materialSourceDetails(item: MaterialSourceItem) {
  const meta = item.sourceMeta && typeof item.sourceMeta === 'object' && !Array.isArray(item.sourceMeta)
    ? item.sourceMeta
    : {}
  const entries = Object.entries(meta).flatMap(([key, value]) => {
    const text = key === 'contentSnapshot' && value && typeof value === 'object' && !Array.isArray(value)
      ? contentSnapshotSummary(value as Record<string, unknown>)
      : value && typeof value === 'object' ? safeJsonStringify(value) : safeText(value)
    return text.trim() ? [{ key, value: text }] : []
  })
  if (item.importSessionId && !entries.some((entry) => entry.key === 'importSessionId')) {
    entries.unshift({ key: 'importSessionId', value: `${item.importSessionId}` })
  }
  return entries
}

function contentSnapshotSummary(snapshot: Record<string, unknown>) {
  const format = safeText(snapshot.format).trim() || 'text'
  const count = Math.max(0, Math.floor(safeNumber(snapshot.charCount) ?? 0))
  const capturedAt = safeText(snapshot.capturedAt).trim()
  return [`${format} · ${count} 字符`, capturedAt].filter(Boolean).join(' · ')
}

export function importItemStatusCounts(items: ImportTaskItem[]) {
  const counts: Record<ImportItemStatus | 'pending', number> = {
    draft: 0,
    rendered: 0,
    compressed: 0,
    uploaded: 0,
    saved: 0,
    skipped: 0,
    failed: 0,
    rolled_back: 0,
    pending: 0,
  }
  for (const item of items) {
    counts[item.status] += 1
    if (IMPORT_PENDING_ITEM_STATUSES.has(item.status)) counts.pending += 1
  }
  return counts
}

export function importSessionWithFallbackItems(
  session: ImportTaskSession,
  fallback?: ImportTaskSession | null,
) {
  const maybeItems = (session as ImportTaskSession & { items?: ImportTaskItem[] }).items
  const fallbackItems = fallback?.id === session.id ? fallback.items : []
  // 秒级摘要时间可能相同；摘要和已知预览都一致时才能复用完整明细。
  const shouldKeepFallback = Boolean(session.itemsPartial && fallback
    && sameImportSessionSummaries([session], [fallback])
    && fallbackItems.length > (maybeItems?.length ?? 0)
    && importItemPreviewMatches(maybeItems ?? [], fallbackItems))
  return {
    ...session,
    items: shouldKeepFallback ? fallbackItems : Array.isArray(maybeItems) ? maybeItems : fallbackItems,
    itemsPartial: shouldKeepFallback ? fallback?.itemsPartial : session.itemsPartial,
  }
}

function importItemPreviewMatches(preview: ImportTaskItem[], items: ImportTaskItem[]) {
  const byId = new Map(items.map((item) => [item.id, item]))
  // 只序列化列表返回的有限预览，不重复序列化完整报告。
  return preview.every((item) => byId.has(item.id)
    && safeJsonStringify(item) === safeJsonStringify(byId.get(item.id)))
}

export function mergeImportReportSessionFromList(
  current: ImportTaskSession | null,
  sessions: ImportTaskSession[],
) {
  if (!current) return null
  const listed = sessions.find((session) => session.id === current.id)
  return listed ? importSessionWithFallbackItems(listed, current) : current
}

// 中文注释：轮询列表刷新时用于判断会话摘要是否变化的字段集合，可按需扩展。
const IMPORT_SESSION_SUMMARY_KEYS = [
  'id', 'status', 'totalCount', 'preparedCount', 'uploadedCount', 'savedCount', 'skippedCount',
  'failedCount', 'retryCount', 'priority', 'updatedAt',
] as const

// 中文注释：逐会话浅比较摘要字段；全部一致时返回 true，让 setState 复用旧数组引用避免无谓重渲染。
export function sameImportSessionSummaries(current: ImportTaskSession[], next: ImportTaskSession[]) {
  if (current.length !== next.length) return false
  return current.every((session, index) =>
    IMPORT_SESSION_SUMMARY_KEYS.every((key) => session[key] === next[index][key]),
  )
}

export function upsertImportSession(current: ImportTaskSession[], session: ImportTaskSession) {
  const existing = current.find((item) => item.id === session.id)
  const updated = importSessionWithFallbackItems(session, existing)
  return [updated, ...current.filter((item) => item.id !== session.id)].slice(0, 30)
}

export function normalizedImportPriority(priority: number) {
  const value = Number.isFinite(priority) ? priority : 0
  return IMPORT_PRIORITY_OPTIONS.reduce((closest, option) =>
    Math.abs(option.value - value) < Math.abs(closest.value - value) ? option : closest,
  ).value
}

export function importPriorityLabel(priority: number) {
  const normalized = normalizedImportPriority(priority)
  return IMPORT_PRIORITY_OPTIONS.find((option) => option.value === normalized)?.label ?? '普通'
}

export function importItemPageNumber(sourceMeta: Record<string, unknown> | null) {
  const value = sourceMeta?.pageNumber
  if (typeof value === 'number' || typeof value === 'string') return value
  return ''
}

export function importItemOcrLabel(sourceMeta: Record<string, unknown> | null) {
  const item = importItemOcrLike(sourceMeta)
  if (!item.ocrStatus) return ''
  return documentOcrQualitySummaryText(summarizeDocumentOcrQuality([item]))
}

export function importSessionOcrQuality(items: ImportTaskItem[]) {
  const sourceItems = Array.isArray(items) ? items : []
  return summarizeDocumentOcrQuality(sourceItems.map((item) => importItemOcrLike(item?.sourceMeta ?? null)))
}

function importItemOcrLike(sourceMeta: Record<string, unknown> | null): DocumentOcrItemLike {
  const ocr = sourceMeta?.ocr
  if (!ocr || typeof ocr !== 'object') return {}
  const value = ocr as Record<string, unknown>
  const imageCount = Math.min(
    MAX_COMPLEX_IMAGE_BATCH_ITEMS,
    Math.max(0, Math.floor(safeNumber(value.imageCount) ?? 0)),
  )
  return {
    text: typeof sourceMeta?.text === 'string' ? sourceMeta.text : '',
    images: imageCount ? Array.from({ length: imageCount }) : [],
    pageNumber: typeof value.pageNumber === 'number' ? value.pageNumber : undefined,
    ocrStatus: typeof value.status === 'string' ? value.status : undefined,
    ocrConfidence: typeof value.confidence === 'number' ? value.confidence : undefined,
    ocrConfidenceSource: value.confidenceSource === 'engine' || value.confidenceSource === 'estimated' || value.confidenceSource === 'unknown'
      ? value.confidenceSource
      : 'unknown',
    ocrEngine: typeof value.engine === 'string' ? value.engine : undefined,
    ocrMessage: typeof value.message === 'string' ? value.message : undefined,
  }
}

function normalizeSearchTerm(term: string) {
  return safeText(term).trim().toLowerCase()
}

function importTaskItemSearchParts(item: ImportTaskItem) {
  const source = item && typeof item === 'object' ? item : {} as ImportTaskItem
  return [
    source.id,
    source.sessionId,
    source.clientItemId,
    source.status,
    source.itemType,
    source.title,
    source.textPreview,
    Array.isArray(source.tags) ? source.tags.join(' ') : '',
    source.targetGroupId,
    source.materialItemId,
    source.stagingFilePath,
    source.errorMessage,
    source.retryCount,
    source.sortOrder,
    safeJsonStringify(source.sourceMeta),
  ].filter((value) => value !== undefined && value !== null)
}

function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}

function safeJsonStringify(value: unknown) {
  try {
    return JSON.stringify(value ?? {}) ?? '{}'
  } catch {
    return '{}'
  }
}
