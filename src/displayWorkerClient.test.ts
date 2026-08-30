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
})
