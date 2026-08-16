import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { listenMock, resolveDesktopServiceMock } = vi.hoisted(() => ({
  listenMock: vi.fn(() => Promise.resolve(() => undefined)),
  resolveDesktopServiceMock: vi.fn(),
}))

vi.mock('@tauri-apps/api/event', () => ({
  listen: listenMock,
}))

vi.mock('./desktopService', () => ({
  resolveDesktopService: resolveDesktopServiceMock,
}))

import { callBackend } from './backend'

describe('desktop backend request recovery', () => {
  beforeEach(() => {
    listenMock.mockClear()
    resolveDesktopServiceMock.mockReset()
    vi.stubGlobal('window', {
      __TAURI_INTERNALS__: {},
      setTimeout,
      clearTimeout,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('applies the request deadline while desktop service discovery is stalled', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('window', {
      __TAURI_INTERNALS__: {},
      setTimeout,
      clearTimeout,
    })
    let resolveStale!: (service: { accessToken: string; baseUrl: string; generation: number }) => void
    resolveDesktopServiceMock
      .mockImplementationOnce(() => new Promise((resolve) => { resolveStale = resolve }))
      .mockResolvedValueOnce({
        accessToken: 'current-token',
        baseUrl: 'http://127.0.0.1:42002',
        generation: 2,
      })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ templates: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'expired' }), { status: 401 }))
    vi.stubGlobal('fetch', fetchMock)

    const request = expect(callBackend('load_config_templates', {}, {
      maxAttempts: 1,
      timeoutMs: 500,
    })).rejects.toThrow('请求超时')
    await vi.advanceTimersByTimeAsync(500)
    await request
    await expect(callBackend('load_config_templates', {}, { maxAttempts: 1, timeoutMs: 500 })).resolves.toEqual({ templates: [] })
    resolveStale({ accessToken: 'stale-token', baseUrl: 'http://127.0.0.1:42001', generation: 1 })
    await Promise.resolve()
    await expect(callBackend('load_config_templates', {}, { maxAttempts: 1, timeoutMs: 500 })).rejects.toThrow('登录已过期')

    expect(resolveDesktopServiceMock).toHaveBeenCalledTimes(2)
    const fetchCalls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>
    expect(fetchCalls.map(([url]) => url)).toEqual([
      'http://127.0.0.1:42002/api/load_config_templates',
      'http://127.0.0.1:42002/api/load_config_templates',
    ])
  })

  it('re-handshakes on the next single-attempt request after an expired sidecar token', async () => {
    resolveDesktopServiceMock
      .mockResolvedValueOnce({
        accessToken: 'old-token',
        baseUrl: 'http://127.0.0.1:41001',
        generation: 1,
      })
      .mockResolvedValueOnce({
        accessToken: 'new-token',
        baseUrl: 'http://127.0.0.1:41002',
        generation: 2,
      })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'expired' }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ templates: [] }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(callBackend('load_config_templates', {}, { maxAttempts: 1 })).rejects.toThrow('登录已过期')
    await expect(callBackend('load_config_templates', {}, { maxAttempts: 1 })).resolves.toEqual({ templates: [] })
    const fetchCalls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>
    expect(fetchCalls.map(([url]) => url)).toEqual([
      'http://127.0.0.1:41001/api/load_config_templates',
      'http://127.0.0.1:41002/api/load_config_templates',
    ])
    expect(fetchCalls.map(([, init]) => (init.headers as Record<string, string>)['x-access-token'])).toEqual([
      'old-token',
      'new-token',
    ])
  })

  it('keeps the retry deadline active while reading a stalled response body', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('window', { setTimeout, clearTimeout })
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      const stream = new ReadableStream({
        start(controller) {
          init?.signal?.addEventListener('abort', () => {
            controller.error(new DOMException('timeout', 'AbortError'))
          }, { once: true })
        },
      })
      return Promise.resolve(new Response(stream, {
        headers: { 'content-type': 'application/json' },
        status: 200,
      }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const request = expect(callBackend('load_config_templates')).rejects.toThrow('请求超时')
    await vi.runAllTimersAsync()
    await request
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})
