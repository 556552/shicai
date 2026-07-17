import { describe, expect, it } from 'vitest'
import { assertBackendRequestActive, backendResourceUrl } from './backend'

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
})
