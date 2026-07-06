import { describe, expect, it } from 'vitest'
import {
  generateRandomSelection,
  inspectRandomSelectionPool,
  normalizeRandomWeight,
  seededShuffle,
  shuffleWithRandom,
  type RandomCandidate,
} from './randomEngine'
import { normalizedWeight } from './modules/appSupport'
import { RANDOM_ENGINE_FIXTURES } from './randomFixtures'

type TestItem = {
  id: number
  groupId: number
  value: string
  weight: number
  enabled?: boolean
}

const candidates: RandomCandidate<TestItem>[] = [
  material(1, 1, 'A', 1),
  material(2, 1, 'B', 3),
  material(3, 2, 'C', 2),
]

// 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
describe('random engine', () => {
  it.each(RANDOM_ENGINE_FIXTURES)('matches random fixture: $name', (fixture) => {
    const result = generateRandomSelection(fixture.rule, fixture.candidates, fixture.previous)

    if (fixture.expectedItemIds) {
      expect(result.itemIds).toEqual(fixture.expectedItemIds)
    }
    if (fixture.expectedDiagnostics) {
      expect(result.diagnostics).toMatchObject(fixture.expectedDiagnostics)
    }
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('generates repeatable selections with a fixed seed', () => {
    const rule = { count: 3, allowRepeat: true, seed: 'same' }

    expect(generateRandomSelection(rule, candidates).itemIds).toEqual(
      generateRandomSelection(rule, candidates).itemIds,
    )
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('filters previous item ids before selection', () => {
    const result = generateRandomSelection(
      { count: 1, allowRepeat: false, seed: 'exclude', excludePrevious: true },
      candidates,
      { selectedItemIds: [1, 2] },
    )

    expect(result.itemIds).toEqual([3])
    expect(result.diagnostics.previousExcludedCount).toBe(2)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('filters previous unique keys when configured', () => {
    const result = generateRandomSelection(
      {
        count: 1,
        allowRepeat: false,
        seed: 'exclude-key',
        excludePrevious: true,
        excludeScope: 'uniqueKey',
      },
      [
        { ...material(1, 1, 'A', 1), uniqueKey: 'same' },
        { ...material(2, 1, 'B', 1), uniqueKey: 'next' },
      ],
      { selectedUniqueKeys: ['same'] },
    )

    expect(result.itemIds).toEqual([2])
    expect(result.diagnostics.previousExcludedCount).toBe(1)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('filters candidates by tag, type and group before selection', () => {
    const scopedCandidates: RandomCandidate<TestItem>[] = [
      { ...material(1, 1, 'A', 1), tags: ['vip'], itemType: 'image' },
      { ...material(2, 2, 'B', 1), tags: ['vip'], itemType: 'text' },
      { ...material(3, 2, 'C', 1), tags: ['vip'], itemType: 'image' },
      { ...material(4, 2, 'D', 1), tags: ['other'], itemType: 'image' },
    ]
    const rule = {
      count: 1,
      allowRepeat: false,
      seed: 'filtered',
      filters: { tags: ['vip'], itemTypes: ['image'], groupIds: [2] },
    }
    const pool = inspectRandomSelectionPool(rule, scopedCandidates)
    const result = generateRandomSelection(rule, scopedCandidates)

    expect(pool.candidateCount).toBe(1)
    expect(result.itemIds).toEqual([3])
    expect(result.diagnostics.filterExcludedCount).toBe(3)
    expect(result.meta.filters).toEqual({ tags: ['vip'], itemTypes: ['image'], groupIds: [2] })
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps equal mode available when source weights are zero', () => {
    const result = generateRandomSelection(
      { count: 2, allowRepeat: false, seed: 'equal', weightMode: 'equal' },
      [material(1, 1, 'A', 0), material(2, 1, 'B', 0)],
    )

    expect(result.itemIds.sort()).toEqual([1, 2])
    expect(result.diagnostics.zeroWeightCount).toBe(0)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('normalizes group ratios by group before applying ratios', () => {
    const result = inspectRandomSelectionPool(
      {
        count: 1,
        allowRepeat: true,
        weightMode: 'groupRatio',
        groupRatios: { 1: 2, 2: 1 },
      },
      candidates,
    )

    expect(result.candidateCount).toBe(3)
    expect(result.poolHash).toMatch(/^[0-9a-f]{8}$/)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps duplicate unique keys unique in no-repeat mode', () => {
    const result = generateRandomSelection(
      { count: 1, allowRepeat: false, seed: 'unique' },
      [
        { ...material(1, 1, 'same', 1), uniqueKey: 'same' },
        { ...material(2, 1, 'same copy', 4), uniqueKey: 'same' },
      ],
    )

    expect(result.diagnostics.uniqueCandidateCount).toBe(1)
    expect(result.selections).toHaveLength(1)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('exposes the actual no-repeat selection pool after unique key aggregation', () => {
    const result = inspectRandomSelectionPool(
      { count: 1, allowRepeat: false },
      [
        { ...material(1, 1, 'same', 1), uniqueKey: 'same' },
        { ...material(2, 1, 'same copy', 4), uniqueKey: 'same' },
      ],
    )

    expect(result.poolSnapshot.sampleSize).toBe(2)
    expect(result.selectionPoolSnapshot.sampleSize).toBe(1)
    expect(result.selectionPoolSnapshot.totalEffectiveWeight).toBe(5)
    expect(result.selectionPoolSnapshot.items[0]).toMatchObject({
      id: 1,
      uniqueKey: 'same',
      effectiveWeight: 5,
    })
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('applies fairness cooldown as an optional strategy', () => {
    const result = generateRandomSelection(
      {
        count: 1,
        allowRepeat: false,
        seed: 'fair',
        fairness: { enabled: true, mode: 'cooldown', cooldownRounds: 1 },
      },
      candidates,
      { selectedItemIds: [2] },
    )

    expect(result.itemIds).not.toContain(2)
    expect(result.diagnostics.fairnessExcludedCount).toBe(1)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('applies fairness cooldown to previous unique keys', () => {
    const result = generateRandomSelection(
      {
        count: 1,
        allowRepeat: false,
        seed: 'fair-key',
        fairness: { enabled: true, mode: 'cooldown', cooldownRounds: 1 },
      },
      [
        { ...material(1, 1, 'A', 1), uniqueKey: 'same' },
        { ...material(2, 1, 'B', 1), uniqueKey: 'next' },
      ],
      { selectedUniqueKeys: ['same'] },
    )

    expect(result.itemIds).toEqual([2])
    expect(result.diagnostics.fairnessExcludedCount).toBe(1)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('applies balanced fairness as recent decay instead of hard cooldown', () => {
    const result = inspectRandomSelectionPool(
      {
        count: 1,
        allowRepeat: false,
        fairness: {
          enabled: true,
          mode: 'balanced',
          cooldownRounds: 1,
          recentPenalty: 0.25,
        },
      },
      candidates,
      { selectedItemIds: [2] },
    )
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const recentItem = result.poolSnapshot.items.find((item) => item.id === 2)

    expect(result.diagnostics.fairnessExcludedCount).toBe(0)
    expect(recentItem?.fairnessMultiplier).toBe(0.75)
    expect(recentItem?.effectiveWeight).toBe(2.25)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('boosts long-missed candidates in pity mode', () => {
    const result = generateRandomSelection(
      {
        count: 1,
        allowRepeat: false,
        seed: 'pity',
        fairness: {
          enabled: true,
          mode: 'pity',
          pityAfterMisses: 3,
          longMissedBoost: 0.5,
          maxBoost: 2,
        },
      },
      [material(1, 1, 'A', 1)],
      { statsByItemId: { 1: { missRounds: 4 } } },
    )

    expect(result.selections[0].fairnessMultiplier).toBe(2)
    expect(result.selections[0].effectiveWeight).toBe(2)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('falls back to safe modes for invalid runtime rule values', () => {
    const result = generateRandomSelection(
      {
        count: 1,
        allowRepeat: false,
        weightMode: 'broken',
        excludePrevious: true,
        excludeScope: 'broken',
        fairness: { enabled: true, mode: 'broken' },
        engine: 'broken',
      } as never,
      candidates,
      { selectedItemIds: [1] },
    )

    expect(result.meta.weightMode).toBe('item')
    expect(result.meta.excludeScope).toBe('itemId')
    expect(result.meta.fairnessMode).toBe('off')
    expect(result.meta.engine).toBe('client')
    expect(result.itemIds).not.toContain(1)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('normalizes non-string candidate values before filtering', () => {
    const result = generateRandomSelection(
      { count: 1, allowRepeat: false, seed: 'runtime-value' },
      [
        {
          ...material(1, 1, 'A', 1),
          value: 123,
          uniqueKey: null,
        },
      ] as unknown as RandomCandidate<TestItem>[],
    )

    expect(result.values).toEqual(['123'])
    expect(result.selections[0].uniqueKey).toBe('1:123')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('uses safe defaults for missing rule and malformed previous state', () => {
    const result = generateRandomSelection(
      null as never,
      candidates,
      { selectedItemIds: 1, selectedUniqueKeys: { broken: true } } as never,
    )

    expect(result.selections).toHaveLength(1)
    expect(result.meta.weightMode).toBe('item')
    expect(result.diagnostics.inputCount).toBe(candidates.length)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('skips malformed candidates and ignores malformed group ratios', () => {
    const brokenText = {
      // 中文注释：是什么：toString 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toString 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      toString() {
        throw new Error('cannot stringify')
      },
    }
    const result = inspectRandomSelectionPool(
      {
        count: 1,
        allowRepeat: false,
        weightMode: 'groupRatio',
        groupRatios: 'broken',
      } as never,
      [null, { ...material(4, 1, 'broken', 1), value: brokenText }, ...candidates] as never,
    )

    expect(result.diagnostics.inputCount).toBe(candidates.length + 2)
    expect(result.diagnostics.emptyValueCount).toBe(2)
    expect(result.candidateCount).toBe(candidates.length)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('normalizes runtime group ids before exposing selections', () => {
    const result = generateRandomSelection(
      { count: 1, allowRepeat: false, seed: 'symbol-group', weightMode: 'groupRatio', groupRatios: { 1: 0 } },
      [{
        id: Symbol('runtime-id'),
        groupId: Symbol('runtime-group'),
        value: 'D',
        weight: 1,
        enabled: true,
        uniqueKey: null,
        item: {} as TestItem,
      }] as never,
    )

    expect(result.itemIds).toEqual(['Symbol(runtime-id)'])
    expect(result.selections[0].groupId).toBeNull()
    expect(result.selections[0].uniqueKey).toBe('Symbol(runtime-group):D')
    expect(result.meta.poolSnapshot.items[0].groupId).toBeNull()
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('bounds extreme material weights before they enter random pools', () => {
    expect(normalizedWeight(Number.MAX_SAFE_INTEGER)).toBe(1_000_000)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps extreme engine weights and repeat counts bounded', () => {
    const pool = inspectRandomSelectionPool(
      {
        count: Number.MAX_SAFE_INTEGER,
        allowRepeat: true,
        fairness: { enabled: true, mode: 'pity', maxBoost: Number.MAX_VALUE, pityAfterMisses: 1 },
      },
      [material(1, 1, 'A', Number.MAX_VALUE)],
      { statsByItemId: { 1: { missRounds: Number.MAX_SAFE_INTEGER } } },
    )
    const repeated = generateRandomSelection(
      { count: Number.MAX_SAFE_INTEGER, allowRepeat: true, seed: 'bounded-count' },
      [material(1, 1, 'A', 1)],
    )

    expect(Number.isFinite(pool.poolSnapshot.totalEffectiveWeight)).toBe(true)
    expect(pool.poolSnapshot.totalEffectiveWeight).toBeGreaterThan(0)
    expect(repeated.selections).toHaveLength(10_000)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('uses defaults for runtime numeric fields that cannot be converted', () => {
    const result = generateRandomSelection(
      {
        count: Symbol('count'),
        allowRepeat: true,
        seed: 'unsafe-number-fields',
        fairness: {
          enabled: true,
          mode: 'balanced',
          cooldownRounds: Symbol('cooldown'),
          recentPenalty: Symbol('penalty'),
          longMissedBoost: Symbol('missed'),
          maxBoost: Symbol('max'),
          pityAfterMisses: Symbol('pity'),
        },
      } as never,
      [material(1, 1, 'A', 1)],
    )

    expect(normalizeRandomWeight(Symbol('weight') as never)).toBe(0)
    expect(result.selections).toHaveLength(1)
    expect(result.meta.fairnessMode).toBe('balanced')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('normalizes runtime seed and invalid shuffle random values', () => {
    const result = generateRandomSelection(
      { count: 1, allowRepeat: false, seed: 123 } as never,
      candidates,
    )

    expect(result.meta.seed).toBe('123')
    // 中文注释：是什么：shuffleWithRandom 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 shuffleWithRandom 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(shuffleWithRandom(null as never, () => 0)).toEqual([])
    expect(seededShuffle(null as never, 'shuffle')).toEqual([])
    // 中文注释：是什么：shuffleWithRandom 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 shuffleWithRandom 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(shuffleWithRandom([1, 2, 3], () => {
      throw new Error('rng failed')
    })).toEqual([2, 3, 1])
    // 中文注释：是什么：shuffleWithRandom 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 shuffleWithRandom 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(shuffleWithRandom([1, 2, 3], () => 1)).toEqual([1, 2, 3])
    // 中文注释：是什么：shuffleWithRandom 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 shuffleWithRandom 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(shuffleWithRandom([1, 2, 3], () => Number.NaN)).toEqual([2, 3, 1])
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('uses seeded Fisher-Yates shuffle for deterministic document reorder', () => {
    expect(seededShuffle([1, 2, 3, 4, 5], 'shuffle')).toEqual(
      seededShuffle([1, 2, 3, 4, 5], 'shuffle'),
    )
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('bounds unsafe random pool snapshot limits', () => {
    const pool = inspectRandomSelectionPool(
      { count: 1, allowRepeat: false },
      candidates,
      {},
      Symbol('bad-limit') as never,
    )
    const capped = inspectRandomSelectionPool(
      { count: 1, allowRepeat: false },
      candidates,
      {},
      Number.MAX_SAFE_INTEGER,
    )

    expect(pool.poolSnapshot.sampleSize).toBe(candidates.length)
    expect(capped.poolSnapshot.sampleSize).toBe(candidates.length)
  })
})

// 中文注释：是什么：material 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 material 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function material(
  id: number,
  groupId: number,
  value: string,
  weight: number,
): RandomCandidate<TestItem> {
  const item = { id, groupId, value, weight, enabled: true }
  return {
    id,
    groupId,
    value,
    weight,
    enabled: true,
    uniqueKey: value,
    item,
  }
}
