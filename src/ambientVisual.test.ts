import { describe, expect, it } from 'vitest'
import {
  backgroundRenderEnvironmentKey,
  backgroundRenderProfileClassName,
  backgroundRenderProfileStyle,
  createBackgroundRenderProfile,
  cssColorToRgbUnit,
  DEFAULT_BACKGROUND_RENDER_ENVIRONMENT,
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

describe('ambient visual algorithms', () => {
  it('keeps unsafe runtime visual inputs on stable fallbacks', async () => {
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
    expect(cssColorToRgbUnit(unsafeValue as never, unsafeValue as never)).toEqual([1, 1, 1])
    expect(cssColorToRgbUnit('', [0.5, 0.25, 0])).toEqual([128 / 255, 64 / 255, 0])
  })

  it('uses a solid fullscreen material on constrained touch viewports', () => {
    const profile = createBackgroundRenderProfile(null, {
      coarsePointer: true,
      narrowViewport: true,
    } as never)

    expect(profile.materialMode).toBe('solid')
    expect(profile.materialBlurPx).toBe(0)
    expect(profile.powerMode).toBe('constrained')
  })

  it('adds a stronger reading veil for bright and high-contrast backgrounds', () => {
    const color = (channel: number) => ['rgb', `(${channel} ${channel} ${channel})`].join('')
    const darkPalette = { primary: color(8), secondary: color(16), accent: color(24) }
    const brightPalette = { primary: color(255), secondary: color(244), accent: color(238) }
    const dark = createBackgroundRenderProfile(darkPalette)
    const bright = createBackgroundRenderProfile(brightPalette)
    const highContrast = createBackgroundRenderProfile(
      brightPalette,
      { ...DEFAULT_BACKGROUND_RENDER_ENVIRONMENT, contrastMode: 'high' },
    )

    expect(bright.scrimOpacity).toBeGreaterThan(dark.scrimOpacity)
    expect(highContrast.scrimOpacity).toBeGreaterThan(bright.scrimOpacity)
  })
})
