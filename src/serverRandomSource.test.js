import { beforeEach, describe, expect, it, vi } from 'vitest'
import { randomFillSync } from 'node:crypto'

vi.mock('node:crypto', async (importOriginal) => ({
  ...await importOriginal(),
  randomFillSync: vi.fn(),
}))

beforeEach(() => {
  vi.resetModules()
  vi.mocked(randomFillSync).mockReset()
})

describe('server cryptographic random source', () => {
  it.each([true, false])('propagates entropy failures (repeat=%s)', async (allowRepeat) => {
    vi.mocked(randomFillSync).mockImplementation(() => { throw new Error('entropy unavailable') })
    const { generateRandomSelection } = await import('../server/random-engine.mjs')
    expect(() => generateRandomSelection({ count: 1, allowRepeat }, [
      { id: 1, value: 'A', weight: 1 }, { id: 2, value: 'B', weight: 1 },
    ])).toThrow('entropy unavailable')
  })

  it('uses the low bits of a 53-bit draw when selecting very small weights', async () => {
    vi.mocked(randomFillSync).mockImplementation((buffer) => {
      buffer.fill(0)
      for (let index = 1; index < buffer.length; index += 2) buffer[index] = 1
      return buffer
    })
    const { generateRandomSelection } = await import('../server/random-engine.mjs')
    const result = generateRandomSelection({ count: 1, allowRepeat: true, weightMode: 'groupRatio', groupRatios: { 1: 0.001, 2: 1_000_000 } }, [
      { id: 1, groupId: 1, value: 'tiny', weight: 0.001 },
      { id: 2, groupId: 1, value: 'small', weight: 1_000_000 },
      { id: 3, groupId: 2, value: 'large', weight: 1 },
    ])
    expect(result.itemIds).toEqual([2])
    expect(result.meta.rng).toBe('crypto')
  })
})