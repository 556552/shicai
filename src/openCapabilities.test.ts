import { describe, expect, it } from 'vitest'
import { bookmarkletCode } from './modules/openCapabilities'

describe('open capability helpers', () => {
  it('keeps API tokens out of bookmarklet code', () => {
    const script = decodeURIComponent(bookmarkletCode('https://app.example', 'bookmark-token-123').replace(/^javascript:/, ''))

    expect(script).toContain('https://app.example/api/bookmark_save')
    expect(script).toContain('"x-access-token":"bookmark-token-123"')
    expect(script).not.toContain('api-token-123')
    expect(script).not.toContain('?token=')
  })
})
