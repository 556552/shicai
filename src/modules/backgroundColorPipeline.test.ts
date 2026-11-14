import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBackgroundRenderProfile, DEFAULT_BACKGROUND_RENDER_ENVIRONMENT, listenBackgroundRenderEnvironmentChange, readBackgroundRenderEnvironment, resolveBackgroundRenderQuality } from './backgroundColorPipeline'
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

function environmentHarness(legacy: boolean) {
  const queries: Array<{ media: string; listeners: Set<() => void>; fire: () => void }> = []
  const browser = Object.assign(new EventTarget(), {
    devicePixelRatio: 1,
    matchMedia: vi.fn((media: string) => {
      const listeners = new Set<() => void>()
      const query = { media, listeners, fire: () => [...listeners].forEach(listener => listener()) }
      queries.push(query)
      const add = (listener: () => void) => { listeners.add(listener) }
      const remove = (listener: () => void) => { listeners.delete(listener) }
      return {
        media, matches: media === '(color-gamut: p3)',
        addEventListener: legacy ? undefined : (_type: string, listener: () => void) => add(listener),
        removeEventListener: legacy ? undefined : (_type: string, listener: () => void) => remove(listener),
        addListener: add, removeListener: remove,
      }
    }),
  })
  vi.stubGlobal('window', browser)
  vi.stubGlobal('CSS', { supports: () => true })
  vi.stubGlobal('navigator', { hardwareConcurrency: 8 })
  return {
    browser, queries,
    resolutions: () => queries.filter(query => query.media.startsWith('(resolution:') && query.listeners.size > 0),
  }
}

afterEach(() => vi.unstubAllGlobals())

describe.each([false, true])('background environment changes (legacy MQL: %s)', legacy => {
  it('updates the actual quality and strength through consecutive DPR-only changes', () => {
    const harness = environmentHarness(legacy)
    const snapshots = [readBackgroundRenderEnvironment()]
    const listener = vi.fn(() => snapshots.push(readBackgroundRenderEnvironment()))
    const dispose = listenBackgroundRenderEnvironmentChange(listener)
    expect(resolveBackgroundRenderQuality(snapshots[0], true)).toBe('high')
    harness.browser.devicePixelRatio = 3
    harness.resolutions().forEach(query => query.fire())
    expect(listener).toHaveBeenCalledTimes(1)
    expect(snapshots[1].devicePixelRatio).toBe(3)
    expect(resolveBackgroundRenderQuality(snapshots[1], true)).toBe('balanced')
    expect(createBackgroundRenderProfile(null, snapshots[1]).dynamicStrength)
      .toBeLessThan(createBackgroundRenderProfile(null, snapshots[0]).dynamicStrength)
    harness.browser.devicePixelRatio = 1.5
    harness.resolutions().forEach(query => query.fire())
    expect(listener).toHaveBeenCalledTimes(2)
    expect(snapshots[2].devicePixelRatio).toBe(1.5)
    expect(resolveBackgroundRenderQuality(snapshots[2], true)).toBe('high')
    expect(harness.resolutions()).toHaveLength(1)
    expect(harness.resolutions()[0].media).toBe('(resolution: 1.5dppx)')
    dispose()
    expect(harness.queries.every(query => query.listeners.size === 0)).toBe(true)
  })

  it('ignores unchanged resizes, deduplicates DPR signals and releases every subscription', () => {
    const harness = environmentHarness(legacy)
    const listener = vi.fn()
    const removeResize = vi.spyOn(harness.browser, 'removeEventListener')
    const dispose = listenBackgroundRenderEnvironmentChange(listener)
    for (let index = 0; index < 20; index++) harness.browser.dispatchEvent(new Event('resize'))
    expect(listener).not.toHaveBeenCalled()
    harness.browser.devicePixelRatio = 2.5
    harness.browser.dispatchEvent(new Event('resize'))
    expect(listener).toHaveBeenCalledTimes(1)
    harness.resolutions().forEach(query => query.fire())
    expect(listener).toHaveBeenCalledTimes(1)
    const pending = [...harness.resolutions()[0].listeners][0]
    dispose()
    expect(harness.queries.every(query => query.listeners.size === 0)).toBe(true)
    harness.browser.devicePixelRatio = 1
    harness.browser.dispatchEvent(new Event('resize'))
    pending()
    expect(removeResize).toHaveBeenCalledWith('resize', expect.any(Function))
    expect(listener).toHaveBeenCalledTimes(1)
    expect(harness.resolutions()).toHaveLength(0)
  })

  it('preserves the existing environment media-query notifications and cleanup', () => {
    const harness = environmentHarness(legacy)
    const listener = vi.fn()
    const dispose = listenBackgroundRenderEnvironmentChange(listener)
    const contrast = harness.queries.find(query => query.media === '(prefers-contrast: more)')!
    contrast.fire()
    expect(listener).toHaveBeenCalledTimes(1)
    dispose()
    contrast.fire()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(harness.queries.every(query => query.listeners.size === 0)).toBe(true)
  })
})