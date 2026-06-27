import { describe, expect, it } from 'vitest'
import {
  backgroundRenderEnvironmentKey,
  backgroundRenderProfileClassName,
  backgroundRenderProfileStyle,
  createBackgroundRenderProfile,
  resolveBackgroundRenderQuality,
} from './modules/backgroundColorPipeline'
import {
  ambientVisualStyle,
  buildGroupAmbientVisual,
  buildResultAmbientVisual,
  DEFAULT_AMBIENT_VISUAL,
  withAmbientPalette,
} from './modules/visualIdentity'

describe('ambient visual algorithms', () => {
  it('keeps unsafe runtime visual inputs on stable fallbacks', () => {
    const unsafeValue = {
      toString() {
        throw new Error('bad visual text')
      },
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
    const styled = ambientVisualStyle(withAmbientPalette(null as never, { primary: unsafeValue } as never)) as Record<string, string>

    expect(groupVisual.title).toBe('未命名素材库')
    expect(resultVisual.title).toBe('随机结果')
    expect(styled['--ambient-primary-solid']).toBe(DEFAULT_AMBIENT_VISUAL.palette.primary)
  })

  it('keeps unsafe runtime background profile inputs bounded', () => {
    const unsafeValue = {
      toString() {
        throw new Error('bad color')
      },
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
  })
})
