import { describe, expect, it, vi } from 'vitest'

// 在 Node 中执行原始 Service Worker；异步存储替身只记录读取键，不启动应用或浏览器。
const nodeFsSpecifier = 'node:fs'
const nodeVmSpecifier = 'node:vm'
const { readFileSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as {
  readFileSync: (path: URL, encoding: 'utf8') => string
}
const { runInNewContext } = await import(/* @vite-ignore */ nodeVmSpecifier) as {
  runInNewContext: (source: string, context: Record<string, unknown>) => unknown
}
const workerSource = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
const snapshotKey = (groupId: number | null, scope = 'current', command = 'load_app_data') =>
  `${scope}:${command}:${JSON.stringify({ groupId })}`
const data = { activeGroupId: 7, items: [{ id: 1, value: '离线正文' }] }
const savedAt = '2026-10-28T08:00:00.000Z'
type Snapshot = { key: string; savedAt?: string; data?: unknown; redirectKey?: unknown }

function offlineWorker(records: Snapshot[]) {
  const rows = new Map(records.map((record) => [record.key, record]))
  const reads: string[] = []
  const close = vi.fn()
  function request<T>(result: T, clone = true) {
    const pending = { result: clone ? structuredClone(result) : result, onsuccess: null as (() => void) | null }
    queueMicrotask(() => pending.onsuccess?.())
    return pending
  }
  const database = {
    close,
    transaction: () => {
      const transaction = {
        objectStore: () => ({ get: (key: string) => { reads.push(key); return request(rows.get(key)) } }),
        oncomplete: null as (() => void) | null,
      }
      setTimeout(() => transaction.oncomplete?.(), 0)
      return transaction
    },
  }
  const context = {
    self: {
      location: { href: 'https://example.test/sw.js', origin: 'https://example.test' },
      registration: { scope: 'https://example.test/' },
      addEventListener: () => undefined,
    },
    URL, Response, Request,
    indexedDB: { open: () => request(database, false) },
    fetch: vi.fn(() => Promise.reject(new TypeError('网络不可达'))),
    request: new Request('https://example.test/api/load_app_data', {
      method: 'POST', headers: { 'x-offline-scope': 'current' }, body: JSON.stringify({ groupId: null }),
    }),
  }
  runInNewContext(workerSource, context)
  const load = async () => {
    const strategy = runInNewContext('networkFirstApiSnapshot(request, "load_app_data")', context) as {
      response: Promise<Response>; background: Promise<void>
    }
    const response = await strategy.response
    await strategy.background
    return response
  }
  return { reads, close, load }
}

describe('Service Worker offline snapshot redirects', () => {
  it('keeps existing full snapshots readable', async () => {
    const worker = offlineWorker([{ key: snapshotKey(null), data, savedAt }])
    const response = await worker.load()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(data)
    expect(response.headers.get('x-offline-saved-at')).toBe(savedAt)
    expect(worker.reads).toEqual([snapshotKey(null)])
    expect(worker.close).toHaveBeenCalledOnce()
  })

  it('ignores empty database failure snapshots from an older worker', async () => {
    const worker = offlineWorker([{ key: snapshotKey(null), data: { ...data, status: { ok: false }, items: [] }, savedAt }])
    expect((await worker.load()).type).toBe('error')
  })

  it('reads deduplicated AppData through its same-scope canonical snapshot', async () => {
    const worker = offlineWorker([
      { key: snapshotKey(null), redirectKey: snapshotKey(7), savedAt: 'old' },
      { key: snapshotKey(7), data, savedAt },
    ])
    const response = await worker.load()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(data)
    expect(response.headers.get('x-offline-saved-at')).toBe(savedAt)
    expect(worker.reads).toEqual([snapshotKey(null), snapshotKey(7)])
    expect(worker.close).toHaveBeenCalledOnce()
  })

  it.each([
    { name: 'missing target', redirectKey: snapshotKey(7), targets: [] },
    { name: 'self reference', redirectKey: snapshotKey(null), targets: [] },
    { name: 'another redirect', redirectKey: snapshotKey(7), targets: [{ key: snapshotKey(7), redirectKey: snapshotKey(null) }] },
    { name: 'another scope', redirectKey: snapshotKey(7, 'other'), targets: [{ key: snapshotKey(7, 'other'), data }] },
    { name: 'another command', redirectKey: snapshotKey(7, 'current', 'load_history'), targets: [{ key: snapshotKey(7, 'current', 'load_history'), data }] },
    { name: 'malformed target', redirectKey: 7, targets: [] },
  ])('treats $name as a cache miss without returning an empty success', async ({ redirectKey, targets }) => {
    const worker = offlineWorker([{ key: snapshotKey(null), redirectKey, savedAt }, ...targets])
    const response = await worker.load()
    expect(response.type).toBe('error')
    expect(worker.reads.length).toBeLessThanOrEqual(2)
    if (typeof redirectKey !== 'string' || !redirectKey.startsWith('current:load_app_data:')) {
      expect(worker.reads).toEqual([snapshotKey(null)])
    }
    expect(worker.close).toHaveBeenCalledOnce()
  })
})