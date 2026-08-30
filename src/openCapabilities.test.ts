import { describe, expect, it } from 'vitest'
import openCapabilitiesSource from './modules/openCapabilities.ts?raw'
import { bookmarkletCode, parseTemplatesRulesJson } from './modules/openCapabilities'

describe('open capability helpers', () => {
  it('keeps API tokens out of bookmarklet code', () => {
    const script = decodeURIComponent(bookmarkletCode('https://app.example', 'bookmark-token-123').replace(/^javascript:/, ''))

    expect(script).toContain('https://app.example/api/bookmark_save')
    expect(script).toContain('"x-access-token":"bookmark-token-123"')
    expect(script).not.toContain('api-token-123')
    expect(script).not.toContain('?token=')
  })

  it('serializes bookmarklet configuration as JavaScript string literals', () => {
    const apiBase = 'https://app.example/";globalThis.injected=true;//x'
    const apiToken = 'token";globalThis.tokenInjected=true;//\nnext'
    const script = decodeURIComponent(bookmarkletCode(apiBase, apiToken).replace(/^javascript:/, ''))

    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- 这里只编译生成物，确保恶意配置无法逃逸字符串字面量。
    expect(() => new Function(script)).not.toThrow()
    expect(script).toContain(JSON.stringify(`${apiBase}/api/bookmark_save`))
    expect(script).toContain(JSON.stringify(apiToken))
  })

  it('indexes export groups instead of rescanning every group for every item', () => {
    expect(openCapabilitiesSource).toContain('const itemsByGroup = new Map')
    expect(openCapabilitiesSource).toContain('const materialGroupNames = new Map')
    expect(openCapabilitiesSource).toContain('const quoteGroupNames = new Map')
    expect(openCapabilitiesSource).not.toContain('data.items.filter((entry) => entry.groupId === group.id)')
    expect(openCapabilitiesSource).not.toContain('data.groups.find((group) => group.id === item.groupId)')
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
