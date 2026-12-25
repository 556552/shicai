import { describe, expect, it, vi } from 'vitest'
import { injectServiceWorkerShell, serviceWorkerShellAssets } from '../scripts/serviceWorkerShell'

const fsSpecifier = 'node:fs'
const vmSpecifier = 'node:vm'
const { readFileSync } = await import(/* @vite-ignore */ fsSpecifier) as { readFileSync: (path: URL, encoding: string) => string }
const { runInNewContext } = await import(/* @vite-ignore */ vmSpecifier) as { runInNewContext: (source: string, context: Record<string, unknown>) => unknown }
const workerSource = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
const html = '<html><script type="module" src="./assets/entry.js"></script><link rel="stylesheet" href="./assets/entry.css"></html>'
const files = ['assets/entry.js', 'assets/vendor.js', 'assets/entry.css']
const hexDigest = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), (byte) => byte.toString(16).padStart(2, '0')).join('')

type EventHandler = (event: Record<string, unknown>) => void
type WorkerOptions = { scope?: string; unavailable?: string; changedHtml?: boolean; vary?: string }

async function firstVisit(options: WorkerOptions = {}) {
  const scope = `https://example.test${options.scope ?? '/'}`
  const indexSha256 = await hexDigest(html)
  let online = true
  let currentHtml = `${html}${options.changedHtml ? 'different build' : ''}`
  const resolve = (input: string | Request) => new URL(typeof input === 'string' ? input : input.url, scope).href
  const network = vi.fn((input: string | Request) => {
    if (!online) return Promise.reject(new TypeError('offline'))
    const url = resolve(input)
    if (url.endsWith(options.unavailable ?? '\0')) return Promise.resolve(new Response('missing', { status: 404 }))
    return Promise.resolve(new Response(url.endsWith('index.html') ? currentHtml : `resource:${url}`, {
      headers: options.vary ? { vary: options.vary } : undefined,
    }))
  })
  const entries = new Map<string, Map<string, Response>>()
  const storedHeaders = new Map<string, Headers>()
  const headersFor = (input: string | Request) => new Headers(typeof input === 'string' ? undefined : input.headers)
  const open = (name: string) => {
    let data = entries.get(name)
    if (!data) { data = new Map(); entries.set(name, data) }
    const cache = data
    return Promise.resolve({
      async add(input: string | Request) {
        const response = await network(input)
        if (!response.ok) throw new Error(`Cannot cache ${resolve(input)}`)
        cache.set(resolve(input), response)
        storedHeaders.set(`${name}\n${resolve(input)}`, headersFor(input))
      },
      match(input: string | Request) {
        const response = cache.get(resolve(input))
        const vary = response?.headers.get('vary')?.split(',').map((header) => header.trim()).filter(Boolean) ?? []
        const stored = storedHeaders.get(`${name}\n${resolve(input)}`)
        const incoming = headersFor(input)
        // 按真实 Cache API 比较 Vary，覆盖 precache fetch 与 crossorigin 子资源的请求差异。
        const matches = vary.every((header) => header !== '*' && (stored?.get(header) ?? null) === incoming.get(header))
        return Promise.resolve(matches ? response?.clone() : undefined)
      },
      put(input: string | Request, response: Response) {
        cache.set(resolve(input), response.clone())
        storedHeaders.set(`${name}\n${resolve(input)}`, headersFor(input))
        return Promise.resolve()
      },
      keys() { return Promise.resolve([...cache.keys()].map((url) => new Request(url))) },
      delete(input: string | Request) { return Promise.resolve(cache.delete(resolve(input))) },
    })
  }
  const caches = {
    open,
    keys() { return Promise.resolve([...entries.keys()]) },
    delete(name: string) { return Promise.resolve(entries.delete(name)) },
    async match(input: string | Request) {
      for (const name of entries.keys()) {
        const hit = await (await open(name)).match(input)
        if (hit) return hit
      }
    },
  }
  // 首次页面没有 controller；已加载脚本不会被稍后注册的 worker 重新收到。
  await network('index.html')
  for (const asset of files) await network(asset)
  const events: Record<string, EventHandler> = {}
  const skipWaiting = vi.fn()
  const claim = vi.fn()
  const openWindow = vi.fn()
  const marker = "const SHELL_BUILD = { assets: [], indexSha256: '' }"
  // 旧实现没有构建清单；仍执行原源码，确保回归确实在修复前失败。
  const source = workerSource.includes(marker) ? injectServiceWorkerShell(workerSource, files, indexSha256) : workerSource
  runInNewContext(source, {
    self: {
      location: { href: `${scope}sw.js?build=test`, origin: new URL(scope).origin },
      registration: { scope },
      addEventListener: (name: string, handler: EventHandler) => { events[name] = handler },
      skipWaiting, clients: { claim },
    },
    clients: { matchAll: () => Promise.resolve([]), openWindow },
    caches, fetch: network, crypto, URL, Response, Request, AbortController, setTimeout, clearTimeout,
  })
  const lifecycle = async (name: string) => {
    const pending: Promise<unknown>[] = []
    events[name]({ waitUntil: (task: Promise<unknown>) => { pending.push(task) } })
    await Promise.all(pending)
  }
  const request = async (path: string, navigate = false, headers?: Record<string, string>) => {
    const pending: Promise<unknown>[] = []
    let response: Promise<Response> | undefined
    events.fetch({
      request: navigate ? { url: new URL(path, scope).href, mode: 'navigate', method: 'GET' } : new Request(new URL(path, scope), { headers }),
      waitUntil: (task: Promise<unknown>) => { pending.push(task) },
      respondWith: (value: Promise<Response>) => { response = value },
    })
    const [result] = await Promise.all([response, ...pending])
    return result as Response
  }
  const click = async (url: string) => {
    let task: Promise<unknown> | undefined
    events.notificationclick({ notification: { data: { url }, close: vi.fn() }, waitUntil: (work: Promise<unknown>) => { task = work } })
    await task
  }
  return { lifecycle, request, click, openWindow, offline: () => { online = false }, changeHtml: (value: string) => { currentHtml = value }, skipWaiting, claim, entries, indexSha256, scope }
}

describe('Service Worker first-install startup resources', () => {
  it('keeps invalid and external notification destinations on the current site', async () => {
    const worker = await firstVisit({ scope: '/studio/' })
    for (const url of ['https://other.example/', 'http://[']) {
      await worker.click(url)
      expect(worker.openWindow).toHaveBeenLastCalledWith(worker.scope + '?workspace=memory')
    }
    await worker.click('./?feedback=1')
    expect(worker.openWindow).toHaveBeenLastCalledWith(worker.scope + '?feedback=1')
  })

  it.each(['/', '/nested/app/'])('keeps the installed shell and its dependencies readable offline under %s', async (scope) => {
    const worker = await firstVisit({ scope })
    await worker.lifecycle('install')
    await worker.lifecycle('activate')
    expect(worker.skipWaiting).toHaveBeenCalledOnce()
    expect(worker.claim).toHaveBeenCalledOnce()
    worker.offline()
    expect(await (await worker.request('./', true)).text()).toBe(html)
    for (const file of files) expect(await (await worker.request(file)).text()).toBe(`resource:${worker.scope}${file}`)
  })

  it.each(['/', '/nested/app/'])('reads precached crossorigin startup files despite Vary: Origin under %s', async (scope) => {
    const worker = await firstVisit({ scope, vary: 'Origin' })
    await worker.lifecycle('install')
    await worker.lifecycle('activate')
    worker.offline()
    for (const file of files) {
      const response = await worker.request(file, false, { origin: new URL(worker.scope).origin })
      expect(await response.text()).toBe(`resource:${worker.scope}${file}`)
    }
  })

  it('does not activate an entry whose required dependency could not be cached', async () => {
    const worker = await firstVisit({ unavailable: 'vendor.js' })
    await expect(worker.lifecycle('install')).rejects.toThrow('Cannot cache')
    expect(worker.skipWaiting).not.toHaveBeenCalled()
  })

  it('does not cache or activate HTML from another deployment', async () => {
    const worker = await firstVisit({ changedHtml: true })
    await expect(worker.lifecycle('install')).rejects.toThrow('离线入口与当前构建不匹配')
    expect(worker.skipWaiting).not.toHaveBeenCalled()
    for (const entries of worker.entries.values()) expect([...entries.keys()]).not.toContain(`${worker.scope}index.html`)
  })

  it('returns a newer online entry without overwriting the current complete offline shell', async () => {
    const worker = await firstVisit()
    await worker.lifecycle('install')
    await worker.lifecycle('activate')
    worker.changeHtml('new deployment')
    expect(await (await worker.request('index.html', true)).text()).toBe('new deployment')
    worker.offline()
    expect(await (await worker.request('./', true)).text()).toBe(html)
    expect(await (await worker.request('assets/entry.js')).text()).toContain('resource:')
  })

  it('allows optional icon failures while retaining required startup files', async () => {
    const worker = await firstVisit({ unavailable: 'pwa-192.png' })
    await worker.lifecycle('install')
    await worker.lifecycle('activate')
    worker.offline()
    expect(await (await worker.request('assets/entry.js')).text()).toContain('resource:')
  })

  it('retains the current complete shell when cleaning up older worker caches', async () => {
    const worker = await firstVisit()
    worker.entries.set('random-token-studio-shell-first', new Map())
    worker.entries.set('random-token-studio-shell-second', new Map())
    worker.entries.set('random-token-studio-shell-third', new Map([[`${worker.scope}index.html`, new Response('older deployment')]]))
    await worker.lifecycle('install')
    await worker.lifecycle('activate')
    expect(worker.entries.has('random-token-studio-shell-first')).toBe(false)
    expect(worker.entries.has(`random-token-studio-shell-${worker.indexSha256}`)).toBe(true)
    worker.offline()
    expect(await (await worker.request('./', true)).text()).toBe(html)
    expect(await (await worker.request('assets/entry.js')).text()).toContain('resource:')
  })
})

describe('Service Worker build manifest', () => {
  it('follows shared static imports and CSS without prefetching dynamic workspaces', () => {
    const bundle = {
      'entry.js': { type: 'chunk' as const, fileName: 'entry.js', isEntry: true, imports: ['vendor.js'], dynamicImports: ['workspace.js'], viteMetadata: { importedCss: new Set(['entry.css']) } },
      'vendor.js': { type: 'chunk' as const, fileName: 'vendor.js', imports: ['entry.js'] },
      'entry.css': { type: 'asset' as const, fileName: 'entry.css' },
      'workspace.js': { type: 'chunk' as const, fileName: 'workspace.js', imports: ['large.js'] },
      'large.js': { type: 'chunk' as const, fileName: 'large.js' },
    }
    expect(serviceWorkerShellAssets(bundle)).toEqual(['entry.css', 'entry.js', 'vendor.js'])
    const result = injectServiceWorkerShell("const SHELL_BUILD = { assets: [], indexSha256: '' }", serviceWorkerShellAssets(bundle), 'hash')
    expect(result).toBe('const SHELL_BUILD = {"assets":["entry.css","entry.js","vendor.js"],"indexSha256":"hash"}')
    expect(() => injectServiceWorkerShell('missing marker', [], 'hash')).toThrow('占位符')
  })
})