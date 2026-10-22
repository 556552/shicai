import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadDynamicImage } from './backgroundImage'
import { DYNAMIC_IMAGE_TIMEOUT_MS } from './dynamicImageFetch'

vi.mock('../backend', () => ({ savedAccessToken: () => '' }))

class TestImage {
  static instances: TestImage[] = []
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  crossOrigin = ''
  decoding = ''
  src = ''

  constructor() { TestImage.instances.push(this) }
}

const controllers: AbortController[] = []
const NativeAbortController = globalThis.AbortController
let sequence = 0
let activeListeners: Map<AbortSignal, Set<EventListenerOrEventListenerObject>>
const createObjectUrl = vi.fn(() => 'blob:test-background')
const revokeObjectUrl = vi.fn(() => undefined)

function request(sources: string[]) {
  const controller = new AbortController()
  controllers.push(controller)
  const result = loadDynamicImage(sources, controller.signal)
  // 反证旧实现时断言可能提前失败，清理请求不能留下未处理的 rejection。
  void result.catch(() => undefined)
  return { controller, result }
}

function sources() {
  sequence += 1
  return [`/background/${sequence}/thumbnail`, `/background/${sequence}/original`]
}

function expectReleased() {
  expect(vi.getTimerCount()).toBe(0)
  expect([...activeListeners.values()].reduce((sum, listeners) => sum + listeners.size, 0)).toBe(0)
  for (const image of TestImage.instances) {
    expect(image.onload).toBeNull()
    expect(image.onerror).toBeNull()
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  TestImage.instances = []
  activeListeners = new Map()
  vi.stubGlobal('AbortController', class extends NativeAbortController {
    constructor() {
      super()
      const signal = this.signal
      const listeners = new Set<EventListenerOrEventListenerObject>()
      activeListeners.set(signal, listeners)
      const add = signal.addEventListener.bind(signal)
      const remove = signal.removeEventListener.bind(signal)
      vi.spyOn(signal, 'addEventListener').mockImplementation((type, listener, options) => {
        if (type === 'abort' && listener) listeners.add(listener)
        return add(type, listener, options)
      })
      vi.spyOn(signal, 'removeEventListener').mockImplementation((type, listener, options) => {
        if (type === 'abort' && listener) listeners.delete(listener)
        return remove(type, listener, options)
      })
    }
  })
  vi.stubGlobal('window', { location: { origin: 'https://app.example', href: 'https://app.example/' }, setTimeout })
  vi.stubGlobal('Image', TestImage)
  createObjectUrl.mockClear()
  revokeObjectUrl.mockClear()
  vi.spyOn(URL, 'createObjectURL').mockImplementation(createObjectUrl)
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revokeObjectUrl)
})

afterEach(async () => {
  for (const controller of controllers.splice(0)) controller.abort()
  await vi.runAllTimersAsync()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('dynamic background image lifecycle', () => {
  it('tries the original when a same-origin thumbnail exceeds the configured deadline', async () => {
    const candidates = sources()
    const { result } = request(candidates)
    const thumbnail = TestImage.instances[0]
    const lateLoad = thumbnail.onload
    await vi.advanceTimersByTimeAsync(DYNAMIC_IMAGE_TIMEOUT_MS - 1)
    expect(TestImage.instances).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(TestImage.instances).toHaveLength(2)
    expect(thumbnail.src).toBe('')
    lateLoad?.()
    const original = TestImage.instances[1]
    expect(original.src).toBe(candidates[1])
    original.onload?.()
    await expect(result).resolves.toBe(original)
    expectReleased()
  })

  it('does not cancel a shared image when only one consumer aborts', async () => {
    const candidates = sources()
    const first = request(candidates)
    const second = request(candidates)
    expect(TestImage.instances).toHaveLength(1)
    first.controller.abort()
    await expect(first.result).rejects.toMatchObject({ name: 'AbortError' })
    const image = TestImage.instances[0]
    expect(image.src).toBe(candidates[0])
    image.onload?.()
    await expect(second.result).resolves.toBe(image)
    expectReleased()
  })

  it('releases the pending image after all consumers cancel and permits a fresh request', async () => {
    const candidates = sources()
    const first = request(candidates)
    const second = request(candidates)
    first.controller.abort()
    second.controller.abort()
    await expect(first.result).rejects.toMatchObject({ name: 'AbortError' })
    await expect(second.result).rejects.toMatchObject({ name: 'AbortError' })
    expect(TestImage.instances[0].src).toBe('')
    expectReleased()
    const fresh = request(candidates)
    expect(TestImage.instances).toHaveLength(2)
    TestImage.instances[1].onload?.()
    await expect(fresh.result).resolves.toBe(TestImage.instances[1])
    expectReleased()
  })

  it('cleans handlers, listeners and deadlines after a successful same-origin load', async () => {
    const { result } = request(sources())
    const image = TestImage.instances[0]
    image.onload?.()
    await expect(result).resolves.toBe(image)
    expect(revokeObjectUrl).not.toHaveBeenCalled()
    expectReleased()
  })

  it('cleans a decode error before trying the next candidate', async () => {
    const { result } = request(sources())
    TestImage.instances[0].onerror?.()
    await vi.advanceTimersByTimeAsync(0)
    expect(TestImage.instances).toHaveLength(2)
    TestImage.instances[1].onload?.()
    await expect(result).resolves.toBe(TestImage.instances[1])
    expectReleased()
  })

  it('releases all resources when every candidate times out', async () => {
    const { result } = request(sources())
    await vi.advanceTimersByTimeAsync(DYNAMIC_IMAGE_TIMEOUT_MS * 2)
    await expect(result).rejects.toThrow('image load failed')
    expect(TestImage.instances).toHaveLength(2)
    expect(TestImage.instances.every((image) => image.src === '')).toBe(true)
    expectReleased()
  })

  it('cancels the download and its deadlines when the last consumer leaves', async () => {
    vi.stubGlobal('fetch', vi.fn((_source: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const signal = init.signal!
      const handleAbort = () => {
        signal.removeEventListener('abort', handleAbort)
        reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'))
      }
      signal.addEventListener('abort', handleAbort, { once: true })
    })))
    const pending = request([`https://media.example/${++sequence}.png`])
    pending.controller.abort()
    await expect(pending.result).rejects.toMatchObject({ name: 'AbortError' })
    await vi.advanceTimersByTimeAsync(0)
    expect(TestImage.instances).toHaveLength(0)
    expect(createObjectUrl).not.toHaveBeenCalled()
    expectReleased()
  })

  it('bounds download and blob decoding within the same candidate deadline', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, DYNAMIC_IMAGE_TIMEOUT_MS - 5))
      return new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } })
    }))
    const { result } = request([`https://media.example/${++sequence}.png`, '/original-after-timeout'])
    await vi.advanceTimersByTimeAsync(DYNAMIC_IMAGE_TIMEOUT_MS - 5)
    expect(TestImage.instances).toHaveLength(1)
    expect(TestImage.instances[0].src).toBe('blob:test-background')
    await vi.advanceTimersByTimeAsync(5)
    expect(TestImage.instances).toHaveLength(2)
    expect(revokeObjectUrl).toHaveBeenCalledExactlyOnceWith('blob:test-background')
    TestImage.instances[1].onload?.()
    await expect(result).resolves.toBe(TestImage.instances[1])
    expectReleased()
  })

  it.each(['load', 'error', 'abort'] as const)('releases a blob URL after decode %s', async (outcome) => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } }))))
    const pending = request([`https://media.example/${++sequence}.png`])
    await vi.advanceTimersByTimeAsync(0)
    const image = TestImage.instances[0]
    expect(image.src).toBe('blob:test-background')
    if (outcome === 'load') image.onload?.()
    else if (outcome === 'error') image.onerror?.()
    else pending.controller.abort()
    if (outcome === 'load') await expect(pending.result).resolves.toBe(image)
    else await expect(pending.result).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(0)
    expect(revokeObjectUrl).toHaveBeenCalledExactlyOnceWith('blob:test-background')
    expectReleased()
  })
})