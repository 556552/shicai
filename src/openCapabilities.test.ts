import { describe, expect, it } from 'vitest'
import { bookmarkletCode } from './modules/openCapabilities'

describe('open capability helpers', () => {
  it('keeps bookmarklet tokens out of URL query strings', () => {
    const script = decodeURIComponent(bookmarkletCode('https://app.example', 'token-123').replace(/^javascript:/, ''))

    expect(script).toContain('https://app.example/api/bookmark_save')
    expect(script).toContain('"x-access-token":"token-123"')
    expect(script).not.toContain('?token=')
  })
})
