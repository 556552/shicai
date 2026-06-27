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
  palette: AmbientPalette | null | undefined,
  environment: BackgroundRenderEnvironment = DEFAULT_BACKGROUND_RENDER_ENVIRONMENT,
  renderStyle: BackgroundRenderStyle = 'appleAmbient',
): BackgroundRenderProfile {
  const resolved = palette ?? DEFAULT_AMBIENT_VISUAL.palette
  const primary = cssColorToRgb(resolved.primary, [255, 55, 95])
  const secondary = cssColorToRgb(resolved.secondary, [10, 132, 255])
  const accent = cssColorToRgb(resolved.accent, [255, 214, 10])
  const lumaMid = clamp((relativeLuma(primary) + relativeLuma(secondary) + relativeLuma(accent)) / 3, 0, 1)
  const chroma = clamp((rgbChroma(primary) + rgbChroma(secondary) + rgbChroma(accent)) / 3, 0, 1)
  const brightBackground = lumaMid > 0.58
  const solidMaterial = environment.materialMode === 'solid'
  const highContrast = environment.contrastMode === 'high'
  const wideGamut = environment.colorSpace === 'p3'
  const highRange = environment.dynamicRange === 'high'
  const constrainedPower = environment.lowPower || environment.coarsePointer || environment.devicePixelRatio > 2.2
  const lowPowerScale = constrainedPower ? 0.82 : 1
  const baseDynamicStrength = clamp(0.66 + chroma * 0.4 + (brightBackground ? 0.04 : 0.1), 0.52, 1.08)
  const baseMaterialOpacity = clamp(brightBackground ? 0.42 : 0.5, 0.36, 0.66)
  const baseVibrancy = clamp(1.28 + chroma * 0.36 - (brightBackground ? 0.02 : 0), 1.18, 1.58)
  const toneMap = clamp((highRange ? 0.12 : 0.06) + (brightBackground ? 0.03 : 0) + (wideGamut ? 0.03 : 0), 0.04, 0.22)

  return {
    primary: rgbUnit(primary),
    secondary: rgbUnit(secondary),
    accent: rgbUnit(accent),
    colorSpace: environment.colorSpace,
    dynamicRange: environment.dynamicRange,
    materialMode: environment.materialMode,
    contrastMode: environment.contrastMode,
    lumaMid,
    chroma,
    dynamicStrength: environment.reducedMotion ? 0 : clamp(baseDynamicStrength * lowPowerScale * (solidMaterial ? 0.68 : 1), 0.42, 1.08),
    scrimOpacity: clamp((brightBackground ? 0.2 : 0.28) + chroma * 0.04 + (solidMaterial ? 0.18 : 0), 0.16, 0.58),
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
    shaderSaturation: clamp(1.12 + chroma * 0.18 + (wideGamut ? -0.03 : 0) + (highContrast ? -0.08 : 0), 1, 1.32),
    shaderContrast: clamp(1 + chroma * 0.06 + (highContrast ? 0.12 : 0), 0.98, 1.2),
    shaderGamma: clamp((wideGamut ? 0.99 : 0.96) + (brightBackground ? 0.02 : 0), 0.92, 1.04),
    shaderToneMap: toneMap,
    vibrancy: solidMaterial ? clamp(baseVibrancy - 0.18, 1, 1.36) : baseVibrancy,
    powerMode: constrainedPower ? 'constrained' : 'standard',
    reducedMotion: environment.reducedMotion,
    renderStyle,
  }
}

export function backgroundRenderProfileStyle(profile: BackgroundRenderProfile): CSSProperties {
  return {
    colorScheme: 'dark',
    '--fullscreen-dynamic-strength': profile.dynamicStrength.toFixed(3),
    '--fullscreen-scrim-opacity': profile.scrimOpacity.toFixed(3),
    '--fullscreen-material-opacity': profile.materialOpacity.toFixed(3),
    '--fullscreen-surface-tint-opacity': profile.surfaceTintOpacity.toFixed(3),
    '--fullscreen-material-outline-opacity': profile.materialOutlineOpacity.toFixed(3),
    '--fullscreen-material-shadow-opacity': profile.materialShadowOpacity.toFixed(3),
    '--fullscreen-material-saturation': profile.materialSaturation.toFixed(3),
    '--fullscreen-background-brightness': profile.backgroundBrightness.toFixed(3),
    '--fullscreen-background-contrast': profile.backgroundContrast.toFixed(3),
    '--fullscreen-background-blur': `${profile.backgroundBlurPx}px`,
    '--fullscreen-material-blur': `${profile.materialBlurPx}px`,
    '--fullscreen-shader-exposure': profile.shaderExposure.toFixed(3),
    '--fullscreen-shader-saturation': profile.shaderSaturation.toFixed(3),
    '--fullscreen-shader-contrast': profile.shaderContrast.toFixed(3),
    '--fullscreen-shader-gamma': profile.shaderGamma.toFixed(3),
    '--fullscreen-shader-tone-map': profile.shaderToneMap.toFixed(3),
    '--fullscreen-vibrancy': profile.vibrancy.toFixed(3),
  } as CSSProperties
}

export function backgroundRenderProfileClassName(profile: BackgroundRenderProfile) {
  return [
    `render-color-${profile.colorSpace}`,
    `render-range-${profile.dynamicRange}`,
    `render-material-${profile.materialMode}`,
    `render-contrast-${profile.contrastMode}`,
    `render-power-${profile.powerMode}`,
    `render-style-${profile.renderStyle}`,
    profile.reducedMotion ? 'render-motion-reduced' : 'render-motion-dynamic',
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
  if (!motionEnabled || environment.reducedMotion) return 'static'
  if (environment.lowPower || environment.coarsePointer || environment.narrowViewport || environment.devicePixelRatio > 2.2) return 'balanced'
  if (environment.colorSpace === 'p3' || environment.dynamicRange === 'high') return 'high'
  return 'balanced'
}

export function backgroundRenderEnvironmentKey(environment: BackgroundRenderEnvironment) {
  return [
    environment.colorSpace,
    environment.dynamicRange,
    environment.materialMode,
    environment.contrastMode,
    environment.supportsBackdropFilter ? 'blur' : 'solid',
    environment.reducedTransparency ? 'reduce-transparency' : 'transparency',
    environment.reducedMotion ? 'reduce-motion' : 'motion',
    environment.coarsePointer ? 'coarse' : 'fine',
    environment.narrowViewport ? 'narrow' : 'wide',
    environment.lowPower ? 'low-power' : 'standard-power',
    environment.devicePixelRatio.toFixed(2),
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
  const cleanup = queries.map((query) => {
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', listener)
      return () => query.removeEventListener('change', listener)
    }
    query.addListener(listener)
    return () => query.removeListener(listener)
  })
  return () => cleanup.forEach((dispose) => dispose())
}

export function cssColorToRgbUnit(value: string | null | undefined, fallback: Rgb): Rgb {
  return rgbUnit(cssColorToRgb(value, fallback.map((channel) => Math.round(channel * 255)) as Rgb))
}

function cssSupports(property: string, value: string) {
  return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports(property, value)
}

function cssColorToRgb(value: string | null | undefined, fallback: Rgb): Rgb {
  const color = value?.trim()
  if (!color) return fallback

  const rgbMatch = color.match(/^rgba?\(([^)]+)\)$/i)
  if (rgbMatch) {
    const channels = rgbMatch[1].split(/[\s,\/]+/).filter(Boolean).slice(0, 3).map(Number)
    if (channels.length === 3 && channels.every(Number.isFinite)) {
      return channels.map((channel) => clamp(Math.round(channel), 0, 255)) as Rgb
    }
  }

  const hslMatch = color.match(/^hsla?\(([^)]+)\)$/i)
  if (hslMatch) {
    const parts = hslMatch[1].split(/[\s,\/]+/).filter(Boolean)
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

  return fallback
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
  return color.map((channel) => clamp(channel / 255, 0, 1)) as Rgb
}

function relativeLuma(color: Rgb) {
  const [red, green, blue] = color.map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function rgbChroma(color: Rgb) {
  return (Math.max(...color) - Math.min(...color)) / 255
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}
