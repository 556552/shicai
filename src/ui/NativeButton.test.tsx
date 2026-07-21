import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { NativeButton } from './NativeButton'

describe('NativeButton', () => {
  it('keeps its label and exposes a native busy state', () => {
    const markup = renderToStaticMarkup(<NativeButton busy busyLabel="正在生成">生成</NativeButton>)

    expect(markup).toContain('class="native-button native-button-plain"')
    expect(markup).toContain('aria-busy="true"')
    expect(markup).toContain('data-loading="true"')
    expect(markup).toContain('disabled=""')
    expect(markup).toContain('正在生成')
    expect(markup).toContain('生成')
  })
})
