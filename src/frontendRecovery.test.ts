import { describe, expect, it, vi } from 'vitest'

// Node 工具仅用于测试，不向应用的浏览器类型环境引入全局 Node 声明。
const nodeFsSpecifier = 'node:fs'
const nodeVmSpecifier = 'node:vm'
const { readFileSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as {
  readFileSync: (path: URL, encoding: 'utf8') => string
}
const { runInNewContext } = await import(/* @vite-ignore */ nodeVmSpecifier) as {
  runInNewContext: (source: string, context: Record<string, unknown>) => unknown
}

const workerSource = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')

function serviceWorker(cache: Record<string, unknown>, fetch = vi.fn(async () => new Response('new page'))) {
  const events: Record<string, (event: unknown) => void> = {}
  const skipWaiting = vi.fn()
  const context = {
    self: {
      location: { href: 'https://example.com/sw.js?build=new', origin: 'https://example.com' },
      registration: { scope: 'https://example.com/' },
      addEventListener: (name: string, handler: (event: unknown) => void) => { events[name] = handler },
      skipWaiting,
    },
    caches: { open: async () => cache, match: async () => undefined },
    URL, Response, AbortController, setTimeout, clearTimeout, fetch,
  }
  runInNewContext(workerSource, context)
  return { context, events, skipWaiting }
}

describe('browser recovery without optional storage', () => {
  it.each([
    { developmentMode: true, isDesktopRuntime: false },
    { developmentMode: false, isDesktopRuntime: true },
    { developmentMode: false, isDesktopRuntime: false },
  ])('keeps offline workers out of development and desktop runtimes: %j', async (runtime) => {
    const source = readFileSync(new URL('./main.tsx', import.meta.url), 'utf8')
    const unregister = vi.fn(async () => true)
    const update = vi.fn(async () => undefined)
    const register = vi.fn(async () => ({ update }))
    const listeners: Array<() => void> = []
    const runtimeValues: Record<string, string> = {
      VITE_OFFLINE_SNAPSHOT_MAX_BYTES: '1024',
      VITE_OFFLINE_SNAPSHOT_TOTAL_BYTES: '8192',
    }
    runInNewContext(source.slice(source.indexOf("if ('serviceWorker' in navigator")), {
      ...runtime, URL, appBuildId: 'test', basePath: '/', offlineSnapshotLimit: '120',
      runtimeString: (name: string, fallback = '') => runtimeValues[name] ?? fallback,
      reportRuntimeError: vi.fn(),
      navigator: { serviceWorker: { getRegistrations: async () => [{ unregister }], register } },
      window: { isSecureContext: true, location: { href: 'https://example.com/' }, addEventListener: (_: string, listener: () => void) => listeners.push(listener) },
    })
    listeners.forEach((listener) => listener())
    await Promise.resolve()
    await Promise.resolve()
    if (runtime.developmentMode || runtime.isDesktopRuntime) {
      expect(unregister).toHaveBeenCalledOnce()
      expect(register).not.toHaveBeenCalled()
    } else {
      expect(unregister).not.toHaveBeenCalled()
      expect(register).toHaveBeenCalledOnce()
      expect(register).toHaveBeenCalledWith(
        'https://example.com/sw.js?build=test&snapshots=120&snapshotBytes=1024&snapshotTotalBytes=8192',
        { scope: '/', updateViaCache: 'none' },
      )
      expect(update).toHaveBeenCalledOnce()
    }
  })

  it('returns a valid network page even when the shell cache is full', async () => {
    const { context } = serviceWorker({ put: async () => { throw new Error('QuotaExceededError') } })
    const response = await runInNewContext('networkFirstShell("https://example.com/")', context) as Response
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('new page')
  })

  it('keeps successful revalidation responses when optional cache writes fail', async () => {
    const { context } = serviceWorker({
      match: () => Promise.resolve(undefined),
      put: () => Promise.reject(new Error('QuotaExceededError')),
    })
    const strategy = runInNewContext('staleWhileRevalidate("https://example.com/icon.png", "runtime", 80, 1000)', context) as {
      response: Promise<Response>; background: Promise<void>
    }
    const response = await strategy.response
    await strategy.background
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('new page')
  })

  it('settles failed optional background tasks without leaking rejected promises', async () => {
    const { context } = serviceWorker({})
    const strategy = runInNewContext('backgroundStrategy(async (run) => { await run(Promise.reject(new Error("quota"))); return "ready" })', context) as {
      response: Promise<string>; background: Promise<void>
    }
    await expect(strategy.response).resolves.toBe('ready')
    await expect(strategy.background).resolves.toBeUndefined()
  })

  it.each(['cacheFirst', 'staleWhileRevalidate'])('allows %s network responses when CacheStorage is disabled', async (strategyName) => {
    const { context } = serviceWorker({})
    context.caches.open = () => Promise.reject(new Error('SecurityError'))
    const strategy = runInNewContext(`${strategyName}("https://example.com/icon.png", "runtime", 80, 1000)`, context) as {
      response: Promise<Response>; background: Promise<void>
    }
    const response = await strategy.response
    await strategy.background
    expect(response.status).toBe(200)
  })

  it('subtracts entry-limit evictions before enforcing the cache byte limit', async () => {
    const remove = vi.fn<(key: string) => Promise<boolean>>(() => Promise.resolve(true))
    const cache = {
      keys: () => Promise.resolve(['one', 'two', 'three']),
      match: () => Promise.resolve(new Response('data', { headers: { 'content-length': '4' } })),
      delete: remove,
    }
    const { context } = serviceWorker(cache)
    await runInNewContext('caches.open("runtime").then((cache) => trimCache(cache, 2, 8))', context)
    expect(remove.mock.calls.map((call) => call[0])).toEqual(['one'])
  })

  it('does not activate a new worker without the required offline entry', async () => {
    const { events, skipWaiting } = serviceWorker({ add: async () => { throw new Error('network unavailable') } })
    let installation: Promise<unknown> | undefined
    events.install({ waitUntil: (promise: Promise<unknown>) => { installation = promise } })
    await expect(installation).rejects.toThrow('network unavailable')
    expect(skipWaiting).not.toHaveBeenCalled()
  })

  it('allows optional icon failures after the offline entry is cached', async () => {
    const { events, skipWaiting } = serviceWorker({ add: async (asset: string) => {
      if (asset !== '/index.html') throw new Error('icon unavailable')
    } })
    let installation: Promise<unknown> | undefined
    events.install({ waitUntil: (promise: Promise<unknown>) => { installation = promise } })
    await expect(installation).resolves.toBeUndefined()
    expect(skipWaiting).toHaveBeenCalledOnce()
  })

  it('does not suppress preload errors or loop reloads when sessionStorage is denied', () => {
    const source = readFileSync(new URL('./main.tsx', import.meta.url), 'utf8')
    const start = source.lastIndexOf('\n', source.indexOf("window.addEventListener('vite:preloadError'"))
    const end = source.indexOf('\n\nif (developmentMode', start)
    const declaration = source.slice(source.lastIndexOf('\nlet preloadReload', start), start)
    let handler: (event: { preventDefault: () => void }) => void = () => undefined
    const reload = vi.fn()
    runInNewContext(`${declaration}\n${source.slice(start, end)}`, {
      appBuildId: 'test',
      window: {
        addEventListener: (_: string, callback: typeof handler) => { handler = callback },
        sessionStorage: { getItem: () => { throw new Error('SecurityError') } },
        location: { reload },
        setTimeout: (callback: () => void) => callback(),
      },
    })
    const preventDefault = vi.fn()
    expect(() => handler({ preventDefault })).not.toThrow()
    expect(() => handler({ preventDefault })).not.toThrow()
    expect(reload).not.toHaveBeenCalled()
    expect(preventDefault).not.toHaveBeenCalled()
  })

  it('lets a local loader handle its error before reloading while retaining recovery for unhandled errors', async () => {
    const source = readFileSync(new URL('./main.tsx', import.meta.url), 'utf8')
    const start = source.lastIndexOf('\nlet preloadReload', source.indexOf("window.addEventListener('vite:preloadError'"))
    const end = source.indexOf('\n\nif (developmentMode', start)
    let handler: (event: Event) => void = () => undefined
    const timers: Array<() => void> = []
    const reload = vi.fn()
    const storage = new Map<string, string>()
    runInNewContext(source.slice(start, end), {
      appBuildId: 'test',
      window: {
        addEventListener: (_: string, callback: typeof handler) => { handler = callback },
        sessionStorage: { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) },
        location: { reload },
        setTimeout: (callback: () => void) => { timers.push(callback) },
      },
    })
    const handled = new Event('vite:preloadError', { cancelable: true })
    handler(handled)
    expect(reload).not.toHaveBeenCalled()
    // Promise catch 的微任务先确认同一异常；全局恢复不应在它之前丢弃草稿。
    await Promise.resolve()
    handled.preventDefault()
    timers.splice(0).forEach((timer) => timer())
    expect(reload).not.toHaveBeenCalled()
    expect(storage.size).toBe(0)
    handler(new Event('vite:preloadError', { cancelable: true }))
    timers.splice(0).forEach((timer) => timer())
    expect(reload).toHaveBeenCalledOnce()
    handler(new Event('vite:preloadError', { cancelable: true }))
    timers.splice(0).forEach((timer) => timer())
    expect(reload).toHaveBeenCalledOnce()
  })
})
