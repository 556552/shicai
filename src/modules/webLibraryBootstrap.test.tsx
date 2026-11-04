import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAppBackend } from './backendHooks'
import { useLibraryBootstrap } from './useLibraryBootstrap'

// 从用户可点的“重试”入口走真实请求封装，只替换 HTTP 和时钟。
function bootstrap(fetch: typeof globalThis.fetch) {
  vi.useFakeTimers()
  vi.stubGlobal('window', { setTimeout, clearTimeout })
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('fetch', fetch)
  let retry!: () => void
  function Probe() {
    const backend = useAppBackend()
    const { bootstrapLibrary } = useLibraryBootstrap({
      accessUnlocked: true, hasData: false, applyData: vi.fn(),
      load: (signal: AbortSignal) => backend.loadAppData(null, true, { signal }),
    })
    retry = bootstrapLibrary
    return null
  }
  renderToStaticMarkup(<Probe />)
  retry()
  return retry
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('Web workspace startup requests', () => {
  it.each([[503, 3], [403, 1]])('reports HTTP %i after %i requests and accepts manual retry', async (status, attempts) => {
    const fetch = vi.fn(() => Promise.resolve(new Response('{}', { status })))
    const retry = bootstrap(fetch)
    await vi.runAllTimersAsync()
    expect(fetch).toHaveBeenCalledTimes(attempts)
    retry()
    await vi.runAllTimersAsync()
    expect(fetch).toHaveBeenCalledTimes(2 * attempts)
  })

  it('aborts the in-flight bootstrap when a new attempt takes its place', async () => {
    const signals: AbortSignal[] = []
    const fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const signal = init!.signal!
      signals.push(signal)
      signal.addEventListener('abort', () => reject(new DOMException('已取消启动', 'AbortError')), { once: true })
    }))
    const retry = bootstrap(fetch)
    await vi.advanceTimersByTimeAsync(0)
    retry()
    await vi.advanceTimersByTimeAsync(0)
    expect(signals.map((signal) => signal.aborted)).toEqual([true, false])
    await vi.runAllTimersAsync()
  })
})