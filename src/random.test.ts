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

describe('random core', /* 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
  it('aggregates duplicate unique keys by weight', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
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

  it('picks weighted items with a deterministic random source', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    const sampler = createWeightedSampler(
      [
        { value: 'A', weight: 1 },
        { value: 'B', weight: 3 },
      ],
      /* 中文注释：是什么：createWeightedSampler 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 createWeightedSampler 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ () => 0.4,
    )

    expect(sampler.pick().value).toBe('B')
  })

  it('rejects pools without positive weights', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    const sampler = createWeightedSampler([
      { value: 'A', weight: 0 },
      { value: 'B', weight: -1 },
    ])

    expect(/* 中文注释：是什么：expect 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 expect 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ () => sampler.pick()).toThrow('当前随机策略没有可用素材')
  })

  it('creates repeatable random values from the same seed', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    const left = createSeededRandom('stable-seed')
    const right = createSeededRandom('stable-seed')

    expect([left(), left(), left()]).toEqual([right(), right(), right()])
  })

  it('samples without repeat and ignores zero weight items', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    const randomValues = [0.9, 0.8, 0.7]
    const selected = weightedSampleWithoutRepeat(
      [
        { value: 'A', weight: 1 },
        { value: 'B', weight: 1 },
        { value: 'C', weight: 0 },
      ],
      3,
      /* 中文注释：是什么：weightedSampleWithoutRepeat 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 weightedSampleWithoutRepeat 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ () => randomValues.shift() ?? 0.5,
    )

    expect(selected.map(/* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (item) => item.value).sort()).toEqual(['A', 'B'])
  })

  it('normalizes invalid custom random source values', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    expect(safeRandomUnit(/* 中文注释：是什么：safeRandomUnit 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 safeRandomUnit 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ () => {
      throw new Error('rng failed')
    })).toBe(0)
    expect(safeRandomUnit(/* 中文注释：是什么：safeRandomUnit 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 safeRandomUnit 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ () => Number.NaN)).toBe(0)
    expect(safeRandomUnit(/* 中文注释：是什么：safeRandomUnit 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 safeRandomUnit 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ () => -1)).toBe(0)
    expect(safeRandomUnit(/* 中文注释：是什么：safeRandomUnit 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 safeRandomUnit 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ () => 1)).toBeLessThan(1)

    const sampler = createWeightedSampler([
      { value: 'A', weight: 1 },
      { value: 'B', weight: 1 },
    ], /* 中文注释：是什么：createWeightedSampler 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 createWeightedSampler 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ () => Number.POSITIVE_INFINITY)

    expect(sampler.pick().value).toBe('B')
  })

  it('keeps extreme weights finite during sampling', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    const sampler = createWeightedSampler([
      { value: 'A', weight: Number.MAX_VALUE },
      { value: 'B', weight: Number.POSITIVE_INFINITY },
      { value: 'C', weight: 1 },
    ], /* 中文注释：是什么：createWeightedSampler 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 createWeightedSampler 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ () => 0)

    expect(sampler.pick().value).toBe('A')
    expect(weightedSampleWithoutRepeat([
      { value: 'A', weight: Number.MAX_VALUE },
      { value: 'B', weight: Number.POSITIVE_INFINITY },
      { value: 'C', weight: 1 },
    ], 3, /* 中文注释：是什么：weightedSampleWithoutRepeat 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 weightedSampleWithoutRepeat 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ () => 0.5).map(/* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (item) => item.value)).toEqual(['A', 'C'])
  })

  it('keeps dirty runtime values from crashing reusable random helpers', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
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
    ] as never, /* 中文注释：是什么：createWeightedSampler 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 createWeightedSampler 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ () => 0)

    expect(seeded()).toBeGreaterThanOrEqual(0)
    expect(sampler.pick().value).toBe('A')
    expect(weightedSampleWithoutRepeat([
      { value: 'bad', weight: brokenValue },
      { value: 'B', weight: 1 },
    ] as never, 2, /* 中文注释：是什么：weightedSampleWithoutRepeat 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 weightedSampleWithoutRepeat 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ () => 0)).toEqual([{ value: 'B', weight: 1 }])
    expect(weightedSampleWithoutRepeat([{ value: 'D', weight: 1 }], Symbol('count') as never, /* 中文注释：是什么：weightedSampleWithoutRepeat 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 weightedSampleWithoutRepeat 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ () => 0)).toEqual([])
    expect(aggregateWeightedItems([
      null,
      { value: 'bad', weight: brokenValue, uniqueKey: 'same' },
      { value: 'C', weight: 2, uniqueKey: 'same' },
    ] as never)).toEqual([{ value: 'bad', weight: 2, uniqueKey: 'same' }])
  })
})

describe('result formatting', /* 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
  it('formats and parses indexed table output', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    const text = formatResult(['甲', '乙'], 'table', true, '')

    expect(text).toBe('序号\t内容\n1\t甲\n2\t乙')
    expect(parseResultForFullscreen(text, 'table', true)).toEqual(['甲', '乙'])
  })

  it('formats custom templates', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    expect(formatResult(['甲'], 'template', false, '第{序号}条：{内容}')).toBe('第1条：甲')
  })

  it('parses comma output with indexes without splitting code-like text', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    const text = formatResult(['const a = 1', 'path/to/file'], 'comma', true, '')

    expect(parseResultForFullscreen(text, 'comma', true)).toEqual(['const a = 1', 'path/to/file'])
  })

  it('keeps dirty runtime values safe during formatting and parsing', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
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
