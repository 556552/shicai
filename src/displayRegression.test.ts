import { describe, expect, it } from 'vitest'
import {
  buildDisplayItem,
  compareDisplayAlgorithms,
  displayCopyText,
  summarizeDisplayQuality,
  visibleRawText,
} from './displayEngine'
import { DISPLAY_FIXTURES } from './displayFixtures'

// 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
describe('display regression gates', () => {
  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps the golden fixture library inside the display quality budget', () => {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const displays = DISPLAY_FIXTURES.map((fixture) => buildDisplayItem(fixture.input))
    const summary = summarizeDisplayQuality(displays)

    expect(summary.total).toBe(DISPLAY_FIXTURES.length)
    expect(summary.averageScore).toBeGreaterThanOrEqual(70)
    expect(summary.lowQualityCount).toBeLessThanOrEqual(4)
    expect(summary.riskFlagCounts.missing).toBe(1)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('keeps stable and next algorithms comparable without severe regressions', () => {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const comparison = compareDisplayAlgorithms(DISPLAY_FIXTURES.map((fixture) => fixture.input), {
      changeLimit: DISPLAY_FIXTURES.length,
    })

    expect(comparison.total).toBe(DISPLAY_FIXTURES.length)
    expect(comparison.beforeSummary.averageScore).toBeGreaterThanOrEqual(70)
    expect(comparison.afterSummary.averageScore).toBeGreaterThanOrEqual(70)
    expect(comparison.severeRegressionCount).toBe(0)
    expect(comparison.changes.length).toBeLessThanOrEqual(DISPLAY_FIXTURES.length)
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('detects score regressions when visual scoring is enabled against a neutral baseline', () => {
    const input = {
      id: 'regression-sample',
      index: 0,
      text: '复杂长文本 '.repeat(120),
      itemType: 'text' as const,
    }
    const comparison = compareDisplayAlgorithms([input], {
      beforeConfig: { featureFlags: { visualScoring: false } },
      afterConfig: { featureFlags: { visualScoring: true } },
      regressionThreshold: 5,
    })

    expect(comparison.regressedCount).toBe(1)
    expect(comparison.changes[0]?.reason).toContain('score')
  })

  // 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。
  it('preserves raw text and copy semantics for every display fixture', () => {
    for (const fixture of DISPLAY_FIXTURES) {
      const display = buildDisplayItem(fixture.input)
      expect(display.title, fixture.name).not.toBe('')
      expect(visibleRawText(display), fixture.name).not.toBeUndefined()
      expect(displayCopyText(display), fixture.name).not.toBe('')
    }
  })
})
