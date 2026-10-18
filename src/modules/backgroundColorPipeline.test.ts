import { describe, expect, it } from 'vitest'
import { createBackgroundRenderProfile, DEFAULT_BACKGROUND_RENDER_ENVIRONMENT } from './backgroundColorPipeline'
import { rgbToLab } from './backgroundPerceptualColor'

const environment = (colorSpace: 'srgb' | 'p3') => ({ ...DEFAULT_BACKGROUND_RENDER_ENVIRONMENT, colorSpace })

describe('background profile destination invariance', () => {
  it.each([0, 32, 128, 220, 255])('preserves the same ambient neutral tone on sRGB and P3 displays (%i)', (gray) => {
    const color = `rgb(${gray} ${gray} ${gray})`
    const palette = { primary: color, secondary: color, accent: color }
    const srgb = createBackgroundRenderProfile(palette, environment('srgb'))
    const p3 = createBackgroundRenderProfile(palette, environment('p3'))
    const anchor = rgbToLab([gray / 255, gray / 255, gray / 255])[0]
    // 以中性色的 shader 明度计算验证，而非把两个 profile 的标签相等当成渲染等价。
    const lightness = (profile: typeof srgb) => ((0.14 + anchor * 0.49)
      * Math.sqrt(profile.shaderExposure / 1.02)) ** (profile.shaderGamma / 0.96)
    expect(lightness(p3)).toBeCloseTo(lightness(srgb), 12)
    expect(p3.shaderSaturation).toBe(srgb.shaderSaturation)
    expect(p3.colorSpace).toBe('p3')
  })

  it('does not retune ambient chroma or tone when only the destination gamut changes', () => {
    const palette = { primary: '#ef3826', secondary: '#2375ca', accent: '#62ad44' }
    const srgb = createBackgroundRenderProfile(palette, environment('srgb'))
    const p3 = createBackgroundRenderProfile(palette, environment('p3'))
    expect(p3.shaderSaturation).toBe(srgb.shaderSaturation)
    expect(p3.shaderGamma).toBe(srgb.shaderGamma)
    expect(p3.shaderExposure).toBe(srgb.shaderExposure)
    expect(p3.shaderContrast).toBe(srgb.shaderContrast)
  })

  it('retains the existing image-style P3 tuning', () => {
    const palette = { primary: '#808080', secondary: '#808080', accent: '#808080' }
    const srgb = createBackgroundRenderProfile(palette, environment('srgb'), 'image')
    const p3 = createBackgroundRenderProfile(palette, environment('p3'), 'image')
    expect(srgb.shaderGamma).toBe(0.96)
    expect(p3.shaderGamma).toBe(0.99)
    expect(p3.shaderSaturation).toBeCloseTo(srgb.shaderSaturation - 0.03, 12)
  })
})