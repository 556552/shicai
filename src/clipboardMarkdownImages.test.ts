import { afterEach, describe, expect, it, vi } from 'vitest'
import { inlineClipboardMarkdownImages, type ClipboardImageFetch } from './clipboardMarkdownImages'

const markdown = '正文\n\n![图片](https://example.test/copied.png)'
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.doUnmock('remark-parse') })

describe('clipboard image operation boundaries', () => {
  it('inlines titled, balanced-parenthesis, escaped and reference Markdown images without changing code or links', async () => {
    vi.stubGlobal('FileReader', class {
      result = 'data:image/png;base64,AQ=='
      onload?: () => void
      readAsDataURL() { this.onload?.() }
    })
    const fetchImage = vi.fn<ClipboardImageFetch>(() => Promise.resolve(new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } })))
    const source = '![图](https://example.test/a(b).png "图注")\n\n![空格](<https://example.test/a%20b.png> "注释")\n\n![引用][pic]\n\n[pic]: https://example.test/ref.png "引用图注"\n\n`![代码](https://example.test/code.png)`\n\n[链接](https://example.test/link.png)'
    const result = await inlineClipboardMarkdownImages(source, fetchImage)
    expect(result.inlined).toBe(3)
    expect(result.text).toContain('![图](data:image/png;base64,AQ== "图注")')
    expect(result.text).toContain('![空格](data:image/png;base64,AQ== "注释")')
    expect(result.text).toContain('![引用](data:image/png;base64,AQ== "引用图注")')
    expect(result.text).toContain('`![代码](https://example.test/code.png)`')
    expect(result.text).toContain('[链接](https://example.test/link.png)')
    expect(fetchImage.mock.calls.map(([url]) => url)).toEqual(['https://example.test/a(b).png', 'https://example.test/a%20b.png', 'https://example.test/ref.png'])
  })

  it('returns exact successful node replacements and fetches repeated references once', async () => {
    vi.stubGlobal('FileReader', class { result = 'data:image/png;base64,AQ=='; onload?: () => void; readAsDataURL() { this.onload?.() } })
    const fetchImage = vi.fn<ClipboardImageFetch>(() => Promise.resolve(new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } })))
    const source = '![甲][id]\n\n![乙][id]\n\n[id]: https://example.test/shared.png'
    const result = await inlineClipboardMarkdownImages(source, fetchImage)
    expect(fetchImage).toHaveBeenCalledOnce()
    expect(result.inlined).toBe(2)
    expect(result.replacements).toEqual([{ from: '![甲][id]', to: '![甲](data:image/png;base64,AQ==)' }, { from: '![乙][id]', to: '![乙](data:image/png;base64,AQ==)' }])
    expect(result.text).toContain('[id]: https://example.test/shared.png')
  })

  it('preserves raw HTML images with a recovery warning when no inert browser DOM is available', async () => {
    const html = '<table><tr><td colspan="2"><img src="https://example.test/a.png"></td></tr></table>'
    const fetchImage = vi.fn<ClipboardImageFetch>()
    await expect(inlineClipboardMarkdownImages(html, fetchImage)).resolves.toEqual({ text: html, inlined: 0, incomplete: true })
    expect(fetchImage).not.toHaveBeenCalled()
  })

  it('bounds a response stream that stalls after its headers and cancels the reader', async () => {
    vi.useFakeTimers()
    const cancel = vi.fn()
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array([1])) }, cancel })
    const fetchImage = vi.fn<ClipboardImageFetch>().mockResolvedValue(new Response(stream, { headers: { 'content-type': 'image/png' } }))
    let result: unknown
    void inlineClipboardMarkdownImages(markdown, fetchImage).then((value) => { result = value })
    await vi.advanceTimersByTimeAsync(8001)
    expect(result).toEqual({ text: markdown, inlined: 0, unresolvedRemoteImages: 1 })
    expect(cancel).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('bounds a bodyless response whose blob conversion never settles', async () => {
    vi.useFakeTimers()
    const response = { ok: true, headers: new Headers({ 'content-type': 'image/png' }), body: null, blob: () => new Promise<Blob>(() => undefined) } as Response
    const fetchImage = vi.fn<ClipboardImageFetch>().mockResolvedValue(response)
    let result: unknown
    void inlineClipboardMarkdownImages(markdown, fetchImage).then((value) => { result = value })
    await vi.advanceTimersByTimeAsync(8001)
    expect(result).toEqual({ text: markdown, inlined: 0, unresolvedRemoteImages: 1 })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('bounds an unresponsive FileReader and aborts its conversion', async () => {
    vi.useFakeTimers()
    const abort = vi.fn()
    vi.stubGlobal('FileReader', class { result = null; readAsDataURL() { /* 模拟系统读取不返回。 */ } abort = abort })
    const fetchImage = vi.fn<ClipboardImageFetch>().mockResolvedValue(new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } }))
    let result: unknown
    void inlineClipboardMarkdownImages(markdown, fetchImage).then((value) => { result = value })
    await vi.advanceTimersByTimeAsync(8001)
    expect(result).toEqual({ text: markdown, inlined: 0, unresolvedRemoteImages: 1 })
    expect(abort).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels a pending fetch immediately and refuses a late response body', async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    let finish!: (response: Response) => void
    const fetchImage = vi.fn<ClipboardImageFetch>(() => new Promise((resolve) => { finish = resolve }))
    let failure: unknown
    void inlineClipboardMarkdownImages(markdown, fetchImage, { signal: controller.signal }).catch((error) => { failure = error })
    await vi.advanceTimersByTimeAsync(0)
    controller.abort()
    await vi.advanceTimersByTimeAsync(0)
    expect(failure).toMatchObject({ name: 'AbortError' })
    const cancel = vi.fn()
    finish(new Response(new ReadableStream({ cancel }), { headers: { 'content-type': 'image/png' } }))
    await vi.advanceTimersByTimeAsync(0)
    expect(cancel).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('preserves the source URL for an empty image instead of persisting an empty data URL', async () => {
    const convert = vi.fn()
    vi.stubGlobal('FileReader', class {
      result = 'data:image/png;base64,'
      onload?: () => void
      readAsDataURL() { convert(); this.onload?.() }
    })
    for (const body of [null, new Uint8Array(0)]) {
      const fetchImage = vi.fn<ClipboardImageFetch>().mockResolvedValue(new Response(body, { headers: { 'content-type': 'image/png' } }))
      await expect(inlineClipboardMarkdownImages(markdown, fetchImage)).resolves.toEqual({ text: markdown, inlined: 0, unresolvedRemoteImages: 1 })
    }
    expect(convert).not.toHaveBeenCalled()
  })

  it('bounds a stalled lazy Markdown parser and ignores its late completion', async () => {
    const actual = await vi.importActual<typeof import('remark-parse')>('remark-parse')
    let finish!: (value: typeof actual) => void
    vi.doMock('remark-parse', () => new Promise<typeof actual>((resolve) => { finish = resolve }))
    vi.resetModules()
    const fresh = await import('./clipboardMarkdownImages')
    vi.useFakeTimers()
    const fetchImage = vi.fn<ClipboardImageFetch>()
    let result: unknown
    void fresh.inlineClipboardMarkdownImages(markdown, fetchImage).then((value) => { result = value })
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    await vi.advanceTimersByTimeAsync(8001)
    expect(result).toEqual({ text: markdown, inlined: 0, incomplete: true })
    finish(actual)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchImage).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not request images for an already cancelled capture', async () => {
    const controller = new AbortController(); controller.abort()
    const fetchImage = vi.fn<ClipboardImageFetch>()
    await expect(inlineClipboardMarkdownImages(markdown, fetchImage, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchImage).not.toHaveBeenCalled()
  })
})