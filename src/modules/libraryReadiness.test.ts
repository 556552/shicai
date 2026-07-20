import { describe, expect, it, vi } from 'vitest'
import {
  LIBRARY_BOOTSTRAP_MAX_ATTEMPTS,
  libraryBootstrapDelay,
  loadWithLibraryBootstrap,
} from './libraryReadiness'

describe('libraryBootstrapDelay', () => {
  it('backs off exponentially and caps at 2000ms', () => {
    expect(libraryBootstrapDelay(1)).toBe(200)
    expect(libraryBootstrapDelay(2)).toBe(400)
    expect(libraryBootstrapDelay(3)).toBe(800)
    expect(libraryBootstrapDelay(4)).toBe(1600)
    expect(libraryBootstrapDelay(5)).toBe(2000)
    expect(libraryBootstrapDelay(6)).toBe(2000)
  })
})

describe('loadWithLibraryBootstrap', () => {
  const noSleep = () => Promise.resolve()

  it('returns data on first success without retrying', async () => {
    const load = vi.fn().mockResolvedValue({ value: 1 })
    const result = await loadWithLibraryBootstrap(load, { isCancelled: () => false, sleep: noSleep })
    expect(result).toEqual({ ok: true, data: { value: 1 } })
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('retries a transient cold-start failure then succeeds', async () => {
    const load = vi.fn()
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockResolvedValue({ value: 'ready' })
    const result = await loadWithLibraryBootstrap(load, { isCancelled: () => false, sleep: noSleep })
    expect(result).toEqual({ ok: true, data: { value: 'ready' } })
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('gives up after the max attempts and returns the final error', async () => {
    const error = new Error('still down')
    const load = vi.fn().mockRejectedValue(error)
    const result = await loadWithLibraryBootstrap(load, { isCancelled: () => false, sleep: noSleep })
    expect(result).toEqual({ ok: false, error })
    expect(load).toHaveBeenCalledTimes(LIBRARY_BOOTSTRAP_MAX_ATTEMPTS)
  })

  it('stops early when cancelled instead of exhausting retries', async () => {
    let cancelled = false
    const load = vi.fn().mockImplementation(() => {
      cancelled = true
      return Promise.reject(new Error('boom'))
    })
    const result = await loadWithLibraryBootstrap(load, { isCancelled: () => cancelled, sleep: noSleep })
    expect(result.ok).toBe(false)
    expect(load).toHaveBeenCalledTimes(1)
  })
})
