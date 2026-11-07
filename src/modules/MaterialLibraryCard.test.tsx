import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { MaterialGroup } from './appSupport'
import { MaterialLibraryCardButton } from './MaterialLibraryCard'

const group: MaterialGroup = {
  id: 1, name: '示例库', itemCount: 8, enabledCount: 6, description: '完整管理说明',
  displayConfig: {}, createdAt: '2026-11-07 10:00:00', updatedAt: '2026-11-07 10:00:00',
}

describe('MaterialLibraryCard', () => {
  it('replaces management metadata with the supplied summary without forwarding it to the button', () => {
    const html = renderToStaticMarkup(<MaterialLibraryCardButton group={group} locationLabel="工作 › 一级库" summary={<span>小素材库</span>} />)
    expect(html).toContain('<small><span>小素材库</span></small>')
    expect(html).toContain('示例库')
    expect(html).not.toContain('6 可用 / 8 条素材')
    expect(html).not.toContain('工作 › 一级库')
    expect(html).not.toContain('完整管理说明')
    expect(html).not.toContain('summary=')
  })

  it('preserves default management details and name-only result cards', () => {
    const manager = renderToStaticMarkup(<MaterialLibraryCardButton group={group} locationLabel="工作 › 一级库" />)
    expect(manager).toContain('6 可用 / 8 条素材')
    expect(manager).toContain('工作 › 一级库')
    expect(manager).toContain('完整管理说明')
    const result = renderToStaticMarkup(<MaterialLibraryCardButton group={group} />)
    expect(result).toContain('示例库')
    expect(result).not.toContain('<small')
    const hidden = renderToStaticMarkup(<MaterialLibraryCardButton group={group} locationLabel="工作" summary={null} />)
    expect(hidden).not.toContain('<small')
  })
})