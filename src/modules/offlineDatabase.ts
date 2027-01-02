import { offlineSnapshotSize } from './offlineSnapshotSize'
import { validateCommandPayload } from '../../shared/commandSchemas.mjs'

const OFFLINE_DATABASE_NAME = 'random-token-studio-offline-v2'
const OFFLINE_DATABASE_VERSION = 6
const SNAPSHOT_STORE = 'snapshots'
const QUEUE_STORE = 'queue'
const OFFLINE_SCOPE_STORAGE_KEY = 'random-token-studio:offline-snapshot-scope'
export const MAX_OFFLINE_SNAPSHOT_ENTRIES = Math.min(
  1000,
  Math.max(20, Math.trunc(Number(import.meta.env.VITE_OFFLINE_SNAPSHOT_LIMIT) || 120)),
)
// 与 Service Worker 使用同一部署配置；这里只淘汰可重建的 API 缓存，不触碰离线编辑队列。
const snapshotByteLimit = (value: unknown, fallback: number, maximum: number) => {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.min(maximum, Math.max(1, Math.trunc(number))) : fallback
}
export const MAX_OFFLINE_SNAPSHOT_BYTES = snapshotByteLimit(import.meta.env.VITE_OFFLINE_SNAPSHOT_MAX_BYTES, 5 * 1024 * 1024, 64 * 1024 * 1024)
export const MAX_OFFLINE_SNAPSHOT_TOTAL_BYTES = snapshotByteLimit(import.meta.env.VITE_OFFLINE_SNAPSHOT_TOTAL_BYTES, 64 * 1024 * 1024, 512 * 1024 * 1024)

const APP_DATA_SNAPSHOT_DEBOUNCE_MS = Math.min(
  2000,
  Math.max(80, Math.trunc(Number(import.meta.env.VITE_OFFLINE_SNAPSHOT_DEBOUNCE_MS) || 300)),
)

export const OFFLINE_SNAPSHOT_COMMANDS = [
  'load_app_data',
  'load_config_templates',
  'load_history',
  'load_history_detail',
  'load_history_page',
  'load_history_result',
  'load_items_for_groups',
  'load_material_page',
  'load_quote_page',
  'load_tag_center',
  'load_tag_suggestions',
] as const

export type OfflineSnapshotCommand = typeof OFFLINE_SNAPSHOT_COMMANDS[number]

type OfflineSnapshotRecord<T = unknown> = {
  key: string
  command: OfflineSnapshotCommand
  payload: Record<string, unknown>
  data?: T
  redirectKey?: string
  savedAt: string
  byteSize?: number
}

let databasePromise: Promise<IDBDatabase> | null = null
let volatileOfflineScope = ''
const pendingAppDataSnapshots = new Map<number | null, { data: object; savedAt: string }>()
let appDataSnapshotTimer: ReturnType<typeof setTimeout> | null = null

// 请求、延迟任务和 Worker 共用发起顺序。同一毫秒内的写入也必须可比较。
let lastSnapshotTime = 0
export function snapshotTimestamp() {
  // 会话跨刷新保留，逻辑时钟也要一起保留，避免系统校时后新响应一直被旧时间戳挡住。
  const key = OFFLINE_SCOPE_STORAGE_KEY + ':clock'
  if (!lastSnapshotTime) {
    try {
      const previous = Number(window.sessionStorage.getItem(key))
      if (Number.isSafeInteger(previous) && previous > 0 && previous < 8.64e15) lastSnapshotTime = previous
    } catch { /* 会话存储不可用时使用页面内时钟 */ }
  }
  lastSnapshotTime = Math.max(Date.now(), lastSnapshotTime + 1)
  try { window.sessionStorage.setItem(key, String(lastSnapshotTime)) } catch { /* optional */ }
  return new Date(lastSnapshotTime).toISOString()
}

export function isOfflineSnapshotCommand(command: string): command is OfflineSnapshotCommand {
  return (OFFLINE_SNAPSHOT_COMMANDS as readonly string[]).includes(command)
}

export function offlineSnapshotScope() {
  if (volatileOfflineScope) return volatileOfflineScope
  if (typeof window !== 'undefined') {
    try {
      const stored = window.sessionStorage.getItem(OFFLINE_SCOPE_STORAGE_KEY)
      if (stored) return (volatileOfflineScope = stored)
    } catch {
      // 浏览器禁用会话存储时仍使用当前页面生命周期内的隔离 ID。
    }
  }
  volatileOfflineScope = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  if (typeof window !== 'undefined') {
    try { window.sessionStorage.setItem(OFFLINE_SCOPE_STORAGE_KEY, volatileOfflineScope) } catch { /* optional */ }
  }
  return volatileOfflineScope
}

export function resetOfflineSnapshotScope() {
  if (appDataSnapshotTimer) clearTimeout(appDataSnapshotTimer)
  appDataSnapshotTimer = null
  if (typeof window !== 'undefined') window.removeEventListener?.('pagehide', flushSnapshots)
  pendingAppDataSnapshots.clear()
  volatileOfflineScope = ''
  if (typeof window !== 'undefined') {
    try { window.sessionStorage.removeItem(OFFLINE_SCOPE_STORAGE_KEY) } catch { /* optional */ }
  }
  return offlineSnapshotScope()
}

export function offlineSnapshotKey(
  command: string,
  payload: Record<string, unknown>,
  scope = offlineSnapshotScope(),
) {
  return `${scope}:${command}:${JSON.stringify(payload)}`
}

// 数据库不可用时服务仍会返回 HTTP 200 和空数据，不能用它替换上次可用的快照。
function unavailableAppData(command: string, data: unknown) {
  return command === 'load_app_data' && (data as { status?: { ok?: boolean } } | null)?.status?.ok === false
}

export async function cacheOfflineSnapshot<T>(
  command: string,
  payload: Record<string, unknown>,
  data: T,
  scope = offlineSnapshotScope(),
  savedAt = snapshotTimestamp(),
) {
  if (!isOfflineSnapshotCommand(command) || !offlineDatabaseSupported() || unavailableAppData(command, data)) return
  if (command === 'load_app_data' && !payload.deferResources && !completeSnapshot(data)) return
  const record = measuredSnapshot({ key: offlineSnapshotKey(command, payload, scope), command, payload, data, savedAt })
  if (!record) return
  const db = await openOfflineDatabase()
  const transaction = db.transaction(SNAPSHOT_STORE, 'readwrite')
  const store = transaction.objectStore(SNAPSHOT_STORE)
  // 在同一事务内按索引比较，不读取已有大正文。
  const newer = await requestResult<IDBValidKey[]>(store.index('savedAt').getAllKeys(IDBKeyRange.lowerBound(savedAt)))
  if (newer.includes(record.key)) return
  store.put(record)
  await trimOfflineSnapshots(store)
  await transactionDone(transaction)
}

export async function readOfflineSnapshot<T>(
  command: string,
  payload: Record<string, unknown>,
): Promise<T | null> {
  if (!isOfflineSnapshotCommand(command) || !offlineDatabaseSupported()) return null
  const db = await openOfflineDatabase()
  const transaction = db.transaction(SNAPSHOT_STORE, 'readonly')
  const store = transaction.objectStore(SNAPSHOT_STORE)
  const scope = offlineSnapshotScope()
  const key = offlineSnapshotKey(command, payload, scope)
  const get = (id: string) => requestResult<OfflineSnapshotRecord<T> | undefined>(store.get(id))
  const groupId = payload.groupId ?? null
  const standardKey = (id: unknown) => offlineSnapshotKey(command,
    validateCommandPayload(command, { groupId: id, memorySummary: true }), scope)
  const shortKey = (id: unknown) => offlineSnapshotKey(command, { groupId: id }, scope)
  let record: OfflineSnapshotRecord<T> | undefined
  if (command !== 'load_app_data' || (key !== standardKey(groupId) && key !== shortKey(groupId))) {
    // 筛选、延迟加载及其他命令只允许精确匹配。
    record = await get(key)
  } else {
    // 默认入口和库正文可能分别被淘汰。按时间倒序只读键，找到匹配的完整正文即停止。
    const keys = await requestResult<IDBValidKey[]>(store.index('savedAt').getAllKeys())
    const prefix = `${scope}:${command}:`
    const defaultKey = shortKey(null)
    const networkDefault = standardKey(null)
    const groupFromKey = (id: string) => {
      if (!id.startsWith(prefix)) return null
      try {
        const value = (JSON.parse(id.slice(prefix.length)) as { groupId?: unknown }).groupId
        return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
      } catch { return null }
    }
    const defaultId = groupId === null ? keys.findLast((id) => id === defaultKey || id === networkDefault) : null
    const entryPoint = typeof defaultId === 'string' ? await get(defaultId) : undefined
    const selected = groupId ?? (typeof entryPoint?.redirectKey === 'string' ? groupFromKey(entryPoint.redirectKey)
      : completeSnapshot(entryPoint?.data) ? snapshotGroup(entryPoint.data) : null)
    const local = shortKey(selected)
    const online = standardKey(selected)
    for (const id of keys.reverse()) {
      if (typeof id !== 'string' || !id.startsWith(prefix)) continue
      if (id !== networkDefault && id !== local && id !== online) {
        if (selected !== null) continue
        // 默认重定向已淘汰时，只接受同会话的标准请求或本地完整副本。
        const candidate = groupFromKey(id)
        if (!candidate || (id !== shortKey(candidate) && id !== standardKey(candidate))) continue
      }
      const entry = id === defaultId ? entryPoint : await get(id)
      if (!entry || entry.redirectKey || !completeSnapshot(entry.data)) continue
      if (selected !== null && snapshotGroup(entry.data) !== selected) continue
      record = entry
      break
    }
  }
  await transactionDone(transaction)
  if (scope !== offlineSnapshotScope() || !record || record.redirectKey || unavailableAppData(command, record.data)) return null
  if (command === 'load_app_data' && !payload.deferResources && !completeSnapshot(record.data)) return null
  return record.data ?? null
}

function snapshotGroup(data: object) {
  const id = Number((data as { activeGroupId?: unknown }).activeGroupId)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

function completeSnapshot(data: unknown): data is object {
  return Boolean(data && typeof data === 'object' && !unavailableAppData('load_app_data', data)
    && !('defaultHistory' in data && data.defaultHistory === null)
    && !('deferredResources' in data && Array.isArray(data.deferredResources) && data.deferredResources.length))
}

export async function cacheOfflineAppDataSnapshot(data: unknown, savedAt = snapshotTimestamp(), delayed = false) {
  if (!completeSnapshot(data) || !offlineDatabaseSupported()) return
  const scope = offlineSnapshotScope()
  const canonicalPayload = { groupId: snapshotGroup(data) }
  const canonicalKey = offlineSnapshotKey('load_app_data', canonicalPayload, scope)
  const snapshot = 'defaultHistory' in data && data.defaultHistory
    ? { ...data, ...data.defaultHistory, defaultHistory: undefined } : data
  const canonical = measuredSnapshot({ key: canonicalKey, command: 'load_app_data', payload: canonicalPayload, data: snapshot, savedAt })
  if (!canonical) return
  if (!delayed) pendingAppDataSnapshots.delete(canonicalPayload.groupId)
  const db = await openOfflineDatabase()
  const transaction = db.transaction(SNAPSHOT_STORE, 'readwrite')
  const store = transaction.objectStore(SNAPSHOT_STORE)
  // 中文注释：完整 AppData 只结构化克隆一次；空 groupId 通过小型重定向记录指向当前素材库快照。
  // 用调度时间判断先后。原子比较两种键，防止延迟任务覆盖随后成功的在线刷新。
  let redirectKey = canonicalKey
  let updateDefault = true
  if (delayed) {
    const standard = validateCommandPayload('load_app_data', { ...canonicalPayload, memorySummary: true })
    const networkKey = offlineSnapshotKey('load_app_data', standard, scope)
    const newerKeys = await requestResult<IDBValidKey[]>(store.index('savedAt').getAllKeys(IDBKeyRange.lowerBound(savedAt, true)))
    if (newerKeys.includes(canonicalKey)) return
    // 切库后网络副本先落盘时，仍需更新默认入口，不能让旧快照覆盖新正文。
    if (newerKeys.includes(networkKey)) redirectKey = networkKey
    updateDefault = !newerKeys.includes(offlineSnapshotKey('load_app_data', { groupId: null }, scope))
  }
  if (redirectKey === canonicalKey) store.put(canonical)
  if (updateDefault && canonicalPayload.groupId !== null) {
    const redirect = measuredSnapshot({ key: offlineSnapshotKey('load_app_data', { groupId: null }, scope), command: 'load_app_data', payload: { groupId: null }, redirectKey, savedAt })
    if (redirect) store.put(redirect)
  }
  await trimOfflineSnapshots(store)
  await transactionDone(transaction)
}

function flushSnapshots() {
  if (appDataSnapshotTimer) clearTimeout(appDataSnapshotTimer)
  appDataSnapshotTimer = null
  window.removeEventListener?.('pagehide', flushSnapshots)
  for (const { data, savedAt } of pendingAppDataSnapshots.values()) {
    void cacheOfflineAppDataSnapshot(data, savedAt, true).catch(() => undefined)
  }
  pendingAppDataSnapshots.clear()
}

export function scheduleOfflineAppDataSnapshot(data: unknown) {
  if (!offlineDatabaseSupported() || !completeSnapshot(data)) return
  // 每个库独立合并，最后活动的库最后写入默认重定向。
  const id = snapshotGroup(data)
  pendingAppDataSnapshots.delete(id)
  pendingAppDataSnapshots.set(id, { data, savedAt: snapshotTimestamp() })
  if (appDataSnapshotTimer) return
  appDataSnapshotTimer = setTimeout(flushSnapshots, APP_DATA_SNAPSHOT_DEBOUNCE_MS)
  window.addEventListener?.('pagehide', flushSnapshots)
}

export async function hasOfflineAppDataSnapshot() {
  if (!offlineDatabaseSupported()) return false
  const db = await openOfflineDatabase()
  const transaction = db.transaction(SNAPSHOT_STORE, 'readonly')
  const records = await requestResult<OfflineSnapshotRecord[]>(
    transaction.objectStore(SNAPSHOT_STORE).index('command').getAll('load_app_data'),
  )
  await transactionDone(transaction)
  const prefix = `${offlineSnapshotScope()}:`
  return records.some((record) => record.key.startsWith(prefix))
}

export async function clearOfflineSnapshots() {
  if (!offlineDatabaseSupported()) return
  const db = await openOfflineDatabase()
  const transaction = db.transaction(SNAPSHOT_STORE, 'readwrite')
  transaction.objectStore(SNAPSHOT_STORE).clear()
  await transactionDone(transaction)
}

export async function readOfflineQueueRecords<T>(scope?: string) {
  if (!offlineDatabaseSupported()) return [] as T[]
  const db = await openOfflineDatabase()
  const transaction = db.transaction(QUEUE_STORE, 'readonly')
  const store = transaction.objectStore(QUEUE_STORE)
  const records = await requestResult<T[]>(scope ? store.index('scope').getAll(scope) : store.getAll())
  await transactionDone(transaction)
  return records
}

/** 当前队列正文按作用域读取；隔离项只计数，不克隆旧数据集的正文。 */
export async function readOfflineQueueStateRecords<T>(scope: string) {
  if (!offlineDatabaseSupported()) return { records: [] as T[], isolatedCount: 0 }
  const db = await openOfflineDatabase()
  const transaction = db.transaction(QUEUE_STORE, 'readonly')
  const done = transactionDone(transaction)
  const store = transaction.objectStore(QUEUE_STORE)
  const [records, total] = await Promise.all([
    requestResult<T[]>(store.index('scope').getAll(scope)),
    requestResult<number>(store.count()),
  ])
  await done
  return { records, isolatedCount: Math.max(0, total - records.length) }
}

/** 仅旧版本存在无作用域记录时迁移正文；普通启动只检查索引计数。 */
export async function readOfflineQueueMigrationRecords(includeIds: boolean) {
  if (!offlineDatabaseSupported()) return { records: [] as unknown[], ids: [] as IDBValidKey[] }
  const db = await openOfflineDatabase()
  const transaction = db.transaction(QUEUE_STORE, 'readonly')
  const done = transactionDone(transaction)
  const store = transaction.objectStore(QUEUE_STORE)
  const [total, scoped, emptyScope, ids] = await Promise.all([
    requestResult<number>(store.count()),
    requestResult<number>(store.index('scope').count()),
    requestResult<number>(store.index('scope').count('')),
    includeIds ? requestResult<IDBValidKey[]>(store.getAllKeys()) : Promise.resolve([]),
  ])
  const records = total > scoped - emptyScope ? await requestResult<unknown[]>(store.getAll()) : []
  await done
  return { records, ids }
}

export async function appendOfflineQueueRecord<T extends {
  id: string
  compactKey?: string | null
  createdAt: string
  scope?: string
}>(
  record: T,
  maxEntries: number,
): Promise<{ entry: T; compacted: boolean }> {
  if (!offlineDatabaseSupported()) throw new Error('当前环境不支持 IndexedDB，无法离线暂存')
  const db = await openOfflineDatabase()
  const transaction = db.transaction(QUEUE_STORE, 'readwrite')
  const store = transaction.objectStore(QUEUE_STORE)
  const repeated = await requestResult<T | undefined>(store.get(record.id))
  if (repeated) {
    if (record.scope && repeated.scope !== record.scope) {
      transaction.abort()
      throw new Error('离线操作标识已属于其他登录或数据集，本次内容未暂存')
    }
    await transactionDone(transaction)
    return { entry: repeated, compacted: false }
  }
  const compacted = record.compactKey
    ? await requestResult<T | undefined>(store.index('compactKey').get(record.compactKey))
    : undefined
  if (compacted) {
    const merged = compactOfflineQueueRecord(compacted, record)
    store.put(merged)
    await transactionDone(transaction)
    return { entry: merged, compacted: true }
  }
  const count = await requestResult<number>(record.scope
    ? store.index('scope').count(record.scope)
    : store.count())
  if (count >= maxEntries) {
    transaction.abort()
    throw new Error(`离线队列已满（${maxEntries} 项），本次内容未暂存；请联网同步或清理失败项后重试`)
  }
  store.add(record)
  await transactionDone(transaction)
  return { entry: record, compacted: false }
}

export function compactOfflineQueueRecord<T extends {
  id: string
  createdAt: string
  ancestor?: unknown
  expectedRevision?: unknown
  payload?: unknown
}>(previous: T, next: T): T {
  return {
    ...previous,
    ...next,
    id: previous.id,
    createdAt: previous.createdAt,
    // 中文注释：同一对象连续离线编辑必须保留第一次编辑前的共同祖先和 revision。
    ancestor: previous.ancestor ?? next.ancestor,
    expectedRevision: previous.expectedRevision ?? next.expectedRevision,
    payload: mergeQueuePayload(previous.payload, next.payload),
  }
}

export function prepareOfflineQueueRecordForSync<T extends {
  id: string
  scope?: string
  compactKey?: string | null
  attemptCount?: number
  status?: string
  expectedRevision?: unknown
  payload?: unknown
}>(record: T, update: (current: T) => T): T {
  const updated = update(record)
  return {
    ...updated,
    // 响应未知时重放完全相同的请求；只有明确的 revision 冲突允许用户重新合并。
    ...((record.attemptCount ?? 0) > 0 && record.status !== 'conflict'
      ? { expectedRevision: record.expectedRevision, payload: record.payload }
      : {}),
    id: record.id,
    scope: record.scope,
    // 中文注释：发送中的记录不再参与合并；后续编辑必须保留自己的 requestId。
    compactKey: null,
  }
}

export async function claimOfflineQueueRecord<T extends {
  id: string
  scope?: string
  compactKey?: string | null
}>(
  id: string,
  scope: string,
  update: (current: T) => T,
) {
  if (!offlineDatabaseSupported()) return null
  const db = await openOfflineDatabase()
  const transaction = db.transaction(QUEUE_STORE, 'readwrite')
  const store = transaction.objectStore(QUEUE_STORE)
  const record = await requestResult<T | undefined>(store.get(id))
  const claimed = record?.scope === scope
    ? prepareOfflineQueueRecordForSync(record, update)
    : null
  if (claimed) store.put(claimed)
  await transactionDone(transaction)
  return claimed
}

function mergeQueuePayload(previous: unknown, next: unknown) {
  if (
    previous && typeof previous === 'object' && !Array.isArray(previous)
    && next && typeof next === 'object' && !Array.isArray(next)
  ) {
    return { ...previous, ...next }
  }
  return next
}

export async function updateOfflineQueueRecord<T extends { id: string }>(
  id: string,
  patch: Partial<T>,
  scope?: string,
) {
  if (!offlineDatabaseSupported()) return
  const db = await openOfflineDatabase()
  const transaction = db.transaction(QUEUE_STORE, 'readwrite')
  const store = transaction.objectStore(QUEUE_STORE)
  const record = await requestResult<T | undefined>(store.get(id))
  if (record && (!scope || (record as { scope?: unknown }).scope === scope)) store.put({ ...record, ...patch })
  await transactionDone(transaction)
}

export async function updateOfflineQueueEntityRevision<T extends {
  id: string
  entityKey?: string | null
  scope?: string
  attemptCount?: number
}>(
  entityKey: string,
  revision: number,
  scope?: string,
) {
  if (!offlineDatabaseSupported()) return
  const db = await openOfflineDatabase()
  const transaction = db.transaction(QUEUE_STORE, 'readwrite')
  const store = transaction.objectStore(QUEUE_STORE)
  const records = await requestResult<T[]>(store.index('entityKey').getAll(entityKey))
  records
    .filter((record) => record.entityKey === entityKey && (!scope || record.scope === scope) && !record.attemptCount)
    .forEach((record) => store.put({ ...record, expectedRevision: revision }))
  await transactionDone(transaction)
}

export async function deleteOfflineQueueRecord(id: string, scope?: string) {
  if (!offlineDatabaseSupported()) return
  const db = await openOfflineDatabase()
  const transaction = db.transaction(QUEUE_STORE, 'readwrite')
  const store = transaction.objectStore(QUEUE_STORE)
  const record = scope ? await requestResult<{ scope?: unknown } | undefined>(store.get(id)) : undefined
  if (!scope || record?.scope === scope) store.delete(id)
  await transactionDone(transaction)
}

export async function deleteOfflineQueueRecords<T>(ids: string[], scope?: string) {
  if (!offlineDatabaseSupported()) return [] as T[]
  const targets = new Set(ids.filter(Boolean))
  if (!targets.size) return readOfflineQueueRecords<T>(scope)
  const db = await openOfflineDatabase()
  const transaction = db.transaction(QUEUE_STORE, 'readwrite')
  const store = transaction.objectStore(QUEUE_STORE)
  if (scope) {
    const records = await Promise.all([...targets].map((id) => requestResult<(T & { id?: unknown; scope?: unknown }) | undefined>(store.get(id))))
    records.forEach((record) => {
      if (record?.scope === scope && typeof record.id === 'string') store.delete(record.id)
    })
  } else {
    targets.forEach((id) => store.delete(id))
  }
  const records = await requestResult<T[]>(scope ? store.index('scope').getAll(scope) : store.getAll())
  await transactionDone(transaction)
  return sortQueueRecords(records.filter((record) => {
    const id = (record as { id?: unknown }).id
    const recordScope = (record as { scope?: unknown }).scope
    return (!scope || recordScope === scope) && (typeof id !== 'string' || !targets.has(id))
  }))
}

export async function importOfflineQueueRecords<T extends { id: string }>(records: T[]) {
  if (!records.length) return true
  if (!offlineDatabaseSupported()) return false
  const db = await openOfflineDatabase()
  const transaction = db.transaction(QUEUE_STORE, 'readwrite')
  const store = transaction.objectStore(QUEUE_STORE)
  records.forEach((record) => store.put(record))
  await transactionDone(transaction)
  return true
}

function offlineDatabaseSupported() {
  return typeof indexedDB !== 'undefined'
}

function openOfflineDatabase() {
  if (databasePromise) return databasePromise
  let settled = false
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(OFFLINE_DATABASE_NAME, OFFLINE_DATABASE_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
        const snapshots = db.createObjectStore(SNAPSHOT_STORE, { keyPath: 'key' })
        snapshots.createIndex('savedAt', 'savedAt')
        snapshots.createIndex('command', 'command')
        snapshots.createIndex('byteSize', 'byteSize')
      } else {
        const snapshots = request.transaction?.objectStore(SNAPSHOT_STORE)
        if (snapshots && !snapshots.indexNames.contains('savedAt')) snapshots.createIndex('savedAt', 'savedAt')
        if (snapshots && !snapshots.indexNames.contains('command')) snapshots.createIndex('command', 'command')
        if (snapshots && !snapshots.indexNames.contains('byteSize')) {
          // 旧缓存没有字节元数据；不读取全部正文迁移，队列及用户数据保持原样。
          snapshots.clear()
          snapshots.createIndex('byteSize', 'byteSize')
        }
      }
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        const queue = db.createObjectStore(QUEUE_STORE, { keyPath: 'id' })
        queue.createIndex('createdAt', 'createdAt')
        queue.createIndex('entityKey', 'entityKey')
        queue.createIndex('compactKey', 'compactKey')
        queue.createIndex('scope', 'scope')
      } else {
        const queue = request.transaction?.objectStore(QUEUE_STORE)
        if (queue && !queue.indexNames.contains('createdAt')) queue.createIndex('createdAt', 'createdAt')
        if (queue && !queue.indexNames.contains('entityKey')) queue.createIndex('entityKey', 'entityKey')
        if (queue && !queue.indexNames.contains('compactKey')) queue.createIndex('compactKey', 'compactKey')
        if (queue && !queue.indexNames.contains('scope')) queue.createIndex('scope', 'scope')
      }
    }
    request.onsuccess = () => {
      const db = request.result
      if (settled) {
        db.close()
        return
      }
      settled = true
      db.onversionchange = () => {
        db.close()
        if (databasePromise === opening) databasePromise = null
      }
      resolve(db)
    }
    request.onerror = () => {
      if (settled) return
      settled = true
      if (databasePromise === opening) databasePromise = null
      reject(request.error ?? new Error('IndexedDB 打开失败'))
    }
    request.onblocked = () => {
      if (settled) return
      settled = true
      if (databasePromise === opening) databasePromise = null
      reject(new Error('IndexedDB 升级被其他页面阻塞，请关闭旧页面后重试'))
    }
  })
  databasePromise = opening
  return opening
}

function measuredSnapshot<T>(record: OfflineSnapshotRecord<T>) {
  // UTF-8 载荷预算包含键和元数据；预留新增 byteSize 字段开销，避免整库正文反复序列化。
  const limit = Math.min(MAX_OFFLINE_SNAPSHOT_BYTES, MAX_OFFLINE_SNAPSHOT_TOTAL_BYTES)
  const byteSize = offlineSnapshotSize(record, limit)
  return byteSize <= limit ? { ...record, byteSize } : null
}

async function trimOfflineSnapshots(store: IDBObjectStore) {
  const sizes = new Map<IDBValidKey, number>()
  let bytes = 0
  await new Promise<void>((resolve, reject) => {
    const request = store.index('byteSize').openKeyCursor()
    request.onerror = () => reject(request.error ?? new Error('离线快照字节统计失败'))
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) { resolve(); return }
      const size = Number(cursor.key)
      sizes.set(cursor.primaryKey, size); bytes += size
      cursor.continue()
    }
  })
  if (sizes.size <= MAX_OFFLINE_SNAPSHOT_ENTRIES && bytes <= MAX_OFFLINE_SNAPSHOT_TOTAL_BYTES) return
  await new Promise<void>((resolve, reject) => {
    const request = store.index('savedAt').openKeyCursor()
    request.onerror = () => reject(request.error ?? new Error('离线快照淘汰失败'))
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor || (sizes.size <= MAX_OFFLINE_SNAPSHOT_ENTRIES && bytes <= MAX_OFFLINE_SNAPSHOT_TOTAL_BYTES)) { resolve(); return }
      bytes -= sizes.get(cursor.primaryKey) ?? 0
      sizes.delete(cursor.primaryKey)
      store.delete(cursor.primaryKey)
      cursor.continue()
    }
  })
}

type IndexedDbRequestValue = EventTarget & Pick<IDBRequest<unknown>, 'error' | 'result'>

function requestResult<T>(request: IndexedDbRequestValue) {
  return new Promise<T>((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result as T), { once: true })
    request.addEventListener('error', () => reject(request.error ?? new Error('IndexedDB 操作失败')), { once: true })
  })
}

function transactionDone(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB 事务已取消'))
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB 事务失败'))
  })
}

function sortQueueRecords<T>(records: T[]) {
  return [...records].sort((left, right) =>
    queueRecordCreatedAt(left).localeCompare(queueRecordCreatedAt(right)))
}

function queueRecordCreatedAt(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ''
  const createdAt = (value as { createdAt?: unknown }).createdAt
  return typeof createdAt === 'string' ? createdAt : ''
}
