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
    vi.unstubAllGlobals()
  })

  it('re-handshakes after a retryable request receives an expired sidecar token', async () => {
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

    await expect(callBackend('load_config_templates')).resolves.toEqual({ templates: [] })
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
})
