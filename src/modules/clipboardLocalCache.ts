import type { ClipboardState } from './clipboardTypes'
import { validateClipboardState } from '../../shared/clipboardCommandSchemas.mjs'
import { withClipboardReadBudget } from './clipboardReadRequest'

export type ClipboardCache = { revision: number; scope: string; state: ClipboardState; dirty: boolean; baseline?: ClipboardState; recovery?: ClipboardState }
let database: Promise<IDBDatabase> | undefined

/** 本机存储沿用剪贴板等待预算；浏览器存储挂起也必须恢复重试与草稿导出入口。 */
async function cacheBudget<T>(action: (signal: AbortSignal) => Promise<T>, operation: string) {
  try { return await withClipboardReadBudget(action) }
  catch (error) {
    if ((error instanceof Error || error instanceof DOMException) && error.name === 'TimeoutError') {
      throw new Error(`${operation}超时，请重试或下载草稿`, { cause: error })
    }
    throw error
  }
}

function openCache() {
  if (!database) {
    let opened: IDBDatabase | undefined
    let failed = false
    const opening = cacheBudget((signal) => new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('当前浏览器未开放本机存储')); return }
      const request = indexedDB.open('random-token-studio-clipboard', 1)
      request.onupgradeneeded = () => {
        if (signal.aborted || failed) { try { request.transaction?.abort() } catch { /* 迟到升级可能已结束。 */ } return }
        request.result.createObjectStore('states')
      }
      request.onsuccess = () => {
        opened = request.result
        if (signal.aborted || failed) { opened.close(); return }
        opened.onversionchange = () => { opened?.close(); if (database === opening) database = undefined }
        resolve(opened)
      }
      request.onerror = () => reject(request.error ?? new Error('无法打开剪贴板缓存'))
      request.onblocked = () => reject(new Error('其他页面阻塞本机存储，请关闭旧页面后重试'))
    }), '打开剪贴板缓存')
    database = opening
    void opening.catch(() => { failed = true; opened?.close(); if (database === opening) database = undefined })
  }
  return database
}

async function cacheTransaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>, message: string) {
  const db = await openCache()
  return cacheBudget((signal) => new Promise<T>((resolve, reject) => {
    const transaction = db.transaction('states', mode)
    let settled = false
    let result: T
    const abort = () => { try { transaction.abort() } catch { /* 已结束的事务无法再次取消。 */ } }
    const finish = (error?: Error | DOMException) => {
      if (settled) return
      settled = true; signal.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve(result)
    }
    signal.addEventListener('abort', abort, { once: true })
    transaction.oncomplete = () => finish()
    transaction.onerror = () => finish(transaction.error ?? new Error(`无法${message}`))
    transaction.onabort = () => finish(transaction.error ?? new Error(`${message}已中断，请重试或下载草稿`))
    try {
      const request = operation(transaction.objectStore('states'))
      request.onsuccess = () => { if (!signal.aborted) result = request.result }
      request.onerror = () => finish(request.error ?? new Error(`无法${message}`))
    } catch (error) { finish(error instanceof Error || error instanceof DOMException ? error : new Error(`无法${message}`, { cause: error })); abort() }
  }), message)
}

/** 与离线素材队列分库；缓存键仍遵守已登录身份与当前数据集隔离。 */
export async function readClipboardCache(key: string): Promise<ClipboardCache | null> {
  const value = await readRawClipboardCache(key)
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('本机剪贴板缓存格式损坏，原始缓存仍保留')
  const entry = value as ClipboardCache
  if (!Number.isSafeInteger(entry.revision) || entry.revision < 0 || typeof entry.scope !== 'string' || typeof entry.dirty !== 'boolean') throw new Error('本机剪贴板缓存版本损坏，原始缓存仍保留')
  try {
    const state = validateClipboardState(entry.state)
    // 旧基线损坏只关闭自动合并，不能阻止恢复仍完整的本机草稿。
    let baseline: ClipboardState | undefined
    try { if (entry.baseline) baseline = validateClipboardState(entry.baseline) } catch { /* 原始缓存仍可导出，真实冲突由用户处理。 */ }
    return { revision: entry.revision, scope: entry.scope, dirty: entry.dirty, state, baseline }
  } catch { throw new Error('本机剪贴板草稿格式损坏，请先下载原始缓存保存副本') }
}

/** 仅用于用户主动导出损坏缓存；不将未验证的数据重新同步到服务器。 */
export async function readRawClipboardCache(key: string): Promise<unknown> {
  return cacheTransaction('readonly', (store) => store.get(key), '读取剪贴板缓存')
}

export async function writeClipboardCache(key: string, value: ClipboardCache) {
  await cacheTransaction('readwrite', (store) => store.put(value, key), '保存剪贴板缓存')
}