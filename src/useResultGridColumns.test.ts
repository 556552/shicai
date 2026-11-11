import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const harness = vi.hoisted(() => ({
  container: null as unknown as HTMLDivElement,
  columns: 0,
  cleanup: undefined as undefined | (() => void),
}))
vi.mock('react', () => ({
  useState: (initial: unknown) => initial === null
    ? [harness.container, vi.fn()]
    : [0, (update: (current: number) => number) => { harness.columns = update(harness.columns) }],
  useLayoutEffect: (effect: () => void | (() => void)) => { harness.cleanup = effect() || undefined },
}))
import { useResultGridColumns } from './useResultGridColumns'

let onResize: () => void
const observe = vi.fn<(element: unknown) => void>()
const unobserve = vi.fn<(element: unknown) => void>()
const disconnect = vi.fn()
const frames = new Map<number, FrameRequestCallback>()
let frameId = 0
let grid: { columnGap: string }
let card: { minWidth: string; parentElement: typeof grid }
const getComputedStyle = vi.fn((element: unknown) => element)

beforeEach(() => {
  vi.clearAllMocks()
  frames.clear()
  frameId = 0
  grid = { columnGap: '8px' }
  card = { minWidth: '54px', parentElement: grid }
  harness.columns = 0
  harness.container = { clientWidth: 390, querySelector: () => card } as unknown as HTMLDivElement
  vi.stubGlobal('window', {
    getComputedStyle,
    requestAnimationFrame: (callback: FrameRequestCallback) => { frames.set(++frameId, callback); return frameId },
    cancelAnimationFrame: (id: number) => { frames.delete(id) },
  })
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { onResize = callback }
    observe = observe
    unobserve = unobserve
    disconnect = disconnect
  })
})

afterEach(() => {
  harness.cleanup?.()
  harness.cleanup = undefined
  vi.unstubAllGlobals()
})

describe('result grid CSS measurements', () => {
  it('samples a card and its actual parent gap for both normal grids and virtual rows', () => {
    useResultGridColumns(true, 'card', 'compact', 40)
    expect(harness.columns).toBe(6)
    expect(getComputedStyle.mock.calls.map(([element]) => element)).toEqual([card, grid])
    expect(observe.mock.calls.map(([element]) => element)).toEqual([harness.container, card])

    const oldCard = card
    grid = { columnGap: '16px' }
    card = { minWidth: '106px', parentElement: grid }
    onResize()
    onResize()
    expect(frames.size).toBe(1)
    expect(getComputedStyle).toHaveBeenCalledTimes(2)
    const callback = [...frames.values()][0]
    frames.clear()
    callback(0)
    expect(harness.columns).toBe(3)
    expect(getComputedStyle).toHaveBeenCalledTimes(4)
    expect(unobserve).toHaveBeenCalledWith(oldCard)
    expect(observe).toHaveBeenLastCalledWith(card)

    onResize()
    harness.cleanup?.()
    harness.cleanup = undefined
    expect(disconnect).toHaveBeenCalledTimes(1)
    expect(frames.size).toBe(0)
  })

  it('does not impose a marker minimum on unmarked cards or depend on ResizeObserver availability', () => {
    card.minWidth = '0px'
    grid.columnGap = '16px'
    vi.stubGlobal('ResizeObserver', undefined)
    useResultGridColumns(true, 'card', 'compact', 40)
    expect(harness.columns).toBe(7)
    expect(observe).not.toHaveBeenCalled()
  })

  it('keeps reading mode single-column without inspecting card styles', () => {
    useResultGridColumns(true, 'document', 'compact', 40)
    expect(harness.columns).toBe(1)
    expect(getComputedStyle).not.toHaveBeenCalled()
  })
})