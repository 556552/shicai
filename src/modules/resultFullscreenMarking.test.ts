import { describe, expect, it, vi } from 'vitest'
import { createResultMarkStore } from './resultFullscreenMarking'

describe('fullscreen result marks', () => {
  it('marks in order, skips clicked entries and revisits an unchecked entry', () => {
    const store = createResultMarkStore()
    store.toggle(2)
    for (let index = 0; index < 3; index += 1) store.markNext(4)
    expect([0, 1, 2, 3].map(store.isMarked)).toEqual([true, true, true, true])
    store.toggle(0)
    store.markNext(4)
    expect(store.isMarked(0)).toBe(true)
    store.markNext(4)
    expect(store.isMarked(4)).toBe(false)
  })

  it('notifies only the changed entry and releases unmounted subscriptions', () => {
    const store = createResultMarkStore()
    const first = vi.fn()
    const second = vi.fn()
    const unsubscribe = store.subscribe(0, first)
    store.subscribe(1, second)
    store.toggle(0)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).not.toHaveBeenCalled()
    unsubscribe()
    store.toggle(0)
    expect(first).toHaveBeenCalledTimes(1)
  })

  it('retains virtualized marks only in the current fullscreen instance', () => {
    const store = createResultMarkStore()
    const unsubscribe = store.subscribe(99, () => {})
    store.toggle(99)
    unsubscribe()
    expect(store.isMarked(99)).toBe(true)
    expect(createResultMarkStore().isMarked(99)).toBe(false)
  })

  it('handles a large sequence without notifying other entries', () => {
    const store = createResultMarkStore()
    const untouched = vi.fn()
    store.subscribe(10_000, untouched)
    for (let index = 0; index < 10_000; index += 1) store.markNext(10_000)
    expect(store.isMarked(9999)).toBe(true)
    expect(untouched).not.toHaveBeenCalled()
  })
})