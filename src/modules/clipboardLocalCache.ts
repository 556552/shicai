import type { ClipboardState } from './clipboardTypes'

export type ClipboardCache = { revision: number; scope: string; state: ClipboardState; dirty: boolean; recovery?: ClipboardState }
let database: Promise<IDBDatabase> | undefined

function openCache() {
  if (!database) database = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('random-token-studio-clipboard', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('states')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => { database = undefined; reject(request.error ?? new Error('无法打开剪贴板缓存')) }
  })
  return database
}

/** 与离线素材队列分库；缓存键仍遵守已登录身份与当前数据集隔离。 */
export async function readClipboardCache(key: string): Promise<ClipboardCache | null> {
  const db = await openCache()
  return new Promise((resolve, reject) => {
    const request = db.transaction('states').objectStore('states').get(key)
    request.onsuccess = () => resolve((request.result as ClipboardCache | undefined) ?? null)
    request.onerror = () => reject(request.error ?? new Error('无法读取剪贴板缓存'))
  })
}

export async function writeClipboardCache(key: string, value: ClipboardCache) {
  const db = await openCache()
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('states', 'readwrite')
    transaction.objectStore('states').put(value, key)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('无法保存剪贴板缓存'))
  })
}