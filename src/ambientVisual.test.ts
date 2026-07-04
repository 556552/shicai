import { describe, expect, it } from 'vitest'
import {
  backgroundRenderEnvironmentKey,
  backgroundRenderProfileClassName,
  backgroundRenderProfileStyle,
  createBackgroundRenderProfile,
  cssColorToRgbUnit,
  resolveBackgroundRenderQuality,
} from './modules/backgroundColorPipeline'
import {
  ambientVisualStyle,
  buildGroupAmbientVisual,
  buildResultAmbientVisual,
  DEFAULT_AMBIENT_VISUAL,
  resolveAmbientImagePalette,
  withAmbientPalette,
} from './modules/visualIdentity'

describe('ambient visual algorithms', /* 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
  it('keeps unsafe runtime visual inputs on stable fallbacks', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ async () => {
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

    const groupVisual = buildGroupAmbientVisual({
      id: unsafeValue,
      name: unsafeValue,
      updatedAt: unsafeValue,
      itemCount: unsafeValue,
      enabledCount: unsafeValue,
    } as never)
    const resultVisual = buildResultAmbientVisual({
      groupName: unsafeValue,
      resultText: unsafeValue,
      resultCount: unsafeValue,
      payload: {
        sequence: [unsafeValue],
        items: {
          '': { title: unsafeValue, text: unsafeValue, assetIds: [1] },
        },
        meta: { seed: unsafeValue, poolHash: unsafeValue },
      },
      assets: null,
      sourceLabel: unsafeValue,
    } as never)
    const resultWithAsset = buildResultAmbientVisual({
      resultText: '',
      resultCount: 1,
      payload: {
        version: unsafeValue,
        sequence: [unsafeValue, 1],
        items: {
          1: { title: unsafeValue, text: unsafeValue, assetIds: [1] },
        },
        meta: { seed: unsafeValue, poolHash: unsafeValue },
      },
      assets: [{ id: 1, thumbnailUrl: '/thumb.png' }],
    } as never)
    const styled = ambientVisualStyle(withAmbientPalette(null as never, { primary: unsafeValue } as never)) as Record<string, string>

    expect(groupVisual.title).toBe('未命名素材库')
    expect(resultVisual.title).toBe('随机结果')
    expect(resultWithAsset.artworkUrl).toBe('/thumb.png')
    expect(styled['--ambient-primary-solid']).toBe(DEFAULT_AMBIENT_VISUAL.palette.primary)
    await expect(resolveAmbientImagePalette(unsafeValue as never)).resolves.toBeNull()
  })

  it('keeps unsafe runtime background profile inputs bounded', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    const unsafeValue = {
      // 中文注释：是什么：toString 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 toString 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      toString() {
        throw new Error('bad color')
      },
      // 中文注释：是什么：valueOf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 valueOf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      valueOf() {
        throw new Error('bad dpr')
      },
    }

    const profile = createBackgroundRenderProfile({
      primary: unsafeValue,
      secondary: ['rgb', '(10 20 30)'].join(''),
      accent: ['hsl', '(200 60% 50%)'].join(''),
    } as never, {
      colorSpace: 'unknown',
      dynamicRange: 'bad',
      materialMode: 'bad',
      contrastMode: 'bad',
      devicePixelRatio: unsafeValue,
    } as never, Symbol('bad-style') as never)

    expect(profile.colorSpace).toBe('srgb')
    expect(profile.renderStyle).toBe('appleAmbient')
    expect(backgroundRenderProfileClassName(null as never)).toContain('render-color-srgb')
    const profileStyle = backgroundRenderProfileStyle({ dynamicStrength: unsafeValue } as never) as Record<string, string>
    expect(profileStyle['--fullscreen-dynamic-strength']).toBe('0.000')
    expect(backgroundRenderEnvironmentKey({ devicePixelRatio: unsafeValue } as never)).toContain(':1.00')
    expect(resolveBackgroundRenderQuality({ reducedMotion: true } as never, true)).toBe('static')
    expect(cssColorToRgbUnit(unsafeValue as never, unsafeValue as never)).toEqual([1, 1, 1])
    expect(cssColorToRgbUnit('', [0.5, 0.25, 0])).toEqual([128 / 255, 64 / 255, 0])
  })
})
