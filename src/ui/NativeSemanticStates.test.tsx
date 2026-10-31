import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { NativeListRow } from './NativeList'
import { NativeToast } from './NativeToast'

describe('native selection and announcement semantics', () => {
  it('announces the current list item without an unsupported selected attribute', () => {
    const markup = renderToStaticMarkup(<NativeListRow selected>当前计划</NativeListRow>)
    expect(markup).toContain('role="listitem"')
    expect(markup).toContain('aria-current="true"')
    expect(markup).not.toContain('aria-selected')
  })

  it('preserves selected state for a selectable option', () => {
    const markup = renderToStaticMarkup(<NativeListRow selected role="option">选择项</NativeListRow>)
    expect(markup).toContain('aria-selected="true"')
    expect(markup).not.toContain('aria-current')
  })

  it.each([['status', 'polite'], ['alert', 'assertive']] as const)('announces %s messages with %s priority', (tone, priority) => {
    const markup = renderToStaticMarkup(<NativeToast tone={tone}>操作结果</NativeToast>)
    expect(markup).toContain(`role="${tone}"`)
    expect(markup).toContain(`aria-live="${priority}"`)
  })
})