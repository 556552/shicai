import { describe, expect, it } from 'vitest'
import { backendResourceUrl, callBackend } from './backend'

describe('backend helpers', () => {
  it('keeps unsafe runtime resource urls from crashing', () => {
    expect(backendResourceUrl(null)).toBe('')
    expect(backendResourceUrl(Symbol('bad-url') as never)).toBe('')
    expect(backendResourceUrl('/uploads/a.png')).toBe('/uploads/a.png')
  })

  it('stops an already cancelled backend request before transport', async () => {
    const controller = new AbortController()
    controller.abort()

    await expect(callBackend('load_access_audit', {}, { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    })
  })
})
