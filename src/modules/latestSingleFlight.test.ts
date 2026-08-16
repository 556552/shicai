import { describe, expect, it, vi } from 'vitest'
import { createLatestSingleFlight } from './latestSingleFlight'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, reject, resolve }
}

describe('latest single flight', () => {
  it('coalesces concurrent reads and applies their response once', async () => {
    const response = deferred<number>()
    const task = vi.fn(() => response.promise)
    const apply = vi.fn()
    const singleFlight = createLatestSingleFlight<number>()

    const first = singleFlight.run(task, apply)
    const second = singleFlight.run(task, apply)
    response.resolve(7)

    await expect(first).resolves.toBe(true)
    await expect(second).resolves.toBe(true)
    expect(task).toHaveBeenCalledOnce()
    expect(apply).toHaveBeenCalledOnce()
    expect(apply).toHaveBeenCalledWith(7)
  })

  it('aborts the old generation and ignores its late response', async () => {
    const firstResponse = deferred<number>()
    const secondResponse = deferred<number>()
    const applied: number[] = []
    const singleFlight = createLatestSingleFlight<number>()
    const signals: AbortSignal[] = []

    const first = singleFlight.run((signal) => {
      signals.push(signal)
      return firstResponse.promise
    }, (value) => applied.push(value))
    await Promise.resolve()
    singleFlight.cancel()
    const second = singleFlight.run(() => secondResponse.promise, (value) => applied.push(value))

    expect(signals[0]?.aborted).toBe(true)
    secondResponse.resolve(2)
    await expect(second).resolves.toBe(true)
    firstResponse.resolve(1)
    await expect(first).resolves.toBe(false)
    expect(applied).toEqual([2])
  })

  it('releases a failed flight so the next read can recover', async () => {
    const singleFlight = createLatestSingleFlight<number>()
    const apply = vi.fn()

    await expect(singleFlight.run(() => Promise.reject(new Error('offline')), apply)).rejects.toThrow('offline')
    await expect(singleFlight.run(() => Promise.resolve(3), apply)).resolves.toBe(true)
    expect(apply).toHaveBeenCalledWith(3)
  })
})
