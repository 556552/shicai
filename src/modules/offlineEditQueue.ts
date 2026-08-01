import {
  appendOfflineQueueRecord,
  deleteOfflineQueueRecord,
  deleteOfflineQueueRecords,
  importOfflineQueueRecords,
  readOfflineQueueRecords,
  updateOfflineQueueEntityRevision,
  updateOfflineQueueRecord,
} from './offlineDatabase'

export type OfflineEditTarget = 'material' | 'quote' | 'history' | 'settings' | 'tag'
export type OfflineEditCommand =
  | 'add_items'
  | 'add_quotes'
  | 'toggle_history_favorite'
  | 'update_item'
  | 'update_item_meta'
  | 'update_quote'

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

export type OfflineLegacyEditPayload = OfflineMaterialEditPayload | OfflineQuoteEditPayload

export type OfflineMutationPayload = {
  target: OfflineEditTarget
  command: OfflineEditCommand
  payload: Record<string, unknown>
  description: string
  entityKey?: string | null
  expectedRevision?: number | null
  itemCount?: number
  ancestor?: Record<string, unknown> | null
}

export type OfflineEditPayload = OfflineLegacyEditPayload | OfflineMutationPayload
export type OfflineEditStatus = 'pending' | 'failed' | 'conflict'

export type OfflineEditQueueEntry = OfflineMutationPayload & {
  id: string
  compactKey: string | null
  status: OfflineEditStatus
  createdAt: string
  updatedAt: string
  attemptCount: number
  lastAttemptAt: string | null
  errorMessage: string | null
  serverRevision: number | null
}

export type OfflineEditQueueStats = {
  total: number
  pending: number
  failed: number
  conflict: number
  material: number
  quote: number
  history: number
}

type OfflineEditQueuePatch = Partial<Pick<
  OfflineEditQueueEntry,
  'status' | 'updatedAt' | 'attemptCount' | 'lastAttemptAt' | 'errorMessage' | 'serverRevision' | 'expectedRevision'
>>

const LEGACY_OFFLINE_EDIT_QUEUE_KEY = 'random-token-studio-offline-edit-queue-v1'
const OFFLINE_SYNC_PAUSED_KEY = 'random-token-studio-offline-sync-paused-v1'
export const MAX_OFFLINE_EDIT_ENTRIES = Math.min(
  5000,
  Math.max(10, Math.trunc(Number(import.meta.env.VITE_OFFLINE_EDIT_QUEUE_LIMIT) || 200)),
)
let legacyMigrationPromise: Promise<void> | null = null

export class OfflineEditQueueCapacityError extends Error {
  constructor(limit: number) {
    super(`离线队列已满（${limit} 项），本次内容未暂存；请联网同步或清理失败项后重试`)
    this.name = 'OfflineEditQueueCapacityError'
  }
}

export async function readOfflineEditQueue(): Promise<OfflineEditQueueEntry[]> {
  await migrateLegacyOfflineEditQueue()
  const records = await readOfflineQueueRecords<unknown>()
  return records
    .map(normalizeOfflineEditEntry)
    .filter((entry): entry is OfflineEditQueueEntry => Boolean(entry))
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
}

export async function appendOfflineEditQueue(
  input: OfflineEditPayload,
  requestId = createOfflineEditRequestId(),
  options: { maxEntries?: number } = {},
) {
  const payload = normalizeOfflineMutation(input)
  if (!payload) throw new Error('离线操作内容无效')
  const maxEntries = Math.max(1, Math.trunc(options.maxEntries ?? MAX_OFFLINE_EDIT_ENTRIES))
  const now = new Date().toISOString()
  const entry: OfflineEditQueueEntry = {
    ...payload,
    id: requestId,
    compactKey: payload.entityKey ? `${payload.command}:${payload.entityKey}` : null,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
    attemptCount: 0,
    lastAttemptAt: null,
    errorMessage: null,
    serverRevision: null,
  }
  try {
    const result = await appendOfflineQueueRecord(entry, maxEntries)
    return {
      entry: result.entry,
      queue: result.records
        .map(normalizeOfflineEditEntry)
        .filter((item): item is OfflineEditQueueEntry => Boolean(item)),
      compacted: result.compacted,
    }
  } catch (error) {
    if (safePrimitiveText(error instanceof Error ? error.message : error).includes('离线队列已满')) {
      throw new OfflineEditQueueCapacityError(maxEntries)
    }
    throw error
  }
}

export async function removeOfflineEditQueueEntry(id: string) {
  return deleteOfflineQueueRecord<OfflineEditQueueEntry>(id)
}

export async function removeOfflineEditQueueEntries(ids: string[]) {
  return deleteOfflineQueueRecords<OfflineEditQueueEntry>(ids)
}

export async function updateOfflineEditQueueEntry(id: string, patch: OfflineEditQueuePatch) {
  return updateOfflineQueueRecord<OfflineEditQueueEntry>(id, {
    ...patch,
    updatedAt: new Date().toISOString(),
  })
}

export async function advanceOfflineEntityRevision(entityKey: string | null | undefined, revision: unknown) {
  const nextRevision = Math.trunc(Number(revision))
  if (!entityKey || !Number.isSafeInteger(nextRevision) || nextRevision <= 0) return
  await updateOfflineQueueEntityRevision(entityKey, nextRevision)
}

export function offlineEditQueueStats(queue: OfflineEditQueueEntry[]): OfflineEditQueueStats {
  return queue.reduce<OfflineEditQueueStats>((stats, entry) => {
    stats.total += 1
    if (entry.status === 'conflict') stats.conflict += 1
    else if (entry.status === 'failed') stats.failed += 1
    else stats.pending += 1
    if (entry.target === 'material') stats.material += 1
    if (entry.target === 'quote') stats.quote += 1
    if (entry.target === 'history') stats.history += 1
    return stats
  }, { total: 0, pending: 0, failed: 0, conflict: 0, material: 0, quote: 0, history: 0 })
}

export function countOfflineEditLines(entry: Pick<OfflineEditQueueEntry, 'itemCount' | 'payload'>) {
  if (Number.isSafeInteger(entry.itemCount) && Number(entry.itemCount) > 0) return Number(entry.itemCount)
  const rawText = typeof entry.payload.rawText === 'string' ? entry.payload.rawText : ''
  return rawText.split(/\r\n|\r|\n/).map((line) => line.trim()).filter(Boolean).length || 1
}

export function isOfflineQueueableError(error: unknown) {
  const message = error instanceof Error
    ? error.message
    : typeof error === 'string' || typeof error === 'number' || typeof error === 'boolean'
      ? String(error)
      : ''
  return /无法连接服务器|请求超时|Failed to fetch|NetworkError|Load failed|offline|断开/i.test(message)
}

export function isOfflineConflictError(error: unknown) {
  if (!error || typeof error !== 'object') return false
  const source = error as { status?: unknown; code?: unknown; message?: unknown }
  return Number(source.status) === 409
    || source.code === 'REVISION_CONFLICT'
    || /数据已在其他设备更新|revision.*conflict/i.test(safePrimitiveText(source.message))
}

export function offlineConflictRevision(error: unknown) {
  if (!error || typeof error !== 'object') return null
  const details = (error as { details?: unknown }).details
  if (!details || typeof details !== 'object') return null
  const revision = Math.trunc(Number((details as { currentRevision?: unknown }).currentRevision))
  return Number.isSafeInteger(revision) && revision > 0 ? revision : null
}

export function createOfflineEditRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function readOfflineSyncPaused() {
  try {
    return window.localStorage.getItem(OFFLINE_SYNC_PAUSED_KEY) === 'true'
  } catch {
    return false
  }
}

export function writeOfflineSyncPaused(paused: boolean) {
  try {
    if (paused) window.localStorage.setItem(OFFLINE_SYNC_PAUSED_KEY, 'true')
    else window.localStorage.removeItem(OFFLINE_SYNC_PAUSED_KEY)
  } catch {
    // 浏览器禁用本地存储时，暂停状态仍在当前页面生命周期内生效。
  }
}

function normalizeOfflineMutation(input: OfflineEditPayload): OfflineMutationPayload | null {
  if (!input || typeof input !== 'object') return null
  if ('command' in input) {
    if (!offlineEditCommand(input.command) || !input.payload || typeof input.payload !== 'object') return null
    return {
      target: offlineEditTarget(input.target) ?? commandTarget(input.command),
      command: input.command,
      payload: { ...input.payload },
      description: `${input.description ?? ''}`.trim() || commandDescription(input.command),
      entityKey: typeof input.entityKey === 'string' && input.entityKey ? input.entityKey : null,
      expectedRevision: positiveRevision(input.expectedRevision),
      itemCount: Math.max(1, Math.trunc(Number(input.itemCount) || 1)),
      ancestor: plainRecord(input.ancestor),
    }
  }
  const groupId = Math.trunc(Number(input.groupId))
  const rawText = typeof input.rawText === 'string' ? input.rawText.trim() : ''
  if (!Number.isSafeInteger(groupId) || groupId <= 0 || !rawText) return null
  if (input.target === 'material') {
    return {
      target: 'material',
      command: 'add_items',
      payload: { groupId, rawText, autoDeduplicate: input.autoDeduplicate !== false },
      description: '新增素材',
      entityKey: null,
      expectedRevision: null,
      itemCount: rawText.split(/\r\n|\r|\n/).filter((line) => line.trim()).length,
      ancestor: null,
    }
  }
  const materialGroupId = Math.trunc(Number(input.materialGroupId))
  return {
    target: 'quote',
    command: 'add_quotes',
    payload: {
      groupId,
      rawText,
      autoDeduplicate: input.autoDeduplicate !== false,
      materialGroupId: Number.isSafeInteger(materialGroupId) && materialGroupId > 0 ? materialGroupId : null,
    },
    description: '新增语录',
    entityKey: null,
    expectedRevision: null,
    itemCount: rawText.split(/\r\n|\r|\n/).filter((line) => line.trim()).length,
    ancestor: null,
  }
}

function normalizeOfflineEditEntry(value: unknown): OfflineEditQueueEntry | null {
  if (!value || typeof value !== 'object') return null
  const source = value as Partial<OfflineEditQueueEntry> & Partial<OfflineLegacyEditPayload>
  const mutation = normalizeOfflineMutation(source as OfflineEditPayload)
  if (!mutation) return null
  const now = new Date().toISOString()
  const status: OfflineEditStatus = source.status === 'conflict'
    ? 'conflict'
    : source.status === 'failed' ? 'failed' : 'pending'
  return {
    ...mutation,
    id: typeof source.id === 'string' && source.id ? source.id : createOfflineEditRequestId(),
    compactKey: typeof source.compactKey === 'string'
      ? source.compactKey
      : mutation.entityKey ? `${mutation.command}:${mutation.entityKey}` : null,
    status,
    createdAt: typeof source.createdAt === 'string' ? source.createdAt : now,
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : now,
    attemptCount: Math.max(0, Math.trunc(Number(source.attemptCount) || 0)),
    lastAttemptAt: typeof source.lastAttemptAt === 'string' ? source.lastAttemptAt : null,
    errorMessage: typeof source.errorMessage === 'string' ? source.errorMessage : null,
    serverRevision: positiveRevision(source.serverRevision),
  }
}

function offlineEditCommand(value: unknown): value is OfflineEditCommand {
  return [
    'add_items',
    'add_quotes',
    'toggle_history_favorite',
    'update_item',
    'update_item_meta',
    'update_quote',
  ].includes(safePrimitiveText(value))
}

function offlineEditTarget(value: unknown): OfflineEditTarget | null {
  return ['material', 'quote', 'history', 'settings', 'tag'].includes(safePrimitiveText(value))
    ? value as OfflineEditTarget
    : null
}

function safePrimitiveText(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint'
    ? String(value)
    : ''
}

function commandTarget(command: OfflineEditCommand): OfflineEditTarget {
  if (command === 'add_quotes' || command === 'update_quote') return 'quote'
  if (command === 'toggle_history_favorite') return 'history'
  return 'material'
}

function commandDescription(command: OfflineEditCommand) {
  return {
    add_items: '新增素材',
    add_quotes: '新增语录',
    toggle_history_favorite: '更新历史收藏',
    update_item: '更新素材',
    update_item_meta: '更新素材信息',
    update_quote: '更新语录',
  }[command]
}

function positiveRevision(value: unknown) {
  const revision = Math.trunc(Number(value))
  return Number.isSafeInteger(revision) && revision > 0 ? revision : null
}

function plainRecord(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? { ...value } as Record<string, unknown>
    : null
}

async function migrateLegacyOfflineEditQueue() {
  if (legacyMigrationPromise) return legacyMigrationPromise
  legacyMigrationPromise = (async () => {
    let raw: string
    try {
      raw = window.localStorage.getItem(LEGACY_OFFLINE_EDIT_QUEUE_KEY) ?? ''
    } catch {
      return
    }
    if (!raw) return
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return
    }
    if (!Array.isArray(parsed)) return
    const entries = parsed
      .map(normalizeOfflineEditEntry)
      .filter((entry): entry is OfflineEditQueueEntry => Boolean(entry))
    await importOfflineQueueRecords(entries)
    try {
      window.localStorage.removeItem(LEGACY_OFFLINE_EDIT_QUEUE_KEY)
    } catch {
      // IndexedDB 已接管队列，旧存储清理失败不影响后续同步。
    }
  })().catch(() => undefined)
  return legacyMigrationPromise
}
