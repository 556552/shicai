import { describe, expect, it } from 'vitest'
import {
  aggregateWeightedItems,
  createSeededRandom,
  createWeightedSampler,
  formatResult,
  parseResultForFullscreen,
  safeRandomUnit,
  weightedSampleWithoutRepeat,
} from './random'
import browserMaterialHelpers from '../server/runtime/material-helpers.mjs?raw'
import tauriLibSource from '../src-tauri/src/lib.rs?raw'

// 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
describe('random core', () => {
  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('aggregates duplicate unique keys by weight', () => {
    const items = aggregateWeightedItems([
      { value: 'A', weight: 1, uniqueKey: 'same' },
      { value: 'A copy', weight: 2, uniqueKey: 'same' },
      { value: 'B', weight: 4, uniqueKey: 'b' },
    ])

    expect(items).toEqual([
      { value: 'A', weight: 3, uniqueKey: 'same' },
      { value: 'B', weight: 4, uniqueKey: 'b' },
    ])
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('picks weighted items with a deterministic random source', () => {
    const sampler = createWeightedSampler(
      [
        { value: 'A', weight: 1 },
        { value: 'B', weight: 3 },
      ],
      // 中文注释：是什么：createWeightedSampler 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 createWeightedSampler 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      () => 0.4,
    )

    expect(sampler.pick().value).toBe('B')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('rejects pools without positive weights', () => {
    const sampler = createWeightedSampler([
      { value: 'A', weight: 0 },
      { value: 'B', weight: -1 },
    ])

    // 中文注释：是什么：expect 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 expect 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(() => sampler.pick()).toThrow('当前随机策略没有可用素材')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('creates repeatable random values from the same seed', () => {
    const left = createSeededRandom('stable-seed')
    const right = createSeededRandom('stable-seed')

    expect([left(), left(), left()]).toEqual([right(), right(), right()])
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('samples without repeat and ignores zero weight items', () => {
    const randomValues = [0.9, 0.8, 0.7]
    const selected = weightedSampleWithoutRepeat(
      [
        { value: 'A', weight: 1 },
        { value: 'B', weight: 1 },
        { value: 'C', weight: 0 },
      ],
      3,
      // 中文注释：是什么：weightedSampleWithoutRepeat 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 weightedSampleWithoutRepeat 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      () => randomValues.shift() ?? 0.5,
    )

    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(selected.map((item) => item.value).sort()).toEqual(['A', 'B'])
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('normalizes invalid custom random source values', () => {
    // 中文注释：是什么：safeRandomUnit 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 safeRandomUnit 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(safeRandomUnit(() => {
      throw new Error('rng failed')
    })).toBe(0)
    // 中文注释：是什么：safeRandomUnit 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 safeRandomUnit 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(safeRandomUnit(() => Number.NaN)).toBe(0)
    // 中文注释：是什么：safeRandomUnit 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 safeRandomUnit 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(safeRandomUnit(() => -1)).toBe(0)
    // 中文注释：是什么：safeRandomUnit 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 safeRandomUnit 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(safeRandomUnit(() => 1)).toBeLessThan(1)

    const sampler = createWeightedSampler([
      { value: 'A', weight: 1 },
      { value: 'B', weight: 1 },
    // 中文注释：是什么：createWeightedSampler 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 createWeightedSampler 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ], () => Number.POSITIVE_INFINITY)

    expect(sampler.pick().value).toBe('B')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps extreme weights finite during sampling', () => {
    const sampler = createWeightedSampler([
      { value: 'A', weight: Number.MAX_VALUE },
      { value: 'B', weight: Number.POSITIVE_INFINITY },
      { value: 'C', weight: 1 },
    // 中文注释：是什么：createWeightedSampler 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 createWeightedSampler 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ], () => 0)

    expect(sampler.pick().value).toBe('A')
    expect(weightedSampleWithoutRepeat([
      { value: 'A', weight: Number.MAX_VALUE },
      { value: 'B', weight: Number.POSITIVE_INFINITY },
      { value: 'C', weight: 1 },
    // 中文注释：是什么：weightedSampleWithoutRepeat 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 weightedSampleWithoutRepeat 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ], 3, () => 0.5).map((item) => item.value)).toEqual(['A', 'C'])
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps dirty runtime values from crashing reusable random helpers', () => {
    const brokenValue = {
      // 中文注释：是什么：toString 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toString 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      toString() {
        throw new Error('cannot stringify')
      },
    }
    const seeded = createSeededRandom(brokenValue as never)
    const sampler = createWeightedSampler([
      null,
      { value: 'bad', weight: Symbol('bad-weight') },
      { value: 'A', weight: 1 },
    // 中文注释：是什么：createWeightedSampler 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 createWeightedSampler 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ] as never, () => 0)

    expect(seeded()).toBeGreaterThanOrEqual(0)
    expect(sampler.pick().value).toBe('A')
    expect(weightedSampleWithoutRepeat([
      { value: 'bad', weight: brokenValue },
      { value: 'B', weight: 1 },
    // 中文注释：是什么：weightedSampleWithoutRepeat 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 weightedSampleWithoutRepeat 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ] as never, 2, () => 0)).toEqual([{ value: 'B', weight: 1 }])
    // 中文注释：是什么：weightedSampleWithoutRepeat 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 weightedSampleWithoutRepeat 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    expect(weightedSampleWithoutRepeat([{ value: 'D', weight: 1 }], Symbol('count') as never, () => 0)).toEqual([])
    expect(aggregateWeightedItems([
      null,
      { value: 'bad', weight: brokenValue, uniqueKey: 'same' },
      { value: 'C', weight: 2, uniqueKey: 'same' },
    ] as never)).toEqual([{ value: 'bad', weight: 2, uniqueKey: 'same' }])
  })
})

// 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
describe('result formatting', () => {
  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('formats and parses indexed table output', () => {
    const text = formatResult(['甲', '乙'], 'table', true, '')

    expect(text).toBe('序号\t内容\n1\t甲\n2\t乙')
    expect(parseResultForFullscreen(text, 'table', true)).toEqual(['甲', '乙'])
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('formats custom templates', () => {
    expect(formatResult(['甲'], 'template', false, '第{序号}条：{内容}')).toBe('第1条：甲')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('parses comma output with indexes without splitting code-like text', () => {
    const text = formatResult(['const a = 1', 'path/to/file'], 'comma', true, '')

    expect(parseResultForFullscreen(text, 'comma', true)).toEqual(['const a = 1', 'path/to/file'])
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps dirty runtime values safe during formatting and parsing', () => {
    const brokenValue = {
      // 中文注释：是什么：toString 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toString 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      toString() {
        throw new Error('cannot stringify')
      },
    }

    expect(formatResult(['甲', brokenValue] as never, 'template', false, brokenValue as never)).toBe('1. 甲\n2. ')
    expect(parseResultForFullscreen(brokenValue as never, 'lines', true)).toEqual([])
  })
})

describe('browser random candidate SQL', () => {
  it('avoids full-table random sorting for large material pools', () => {
    expect(browserMaterialHelpers).toContain('async function loadRandomCandidateItems')
    expect(browserMaterialHelpers).toContain('randomCandidatePivot(minId, maxId, options.seed')
    expect(browserMaterialHelpers).toContain('Math.random() * span')
    expect(browserMaterialHelpers).toContain('id >= ?')
    expect(browserMaterialHelpers).toContain('id < ?')
    expect(browserMaterialHelpers).not.toContain('ORDER BY RAND')
    expect(tauriLibSource).toContain('random_candidate_pivot')
    expect(tauriLibSource).not.toContain('ORDER BY RAND')
  })
})
