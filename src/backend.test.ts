import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  assertBackendRequestActive,
  backendResourceUrl,
  callBackend,
  loadOpsStatusFromBrowser,
  parseDownloadFileName,
} from './backend'
import { createDesktopServiceProof } from './desktopService'
import * as offlineDatabase from './modules/offlineDatabase'
import { rotateOfflineQueueDatasetScope } from './modules/offlineQueueScope'

function memoryStorage(): Storage {
  const records = new Map<string, string>()
  return {
    get length() { return records.size },
    clear: () => records.clear(),
    getItem: (key) => records.get(key) ?? null,
    key: (index) => [...records.keys()][index] ?? null,
    removeItem: (key) => { records.delete(key) },
    setItem: (key, value) => { records.set(key, value) },
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('backend helpers', () => {
  it('keeps unsafe runtime resource urls from crashing', () => {
    for (const url of ['//example.org/x', '/\\example.org', 'file:///etc/test', 'data:text/html,hello', 'java\nscript:x']) {
      expect(backendResourceUrl(url)).toBe('')
    }
    for (const url of ['data:image/png;base64,AA==', 'https://example.org/x', 'blob:https://example.org/id']) {
      expect(backendResourceUrl(url)).toBe(url)
    }
    const svg = 'data:image/svg+xml,%3Csvg%2F%3E'
    expect(backendResourceUrl(svg)).toBe('')
    expect(backendResourceUrl(svg, 'image')).toBe(svg)
    expect(backendResourceUrl('data:text/html,hello', 'image')).toBe('')
    expect(backendResourceUrl(null)).toBe('')
    expect(backendResourceUrl(Symbol('bad-url') as never)).toBe('')
    expect(backendResourceUrl('/uploads/a.png')).toBe('/uploads/a.png')
  })

  it('stops an already cancelled backend request before transport', () => {
    const controller = new AbortController()
    controller.abort()

    expect(() => assertBackendRequestActive(controller.signal)).toThrow(expect.objectContaining({
      name: 'AbortError',
    }))
  })

  it('matches the desktop sidecar HMAC identity proof', async () => {
    await expect(createDesktopServiceProof(
      '01'.repeat(32),
      'desktop-challenge-1',
    )).resolves.toBe('0a94c8b27a85e8c48be4ad838e0f95b8bdca57337167f04eb0267cdc83f21770')
  })

  it('keeps malformed and path-like download names safe', () => {
    expect(parseDownloadFileName('attachment; filename="backup%ZZ.zip"', 'fallback.zip')).toBe('backup%ZZ.zip')
    expect(parseDownloadFileName("attachment; filename*=UTF-8''..%2F..%2Fbackup.zip", 'fallback.zip')).toBe('backup.zip')
    expect(parseDownloadFileName('attachment; filename="%00"', 'fallback.zip')).toBe('fallback.zip')
  })

  it('rejects successful command and direct-fetch responses after the browser scope changes', async () => {
    const localStorage = memoryStorage()
    const sessionStorage = memoryStorage()
    vi.stubGlobal('window', {
      __RTS_ACCESS_TOKEN__: '',
      clearTimeout,
      dispatchEvent: () => true,
      localStorage,
      location: { origin: 'https://app.example.test' },
      sessionStorage,
      setTimeout,
    })
    vi.stubGlobal('navigator', { onLine: true })
    let resolveFetch: (response: Response) => void = () => undefined
    const delayedResponse = new Promise<Response>((resolve) => { resolveFetch = resolve })
    const fetchMock = vi.fn(() => delayedResponse)
    vi.stubGlobal('fetch', fetchMock)

    const request = callBackend<{ ok: boolean; message: string }>('test_connection', {
      config: {
        driver: 'mysql',
        path: '',
        host: 'database',
        port: 3306,
        user: 'tester',
        password: '',
        database: 'materials',
      },
    })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    rotateOfflineQueueDatasetScope()
    resolveFetch(new Response(JSON.stringify({ ok: true, message: '连接成功' }), {
      headers: { 'content-type': 'application/json' },
      status: 200,
    }))

    await expect(request).rejects.toMatchObject({ name: 'AbortError' })

    let resolveOpsFetch: (response: Response) => void = () => undefined
    const delayedOpsResponse = new Promise<Response>((resolve) => { resolveOpsFetch = resolve })
    const opsFetchMock = vi.fn(() => delayedOpsResponse)
    vi.stubGlobal('fetch', opsFetchMock)
    const opsRequest = loadOpsStatusFromBrowser<{ ok: boolean }>()
    await vi.waitFor(() => expect(opsFetchMock).toHaveBeenCalledOnce())
    rotateOfflineQueueDatasetScope()
    resolveOpsFetch(new Response(JSON.stringify({ ok: true }), {
      headers: { 'content-type': 'application/json' },
      status: 200,
    }))

    await expect(opsRequest).rejects.toMatchObject({ name: 'AbortError' })
  })
})


it('keeps both IndexedDB and Worker fallback responses out of recovery probes', async () => {
  vi.stubGlobal('window', {
    clearTimeout, setTimeout, dispatchEvent: () => true, localStorage: memoryStorage(),
    sessionStorage: memoryStorage(), location: { origin: 'https://app.example.test' },
  })
  vi.stubGlobal('navigator', { onLine: false, serviceWorker: { controller: {} } })
  const read = vi.spyOn(offlineDatabase, 'readOfflineSnapshot').mockResolvedValue({ templates: [] })
  const fetch = vi.fn().mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json({ templates: [] }, { headers: { 'x-offline-cache': 'hit' } }))
    .mockResolvedValueOnce(Response.json({ templates: [] }))
  vi.stubGlobal('fetch', fetch)
  const probe = () => callBackend('load_config_templates', {}, { networkOnly: true, maxAttempts: 1 })
  try {
    await expect(probe()).rejects.toThrow()
    await expect(probe()).rejects.toThrow()
    expect(read).not.toHaveBeenCalled()
    await expect(probe()).resolves.toEqual({ templates: [] })
  } finally { read.mockRestore() }
})

it('returns a successful online response without waiting for optional snapshot storage', async () => {
  vi.stubGlobal('window', {
    __RTS_ACCESS_TOKEN__: '', clearTimeout, setTimeout, dispatchEvent: () => true,
    localStorage: memoryStorage(), sessionStorage: memoryStorage(),
    location: { origin: 'https://app.example.test' },
  })
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ templates: [] }), { status: 200 })))
  let release!: () => void
  const cache = vi.spyOn(offlineDatabase, 'cacheOfflineSnapshot').mockImplementation(() => new Promise<void>((resolve) => { release = resolve }))
  try {
    const expectedScope = offlineDatabase.offlineSnapshotScope()
    let completed = false
    const request = callBackend('load_config_templates').then((value) => { completed = true; return value })
    await vi.waitFor(() => expect(cache).toHaveBeenCalledOnce())
    expect(cache.mock.calls[0]?.[3]).toBe(expectedScope)
    await Promise.resolve()
    expect(completed).toBe(true)
    offlineDatabase.resetOfflineSnapshotScope()
    release()
    await expect(request).resolves.toEqual({ templates: [] })
  } finally { release?.(); cache.mockRestore() }
})
