import { describe, expect, it, vi } from 'vitest'
import { createLatestSerialRequest } from './latestSerialRequest'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((accept, fail) => { resolve = accept; reject = fail })
  return { promise, resolve, reject }
}

describe('latest serial request', () => {
  it('merges repeated invalidations and fetches the latest range after the current request', async () => {
    const queue = createLatestSerialRequest<number>()
    const first = deferred<number>()
    const second = deferred<number>()
    const load = vi.fn((range: number) => range === 30 ? first.promise : second.promise)
    const old = queue.run(() => load(30))
    const obsolete = queue.run(() => load(90))
    const latest = queue.run(() => load(180))
    await Promise.resolve()
    expect(load.mock.calls).toEqual([[30]])
    first.resolve(30)
    expect(await old).toBeUndefined()
    expect(await obsolete).toBeUndefined()
    await Promise.resolve()
    expect(load.mock.calls).toEqual([[30], [180]])
    second.resolve(180)
    expect(await latest).toEqual({ ok: true, value: 180 })
  })

  it('continues with the latest request after an error and reports a current error', async () => {
    const queue = createLatestSerialRequest<number>()
    const first = deferred<number>()
    const old = queue.run(() => first.promise)
    const error = new Error('latest failed')
    const latest = queue.run(() => Promise.reject(error))
    first.reject(new Error('old failed'))
    expect(await old).toBeUndefined()
    expect(await latest).toEqual({ ok: false, error })
    expect(await queue.run(() => Promise.resolve(1))).toEqual({ ok: true, value: 1 })
  })

  it('invalidates in-flight and queued results on teardown and permits a later mount', async () => {
    const queue = createLatestSerialRequest<number>()
    const first = deferred<number>()
    const old = queue.run(() => first.promise)
    const queuedAction = vi.fn(() => Promise.resolve(90))
    const queued = queue.run(queuedAction)
    queue.invalidate()
    first.resolve(30)
    expect(await old).toBeUndefined()
    expect(await queued).toBeUndefined()
    expect(queuedAction).not.toHaveBeenCalled()
    expect(await queue.run(() => Promise.resolve(180))).toEqual({ ok: true, value: 180 })
  })
})