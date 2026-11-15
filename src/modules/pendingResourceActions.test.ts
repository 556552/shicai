import { describe, expect, it, vi } from 'vitest'
import { resourceActionPending, runResourceAction, subscribeResourceAction } from './pendingResourceActions'

function deferred() {
  let resolve!: (value: boolean) => void
  const promise = new Promise<boolean>((done) => { resolve = done })
  return { promise, resolve }
}

describe('resource-scoped pending actions', () => {
  it('blocks a duplicate synchronously while allowing other items and datasets', async () => {
    const result = deferred()
    const listener = vi.fn()
    const unsubscribe = subscribeResourceAction('material:1', listener)
    const first = runResourceAction('a', 'material:1', () => result.promise)
    expect(resourceActionPending('a', 'material:1')).toBe(true)
    const duplicate = vi.fn(() => Promise.resolve(true))
    expect(await runResourceAction('a', 'material:1', duplicate)).toBe(false)
    expect(duplicate).not.toHaveBeenCalled()
    expect(await runResourceAction('a', 'material:2', () => Promise.resolve(true))).toBe(true)
    expect(await runResourceAction('b', 'material:1', () => Promise.resolve(true))).toBe(true)
    expect(resourceActionPending('a', 'material:1')).toBe(true)
    result.resolve(true)
    expect(await first).toBe(true)
    expect(resourceActionPending('a', 'material:1')).toBe(false)
    expect(listener).toHaveBeenCalledTimes(4)
    unsubscribe()
  })

  it('releases failed actions so the item can be retried', async () => {
    await expect(runResourceAction('a', 'material:3', () => Promise.reject(new Error('failed')))).rejects.toThrow('failed')
    expect(resourceActionPending('a', 'material:3')).toBe(false)
    expect(await runResourceAction('a', 'material:3', () => Promise.resolve(true))).toBe(true)
  })
})