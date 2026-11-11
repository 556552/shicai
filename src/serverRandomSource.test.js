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

  // 独立用 Python Fraction.from_float 化为共同单位 2^-92：
  // tiny 占 4951760152189761 票，small 占 4951760152189761065320448 票。
  // 相邻票仅末位不同；覆盖 < 2^-53 的 tiny 概率和跨 32 位字边界取熵。
  it.each([
    ['0000000000000011979980e25b40', 1],
    ['0000000000000011979980e25b41', 2],
    ['00000004189374bc6a7f00e25b40', 2],
    ['00000004189374bc6a7f00e25b41', 3],
  ])('uses the complete entropy ticket %s at exact weight boundaries', async (ticketHex, expectedId) => {
    vi.mocked(randomFillSync).mockImplementation((buffer) => {
      buffer.fill(0)
      for (let offset = 0; offset < ticketHex.length; offset += 8) {
        buffer[offset / 8] = Number.parseInt(ticketHex.slice(offset, offset + 8).padEnd(8, '0'), 16)
      }
      return buffer
    })
    const { generateRandomSelection } = await import('../server/random-engine.mjs')
    const result = generateRandomSelection({ count: 1, allowRepeat: true, weightMode: 'groupRatio', groupRatios: { 1: 0.001, 2: 1_000_000 } }, [
      { id: 1, groupId: 1, value: 'tiny', weight: 0.001 },
      { id: 2, groupId: 1, value: 'small', weight: 1_000_000 },
      { id: 3, groupId: 2, value: 'large', weight: 1 },
    ])
    expect(result.meta.poolSnapshot.items.map(item => item.effectiveWeight)).toEqual([9.99999999e-13, 0.000999999999, 1_000_000])
    expect(result.itemIds).toEqual([expectedId])
    expect(result.meta.rng).toBe('crypto')
    expect(randomFillSync).toHaveBeenCalledOnce()
  })
})