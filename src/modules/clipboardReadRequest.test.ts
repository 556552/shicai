import { afterEach, describe, expect, it, vi } from 'vitest'
import { primeClipboardRead, withClipboardReadBudget, type ClipboardReader } from './clipboardReadRequest'
import { readCurrentClipboard } from './clipboardCapture'

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

describe('clipboard reading lease', () => {
  it('starts native reads synchronously within the original click call stack', async () => {
    const items: ClipboardItem[] = []
    const source = { read: vi.fn().mockResolvedValue(items), readText: vi.fn() }
    const request = primeClipboardRead(source)
    expect(source.read).toHaveBeenCalledOnce()
    await expect(request.reader.read()).resolves.toBe(items)
    request.cancel()
    expect(source.readText).not.toHaveBeenCalled()
  })

  it('handles rejection before the lazy feature attaches and safely reports a synchronous native error', async () => {
    vi.useFakeTimers()
    const source = { read: vi.fn(() => { throw new Error('native synchronous failure') }), readText: vi.fn() }
    const request = primeClipboardRead(source)
    await vi.advanceTimersByTimeAsync(20)
    await expect(request.reader.read()).rejects.toThrow('native synchronous failure')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('supports text-only browsers and safely reports a missing reading API', async () => {
    const source = { readText: vi.fn().mockResolvedValue('文本') } as unknown as ClipboardReader
    const request = primeClipboardRead(source)
    expect(source.readText).toHaveBeenCalledOnce()
    await expect(request.reader.read()).resolves.toEqual([])
    await expect(request.reader.readText()).resolves.toBe('文本')
    const unavailable = primeClipboardRead({} as ClipboardReader)
    await expect(unavailable.reader.readText()).rejects.toThrow('粘贴导入')
  })

  it('includes the lazy-loading wait in the total budget and never starts a second native read', async () => {
    vi.useFakeTimers()
    const source = { read: vi.fn(() => new Promise<ClipboardItem[]>(() => undefined)), readText: vi.fn() }
    const request = primeClipboardRead(source, { readTimeoutMs: 20 })
    await vi.advanceTimersByTimeAsync(8)
    let failure: unknown
    void readCurrentClipboard(request.reader, { readTimeoutMs: 20 }).catch((error) => { failure = error })
    await vi.advanceTimersByTimeAsync(12)
    expect(failure).toMatchObject({ name: 'TimeoutError' })
    expect(source.read).toHaveBeenCalledOnce()
    expect(source.readText).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels a primed read before lazy loading completes and refuses subsequent conversion', async () => {
    const source = { read: vi.fn(() => new Promise<ClipboardItem[]>(() => undefined)), readText: vi.fn() }
    const request = primeClipboardRead(source)
    request.cancel()
    await expect(request.reader.read()).rejects.toMatchObject({ name: 'AbortError' })
    await expect(readCurrentClipboard(request.reader)).rejects.toMatchObject({ name: 'AbortError' })
    expect(source.read).toHaveBeenCalledOnce()
    expect(source.readText).not.toHaveBeenCalled()
  })

  it('rejects an expired budget before starting work and clears its timer', async () => {
    vi.useFakeTimers()
    const action = vi.fn().mockResolvedValue('unexpected')
    await expect(withClipboardReadBudget(action, { readTimeoutMs: 20, readStartedAt: Date.now() - 21 })).rejects.toMatchObject({ name: 'TimeoutError' })
    expect(action).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rejects a result past the wall-clock deadline even before a throttled timer runs', async () => {
    vi.useFakeTimers()
    const startedAt = Date.now()
    await expect(withClipboardReadBudget(() => {
      vi.setSystemTime(startedAt + 21)
      return Promise.resolve('late content')
    }, { readTimeoutMs: 20 })).rejects.toMatchObject({ name: 'TimeoutError' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('checks cancellation before returning an already resolved operation', async () => {
    const controller = new AbortController()
    const result = withClipboardReadBudget(() => Promise.resolve('stale content'), { signal: controller.signal })
    controller.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('does not request native access when the caller cancelled before the click', async () => {
    const controller = new AbortController()
    controller.abort()
    const source = { read: vi.fn(), readText: vi.fn() }
    const request = primeClipboardRead(source, { signal: controller.signal })
    await expect(request.reader.read()).rejects.toMatchObject({ name: 'AbortError' })
    expect(source.read).not.toHaveBeenCalled()
  })


  it('handles both race branches when native code synchronously aborts and throws', async () => {
    const controller = new AbortController()
    await expect(withClipboardReadBudget(() => { controller.abort(); throw new Error('native failure after abort') }, { signal: controller.signal })).rejects.toThrow('native failure after abort')
    await Promise.resolve()
  })
})