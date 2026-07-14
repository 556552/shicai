export type OfflineEditTarget = 'material' | 'quote'

export type OfflineMaterialEditPayload = {
  target: 'material'
  groupId: number
  rawText: string
  autoDeduplicate: boolean
}

export type OfflineQuoteEditPayload = {
  target: 'quote'
  groupId: number
  rawText: string
  autoDeduplicate: boolean
  materialGroupId: number | null
}

export type OfflineEditPayload = OfflineMaterialEditPayload | OfflineQuoteEditPayload
export type OfflineEditStatus = 'pending' | 'failed'

export type OfflineEditQueueEntry = OfflineEditPayload & {
  id: string
  status: OfflineEditStatus
  createdAt: string
  updatedAt: string
  attemptCount: number
  lastAttemptAt: string | null
  errorMessage: string | null
}

export type OfflineEditQueueStats = {
  total: number
  pending: number
  failed: number
  material: number
  quote: number
}

type OfflineEditQueuePatch = Partial<Pick<
  OfflineEditQueueEntry,
  'status' | 'updatedAt' | 'attemptCount' | 'lastAttemptAt' | 'errorMessage'
>>

const OFFLINE_EDIT_QUEUE_KEY = 'random-token-studio-offline-edit-queue-v1'
const MAX_OFFLINE_EDIT_ENTRIES = 200

export function readOfflineEditQueue(): OfflineEditQueueEntry[] {
  if (typeof window === 'undefined') return []
  try {
    const parsed = JSON.parse(window.localStorage.getItem(OFFLINE_EDIT_QUEUE_KEY) || '[]')
    return Array.isArray(parsed)
      ? parsed.map(normalizeOfflineEditEntry).filter((entry): entry is OfflineEditQueueEntry => Boolean(entry))
      : []
  } catch {
    return []
  }
}

export function appendOfflineEditQueue(payload: OfflineEditPayload, requestId = createOfflineEditRequestId()) {
  const now = new Date().toISOString()
  const entry: OfflineEditQueueEntry = {
    ...payload,
    id: requestId,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
    attemptCount: 0,
    lastAttemptAt: null,
    errorMessage: null,
  }
  const queue = [...readOfflineEditQueue(), entry].slice(-MAX_OFFLINE_EDIT_ENTRIES)
  writeOfflineEditQueue(queue)
  return { entry, queue }
}

export function removeOfflineEditQueueEntry(id: string) {
  const queue = readOfflineEditQueue().filter((entry) => entry.id !== id)
  writeOfflineEditQueue(queue)
  return queue
}

export function updateOfflineEditQueueEntry(id: string, patch: OfflineEditQueuePatch) {
  const now = new Date().toISOString()
  const queue = readOfflineEditQueue().map((entry) =>
    entry.id === id ? { ...entry, ...patch, updatedAt: now } as OfflineEditQueueEntry : entry,
  )
  writeOfflineEditQueue(queue)
  return queue
}

export function offlineEditQueueStats(queue: OfflineEditQueueEntry[]): OfflineEditQueueStats {
  return queue.reduce<OfflineEditQueueStats>((stats, entry) => {
    stats.total += 1
    if (entry.status === 'failed') stats.failed += 1
    else stats.pending += 1
    if (entry.target === 'material') stats.material += 1
    if (entry.target === 'quote') stats.quote += 1
    return stats
  }, { total: 0, pending: 0, failed: 0, material: 0, quote: 0 })
}

export function countOfflineEditLines(entry: Pick<OfflineEditQueueEntry, 'rawText'>) {
  return entry.rawText.split(/\r\n|\r|\n/).map((line) => line.trim()).filter(Boolean).length
}

export function isOfflineQueueableError(error: unknown) {
  const message = error instanceof Error ? error.message : `${error ?? ''}`
  return /无法连接服务器|请求超时|Failed to fetch|NetworkError|Load failed|offline|断开/i.test(message)
}

function writeOfflineEditQueue(queue: OfflineEditQueueEntry[]) {
  if (typeof window === 'undefined') throw new Error('当前环境不支持离线暂存')
  try {
    window.localStorage.setItem(OFFLINE_EDIT_QUEUE_KEY, JSON.stringify(queue))
  } catch (error) {
    throw new Error('本地存储不可用，无法离线暂存', { cause: error })
  }
}

function normalizeOfflineEditEntry(value: unknown): OfflineEditQueueEntry | null {
  if (!value || typeof value !== 'object') return null
  const source = value as Partial<OfflineEditQueueEntry>
  const target = source.target === 'quote' ? 'quote' : source.target === 'material' ? 'material' : null
  const groupId = Number(source.groupId)
  const rawText = typeof source.rawText === 'string' ? source.rawText.trim() : ''
  if (!target || !Number.isFinite(groupId) || groupId <= 0 || !rawText) return null
  const now = new Date().toISOString()
  const materialGroupId = Number((source as { materialGroupId?: unknown }).materialGroupId)
  return {
    id: typeof source.id === 'string' && source.id ? source.id : createOfflineEditRequestId(),
    target,
    groupId,
    rawText,
    autoDeduplicate: source.autoDeduplicate !== false,
    ...(target === 'quote' ? { materialGroupId: Number.isFinite(materialGroupId) && materialGroupId > 0 ? materialGroupId : null } : {}),
    status: source.status === 'failed' ? 'failed' : 'pending',
    createdAt: typeof source.createdAt === 'string' ? source.createdAt : now,
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : now,
    attemptCount: Math.max(0, Math.trunc(Number(source.attemptCount) || 0)),
    lastAttemptAt: typeof source.lastAttemptAt === 'string' ? source.lastAttemptAt : null,
    errorMessage: typeof source.errorMessage === 'string' ? source.errorMessage : null,
  } as OfflineEditQueueEntry
}

export function createOfflineEditRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
