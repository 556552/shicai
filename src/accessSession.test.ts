import { afterEach, describe, expect, it, vi } from 'vitest'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    values,
    storage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('browser access session', () => {
  it('survives a module reload in sessionStorage and clears the token explicitly', async () => {
    const session = memoryStorage()
    const local = memoryStorage()
    vi.stubGlobal('window', {
      __RTS_ACCESS_TOKEN__: '',
      sessionStorage: session.storage,
      localStorage: local.storage,
    })

    let backend = await import('./backend')
    backend.saveAccessToken('session-token')
    expect(session.values.get('random-token-studio-access-token')).toBe('session-token')
    expect(local.values.has('random-token-studio-access-token')).toBe(false)

    expect(window.__RTS_ACCESS_TOKEN__).toBeUndefined()
    vi.resetModules()
    backend = await import('./backend')
    expect(backend.savedAccessToken()).toBe('session-token')

    backend.clearAccessToken()
    expect(session.values.has('random-token-studio-access-token')).toBe(false)
    expect(backend.savedAccessToken()).toBe('')
  })
})
