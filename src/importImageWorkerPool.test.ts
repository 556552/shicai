import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class FakeImageWorker {
  static instances: FakeImageWorker[] = []
  static failConstruction = false
  onmessage: ((event: MessageEvent<Record<string, unknown>>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  onmessageerror: (() => void) | null = null
  posts: unknown[] = []
  terminated = false

  constructor() {
    if (FakeImageWorker.failConstruction) throw new Error('Worker construction failed')
    FakeImageWorker.instances.push(this)
  }

  postMessage(value: unknown) { this.posts.push(value) }
  terminate() { this.terminated = true }
  emit(value: Record<string, unknown>) { this.onmessage?.({ data: value } as MessageEvent<Record<string, unknown>>) }
}

describe('image worker pool failure recovery', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    FakeImageWorker.instances = []
    FakeImageWorker.failConstruction = false
    vi.stubGlobal('Worker', FakeImageWorker)
    vi.stubGlobal('createImageBitmap', vi.fn())
    vi.stubGlobal('OffscreenCanvas', vi.fn())
    vi.stubGlobal('window', { setTimeout, clearTimeout, addEventListener: vi.fn() })
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('removes a rejected task when Worker construction fails before recovering', async () => {
    const { runImportImageWorker, closeImportImageWorkerPool } = await import('./modules/importImageWorkerPool')
    FakeImageWorker.failConstruction = true
    await expect(runImportImageWorker({ id: 'failed' }, 5000)).rejects.toThrow('Worker construction failed')
    expect(vi.getTimerCount()).toBe(0)

    FakeImageWorker.failConstruction = false
    const recovered = runImportImageWorker({ id: 'recovered' }, 5000)
    expect(FakeImageWorker.instances).toHaveLength(1)
    expect(FakeImageWorker.instances[0].posts).toEqual([{ id: 'recovered' }])
    FakeImageWorker.instances[0].emit({ type: 'done' })
    await expect(recovered).resolves.toEqual({ type: 'done' })
    closeImportImageWorkerPool()
  })

  it('ignores callbacks from terminated slots and fails unreadable messages promptly', async () => {
    const { runImportImageWorker, closeImportImageWorkerPool } = await import('./modules/importImageWorkerPool')
    const first = runImportImageWorker({ id: 'first' }, 5000)
    const firstFailure = expect(first).rejects.toThrow()
    const oldWorker = FakeImageWorker.instances[0]
    expect(oldWorker.onmessageerror).toBeTypeOf('function')
    oldWorker.onmessageerror?.()
    await firstFailure
    expect(oldWorker.terminated).toBe(true)
    expect(oldWorker.onmessage).toBeNull()
    expect(oldWorker.onerror).toBeNull()
    closeImportImageWorkerPool()
  })
})