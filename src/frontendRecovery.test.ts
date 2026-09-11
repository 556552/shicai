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

function serviceWorker(cache: { add?: unknown; put?: unknown }, fetch = vi.fn(async () => new Response('new page'))) {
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
  it('returns a valid network page even when the shell cache is full', async () => {
    const { context } = serviceWorker({ put: async () => { throw new Error('QuotaExceededError') } })
    const response = await runInNewContext('networkFirstShell("https://example.com/")', context) as Response
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('new page')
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
      },
    })
    const preventDefault = vi.fn()
    expect(() => handler({ preventDefault })).not.toThrow()
    expect(() => handler({ preventDefault })).not.toThrow()
    expect(reload).not.toHaveBeenCalled()
    expect(preventDefault).not.toHaveBeenCalled()
  })
})
