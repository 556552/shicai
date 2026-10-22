import type { CSSProperties } from 'react'
import type { AmbientPalette } from './visualIdentity'
import { DEFAULT_AMBIENT_VISUAL } from './visualIdentity'

type Rgb = [number, number, number]

export type BackgroundRenderColorSpace = 'srgb' | 'p3'
export type BackgroundRenderDynamicRange = 'standard' | 'high'
export type BackgroundRenderMaterialMode = 'glass' | 'solid'
export type BackgroundRenderContrastMode = 'standard' | 'high'
export type BackgroundRenderQuality = 'auto' | 'balanced' | 'high' | 'static'
export type BackgroundRenderStyle = 'image' | 'appleAmbient'
type BackgroundRenderPalette = Pick<AmbientPalette, 'primary' | 'secondary' | 'accent'>

export type BackgroundRenderEnvironment = {
  colorSpace: BackgroundRenderColorSpace
  dynamicRange: BackgroundRenderDynamicRange
  materialMode: BackgroundRenderMaterialMode
  contrastMode: BackgroundRenderContrastMode
  supportsBackdropFilter: boolean
  reducedTransparency: boolean
  reducedMotion: boolean
  coarsePointer: boolean
  narrowViewport: boolean
  lowPower: boolean
  devicePixelRatio: number
}

export type BackgroundRenderProfile = {
  primary: Rgb
  secondary: Rgb
  accent: Rgb
  colorSpace: BackgroundRenderColorSpace
  dynamicRange: BackgroundRenderDynamicRange
  materialMode: BackgroundRenderMaterialMode
  contrastMode: BackgroundRenderContrastMode
  lumaMid: number
  chroma: number
  dynamicStrength: number
  scrimOpacity: number
  materialOpacity: number
  surfaceTintOpacity: number
  materialOutlineOpacity: number
  materialShadowOpacity: number
  materialSaturation: number
  backgroundBrightness: number
  backgroundContrast: number
  backgroundBlurPx: number
  materialBlurPx: number
  shaderExposure: number
  shaderSaturation: number
  shaderContrast: number
  shaderGamma: number
  shaderToneMap: number
  vibrancy: number
  powerMode: 'standard' | 'constrained'
  reducedMotion: boolean
  renderStyle: BackgroundRenderStyle
}

export const DEFAULT_BACKGROUND_RENDER_ENVIRONMENT: BackgroundRenderEnvironment = {
  colorSpace: 'srgb',
  dynamicRange: 'standard',
  materialMode: 'glass',
  contrastMode: 'standard',
  supportsBackdropFilter: true,
  reducedTransparency: false,
  reducedMotion: false,
  coarsePointer: false,
  narrowViewport: false,
  lowPower: false,
  devicePixelRatio: 1,
}

export function createBackgroundRenderProfile(
  palette: BackgroundRenderPalette | null | undefined,
  environment: BackgroundRenderEnvironment = DEFAULT_BACKGROUND_RENDER_ENVIRONMENT,
  renderStyle: BackgroundRenderStyle = 'appleAmbient',
): BackgroundRenderProfile {
  const resolved = palette && typeof palette === 'object' ? palette : DEFAULT_AMBIENT_VISUAL.palette
  const safeEnvironment = normalizeBackgroundRenderEnvironment(environment)
  const safeRenderStyle = renderStyle === 'image' || renderStyle === 'appleAmbient' ? renderStyle : 'appleAmbient'
  const primary = cssColorToRgb(resolved.primary, [255, 55, 95])
  const secondary = cssColorToRgb(resolved.secondary, [10, 132, 255])
  const accent = cssColorToRgb(resolved.accent, [255, 214, 10])
  const lumaMid = clamp((relativeLuma(primary) + relativeLuma(secondary) + relativeLuma(accent)) / 3, 0, 1)
  const chroma = clamp((rgbChroma(primary) + rgbChroma(secondary) + rgbChroma(accent)) / 3, 0, 1)
  const brightBackground = lumaMid > 0.58
  // Avoid stacking fullscreen WebGL with backdrop blur on constrained touch viewports.
  const materialMode = safeEnvironment.materialMode === 'solid' || (safeEnvironment.narrowViewport && safeEnvironment.coarsePointer)
    ? 'solid'
    : 'glass'
  const solidMaterial = materialMode === 'solid'
  const highContrast = safeEnvironment.contrastMode === 'high'
  const wideGamut = safeEnvironment.colorSpace === 'p3'
  // 感知场只在输出矩阵区分色域；换屏不能改变同一 OKLab 场的明度与色度。
  const imageWideGamut = wideGamut && safeRenderStyle === 'image'
  const highRange = safeEnvironment.dynamicRange === 'high'
  const constrainedPower = safeEnvironment.lowPower || safeEnvironment.coarsePointer || safeEnvironment.devicePixelRatio > 2.2
  const lowPowerScale = constrainedPower ? 0.82 : 1
  const baseDynamicStrength = clamp(0.66 + chroma * 0.4 + (brightBackground ? 0.04 : 0.1), 0.52, 1.08)
  const baseMaterialOpacity = clamp(brightBackground ? 0.46 : 0.58, 0.4, 0.7)
  const baseVibrancy = clamp(1.28 + chroma * 0.36 - (brightBackground ? 0.02 : 0), 1.18, 1.58)
  const toneMap = clamp((highRange ? 0.12 : 0.06) + (brightBackground ? 0.03 : 0) + (wideGamut ? 0.03 : 0), 0.04, 0.22)

  return {
    primary: rgbUnit(primary),
    secondary: rgbUnit(secondary),
    accent: rgbUnit(accent),
    colorSpace: safeEnvironment.colorSpace,
    dynamicRange: safeEnvironment.dynamicRange,
    materialMode,
    contrastMode: safeEnvironment.contrastMode,
    lumaMid,
    chroma,
    dynamicStrength: safeEnvironment.reducedMotion ? 0 : clamp(baseDynamicStrength * lowPowerScale * (solidMaterial ? 0.68 : 1), 0.42, 1.08),
    // Bright artwork needs a stronger reading veil; high-contrast mode must never rely on glass alone.
    scrimOpacity: clamp((brightBackground ? 0.38 : 0.22) + chroma * 0.04 + (solidMaterial ? 0.18 : 0) + (highContrast ? 0.12 : 0), 0.2, 0.68),
    materialOpacity: solidMaterial ? clamp(baseMaterialOpacity + 0.18, 0.78, 0.92) : baseMaterialOpacity,
    surfaceTintOpacity: solidMaterial ? 0.08 : clamp(0.18 + chroma * 0.08 + (wideGamut ? 0.03 : 0), 0.16, 0.32),
    materialOutlineOpacity: clamp((solidMaterial ? 0.22 : 0.14) + (highContrast ? 0.12 : 0) + chroma * 0.04, 0.12, 0.38),
    materialShadowOpacity: clamp((solidMaterial ? 0.34 : 0.48) - (constrainedPower ? 0.08 : 0), 0.26, 0.52),
    materialSaturation: solidMaterial ? 1 : clamp(1.36 + chroma * 0.32 + (wideGamut ? 0.08 : 0), 1.28, 1.82),
    backgroundBrightness: clamp((brightBackground ? 0.98 : 0.9) + (highRange ? 0.04 : 0) - (solidMaterial ? 0.1 : 0), 0.76, 1.08),
    backgroundContrast: clamp(1.02 + chroma * 0.06 + (highContrast ? 0.14 : 0), 1, 1.22),
    backgroundBlurPx: Math.round(clamp((52 + chroma * 20 + (brightBackground ? 8 : 0)) * (solidMaterial ? 0.78 : 1), 38, 78)),
    materialBlurPx: solidMaterial ? 0 : Math.round(clamp(30 + chroma * 12 + (brightBackground ? -2 : 3), 28, 46)),
    shaderExposure: clamp((brightBackground ? 1.08 : 1.02) + (highRange ? 0.04 : 0), 0.96, 1.16),
    shaderSaturation: clamp(1.12 + chroma * 0.18 + (imageWideGamut ? -0.03 : 0) + (highContrast ? -0.08 : 0), 1, 1.32),
    shaderContrast: clamp(1 + chroma * 0.06 + (highContrast ? 0.12 : 0), 0.98, 1.2),
    shaderGamma: clamp((imageWideGamut ? 0.99 : 0.96) + (brightBackground ? 0.02 : 0), 0.92, 1.04),
    shaderToneMap: toneMap,
    vibrancy: solidMaterial ? clamp(baseVibrancy - 0.18, 1, 1.36) : baseVibrancy,
    powerMode: constrainedPower ? 'constrained' : 'standard',
    reducedMotion: safeEnvironment.reducedMotion,
    renderStyle: safeRenderStyle,
  }
}

export function backgroundRenderProfileStyle(profile: BackgroundRenderProfile): CSSProperties {
  const safeProfile = profile && typeof profile === 'object'
    ? profile
    : createBackgroundRenderProfile(DEFAULT_AMBIENT_VISUAL.palette)
  const numeric = (value: unknown, fallback: number) => safeNumber(value) ?? fallback
  return {
    colorScheme: 'dark',
    '--fullscreen-dynamic-strength': numeric(safeProfile.dynamicStrength, 0).toFixed(3),
    '--fullscreen-scrim-opacity': numeric(safeProfile.scrimOpacity, 0.28).toFixed(3),
    '--fullscreen-material-opacity': numeric(safeProfile.materialOpacity, 0.58).toFixed(3),
    '--fullscreen-surface-tint-opacity': numeric(safeProfile.surfaceTintOpacity, 0.18).toFixed(3),
    '--fullscreen-material-outline-opacity': numeric(safeProfile.materialOutlineOpacity, 0.14).toFixed(3),
    '--fullscreen-material-shadow-opacity': numeric(safeProfile.materialShadowOpacity, 0.48).toFixed(3),
    '--fullscreen-material-saturation': numeric(safeProfile.materialSaturation, 1.36).toFixed(3),
    '--fullscreen-background-brightness': numeric(safeProfile.backgroundBrightness, 0.9).toFixed(3),
    '--fullscreen-background-contrast': numeric(safeProfile.backgroundContrast, 1).toFixed(3),
    '--fullscreen-background-blur': `${numeric(safeProfile.backgroundBlurPx, 52)}px`,
    '--fullscreen-material-blur': `${numeric(safeProfile.materialBlurPx, 30)}px`,
    '--fullscreen-shader-exposure': numeric(safeProfile.shaderExposure, 1).toFixed(3),
    '--fullscreen-shader-saturation': numeric(safeProfile.shaderSaturation, 1).toFixed(3),
    '--fullscreen-shader-contrast': numeric(safeProfile.shaderContrast, 1).toFixed(3),
    '--fullscreen-shader-gamma': numeric(safeProfile.shaderGamma, 0.96).toFixed(3),
    '--fullscreen-shader-tone-map': numeric(safeProfile.shaderToneMap, 0.06).toFixed(3),
    '--fullscreen-vibrancy': numeric(safeProfile.vibrancy, 1.28).toFixed(3),
  } as CSSProperties
}

export function backgroundRenderProfileClassName(profile: BackgroundRenderProfile) {
  const safeProfile = profile && typeof profile === 'object' ? profile : createBackgroundRenderProfile(DEFAULT_AMBIENT_VISUAL.palette)
  return [
    `render-color-${safeProfile.colorSpace === 'p3' ? 'p3' : 'srgb'}`,
    `render-range-${safeProfile.dynamicRange === 'high' ? 'high' : 'standard'}`,
    `render-material-${safeProfile.materialMode === 'solid' ? 'solid' : 'glass'}`,
    `render-contrast-${safeProfile.contrastMode === 'high' ? 'high' : 'standard'}`,
    `render-power-${safeProfile.powerMode === 'constrained' ? 'constrained' : 'standard'}`,
    `render-style-${safeProfile.renderStyle === 'image' ? 'image' : 'appleAmbient'}`,
    safeProfile.reducedMotion ? 'render-motion-reduced' : 'render-motion-dynamic',
  ].join(' ')
}

export function readBackgroundRenderEnvironment(): BackgroundRenderEnvironment {
  if (typeof window === 'undefined' || typeof window.matchMedia === 'undefined') {
    return DEFAULT_BACKGROUND_RENDER_ENVIRONMENT
  }
  const forcedColors = window.matchMedia('(forced-colors: active)').matches
  const contrastMode = window.matchMedia('(prefers-contrast: more)').matches || forcedColors ? 'high' : 'standard'
  const reducedTransparency = window.matchMedia('(prefers-reduced-transparency: reduce)').matches || forcedColors
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches || forcedColors
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches
  const narrowViewport = window.matchMedia('(max-width: 780px)').matches
  const supportsBackdropFilter = cssSupports('backdrop-filter', 'blur(1px)') || cssSupports('-webkit-backdrop-filter', 'blur(1px)')
  const devicePixelRatio = typeof window.devicePixelRatio === 'number' ? window.devicePixelRatio : 1
  return {
    colorSpace: window.matchMedia('(color-gamut: p3)').matches ? 'p3' : 'srgb',
    dynamicRange: window.matchMedia('(dynamic-range: high)').matches ? 'high' : 'standard',
    materialMode: reducedTransparency || contrastMode === 'high' || !supportsBackdropFilter ? 'solid' : 'glass',
    contrastMode,
    supportsBackdropFilter,
    reducedTransparency,
    reducedMotion,
    coarsePointer,
    narrowViewport,
    lowPower: typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency <= 4 : false,
    devicePixelRatio,
  }
}

export function resolveBackgroundRenderQuality(
  environment: BackgroundRenderEnvironment,
  motionEnabled: boolean,
): BackgroundRenderQuality {
  const safeEnvironment = normalizeBackgroundRenderEnvironment(environment)
  if (!motionEnabled || safeEnvironment.reducedMotion) return 'static'
  if (safeEnvironment.lowPower || safeEnvironment.coarsePointer || safeEnvironment.narrowViewport || safeEnvironment.devicePixelRatio > 2.2) return 'balanced'
  if (safeEnvironment.colorSpace === 'p3' || safeEnvironment.dynamicRange === 'high') return 'high'
  return 'balanced'
}

export function backgroundRenderEnvironmentKey(environment: BackgroundRenderEnvironment) {
  const safeEnvironment = normalizeBackgroundRenderEnvironment(environment)
  return [
    safeEnvironment.colorSpace,
    safeEnvironment.dynamicRange,
    safeEnvironment.materialMode,
    safeEnvironment.contrastMode,
    safeEnvironment.supportsBackdropFilter ? 'blur' : 'solid',
    safeEnvironment.reducedTransparency ? 'reduce-transparency' : 'transparency',
    safeEnvironment.reducedMotion ? 'reduce-motion' : 'motion',
    safeEnvironment.coarsePointer ? 'coarse' : 'fine',
    safeEnvironment.narrowViewport ? 'narrow' : 'wide',
    safeEnvironment.lowPower ? 'low-power' : 'standard-power',
    safeEnvironment.devicePixelRatio.toFixed(2),
  ].join(':')
}

export function listenBackgroundRenderEnvironmentChange(listener: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia === 'undefined') return () => undefined
  const queries = [
    window.matchMedia('(color-gamut: p3)'),
    window.matchMedia('(dynamic-range: high)'),
    window.matchMedia('(forced-colors: active)'),
    window.matchMedia('(prefers-contrast: more)'),
    window.matchMedia('(prefers-reduced-transparency: reduce)'),
    window.matchMedia('(prefers-reduced-motion: reduce)'),
    window.matchMedia('(pointer: coarse)'),
    window.matchMedia('(max-width: 780px)'),
  ]
  const listen = (query: MediaQueryList, callback: () => void) => {
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', callback)
      return () => query.removeEventListener('change', callback)
    }
    query.addListener(callback)
    return () => query.removeListener(callback)
  }
  const cleanup = queries.map(query => listen(query, listener))
  const readDpr = () => safeNumber(window.devicePixelRatio) ?? 1
  let dpr = readDpr()
  let disposed = false
  let removeResolutionListener = () => {}
  const onDprChange = () => {
    const nextDpr = readDpr()
    if (disposed || nextDpr === dpr) return
    dpr = nextDpr
    // resolution 查询需跟随当前 DPR 重挂，才能捕获连续换屏/缩放，旧订阅立即释放。
    removeResolutionListener()
    removeResolutionListener = listen(window.matchMedia(`(resolution: ${dpr}dppx)`), onDprChange)
    listener()
  }
  removeResolutionListener = listen(window.matchMedia(`(resolution: ${dpr}dppx)`), onDprChange)
  // 部分浏览器只发 resize；数值未变时不通知，避免拖动窗口逐事件刷新 React。
  window.addEventListener('resize', onDprChange, { passive: true })
  return () => {
    disposed = true
    cleanup.forEach(dispose => dispose())
    removeResolutionListener()
    window.removeEventListener('resize', onDprChange)
  }
}

export function cssColorToRgbUnit(value: string | null | undefined, fallback: Rgb): Rgb {
  const safeFallback = normalizeRgbUnit(fallback, [1, 1, 1])
  return rgbUnit(cssColorToRgb(value, safeFallback.map((channel) => Math.round(channel * 255)) as Rgb))
}

function cssSupports(property: string, value: string) {
  return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports(property, value)
}

function cssColorToRgb(value: string | null | undefined, fallback: Rgb): Rgb {
  const safeFallback = normalizeRgb(fallback, [255, 255, 255])
  const color = safeText(value).trim()
  if (!color) return safeFallback

  const rgbMatch = color.match(/^rgba?\(([^)]+)\)$/i)
  if (rgbMatch) {
    const channels = rgbMatch[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3).map(Number)
    if (channels.length === 3 && channels.every(Number.isFinite)) {
      return channels.map((channel) => clamp(Math.round(channel), 0, 255)) as Rgb
    }
  }

  const hslMatch = color.match(/^hsla?\(([^)]+)\)$/i)
  if (hslMatch) {
    const parts = hslMatch[1].split(/[\s,/]+/).filter(Boolean)
    const hue = Number(parts[0])
    const saturation = Number(parts[1]?.replace('%', '')) / 100
    const lightness = Number(parts[2]?.replace('%', '')) / 100
    if ([hue, saturation, lightness].every(Number.isFinite)) {
      return hslToRgb(((hue % 360) + 360) % 360, clamp(saturation, 0, 1), clamp(lightness, 0, 1))
    }
  }

  const hexMatch = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (hexMatch) {
    const hex = hexMatch[1]
    const normalized = hex.length === 3
      ? hex.split('').map((character) => `${character}${character}`).join('')
      : hex
    return [0, 2, 4].map((offset) => Number.parseInt(normalized.slice(offset, offset + 2), 16)) as Rgb
  }

  return safeFallback
}

function hslToRgb(hue: number, saturation: number, lightness: number): Rgb {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1))
  const match = lightness - chroma / 2
  const [red, green, blue] =
    hue < 60 ? [chroma, x, 0]
      : hue < 120 ? [x, chroma, 0]
        : hue < 180 ? [0, chroma, x]
          : hue < 240 ? [0, x, chroma]
            : hue < 300 ? [x, 0, chroma]
              : [chroma, 0, x]
  return [red, green, blue].map((channel) => Math.round((channel + match) * 255)) as Rgb
}

function rgbUnit(color: Rgb): Rgb {
  return normalizeRgb(color, [255, 255, 255]).map((channel) => clamp(channel / 255, 0, 1)) as Rgb
}

function relativeLuma(color: Rgb) {
  const [red, green, blue] = normalizeRgb(color, [255, 255, 255]).map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function rgbChroma(color: Rgb) {
  const source = normalizeRgb(color, [255, 255, 255])
  return (Math.max(...source) - Math.min(...source)) / 255
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function normalizeBackgroundRenderEnvironment(environment: unknown): BackgroundRenderEnvironment {
  const source = environment && typeof environment === 'object'
    ? environment as Partial<BackgroundRenderEnvironment>
    : {}
  const fallback = DEFAULT_BACKGROUND_RENDER_ENVIRONMENT
  return {
    colorSpace: source.colorSpace === 'p3' ? 'p3' : 'srgb',
    dynamicRange: source.dynamicRange === 'high' ? 'high' : 'standard',
    materialMode: source.materialMode === 'solid' ? 'solid' : 'glass',
    contrastMode: source.contrastMode === 'high' ? 'high' : 'standard',
    supportsBackdropFilter: typeof source.supportsBackdropFilter === 'boolean' ? source.supportsBackdropFilter : fallback.supportsBackdropFilter,
    reducedTransparency: Boolean(source.reducedTransparency),
    reducedMotion: Boolean(source.reducedMotion),
    coarsePointer: Boolean(source.coarsePointer),
    narrowViewport: Boolean(source.narrowViewport),
    lowPower: Boolean(source.lowPower),
    devicePixelRatio: Math.max(0.1, Math.min(8, safeNumber(source.devicePixelRatio) ?? fallback.devicePixelRatio)),
  }
}

function normalizeRgb(value: unknown, fallback: Rgb): Rgb {
  const source = Array.isArray(value) ? value : fallback
  return [0, 1, 2].map((index) => clamp(Math.round(safeNumber(source[index]) ?? fallback[index]), 0, 255)) as Rgb
}

function normalizeRgbUnit(value: unknown, fallback: Rgb): Rgb {
  const source = Array.isArray(value) ? value : fallback
  return [0, 1, 2].map((index) => clamp(safeNumber(source[index]) ?? fallback[index], 0, 1)) as Rgb
}

function safeText(value: unknown) {
  if (typeof value === 'object' || typeof value === 'function') return ''
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- 结构化对象已在上方排除。
  return value == null ? '' : String(value)
}

function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}