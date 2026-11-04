import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('cryptographic random source', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('stops selection when cryptographic entropy is unavailable', async () => {
    vi.stubGlobal('crypto', undefined)
    const fallback = vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const { randomFloat, weightedPick, weightedSampleWithoutRepeat } = await import('./random')
    const items = [{ value: 'A', weight: 1 }, { value: 'B', weight: 1 }]

    expect(() => randomFloat()).toThrow('安全随机源不可用')
    expect(() => weightedPick(items)).toThrow('安全随机源不可用')
    expect(() => weightedSampleWithoutRepeat(items, 1)).toThrow('安全随机源不可用')
    expect(fallback).not.toHaveBeenCalled()
  })

  it('propagates cryptographic failures instead of choosing a deterministic item', async () => {
    vi.stubGlobal('crypto', {
      getRandomValues: vi.fn(() => { throw new Error('entropy unavailable') }),
    })
    const fallback = vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const { weightedPick } = await import('./random')

    expect(() => weightedPick([{ value: 'A', weight: 1 }])).toThrow('entropy unavailable')
    expect(fallback).not.toHaveBeenCalled()
  })

  it('keeps explicit seeded sampling reproducible without the cryptographic source', async () => {
    vi.stubGlobal('crypto', undefined)
    const { createSeededRandom, weightedSampleWithoutRepeat } = await import('./random')
    const items = [{ value: 'A', weight: 1 }, { value: 'B', weight: 1 }]

    expect(weightedSampleWithoutRepeat(items, 2, createSeededRandom('replay'))).toEqual(
      weightedSampleWithoutRepeat(items, 2, createSeededRandom('replay')),
    )
  })

  it('produces all 53 random bits while keeping the upper endpoint below one', async () => {
    const getRandomValues = vi.fn((buffer: Uint32Array) => {
      buffer.fill(0)
      buffer[3] = 1
      buffer[4] = 0xffffffff
      buffer[5] = 0xffffffff
      return buffer
    })
    vi.stubGlobal('crypto', { getRandomValues })
    const { randomFloat } = await import('./random')

    expect(randomFloat()).toBe(0)
    expect(randomFloat()).toBe(1 / 0x20000000000000)
    expect(randomFloat()).toBe(1 - 1 / 0x20000000000000)
    expect(getRandomValues).toHaveBeenCalledTimes(1)
  })

  it('refills the bounded buffer after consuming two words per float', async () => {
    const getRandomValues = vi.fn((buffer: Uint32Array) => buffer.fill(0))
    vi.stubGlobal('crypto', { getRandomValues })
    const { randomFloat } = await import('./random')

    randomFloat()
    const bufferLength = getRandomValues.mock.calls[0][0].length
    for (let index = 1; index < bufferLength / 2; index += 1) randomFloat()
    expect(getRandomValues).toHaveBeenCalledTimes(1)
    randomFloat()
    expect(getRandomValues).toHaveBeenCalledTimes(2)
  })

  it('does not hide a replaced or removed source behind cached entropy', async () => {
    const crypto = { getRandomValues: vi.fn((buffer: Uint32Array) => buffer.fill(0)) }
    vi.stubGlobal('crypto', crypto)
    const { randomFloat } = await import('./random')
    expect(randomFloat()).toBe(0)

    crypto.getRandomValues = vi.fn(() => { throw new Error('replacement unavailable') })
    expect(() => randomFloat()).toThrow('replacement unavailable')
    vi.stubGlobal('crypto', undefined)
    expect(() => randomFloat()).toThrow('安全随机源不可用')
  })
})