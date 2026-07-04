import { describe, expect, it } from 'vitest'
import {
  ambientVisualStyle,
  buildGroupAmbientVisual,
  buildResultAmbientVisual,
  DEFAULT_AMBIENT_VISUAL,
  withAmbientPalette,
} from './visualIdentity'

describe('visual identity helpers', /* 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
  it('keeps unsafe runtime visual inputs from crashing ambient visuals', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    const unsafeValue = {
      // 中文注释：是什么：toString 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toString 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      toString() {
        throw new Error('bad visual text')
      },
      // 中文注释：是什么：valueOf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 valueOf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      valueOf() {
        throw new Error('bad visual number')
      },
    }
    const unsafeAsset = {
      // 中文注释：是什么：id 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 id 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      get id() {
        throw new Error('bad asset id')
      },
      // 中文注释：是什么：thumbnailUrl 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 thumbnailUrl 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      get thumbnailUrl() {
        throw new Error('bad asset thumbnail')
      },
    }
    const unsafePayload = {
      // 中文注释：是什么：sequence 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 sequence 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      get sequence() {
        throw new Error('bad sequence')
      },
      // 中文注释：是什么：items 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 items 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      get items() {
        throw new Error('bad items')
      },
    }

    expect(buildGroupAmbientVisual({
      id: unsafeValue,
      name: unsafeValue,
      itemCount: unsafeValue,
      enabledCount: unsafeValue,
    } as never).title).toBe('未命名素材库')

    const resultVisual = buildResultAmbientVisual({
      groupName: unsafeValue,
      resultText: unsafeValue,
      resultCount: unsafeValue,
      payload: unsafePayload,
      assets: [unsafeAsset],
      sourceLabel: unsafeValue,
    } as never)
    expect(resultVisual.title).toBe('随机结果')
    expect(resultVisual.artworkUrl).toBeUndefined()

    const paletteVisual = withAmbientPalette({ key: unsafeValue, palette: unsafeValue } as never, {
      primary: unsafeValue,
      secondary: unsafeValue,
      accent: unsafeValue,
    } as never)
    expect(paletteVisual.key).toBe(`${DEFAULT_AMBIENT_VISUAL.key}:palette`)
    const style = ambientVisualStyle({ palette: unsafeValue } as never) as Record<string, string>
    expect(style['--ambient-primary']).toBe(
      DEFAULT_AMBIENT_VISUAL.palette.primarySoft,
    )
  })
})
