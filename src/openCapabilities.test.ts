import { describe, expect, it } from 'vitest'
import { bookmarkletCode, parseTemplatesRulesJson } from './modules/openCapabilities'

describe('open capability helpers', () => {
  it('keeps API tokens out of bookmarklet code', () => {
    const script = decodeURIComponent(bookmarkletCode('https://app.example', 'bookmark-token-123').replace(/^javascript:/, ''))

    expect(script).toContain('https://app.example/api/bookmark_save')
    expect(script).toContain('"x-access-token":"bookmark-token-123"')
    expect(script).not.toContain('api-token-123')
    expect(script).not.toContain('?token=')
  })

  it('keeps scene template packages importable as regular configuration JSON', () => {
    const bundle = parseTemplatesRulesJson(JSON.stringify({
      templates: [{
        templateType: 'scene',
        name: '团队抽签',
        description: 'portable scene',
        config: { material: { groupName: '团队抽签' }, random: {}, display: {}, automation: [] },
      }],
    }))

    expect(bundle.templates).toHaveLength(1)
    expect(bundle.templates[0].templateType).toBe('scene')
    expect(bundle.templates[0].sourceGroupId).toBeNull()
  })
})
