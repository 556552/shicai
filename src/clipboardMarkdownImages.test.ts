import { afterEach, describe, expect, it, vi } from 'vitest'
import { inlineClipboardMarkdownImages, type ClipboardImageFetch } from './clipboardMarkdownImages'

const markdown = '正文\n\n![图片](https://example.test/copied.png)'
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('clipboard image operation boundaries', () => {
  it('bounds a response stream that stalls after its headers and cancels the reader', async () => {
    vi.useFakeTimers()
    const cancel = vi.fn()
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array([1])) }, cancel })
    const fetchImage = vi.fn<ClipboardImageFetch>().mockResolvedValue(new Response(stream, { headers: { 'content-type': 'image/png' } }))
    let result: unknown
    void inlineClipboardMarkdownImages(markdown, fetchImage).then((value) => { result = value })
    await vi.advanceTimersByTimeAsync(8001)
    expect(result).toEqual({ text: markdown, inlined: 0 })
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
    expect(result).toEqual({ text: markdown, inlined: 0 })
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
    expect(result).toEqual({ text: markdown, inlined: 0 })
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
      await expect(inlineClipboardMarkdownImages(markdown, fetchImage)).resolves.toEqual({ text: markdown, inlined: 0 })
    }
    expect(convert).not.toHaveBeenCalled()
  })

  it('does not request images for an already cancelled capture', async () => {
    const controller = new AbortController(); controller.abort()
    const fetchImage = vi.fn<ClipboardImageFetch>()
    await expect(inlineClipboardMarkdownImages(markdown, fetchImage, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchImage).not.toHaveBeenCalled()
  })
})