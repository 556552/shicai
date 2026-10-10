import type { ClipboardState } from './clipboardTypes'
import { validateClipboardState } from '../../shared/clipboardCommandSchemas.mjs'

export type ClipboardCache = { revision: number; scope: string; state: ClipboardState; dirty: boolean; baseline?: ClipboardState; recovery?: ClipboardState }
let database: Promise<IDBDatabase> | undefined

function openCache() {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('当前浏览器未开放本机存储')); return }
    const request = indexedDB.open('random-token-studio-clipboard', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('states')
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); database = undefined }
      resolve(db)
    }
    request.onerror = () => reject(request.error ?? new Error('无法打开剪贴板缓存'))
    request.onblocked = () => reject(new Error('其他页面阻塞本机存储，请关闭旧页面后重试'))
    })
    void database.catch(() => { database = undefined })
  }
  return database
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
  const db = await openCache()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('states')
    const request = transaction.objectStore('states').get(key)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('无法读取剪贴板缓存'))
    transaction.onabort = () => reject(transaction.error ?? new Error('读取剪贴板缓存已中断'))
  })
}

export async function writeClipboardCache(key: string, value: ClipboardCache) {
  const db = await openCache()
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('states', 'readwrite')
    transaction.objectStore('states').put(value, key)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('无法保存剪贴板缓存'))
    transaction.onabort = () => reject(transaction.error ?? new Error('保存剪贴板缓存已中断，请重试或下载草稿'))
  })
}