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

  it.each([true, false])('keeps final group ratios after previous exclusions (repeat: %s)', (allowRepeat) => {
    const result = generate({ count: 1, allowRepeat, seed: 'group-exclusion',
      weightMode: 'groupRatio', groupRatios: { 1: 1, 2: 1 }, excludePrevious: true,
    }, [candidate(1, 1), candidate(2, 1), { ...candidate(3, 1), groupId: 2 }], { selectedItemIds: [1] })

    expect(result.meta.selectionPoolSnapshot.items.map((item) => item.effectiveWeight)).toEqual([1, 1])
    expect(result.diagnostics.previousExcludedCount).toBe(1)
  })

  it('keeps final group ratios after cooldown and excludes empty groups', () => {
    const result = generate({ count: 2, allowRepeat: false, seed: 'group-cooldown',
      weightMode: 'groupRatio', groupRatios: { 1: 2, 2: 1, 3: 4 },
      fairness: { enabled: true, mode: 'cooldown', cooldownRounds: 1 },
    }, [candidate(1, 1), candidate(2, 1), { ...candidate(3, 1), groupId: 2 }, { ...candidate(4, 1), groupId: 3 }],
    { selectedItemIds: [1, 4] })

    expect(result.meta.selectionPoolSnapshot.items.map((item) => [item.groupId, item.effectiveWeight])).toEqual([[1, 2], [2, 1]])
    expect(result.itemIds.sort()).toEqual([2, 3])
    expect(result.diagnostics.fairnessExcludedCount).toBe(2)
  })

  it('preserves within-group fairness while keeping final group ratios', () => {
    const result = generate({ count: 1, allowRepeat: true, seed: 'group-fairness',
      weightMode: 'groupRatio', groupRatios: { 1: 2, 2: 1 },
      fairness: { enabled: true, mode: 'balanced', recentPenalty: 0.5, pityAfterMisses: 1, longMissedBoost: 1, maxBoost: 3 },
    }, [candidate(1, 1), candidate(2, 1), { ...candidate(3, 1), groupId: 2 }],
    { selectedItemIds: [2], statsByItemId: { 1: { missRounds: 2 } } })
    const [boosted, recent, otherGroup] = result.meta.selectionPoolSnapshot.items

    expect(boosted.effectiveWeight + recent.effectiveWeight).toBeCloseTo(2, 12)
    expect(boosted.effectiveWeight / recent.effectiveWeight).toBeCloseTo(6, 12)
    expect(otherGroup.effectiveWeight).toBe(1)
    expect([boosted.fairnessMultiplier, recent.fairnessMultiplier]).toEqual([3, 0.5])
  })

  it('keeps final group ratios after cross-group unique keys retain their representative group', () => {
    const result = generate({ count: 2, allowRepeat: false, seed: 'group-unique',
      weightMode: 'groupRatio', groupRatios: { 1: 1, 2: 1 },
    }, [candidate(1, 1, 'shared'), { ...candidate(2, 1, 'shared'), groupId: 2 }, { ...candidate(3, 1), groupId: 2 }])

    expect(result.meta.selectionPoolSnapshot.items.map((item) => [item.id, item.groupId, item.effectiveWeight])).toEqual([[1, 1, 1], [3, 2, 1]])
    expect(result.itemIds.sort()).toEqual([1, 3])
  })

  it('distinguishes changed tiny effective weights in the recorded pool fingerprint', () => {
    const rule = { count: 1, allowRepeat: true, seed: 'tiny-weight-fingerprint',
      weightMode: 'groupRatio', groupRatios: { 1: 0.001 } }
    const first = generate(rule, [candidate(1, 1_000_000), candidate(2, 0.001)])
    const changed = generate(rule, [candidate(1, 1_000_000), candidate(2, 0.002)])
    expect(first.meta.poolSnapshot.items[1].effectiveWeight).not.toBe(changed.meta.poolSnapshot.items[1].effectiveWeight)
    expect(first.meta.poolHash).not.toBe(changed.meta.poolHash)
    expect(generate(rule, [candidate(1, 1_000_000), candidate(2, 0.001)]).meta.poolHash).toBe(first.meta.poolHash)
    expect(generateClient(rule, [candidate(1, 1_000_000), candidate(2, 0.001)]).meta.poolHash)
      .toBe(generateServer(rule, [candidate(1, 1_000_000), candidate(2, 0.001)]).meta.poolHash)
  })

  it('keeps candidate field boundaries distinct in the pool fingerprint', () => {
    const rule = { count: 1, allowRepeat: true, seed: 'pool-fingerprint-fields' }
    const first = generate(rule, [{ ...candidate('a|2', 1, 'c'), groupId: 3 }])
    const changed = generate(rule, [{ ...candidate('a', 1, '3|c'), groupId: 2 }])
    expect(first.meta.poolHash).not.toBe(changed.meta.poolHash)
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