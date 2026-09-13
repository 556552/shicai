import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class FakePdfWorker {
  static instances: FakePdfWorker[] = []
  listeners = new Map<string, (event: { data: unknown }) => void>()
  posts: Array<{ requestId: number; type: string; sourceId: string }> = []
  terminated = false
  constructor() { FakePdfWorker.instances.push(this) }
  addEventListener(type: string, callback: (event: { data: unknown }) => void) { this.listeners.set(type, callback) }
  postMessage(value: { requestId: number; type: string; sourceId: string }) { this.posts.push(value) }
  terminate() { this.terminated = true }
  emit(value: unknown) { this.listeners.get('message')?.({ data: value }) }
}

describe('PDF worker timeout recovery', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    FakePdfWorker.instances = []
    vi.stubGlobal('Worker', FakePdfWorker)
    vi.stubGlobal('OffscreenCanvas', vi.fn())
    vi.stubGlobal('window', globalThis)
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('terminates an unresponsive worker even while sources remain registered', async () => {
    const { preparePdfRenderSource, renderPdfPagesWithWorker } = await import('./pdfRenderWorkerClient')
    const prepared = preparePdfRenderSource('source', new File([], 'test.pdf'), 64 * 1024)
    const worker = FakePdfWorker.instances[0]
    worker.emit({ type: 'registered', requestId: worker.posts[0].requestId, pageCount: 1 })
    await prepared
    const rendering = renderPdfPagesWithWorker({ sourceId: 'source', background: 'white', scale: 1, pageNumbers: [1] })
    const failed = expect(rendering).rejects.toThrow('超时')
    await vi.advanceTimersByTimeAsync(120_000)
    await failed
    expect(worker.terminated).toBe(true)
    await expect(renderPdfPagesWithWorker({ sourceId: 'source', background: 'white', scale: 1, pageNumbers: [1] })).rejects.toThrow('尚未准备')
  })

  it.each(['error', 'messageerror'])('ignores a retired worker late %s event after recovery', async (eventType) => {
    const { preparePdfRenderSource } = await import('./pdfRenderWorkerClient')
    const prepared = preparePdfRenderSource('old', new File([], 'old.pdf'), 64 * 1024)
    const previous = FakePdfWorker.instances[0]
    previous.emit({ type: 'registered', requestId: previous.posts[0].requestId, pageCount: 1 })
    await prepared
    previous.listeners.get('error')?.({ data: null })
    expect(previous.terminated).toBe(true)

    const replacement = preparePdfRenderSource('new', new File([], 'new.pdf'), 64 * 1024)
    void replacement.catch(() => undefined)
    const current = FakePdfWorker.instances[1]
    previous.listeners.get(eventType)?.({ data: null })
    expect(current.terminated).toBe(false)
    current.emit({ type: 'registered', requestId: current.posts[0].requestId, pageCount: 2 })
    await expect(replacement).resolves.toBe(2)
  })
})