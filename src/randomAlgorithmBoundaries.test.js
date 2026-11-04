import { describe, expect, it } from 'vitest'
import { generateRandomSelection as generateClient } from './randomEngine'
import { generateRandomSelection as generateServer } from '../server/random-engine.mjs'

const candidate = (id, weight, uniqueKey = String(id)) => ({ id, groupId: 1, value: `素材${id}`, weight, uniqueKey })

describe.each([['browser', generateClient], ['server', generateServer]])('%s sampling probability snapshots', (_, generate) => {
  it('preserves fairness boosts above the input weight limit', () => {
    const result = generate({ count: 10_000, allowRepeat: true, seed: 'weight-cap-regression',
      fairness: { enabled: true, mode: 'pity', pityAfterMisses: 1, longMissedBoost: 1, maxBoost: 4 },
    }, [candidate(1, 1_000_000), candidate(2, 1_000_000)], { statsByItemId: { 1: { missRounds: 3 } } })
    expect(result.meta.poolSnapshot.items.map((item) => item.effectiveWeight)).toEqual([4_000_000, 1_000_000])
    expect(result.meta.poolSnapshot.totalEffectiveWeight).toBe(5_000_000)
    const rate = result.itemIds.filter((id) => id === 1).length / result.itemIds.length
    expect(rate).toBeGreaterThan(0.78)
    expect(rate).toBeLessThan(0.82)
  })

  it('preserves the combined weight of duplicate content in no-repeat sampling', () => {
    const result = generate({ count: 2, allowRepeat: false, seed: 'duplicate-cap-regression' }, [
      candidate(1, 800_000, 'same'), candidate(2, 800_000, 'same'), candidate(3, 1_000_000),
    ])
    expect(result.meta.poolSnapshot.totalEffectiveWeight).toBe(2_600_000)
    expect(result.meta.selectionPoolSnapshot.items.map((item) => item.effectiveWeight)).toEqual([1_000_000, 1_600_000])
    expect(result.meta.selectionPoolSnapshot.totalEffectiveWeight).toBe(2_600_000)
  })

  it('keeps no-repeat first-pick probabilities proportional after combining duplicates', () => {
    let hits = 0
    const items = [candidate(1, 800_000, 'same'), candidate(2, 800_000, 'same'), candidate(3, 1_000_000)]
    for (let index = 0; index < 2_000; index += 1) {
      const result = generate({ count: 1, allowRepeat: false, seed: `combined-weight:${index}` }, items)
      if (result.itemIds[0] === 1) hits += 1
    }
    expect(hits / 2_000).toBeGreaterThan(0.58)
    expect(hits / 2_000).toBeLessThan(0.65)
  })

  it.each([
    ['equal', [1 / 3, 1 / 3, 1 / 3]],
    ['item', [0.1, 0.3, 0.6]],
  ])('matches configured %s probabilities over a repeatable sample', (weightMode, rates) => {
    const result = generate({ count: 10_000, allowRepeat: true, seed: `fairness-audit:${weightMode}`, weightMode }, [
      candidate(1, 1), candidate(2, 3), candidate(3, 6),
    ])
    rates.forEach((expected, index) => {
      const rate = result.itemIds.filter((id) => id === index + 1).length / result.itemIds.length
      expect(Math.abs(rate - expected)).toBeLessThan(0.02)
    })
  })

  it('preserves small positive group-ratio weights used by the sampler', () => {
    const result = generate({ count: 1, allowRepeat: true, seed: 'small-weight-regression',
      weightMode: 'groupRatio', groupRatios: { 1: 0.001 },
    }, [candidate(1, 0.001), candidate(2, 1_000_000)])
    const tiny = result.meta.poolSnapshot.items.find((item) => item.id === 1)
    expect(tiny.effectiveWeight).toBeCloseTo(0.001 / 1_000_000.001 * 0.001, 20)
    expect(tiny.effectiveWeight).toBeGreaterThan(0)
  })
})