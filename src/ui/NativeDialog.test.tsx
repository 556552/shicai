import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { NativeDialog } from './NativeDialog'

describe('NativeDialog close protection', () => {
  it.each([true, 'true'] as const)('protects every close entry while busy=%s', (busy) => {
    const html = renderToStaticMarkup(<NativeDialog label="保存" title="保存" onClose={() => undefined} data-dialog-busy={busy}>保存内容</NativeDialog>)
    expect(html.match(/<section[^>]*>/)?.[0]).toContain('data-dialog-busy="true"')
    expect(html.match(/<button[^>]*aria-label="关闭"[^>]*>/)?.[0]).toContain('disabled=""')
  })

  it('keeps a cancellable loading dialog closable when only aria-busy is set', () => {
    const html = renderToStaticMarkup(<NativeDialog label="正在载入" title="正在载入" onClose={() => undefined} aria-busy="true">载入内容</NativeDialog>)
    expect(html.match(/<section[^>]*>/)?.[0]).not.toContain('data-dialog-busy="true"')
    expect(html.match(/<button[^>]*aria-label="关闭"[^>]*>/)?.[0]).not.toContain('disabled=""')
  })
})