import { describe, expect, it } from 'vitest'
import { generateRandomSelection as generateClient } from './randomEngine'
import { generateRandomSelection as generateServer } from '../server/random-engine.mjs'

const candidate = (id, weight, uniqueKey = String(id)) => ({ id, groupId: 1, value: `素材${id}`, weight, uniqueKey })

describe.each([['browser', generateClient], ['server', generateServer]])('%s sampling probability snapshots', (_, generate) => {
  it('reports the saturated sampling weights after fairness boosting without changing seeded output', () => {
    const result = generate({ count: 10_000, allowRepeat: true, seed: 'weight-cap-regression',
      fairness: { enabled: true, mode: 'pity', pityAfterMisses: 1, longMissedBoost: 1, maxBoost: 4 },
    }, [candidate(1, 1_000_000), candidate(2, 1_000_000)], { statsByItemId: { 1: { missRounds: 3 } } })
    expect(result.meta.poolSnapshot.items.map((item) => item.effectiveWeight)).toEqual([1_000_000, 1_000_000])
    expect(result.meta.poolSnapshot.totalEffectiveWeight).toBe(2_000_000)
    const rate = result.itemIds.filter((id) => id === 1).length / result.itemIds.length
    expect(rate).toBeGreaterThan(0.48)
    expect(rate).toBeLessThan(0.52)
  })

  it('caps each aggregated unique key exactly where no-repeat sampling caps it', () => {
    const result = generate({ count: 2, allowRepeat: false, seed: 'duplicate-cap-regression' }, [
      candidate(1, 800_000, 'same'), candidate(2, 800_000, 'same'), candidate(3, 1_000_000),
    ])
    expect(result.meta.poolSnapshot.totalEffectiveWeight).toBe(2_600_000)
    expect(result.meta.selectionPoolSnapshot.items.map((item) => item.effectiveWeight)).toEqual([1_000_000, 1_000_000])
    expect(result.meta.selectionPoolSnapshot.totalEffectiveWeight).toBe(2_000_000)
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