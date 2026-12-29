import { afterEach, describe, expect, it, vi } from 'vitest'

const gate = vi.hoisted(() => ({ effects: [] as Array<() => void | (() => void)>, states: [] as unknown[], backendLoads: vi.fn(), clearToken: vi.fn() }))
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return { ...actual,
    useEffect: (effect: () => void | (() => void)) => { gate.effects.push(effect) },
    useState: (initial: unknown) => [initial, (next: unknown) => { gate.states.push(next) }],
  }
})
vi.mock('./backend', () => {
  gate.backendLoads()
  return { savedAccessToken: () => window.sessionStorage.getItem('random-token-studio-access-token') ?? '', clearAccessToken: gate.clearToken, saveAccessToken: vi.fn() }
})

const cleanup: Array<() => void> = []
afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose()
  gate.effects.length = 0
  gate.states.length = 0
  gate.backendLoads.mockClear()
  gate.clearToken.mockClear()
  vi.unstubAllGlobals()
  vi.resetModules()
})

async function startGate(response: unknown, token = '') {
  const fetch = vi.fn(() => response instanceof Error ? Promise.reject(response) : Promise.resolve(new Response(JSON.stringify(response))))
  vi.stubGlobal('window', { setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {},
    sessionStorage: { getItem: () => token }, __RTS_ACCESS_TOKEN__: '',
  })
  vi.stubGlobal('fetch', fetch)
  const { default: AccessGate } = await import('./AccessGate')
  AccessGate({ desktop: false })
  for (const effect of gate.effects) { const dispose = effect(); if (dispose) cleanup.push(dispose) }
  return fetch
}

describe('access gate startup boundary', () => {
  it('sends the status request without loading business backend code', async () => {
    const fetch = await startGate({ required: true, authenticated: true }, 'existing-session-token')
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    expect(gate.backendLoads).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledWith('/api/access_status', expect.objectContaining({
      credentials: 'include', headers: { 'content-type': 'application/json', 'x-access-token': 'existing-session-token' },
    }))
    await vi.waitFor(() => expect(gate.states).toContain('unlocked'))
  })
  it('keeps the gate locked on an invalid successful response', async () => {
    await startGate({ required: true, authenticated: 'false' })
    await vi.waitFor(() => expect(gate.states).toContain('locked'))
    expect(gate.states).not.toContain('unlocked')
  })
  it('keeps cookie authentication available without a JavaScript token', async () => {
    const fetch = await startGate({ required: true, authenticated: true })
    await vi.waitFor(() => expect(gate.states).toContain('unlocked'))
    expect(fetch).toHaveBeenCalledWith('/api/access_status', expect.objectContaining({
      credentials: 'include', headers: { 'content-type': 'application/json' },
    }))
  })
  it('does not unlock from a saved token when online verification fails', async () => {
    await startGate(new Error('network unavailable'), 'existing-session-token')
    await vi.waitFor(() => expect(gate.states).toContain('locked'))
    expect(gate.states).not.toContain('unlocked')
    expect(gate.backendLoads).not.toHaveBeenCalled()
  })
  it('only loads backend cleanup after a rejected session and stays locked', async () => {
    const fetch = await startGate({ required: true, authenticated: false }, 'expired-session-token')
    await vi.waitFor(() => expect(gate.states).toContain('locked'))
    expect(fetch).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(gate.clearToken).toHaveBeenCalledOnce())
    expect(gate.states).not.toContain('unlocked')
  })
})