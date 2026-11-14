import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { resolveDesktopServiceMock } = vi.hoisted(() => ({ resolveDesktopServiceMock: vi.fn() }))
vi.mock('./desktopService', () => ({ resolveDesktopService: resolveDesktopServiceMock }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(() => Promise.resolve(() => undefined)) }))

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

beforeEach(() => {
  vi.resetModules()
  resolveDesktopServiceMock.mockReset()
  vi.stubGlobal('window', {
    __RTS_ACCESS_TOKEN__: '',
    clearTimeout,
    dispatchEvent: vi.fn(() => true),
    localStorage: memoryStorage(),
    location: { origin: 'https://app.example.test' },
    sessionStorage: memoryStorage(),
    setTimeout,
  })
  vi.stubGlobal('navigator', { onLine: true })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('direct request session isolation', () => {
  const requests = ['backup', 'events'] as const
  it.each(requests.flatMap((kind) => [
    { kind, lateBody: false }, { kind, lateBody: true },
  ]))('ignores old $kind 401 responses (late body: $lateBody)', async ({ kind, lateBody }) => {
    const backend = await import('./backend')
    backend.saveAccessToken('audit-old-placeholder')
    let resolveFetch!: (response: Response) => void
    let resolveBody!: (body: unknown) => void
    const response = new Response('{}', { status: 401 })
    const json = vi.fn(() => new Promise<unknown>((resolve) => { resolveBody = resolve }))
    if (lateBody) response.json = json
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { resolveFetch = resolve }))
    vi.stubGlobal('fetch', fetchMock)
    const request = kind === 'backup'
      ? backend.downloadBackupZipFromBrowser()
      : backend.openServerEventStream(new AbortController().signal)
    // 在改变凭据前挂上断言，避免迟到拒绝成为未处理异常。
    const rejected = expect(request).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    if (lateBody) {
      resolveFetch(response)
      await vi.waitFor(() => expect(json).toHaveBeenCalledOnce())
    }
    backend.saveAccessToken('audit-new-placeholder')
    if (lateBody) resolveBody({ error: 'expired' })
    else resolveFetch(response)
    await rejected
    expect(backend.savedAccessToken()).toBe('audit-new-placeholder')
    const dispatch = vi.mocked(window.dispatchEvent)
    expect(dispatch.mock.calls.filter(([event]) => event.type === 'random-token-studio:access-rejected')).toHaveLength(0)
  })

  it.each(requests)('still rejects the current $kind session on 401', async (kind) => {
    const backend = await import('./backend')
    backend.saveAccessToken('audit-current-placeholder')
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{"error":"expired"}', { status: 401 }))))
    await expect(kind === 'backup'
      ? backend.downloadBackupZipFromBrowser()
      : backend.openServerEventStream(new AbortController().signal)).rejects.toThrow('登录已过期')
    expect(backend.savedAccessToken()).toBe('')
    const dispatch = vi.mocked(window.dispatchEvent)
    expect(dispatch.mock.calls.filter(([event]) => event.type === 'random-token-studio:access-rejected')).toHaveLength(1)
  })

  it.each([false, true])('does not reject access for a cancelled event request (late body: %s)', async (lateBody) => {
    const backend = await import('./backend')
    backend.saveAccessToken('audit-current-placeholder')
    const controller = new AbortController()
    let resolveFetch!: (response: Response) => void
    let resolveBody!: (body: unknown) => void
    const response = new Response('{}', { status: 401 })
    const json = vi.fn(() => new Promise<unknown>((resolve) => { resolveBody = resolve }))
    if (lateBody) response.json = json
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { resolveFetch = resolve }))
    vi.stubGlobal('fetch', fetchMock)
    const rejected = expect(backend.openServerEventStream(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    if (lateBody) {
      resolveFetch(response)
      await vi.waitFor(() => expect(json).toHaveBeenCalledOnce())
    }
    controller.abort()
    if (lateBody) resolveBody({ error: 'expired' })
    else resolveFetch(response)
    await rejected
    expect(backend.savedAccessToken()).toBe('audit-current-placeholder')
  })

  it.each(['asset', 'restore'] as const)('reports uncertain %s completion on a stalled response body without replaying the mutation', async (kind) => {
    vi.useFakeTimers()
    vi.stubGlobal('window', {
      __RTS_ACCESS_TOKEN__: '', setTimeout, clearTimeout, dispatchEvent: vi.fn(() => true),
      localStorage: memoryStorage(), sessionStorage: memoryStorage(), location: { origin: 'https://app.example.test' },
    })
    const backend = await import('./backend')
    const response = new Response('{}', { status: 200 })
    response.json = () => new Promise(() => undefined)
    const fetchMock = vi.fn(() => Promise.resolve(response))
    vi.stubGlobal('fetch', fetchMock)
    const request = kind === 'asset'
      ? backend.stageImportItemAssetBinary({ sessionId: 1, clientItemId: 'item', assetIndex: 0, fileName: 'image.png', mimeType: 'image/png', blob: new Blob(['image']) })
      : backend.restoreBackupZipFromBrowser(new ArrayBuffer(0))
    const rejected = expect(request).rejects.toThrow('可能已经完成')
    await vi.advanceTimersByTimeAsync(600_000)
    await rejected
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('sends batch metadata and binary parts in order and rejects mismatched responses', async () => {
    const backend = await import('./backend')
    const results = [
      { clientItemId: '一', assetIndex: 0, ok: true },
      { clientItemId: '二', assetIndex: 1, ok: false, error: '暂存失败' },
    ]
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ results }), { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    const assets = [
      { sessionId: 1, clientItemId: '一', assetIndex: 0, fileName: '图片.png', mimeType: 'image/png', blob: new Blob(['原图']), thumbnailMimeType: 'image/png', thumbnailBlob: new Blob(['缩略']) },
      { sessionId: 1, clientItemId: '二', assetIndex: 1, fileName: 'b.png', mimeType: 'image/png', blob: new Blob(['B']) },
    ]
    expect(await backend.stageImportItemAssetsBinary(assets)).toEqual(results)
    const [, request] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const headers = new Headers(request.headers)
    const metadata = JSON.parse(decodeURIComponent(headers.get('x-import-batch')!)) as { items: { clientItemId: string }[] }
    expect(metadata.items.map((item) => item.clientItemId)).toEqual(['一', '二'])
    expect(await (request.body as Blob).text()).toBe('原图缩略B')
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ results: [results[1]] }), { status: 200 }))))
    await expect(backend.stageImportItemAssetsBinary(assets)).rejects.toThrow('批量响应不完整')
  })

  it('releases a successful event response that arrives after a session switch', async () => {
    const backend = await import('./backend')
    backend.saveAccessToken('audit-old-placeholder')
    let resolveFetch!: (response: Response) => void
    const cancel = vi.fn()
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { resolveFetch = resolve }))
    vi.stubGlobal('fetch', fetchMock)
    const rejected = expect(backend.openServerEventStream(new AbortController().signal)).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    backend.saveAccessToken('audit-new-placeholder')
    resolveFetch(new Response(new ReadableStream({ cancel }), { headers: { 'content-type': 'text/event-stream' } }))
    await rejected
    expect(cancel).toHaveBeenCalledOnce()
    expect(backend.savedAccessToken()).toBe('audit-new-placeholder')
  })
})

describe('desktop ZIP backup download', () => {
  it('uses the sidecar credentials and hands the complete Blob to WebView download', async () => {
    Object.assign(window, { __TAURI_INTERNALS__: {} })
    resolveDesktopServiceMock.mockResolvedValue({ accessToken: 'audit-current-placeholder', baseUrl: 'http://127.0.0.1:42002', generation: 2 })
    const backend = await import('./backend')
    const link = { href: '', download: '', click: vi.fn() }
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:backup-fixture')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    vi.stubGlobal('document', { createElement: vi.fn(() => link), body: { appendChild: vi.fn(), removeChild: vi.fn() } })
    const fetchMock = vi.fn().mockResolvedValue(new Response('zip-fixture', { headers: {
      'content-type': 'application/zip', 'content-disposition': 'attachment; filename="full.zip"',
      'x-backup-asset-bytes': '11', 'x-backup-warning-count': '0',
    } }))
    vi.stubGlobal('fetch', fetchMock)
    try {
      await expect(backend.downloadBackupZipFromBrowser()).resolves.toEqual({ fileName: 'full.zip', assetBytes: 11, warningCount: 0 })
      const [url, request] = fetchMock.mock.calls[0] as [string, RequestInit]
      expect(url).toBe('http://127.0.0.1:42002/api/download_backup_zip')
      expect(request.method).toBe('POST')
      expect(new Headers(request.headers).get('x-access-token')).toBe('audit-current-placeholder')
      expect(await (createObjectURL.mock.calls[0][0] as Blob).text()).toBe('zip-fixture')
      expect(link.download).toBe('full.zip')
      expect(link.click).toHaveBeenCalledOnce()
    } finally {
      createObjectURL.mockRestore()
      revokeObjectURL.mockRestore()
    }
  })
})

describe('direct request desktop discovery deadlines', () => {
  it.each(['ops', 'asset', 'backup', 'restore'] as const)('times out stalled %s discovery and recovers on the next request', async (kind) => {
    vi.useFakeTimers()
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {}, setTimeout, clearTimeout })
    const backend = await import('./backend')
    let resolveStale!: (service: { accessToken: string; baseUrl: string; generation: number }) => void
    resolveDesktopServiceMock
      .mockImplementationOnce(() => new Promise((resolve) => { resolveStale = resolve }))
      .mockResolvedValueOnce({ accessToken: 'audit-current-placeholder', baseUrl: 'http://127.0.0.1:42002', generation: 2 })
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(() => Promise.resolve(new Response('{"templates":[]}', { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    const pending = kind === 'ops' ? backend.loadOpsStatusFromBrowser()
      : kind === 'asset' ? backend.stageImportItemAssetBinary({ sessionId: 1, clientItemId: 'item', assetIndex: 0, fileName: 'image.png', mimeType: 'image/png', blob: new Blob(['image']) })
        : kind === 'backup' ? backend.downloadBackupZipFromBrowser()
          : backend.restoreBackupZipFromBrowser(new ArrayBuffer(0))
    let failure: unknown
    void pending.catch((error: unknown) => { failure = error })
    await vi.advanceTimersByTimeAsync(kind === 'ops' ? 45_000 : 600_000)
    expect(failure).toBeInstanceOf(Error)
    expect(fetchMock).not.toHaveBeenCalled()
    await expect(backend.callBackend('load_config_templates', {}, { maxAttempts: 1, timeoutMs: 500 })).resolves.toEqual({ templates: [] })
    resolveStale({ accessToken: 'audit-stale-placeholder', baseUrl: 'http://127.0.0.1:42001', generation: 1 })
    await Promise.resolve()
    await expect(backend.callBackend('load_config_templates', {}, { maxAttempts: 1, timeoutMs: 500 })).resolves.toEqual({ templates: [] })
    expect(resolveDesktopServiceMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      'http://127.0.0.1:42002/api/load_config_templates',
      'http://127.0.0.1:42002/api/load_config_templates',
    ])
  })

  it('cancels event discovery without waiting for a stalled handshake', async () => {
    const backend = await import('./backend')
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {}, setTimeout, clearTimeout })
    resolveDesktopServiceMock.mockImplementation(() => new Promise(() => undefined))
    const controller = new AbortController()
    let settled = false
    const request = backend.openServerEventStream(controller.signal).catch(() => { settled = true })
    await vi.waitFor(() => expect(resolveDesktopServiceMock).toHaveBeenCalledOnce())
    controller.abort()
    await Promise.resolve()
    await Promise.resolve()
    expect(settled).toBe(true)
    await request
  })
})