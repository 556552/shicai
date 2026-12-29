import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type WorkerMessage = {
  jobId: number
  start: number
  items: []
  done: boolean
}

class FakeDisplayWorker {
  static instances: FakeDisplayWorker[] = []

  onmessage: ((event: MessageEvent<WorkerMessage>) => void) | null = null
  onmessageerror: (() => void) | null = null
  onerror: (() => void) | null = null
  posts: unknown[] = []
  terminated = false

  constructor() {
    FakeDisplayWorker.instances.push(this)
  }

  postMessage(message: unknown) {
    this.posts.push(message)
  }

  terminate() {
    this.terminated = true
  }

  emit(message: WorkerMessage) {
    this.onmessage?.({ data: message } as MessageEvent<WorkerMessage>)
  }
}

class FakeTaskWorker {
  static instances: FakeTaskWorker[] = []
  static throwOnPost = false

  onmessage: ((event: MessageEvent<unknown>) => void) | null = null
  onerror: (() => void) | null = null
  posts: unknown[] = []
  terminated = false

  constructor() {
    FakeTaskWorker.instances.push(this)
  }

  postMessage(message: unknown) {
    if (FakeTaskWorker.throwOnPost) throw new Error('post failed')
    this.posts.push(message)
  }

  terminate() {
    this.terminated = true
  }

  emit(message: unknown) {
    this.onmessage?.({ data: message } as MessageEvent<unknown>)
  }
}

describe('display worker client sharing', () => {
  it('rejects invalid task sizes before starting a worker', async () => {
    const { createWorkerTaskQueue } = await import('./workerTaskQueue')
    const createWorker = vi.fn<() => Worker>()
    const enqueue = createWorkerTaskQueue({
      createWorker, label: 'test', timeoutMs: 100, maxPending: 2, maxSize: 10,
      size: (size: number) => size, send: vi.fn(), result: (response) => response.jobId,
    })
    for (const size of [-1, Infinity, NaN]) await expect(enqueue(size)).rejects.toThrow('任务大小无效')
    expect(createWorker).not.toHaveBeenCalled()
  })

  it.each(['messageerror', 'timeout'])('releases a stalled worker on %s', async (failure) => {
    const { subscribeDisplayWorker } = await import('./displayWorkerClient')
    const subscriber = { onError: vi.fn(), onMessage: vi.fn() }
    subscribeDisplayWorker('key', [], 1, subscriber)
    const worker = FakeDisplayWorker.instances[0]
    if (failure === 'timeout') vi.advanceTimersByTime(60_000)
    else worker.onmessageerror?.()
    expect(worker.terminated).toBe(true)
    expect(subscriber.onError).toHaveBeenCalledOnce()
    subscribeDisplayWorker('key', [], 1, subscriber).cancel()
    expect(FakeDisplayWorker.instances).toHaveLength(2)
  })

  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    FakeDisplayWorker.instances = []
    vi.stubGlobal('window', globalThis)
    vi.stubGlobal('Worker', FakeDisplayWorker)
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('replays active batches to late subscribers and starts a fresh job after completion', async () => {
    const { subscribeDisplayWorker } = await import('./displayWorkerClient')
    const firstMessages: WorkerMessage[] = []
    const first = subscribeDisplayWorker('shared', [], 80, {
      onMessage: (message) => firstMessages.push(message as WorkerMessage),
      onError: vi.fn(),
    })
    const worker = FakeDisplayWorker.instances[0]
    const partial = { jobId: first.jobId, start: 0, items: [], done: false } satisfies WorkerMessage
    worker.emit(partial)

    const lateMessages: WorkerMessage[] = []
    subscribeDisplayWorker('shared', [], 80, {
      onMessage: (message) => lateMessages.push(message as WorkerMessage),
      onError: vi.fn(),
    })
    await Promise.resolve()
    expect(lateMessages).toEqual([partial])

    const done = { jobId: first.jobId, start: 0, items: [], done: true } satisfies WorkerMessage
    worker.emit(done)
    expect(firstMessages).toEqual([partial, done])
    expect(lateMessages).toEqual([partial, done])

    const replacement = subscribeDisplayWorker('shared', [], 80, {
      onMessage: vi.fn(),
      onError: vi.fn(),
    })
    expect(replacement.jobId).not.toBe(first.jobId)
    expect(FakeDisplayWorker.instances).toHaveLength(1)
    expect(worker.posts).toHaveLength(2)
  })

  it('cancels the worker job only after the last subscriber leaves', async () => {
    const { subscribeDisplayWorker } = await import('./displayWorkerClient')
    const first = subscribeDisplayWorker('shared', [], 80, { onMessage: vi.fn(), onError: vi.fn() })
    const second = subscribeDisplayWorker('shared', [], 80, { onMessage: vi.fn(), onError: vi.fn() })
    const worker = FakeDisplayWorker.instances[0]

    first.cancel()
    expect(worker.posts).toHaveLength(1)
    second.cancel()
    expect(worker.posts).toEqual([
      { jobId: first.jobId, inputs: [], batchSize: 80 },
      { type: 'cancel', jobId: first.jobId },
    ])
  })

  it('does not let stale cleanup remove a replacement job after a worker error', async () => {
    const { subscribeDisplayWorker } = await import('./displayWorkerClient')
    const first = subscribeDisplayWorker('shared', [], 80, { onMessage: vi.fn(), onError: vi.fn() })
    FakeDisplayWorker.instances[0].onerror?.()

    const replacementMessages = vi.fn()
    const replacement = subscribeDisplayWorker('shared', [], 80, { onMessage: replacementMessages, onError: vi.fn() })
    first.cancel()
    const lateMessages = vi.fn()
    const late = subscribeDisplayWorker('shared', [], 80, { onMessage: lateMessages, onError: vi.fn() })
    expect(late.jobId).toBe(replacement.jobId)

    const done = { jobId: replacement.jobId, start: 0, items: [], done: true } satisfies WorkerMessage
    FakeDisplayWorker.instances[1].emit(done)
    expect(replacementMessages).toHaveBeenCalledWith(done)
    expect(lateMessages).toHaveBeenCalledWith(done)
  })

  it('keeps a replacement subscribed from a terminal callback available for sharing', async () => {
    const { subscribeDisplayWorker } = await import('./displayWorkerClient')
    let replacementId = 0
    const first = subscribeDisplayWorker('shared', [], 80, {
      onMessage: () => {
        first.cancel()
        replacementId = subscribeDisplayWorker('shared', [], 80, { onMessage: vi.fn(), onError: vi.fn() }).jobId
      },
      onError: vi.fn(),
    })
    FakeDisplayWorker.instances[0].emit({ jobId: first.jobId, start: 0, items: [], done: true })
    const late = subscribeDisplayWorker('shared', [], 80, { onMessage: vi.fn(), onError: vi.fn() })
    expect(late.jobId).toBe(replacementId)
  })
})

describe('isolated worker client timeouts', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    FakeTaskWorker.instances = []
    FakeTaskWorker.throwOnPost = false
    vi.stubGlobal('window', globalThis)
    vi.stubGlobal('Worker', FakeTaskWorker)
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.doUnmock('./documentArchive')
    vi.doUnmock('./codeHighlightEngine')
  })

  it('times DOCX work from dispatch and preserves queued files after a timeout', async () => {
    const parsed = { content: 'parsed', title: '', identifier: '', creator: '', lastModifiedBy: '', created: '', modified: '' }
    const parseOnMainThread = vi.fn(() => Promise.resolve(parsed))
    vi.doMock('./documentArchive', () => ({ parseDocxArchive: parseOnMainThread }))
    const { parseDocxDocument } = await import('./documentDocxWorkerClient')
    const first = parseDocxDocument(new Uint8Array(), 'first.docx').catch((error: Error) => error)
    const second = parseDocxDocument(new Uint8Array(), 'second.docx')
    const firstWorker = FakeTaskWorker.instances[0]
    const lateHandler = firstWorker.onmessage
    expect(firstWorker.posts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await first).toBeInstanceOf(Error)
    const replacement = FakeTaskWorker.instances[1]
    expect(firstWorker.terminated).toBe(true)
    expect(replacement.posts).toHaveLength(1)
    lateHandler?.({ data: { jobId: 1, parsed } } as MessageEvent<unknown>)
    replacement.emit({ jobId: (replacement.posts[0] as { jobId: number }).jobId, parsed })
    await expect(second).resolves.toBe(parsed)
    expect(parseOnMainThread).not.toHaveBeenCalled()
  })

  it('keeps highlight timeouts as text and gives the next task a fresh deadline', async () => {
    const highlightOnMainThread = vi.fn(() => Promise.resolve('fallback'))
    vi.doMock('./codeHighlightEngine', () => ({ highlightWithShiki: highlightOnMainThread }))
    const { highlightCodeSource } = await import('./codeHighlightClient')
    const first = highlightCodeSource('const first = 1', 'js', 'light')
    const second = highlightCodeSource('const second = 2', 'js', 'light')
    expect(FakeTaskWorker.instances[0].posts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(8_000)
    await expect(first).resolves.toBeNull()
    const secondWorker = FakeTaskWorker.instances[1]
    secondWorker.emit({ jobId: (secondWorker.posts[0] as { jobId: number }).jobId, html: 'worker result' })
    await expect(second).resolves.toBe('worker result')
    expect(highlightOnMainThread).not.toHaveBeenCalled()
  })

  it('does not send cancelled or excess highlights to a Worker or the main thread', async () => {
    const fallback = vi.fn(() => Promise.resolve('fallback'))
    vi.doMock('./codeHighlightEngine', () => ({ highlightWithShiki: fallback }))
    const { highlightCodeSource } = await import('./codeHighlightClient')
    const controllers = Array.from({ length: 128 }, () => new AbortController())
    const pending = controllers.map((controller) => highlightCodeSource('x', 'js', 'light', controller.signal))
    await expect(highlightCodeSource('overflow', 'js', 'light')).resolves.toBeNull()
    controllers.forEach((controller) => controller.abort())
    await expect(Promise.all(pending)).resolves.toEqual(Array(128).fill(null))
    expect(FakeTaskWorker.instances).toHaveLength(1)
    expect(FakeTaskWorker.instances[0].posts).toHaveLength(1)
    expect(FakeTaskWorker.instances[0].terminated).toBe(true)
    expect(fallback).not.toHaveBeenCalled()
  })

  it('recovers from a hard highlight failure without failing the rest of the queue', async () => {
    const fallback = vi.fn(() => Promise.resolve('fallback'))
    vi.doMock('./codeHighlightEngine', () => ({ highlightWithShiki: fallback }))
    const { highlightCodeSource } = await import('./codeHighlightClient')
    const first = highlightCodeSource('first', 'js', 'light')
    const second = highlightCodeSource('second', 'js', 'light')
    FakeTaskWorker.instances[0].onerror?.()
    await expect(first).resolves.toBeNull()
    const replacement = FakeTaskWorker.instances[1]
    replacement.emit({ jobId: (replacement.posts[0] as { jobId: number }).jobId, html: 'ok' })
    await expect(second).resolves.toBe('ok')
    expect(fallback).not.toHaveBeenCalled()
  })

  it('cancels DOCX work and releases its byte budget for a later file', async () => {
    const { parseDocxDocument } = await import('./documentDocxWorkerClient')
    const controller = new AbortController()
    const first = parseDocxDocument(new Uint8Array(32 * 1024 * 1024), 'first.docx', controller.signal).catch((error: Error) => error)
    const second = parseDocxDocument(new Uint8Array(32 * 1024 * 1024), 'second.docx', controller.signal).catch((error: Error) => error)
    await expect(parseDocxDocument(new Uint8Array(1), 'excess.docx')).rejects.toThrow(/任务较多/)
    controller.abort()
    expect(await first).toMatchObject({ name: 'AbortError' })
    expect(await second).toMatchObject({ name: 'AbortError' })
    expect(FakeTaskWorker.instances).toHaveLength(1)
    const next = parseDocxDocument(new Uint8Array(32 * 1024 * 1024), 'retry.docx').catch((error: Error) => error)
    FakeTaskWorker.instances[1].onerror?.()
    expect(await next).toBeInstanceOf(Error)
  })

  it('retains bounded compatibility when Worker is unavailable', async () => {
    const parsed = { content: 'fallback' }
    const parse = vi.fn(() => Promise.resolve(parsed))
    const highlight = vi.fn(() => Promise.resolve('short highlight'))
    vi.doMock('./documentArchive', () => ({ parseDocxArchive: parse }))
    vi.doMock('./codeHighlightEngine', () => ({ highlightWithShiki: highlight }))
    vi.stubGlobal('Worker', undefined)
    const { parseDocxDocument } = await import('./documentDocxWorkerClient')
    const { highlightCodeSource } = await import('./codeHighlightClient')
    await expect(parseDocxDocument(new Uint8Array(), 'small.docx')).resolves.toBe(parsed)
    await expect(highlightCodeSource('x', 'js', 'light')).resolves.toBe('short highlight')
    await expect(highlightCodeSource('x'.repeat(20_001), 'js', 'light')).resolves.toBeNull()
    expect(highlight).toHaveBeenCalledTimes(1)
    const cancelled = new AbortController()
    cancelled.abort()
    await expect(parseDocxDocument(new Uint8Array(), 'cancelled.docx', cancelled.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(parse).toHaveBeenCalledTimes(1)
  })

  it('recreates a timed-out KaTeX worker on later requests', async () => {
    const { renderKatexSource } = await import('./katexRenderClient')

    const first = renderKatexSource('x', false)
    const firstWorker = FakeTaskWorker.instances[0]
    await vi.advanceTimersByTimeAsync(8_000)
    await expect(first).resolves.toContain('katex')
    expect(firstWorker.terminated).toBe(true)

    const second = renderKatexSource('y', false)
    const secondWorker = FakeTaskWorker.instances[1]
    secondWorker.emit({ jobId: (secondWorker.posts[0] as { jobId: number }).jobId, html: 'katex recovered' })
    await expect(second).resolves.toBe('katex recovered')
    expect(FakeTaskWorker.instances).toHaveLength(2)
  })

  it('terminates the KaTeX worker when postMessage fails and keeps fallback available', async () => {
    FakeTaskWorker.throwOnPost = true
    const { renderKatexSource } = await import('./katexRenderClient')

    await expect(renderKatexSource('x', false)).resolves.toContain('katex')
    expect(FakeTaskWorker.instances[0].terminated).toBe(true)
    expect(FakeTaskWorker.instances[0].onmessage).toBeNull()
    await expect(renderKatexSource('y', true)).resolves.toContain('katex')
    expect(FakeTaskWorker.instances).toHaveLength(2)
  })
})
