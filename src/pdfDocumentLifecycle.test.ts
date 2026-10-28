import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PdfRenderWorkerRequest, PdfRenderWorkerResponse } from './pdfRenderProtocol'

const { getDocument } = vi.hoisted(() => ({ getDocument: vi.fn() }))
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  PDFDataRangeTransport: class { onDataRange = vi.fn() },
  getDocument,
}))

beforeEach(() => { vi.resetModules(); getDocument.mockReset() })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const file = () => new File(['invalid pdf'], 'sample.pdf')

function deferred<Value>() {
  let resolve!: (value: Value) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<Value>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

describe('PDF loading resource ownership', () => {
  it.each(['file', 'buffer'] as const)('destroys rejected %s loading tasks and preserves the original error', async (kind) => {
    const failure = new Error('InvalidPDFException')
    const destroy = vi.fn(() => Promise.reject(new Error('cleanup failed')))
    getDocument.mockImplementation(() => ({ promise: Promise.reject(failure), destroy }))
    const { loadPdfDocument } = await import('./pdfDocumentLoader')
    await expect(loadPdfDocument(kind === 'file' ? file() : new ArrayBuffer(3))).rejects.toBe(failure)
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('ignores a range read that finishes after a failed load', async () => {
    const pendingRead = deferred<ArrayBuffer>()
    const source = file()
    vi.spyOn(source, 'slice')
      .mockReturnValueOnce(new Blob(['head']))
      .mockReturnValueOnce({ arrayBuffer: () => pendingRead.promise } as Blob)
    const destroy = vi.fn(() => Promise.resolve())
    let range!: { requestDataRange: (begin: number, end: number) => void; onDataRange: ReturnType<typeof vi.fn> }
    getDocument.mockImplementation(({ range: current }: { range: typeof range }) => {
      range = current
      range.requestDataRange(4, 8)
      return { promise: Promise.reject(new Error('PasswordException')), destroy }
    })
    const { loadPdfDocument } = await import('./pdfDocumentLoader')
    await expect(loadPdfDocument(source)).rejects.toThrow('PasswordException')
    pendingRead.resolve(new ArrayBuffer(4))
    await pendingRead.promise
    expect(range.onDataRange).not.toHaveBeenCalled()
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('keeps a successful document alive until its owner releases it', async () => {
    const getPage = vi.fn(() => Promise.resolve({ page: 2 }))
    const destroy = vi.fn(() => Promise.resolve())
    getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 7, getPage }), destroy })
    const { loadPdfDocument } = await import('./pdfDocumentLoader')
    const document = await loadPdfDocument(file())
    expect(document.numPages).toBe(7)
    await expect(document.getPage(2)).resolves.toEqual({ page: 2 })
    expect(destroy).not.toHaveBeenCalled()
    await document.destroy()
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('releases each failed worker registration before continuing its source queue', async () => {
    vi.useFakeTimers()
    const failed = deferred<never>()
    const destroyed: ReturnType<typeof vi.fn>[] = []
    getDocument.mockImplementation(() => {
      const destroy = vi.fn(() => Promise.resolve())
      destroyed.push(destroy)
      return destroyed.length === 1
        ? { promise: failed.promise, destroy }
        : { promise: Promise.resolve({ numPages: 3 }), destroy }
    })
    let onMessage!: (event: { data: PdfRenderWorkerRequest }) => void
    const posts: PdfRenderWorkerResponse[] = []
    vi.stubGlobal('addEventListener', (_type: string, listener: typeof onMessage) => { onMessage = listener })
    vi.stubGlobal('postMessage', (message: PdfRenderWorkerResponse) => posts.push(message))
    vi.stubGlobal('location', { href: 'http://localhost/' })
    await import('./pdfRenderWorker')
    const register = (requestId: number) => onMessage({ data: { type: 'register', sourceId: 'source', requestId, file: file(), rangeChunkBytes: 65_536 } })
    register(1)
    await vi.advanceTimersByTimeAsync(0)
    onMessage({ data: { type: 'release', sourceId: 'source' } })
    register(2)
    failed.reject(new Error('InvalidPDFException'))
    await vi.advanceTimersByTimeAsync(0)
    expect(posts).toContainEqual({ type: 'error', requestId: 1, error: 'InvalidPDFException' })
    expect(posts).toContainEqual({ type: 'registered', requestId: 2, pageCount: 3 })
    expect(destroyed[0]).toHaveBeenCalledOnce()
    expect(destroyed[1]).not.toHaveBeenCalled()
    onMessage({ data: { type: 'release', sourceId: 'source' } })
    await vi.advanceTimersByTimeAsync(0)
    expect(destroyed[1]).toHaveBeenCalledOnce()
    expect(destroyed[0]).toHaveBeenCalledOnce()
  })
})