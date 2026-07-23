import { describe, expect, it } from 'vitest'
import { assertBackendRequestActive, backendResourceUrl } from './backend'
import { createDesktopServiceProof } from './desktopService'

describe('backend helpers', () => {
  it('keeps unsafe runtime resource urls from crashing', () => {
    expect(backendResourceUrl(null)).toBe('')
    expect(backendResourceUrl(Symbol('bad-url') as never)).toBe('')
    expect(backendResourceUrl('/uploads/a.png')).toBe('/uploads/a.png')
  })

  it('stops an already cancelled backend request before transport', () => {
    const controller = new AbortController()
    controller.abort()

    expect(() => assertBackendRequestActive(controller.signal)).toThrow(expect.objectContaining({
      name: 'AbortError',
    }))
  })

  it('matches the desktop sidecar HMAC identity proof', async () => {
    await expect(createDesktopServiceProof(
      '01'.repeat(32),
      'desktop-challenge-1',
    )).resolves.toBe('0a94c8b27a85e8c48be4ad838e0f95b8bdca57337167f04eb0267cdc83f21770')
  })
})
