import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PdfRenderWorkerRequest, PdfRenderWorkerResponse } from './pdfRenderProtocol'

const { getPage, cancelRender } = vi.hoisted(() => ({ getPage: vi.fn(), cancelRender: vi.fn() }))
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  PDFDataRangeTransport: class {},
  getDocument: () => ({ promise: Promise.resolve({ numPages: 4, getPage }), destroy: vi.fn(() => Promise.resolve()) }),
}))

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('PDF worker render cancellation', () => {
  it('cancels active display work, skips cancelled queue entries, and still renders the output page', async () => {
    vi.resetModules()
    vi.useFakeTimers()
    getPage.mockReset()
    cancelRender.mockReset()
    getPage.mockImplementation(() => Promise.resolve({
      getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 100 * scale }),
      render: () => {
        let reject!: (error: Error) => void
        const promise = new Promise<void>((resolve, fail) => {
          reject = fail
          setTimeout(resolve, 800)
        })
        return { promise, cancel: () => { cancelRender(); reject(new Error('RenderingCancelledException')) } }
      },
      cleanup: vi.fn(),
    }))
    let onMessage!: (event: { data: PdfRenderWorkerRequest }) => void
    const posts: PdfRenderWorkerResponse[] = []
    vi.stubGlobal('addEventListener', (_type: string, listener: typeof onMessage) => { onMessage = listener })
    vi.stubGlobal('postMessage', (message: PdfRenderWorkerResponse) => posts.push(message))
    vi.stubGlobal('location', { href: 'http://localhost/' })
    vi.stubGlobal('OffscreenCanvas', class {
      width: number
      height: number
      constructor(width: number, height: number) { this.width = width; this.height = height }
      getContext() { return { fillStyle: '', fillRect: () => undefined } }
      convertToBlob() { return Promise.resolve(new Blob(['image'], { type: 'image/webp' })) }
    })
    await import('./pdfRenderWorker')
    const send = (data: PdfRenderWorkerRequest) => onMessage({ data })
    send({ type: 'register', sourceId: 'source', requestId: 1, file: new File(['pdf'], 'test.pdf'), rangeChunkBytes: 65_536 })
    await vi.advanceTimersByTimeAsync(0)
    expect(posts).toContainEqual({ type: 'registered', requestId: 1, pageCount: 4 })
    const render = (id: number, page: number) => send({ type: 'render', requestId: id, sourceId: 'source', pageNumbers: [page], scale: 1, quality: 0.9, mimeType: 'image/webp', background: 'white' })
    render(2, 1)
    await vi.advanceTimersByTimeAsync(0)
    render(3, 2)
    render(4, 4)
    send({ type: 'cancel', sourceId: 'source', requestId: 3 })
    send({ type: 'cancel', sourceId: 'source', requestId: 2 })
    await vi.advanceTimersByTimeAsync(800)
    expect(cancelRender).toHaveBeenCalledOnce()
    expect(getPage.mock.calls.map(([number]) => Number(number))).toEqual([1, 4])
    expect(posts.some((post) => post.type === 'rendered' && post.requestId === 4 && post.pages[0].pageNumber === 4)).toBe(true)
    expect(posts.some((post) => post.type === 'rendered' && [2, 3].includes(post.requestId))).toBe(false)
  })
})