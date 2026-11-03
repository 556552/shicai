import { afterEach, describe, expect, it, vi } from 'vitest'
import { ACCESS_TOKEN_STORAGE_KEY, readAccessToken } from './accessTokenStorage'

afterEach(() => vi.unstubAllGlobals())

describe('lightweight access token storage', () => {
  it('prefers the active page credential over session storage without reading local storage', () => {
    const readSession = vi.fn(() => 'older-session')
    vi.stubGlobal('window', { __RTS_ACCESS_TOKEN__: 'active-token', sessionStorage: { getItem: readSession },
      get localStorage() { throw new Error('persistent tokens must not be read') },
    })
    expect(readAccessToken()).toBe('active-token')
    expect(readSession).not.toHaveBeenCalled()
  })
  it('reads the existing session key after a page restart and tolerates blocked storage', () => {
    const getItem = vi.fn(() => 'session-token')
    vi.stubGlobal('window', { __RTS_ACCESS_TOKEN__: '', sessionStorage: { getItem } })
    expect(readAccessToken()).toBe('session-token')
    expect(getItem).toHaveBeenCalledWith(ACCESS_TOKEN_STORAGE_KEY)
    vi.stubGlobal('window', { get sessionStorage() { throw new Error('blocked') } })
    expect(readAccessToken()).toBe('')
  })
})