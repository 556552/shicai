import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { NativeSearchField } from './NativeSearchField'
import { NativeCheckbox } from './NativeCheckbox'
import { NativeSwitch } from './NativeSwitch'

describe('native search and toggle field states', () => {
  it.each([{ disabled: true }, { readOnly: true }])('keeps the clear action unavailable for %o', (state) => {
    const markup = renderToStaticMarkup(<NativeSearchField value="已有筛选" onValueChange={() => undefined} {...state} />)
    expect(markup.match(/<button\b[^>]*>/)?.[0]).toContain('disabled=""')
  })

  it('shows the clear action for an uncontrolled initial search', () => {
    const markup = renderToStaticMarkup(<NativeSearchField defaultValue="已有筛选" />)
    expect(markup).toContain('aria-label="清除搜索"')
  })

  it.each([NativeCheckbox, NativeSwitch])('uses the native checked state for uncontrolled toggles', (Control) => {
    const markup = renderToStaticMarkup(<Control defaultChecked label="默认开启" />)
    expect(markup).toContain('checked=""')
    expect(markup).not.toContain('aria-checked="false"')
  })
})