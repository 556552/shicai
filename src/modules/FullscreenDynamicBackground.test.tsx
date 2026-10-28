import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { FullscreenDynamicBackground } from './FullscreenDynamicBackground'
import type { BackgroundAsset } from './backgrounds'
import * as pipeline from './backgroundColorPipeline'
import { DEFAULT_FULLSCREEN_FALLBACK_GRADIENT, DEFAULT_FULLSCREEN_FALLBACK_PALETTE, createFullscreenFallbackGradient } from './fullscreenBackgroundDefaults'

afterEach(() => vi.restoreAllMocks())

describe('fullscreen background rendering policy', () => {
  it('uses the explicit style without retaining a conflicting profile class', () => {
    const markup = renderToStaticMarkup(<FullscreenDynamicBackground asset={null} motionEnabled renderStyle="image" />)
    expect(markup).toContain('render-style-image')
    expect(markup).not.toContain('render-style-appleAmbient')
  })

  it('builds the automatic profile for the explicit rendering style', () => {
    const createProfile = vi.spyOn(pipeline, 'createBackgroundRenderProfile')
    renderToStaticMarkup(<FullscreenDynamicBackground asset={null} motionEnabled renderStyle="image" />)
    expect(createProfile).toHaveBeenCalledWith(undefined, undefined, 'image')
    expect(createProfile).toHaveReturnedWith(expect.objectContaining({ renderStyle: 'image' }))
  })

  it('preserves explicit custom tone values when the rendering style is overridden', () => {
    const profile = { ...pipeline.createBackgroundRenderProfile(null), colorSpace: 'p3' as const, shaderGamma: 0.93, shaderSaturation: 1.31 }
    const createProfile = vi.spyOn(pipeline, 'createBackgroundRenderProfile')
    const markup = renderToStaticMarkup(<FullscreenDynamicBackground asset={null} motionEnabled renderStyle="image" profile={profile} />)
    expect(createProfile).not.toHaveBeenCalled()
    expect(markup).toContain('--fullscreen-shader-gamma:0.930')
    expect(markup).toContain('--fullscreen-shader-saturation:1.310')
    expect(markup).toContain('render-style-image')
  })

  it('respects an image static preset even when the global motion switch is on', () => {
    const asset = { motionPreset: 'still' } as BackgroundAsset
    const markup = renderToStaticMarkup(<FullscreenDynamicBackground asset={asset} motionEnabled />)
    expect(markup).toContain('motion-still')
    expect(markup).toContain('quality-static')
    expect(markup.match(/class="([^"]*)"/)?.[1].split(/\s+/)).not.toContain('motion-dynamic')
  })
  it('renders the configured no-image gradient without a canvas or fake WebGL fallback', () => {
    const markup = renderToStaticMarkup(<FullscreenDynamicBackground asset={null} motionEnabled />)
    expect(markup).toContain('data-background-renderer="css-gradient"')
    expect(markup).toContain('data-background-state="running"')
    expect(markup).toContain(DEFAULT_FULLSCREEN_FALLBACK_GRADIENT)
    expect(markup).not.toContain('<canvas')
    expect(markup).not.toContain('webgl-fallback')
    const custom = 'linear-gradient(90deg, rebeccapurple, steelblue)'
    expect(renderToStaticMarkup(<FullscreenDynamicBackground asset={null} motionEnabled={false} fallbackGradient={custom} />)).toContain(custom)
  })

  it.each(['motion-off', 'static-quality', 'reduced-motion', 'zero-strength'] as const)('keeps the CSS gradient static for %s', (policy) => {
    const profile = { ...pipeline.createBackgroundRenderProfile(DEFAULT_FULLSCREEN_FALLBACK_PALETTE),
      reducedMotion: policy === 'reduced-motion', dynamicStrength: policy === 'zero-strength' ? 0 : 1 }
    const markup = renderToStaticMarkup(<FullscreenDynamicBackground asset={null} motionEnabled={policy !== 'motion-off'} quality={policy === 'static-quality' ? 'static' : 'auto'} profile={profile} />)
    expect(markup).toContain('data-background-state="static"')
    expect(markup.match(/class="([^"]*)"/)?.[1].split(/\s+/)).not.toContain('motion-dynamic')
    expect(markup).not.toContain('<canvas')
  })

  it('keeps real artwork on the original canvas path and derives custom palette gradients', () => {
    const asset = { url: 'data:image/png;base64,AA==', motionPreset: 'soft' } as BackgroundAsset
    const markup = renderToStaticMarkup(<FullscreenDynamicBackground asset={asset} motionEnabled fallbackGradient="linear-gradient(0deg, red, blue)" />)
    expect(markup).toContain('data-background-renderer="webgl"')
    expect(markup).toContain('<canvas')
    expect(markup).not.toContain('fullscreen-gradient-field')
    expect(createFullscreenFallbackGradient({ ...DEFAULT_FULLSCREEN_FALLBACK_PALETTE, primary: 'rebeccapurple' })).toContain('rebeccapurple 14.286%')
  })

})