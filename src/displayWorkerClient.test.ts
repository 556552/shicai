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

  it('terminates a timed-out DOCX worker, falls back concurrent jobs, and ignores late messages', async () => {
    const fallback = { content: 'fallback', title: '', identifier: '', creator: '', lastModifiedBy: '', created: '', modified: '' }
    const parseOnMainThread = vi.fn(() => Promise.resolve(fallback))
    vi.doMock('./documentArchive', () => ({ parseDocxArchive: parseOnMainThread }))
    const { parseDocxDocument } = await import('./documentDocxWorkerClient')

    const first = parseDocxDocument(new Uint8Array(), 'first.docx')
    const concurrent = parseDocxDocument(new Uint8Array(), 'concurrent.docx')
    const firstWorker = FakeTaskWorker.instances[0]
    const lateHandler = firstWorker.onmessage
    await vi.advanceTimersByTimeAsync(30_000)
    await expect(first).resolves.toBe(fallback)
    await expect(concurrent).resolves.toBe(fallback)
    expect(firstWorker.terminated).toBe(true)
    expect(firstWorker.onmessage).toBeNull()

    lateHandler?.({ data: { jobId: 1, parsed: { ...fallback, content: 'late' } } } as MessageEvent<unknown>)
    const second = parseDocxDocument(new Uint8Array(), 'second.docx')
    await expect(second).resolves.toBe(fallback)
    expect(FakeTaskWorker.instances).toHaveLength(1)
    expect(parseOnMainThread).toHaveBeenCalledTimes(3)
  })

  it('keeps timed-out highlights as text without a fallback storm and recovers on the next request', async () => {
    const highlightOnMainThread = vi.fn(() => Promise.resolve('fallback'))
    vi.doMock('./codeHighlightEngine', () => ({ highlightWithShiki: highlightOnMainThread }))
    const { highlightCodeSource } = await import('./codeHighlightClient')

    const first = Array.from({ length: 20 }, (_, index) => highlightCodeSource(`const first = ${index}`, 'js', 'light'))
    const firstWorker = FakeTaskWorker.instances[0]
    await vi.advanceTimersByTimeAsync(8_000)
    await expect(Promise.all(first)).resolves.toEqual(Array(20).fill(null))
    expect(firstWorker.terminated).toBe(true)

    const second = highlightCodeSource('const second = 2', 'js', 'light')
    const secondWorker = FakeTaskWorker.instances[1]
    expect(secondWorker).toBeDefined()
    secondWorker.emit({ jobId: (secondWorker.posts[0] as { jobId: number }).jobId, html: 'worker result' })
    await expect(second).resolves.toBe('worker result')
    expect(highlightOnMainThread).not.toHaveBeenCalled()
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
