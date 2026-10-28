import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ObjectVersionDetails } from './objectVersionDetails'
import type { ObjectVersionEntry } from './appSupport'

describe('object version details', () => {
  it('does not render large change bodies while collapsed', () => {
    const content = 'large-version-body'.repeat(1000)
    const entry = { id: 1, changes: [{ path: 'value', label: '正文', before: content, after: content }] } as ObjectVersionEntry
    const html = renderToStaticMarkup(createElement(ObjectVersionDetails, { entry }))
    expect(html).toContain('字段差异 1 项')
    expect(html).not.toContain(content)
  })

  it('distinguishes unloaded summaries from an empty diff', () => {
    const entry = { id: 1, changes: [], changesLoaded: false } as unknown as ObjectVersionEntry
    const html = renderToStaticMarkup(createElement(ObjectVersionDetails, { entry }))
    expect(html).toContain('展开查看字段差异')
    expect(html).not.toContain('0 项')
  })
})