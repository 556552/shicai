import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { invokeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
}))

vi.mock('@tauri-apps/api/core', () => ({
  invoke: invokeMock,
}))

import { createDesktopServiceProof, fetchDesktopJson, resolveDesktopService } from './desktopService'

describe('desktop service recovery', () => {
  beforeEach(() => {
    invokeMock.mockReset()
    vi.stubGlobal('window', { setTimeout })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('restarts a fused sidecar and authenticates the new generation', async () => {
    const secret = '01'.repeat(32)
    invokeMock
      .mockRejectedValueOnce(new Error('sidecar failed'))
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        accessPassword: secret,
        baseUrl: 'http://127.0.0.1:43127',
        generation: 2,
        phase: 'ready',
        protocolVersion: 1,
    })
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      )
      if (url.pathname === '/api/health') {
        return new Response(JSON.stringify({
          desktopProof: await createDesktopServiceProof(secret, url.searchParams.get('challenge') ?? ''),
        }), { status: 200 })
      }
      return new Response(JSON.stringify({ token: 'desktop-access-token' }), { status: 200 })
    }))

    await expect(resolveDesktopService()).resolves.toEqual({
      accessToken: 'desktop-access-token',
      baseUrl: 'http://127.0.0.1:43127',
      generation: 2,
    })
    const invokeCalls = invokeMock.mock.calls as unknown as Array<[string]>
    expect(invokeCalls.map(([command]) => command)).toEqual([
      'local_service_status',
      'restart_local_service',
      'local_service_status',
    ])
  })

  it('abandons stalled probes instead of waiting forever', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn((_input: string | URL | Request, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('timeout', 'AbortError')), { once: true })
    })))

    const probe = expect(fetchDesktopJson('http://127.0.0.1:43128/api/health')).rejects.toMatchObject({ name: 'AbortError' })
    await vi.advanceTimersByTimeAsync(5_000)
    await probe
  })
})
