import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const harness = vi.hoisted(() => ({
  cleanups: [] as Array<() => void>,
  listener: null as (() => void) | null,
}))
vi.mock('react', () => ({
  useRef: (current: unknown) => ({ current }),
  useEffect: (effect: () => void | (() => void)) => {
    const cleanup = effect()
    if (cleanup) harness.cleanups.push(cleanup)
  },
}))
vi.mock('../serverEvents', () => ({
  CHANGE_EVENTS_FALLBACK_POLL_MS: 300_000,
  setServerEventsEnabled: vi.fn(),
  subscribeServerChanges: (_resources: unknown, callback: () => void) => {
    harness.listener = callback
    return () => { harness.listener = null }
  },
}))
import { useServerChangeRefresh } from './useServerChangeRefresh'

function deferred() {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}
function RefreshHarness(onRefresh: () => void | Promise<unknown>, fallbackMs = 0) {
  useServerChangeRefresh({ enabled: true, debounceMs: 100, fallbackMs, resources: ['imports'], onRefresh })
}
function dispose() { harness.cleanups.splice(0).forEach((cleanup) => cleanup()) }

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }))
  vi.stubGlobal('window', { setTimeout, clearTimeout, setInterval, clearInterval })
})
afterEach(() => { dispose(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe('server event refresh backpressure', () => {
  it('coalesces a burst and remains idle after a completed refresh', async () => {
    const refresh = vi.fn()
    RefreshHarness(refresh)
    for (let index = 0; index < 30; index += 1) harness.listener?.()
    await vi.advanceTimersByTimeAsync(99)
    expect(refresh).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('keeps one request in flight and one trailing refresh with the latest state', async () => {
    const pending = deferred()
    let version = 0
    const seen: number[] = []
    const refresh = vi.fn(() => {
      seen.push(version)
      return seen.length === 1 ? pending.promise : Promise.resolve()
    })
    RefreshHarness(refresh)
    harness.listener?.()
    await vi.advanceTimersByTimeAsync(100)
    for (let index = 0; index < 20; index += 1) {
      version += 1
      harness.listener?.()
      await vi.advanceTimersByTimeAsync(100)
    }
    expect(refresh).toHaveBeenCalledTimes(1)
    pending.resolve()
    await vi.advanceTimersByTimeAsync(1000)
    expect(seen).toEqual([0, 20])
  })

  it('pauses background polling and refreshes once on return', async () => {
    const refresh = vi.fn()
    Object.assign(document, { hidden: true })
    RefreshHarness(refresh, 1000)
    await vi.advanceTimersByTimeAsync(3500)
    expect(refresh).not.toHaveBeenCalled()
    Object.assign(document, { hidden: false })
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(100)
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('coalesces fallback ticks with events while a refresh is pending', async () => {
    const pending = deferred()
    const refresh = vi.fn(() => pending.promise)
    RefreshHarness(refresh, 100)
    await vi.advanceTimersByTimeAsync(1000)
    harness.listener?.()
    expect(refresh).toHaveBeenCalledTimes(1)
    dispose()
    pending.resolve()
    await vi.advanceTimersByTimeAsync(1000)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('releases the in-flight slot after rejection and preserves queued changes', async () => {
    const pending = deferred()
    const refresh = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(undefined)
    RefreshHarness(refresh)
    harness.listener?.()
    await vi.advanceTimersByTimeAsync(100)
    harness.listener?.()
    pending.reject(new Error('temporary network failure'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(refresh).toHaveBeenCalledTimes(2)
    harness.listener?.()
    await vi.advanceTimersByTimeAsync(100)
    expect(refresh).toHaveBeenCalledTimes(3)
  })

  it('recovers after a synchronous callback failure', async () => {
    const refresh = vi.fn().mockImplementationOnce(() => { throw new Error('refresh failed') }).mockResolvedValue(undefined)
    RefreshHarness(refresh)
    harness.listener?.()
    await vi.advanceTimersByTimeAsync(100)
    harness.listener?.()
    await vi.advanceTimersByTimeAsync(100)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('cancels a debounced refresh on cleanup', async () => {
    const refresh = vi.fn()
    RefreshHarness(refresh)
    harness.listener?.()
    dispose()
    await vi.advanceTimersByTimeAsync(1000)
    expect(refresh).not.toHaveBeenCalled()
  })
})