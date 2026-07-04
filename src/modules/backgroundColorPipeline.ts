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

// 中文注释：是什么：createBackgroundRenderProfile 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createBackgroundRenderProfile 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function createBackgroundRenderProfile(
  palette: AmbientPalette | null | undefined,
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
  const solidMaterial = safeEnvironment.materialMode === 'solid'
  const highContrast = safeEnvironment.contrastMode === 'high'
  const wideGamut = safeEnvironment.colorSpace === 'p3'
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
    materialMode: safeEnvironment.materialMode,
    contrastMode: safeEnvironment.contrastMode,
    lumaMid,
    chroma,
    dynamicStrength: safeEnvironment.reducedMotion ? 0 : clamp(baseDynamicStrength * lowPowerScale * (solidMaterial ? 0.68 : 1), 0.42, 1.08),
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
    reducedMotion: safeEnvironment.reducedMotion,
    renderStyle: safeRenderStyle,
  }
}

// 中文注释：是什么：backgroundRenderProfileStyle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backgroundRenderProfileStyle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function backgroundRenderProfileStyle(profile: BackgroundRenderProfile): CSSProperties {
  const safeProfile = profile && typeof profile === 'object'
    ? profile
    : createBackgroundRenderProfile(DEFAULT_AMBIENT_VISUAL.palette)
  // 中文注释：是什么：numeric 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 numeric 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：backgroundRenderProfileClassName 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backgroundRenderProfileClassName 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：readBackgroundRenderEnvironment 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readBackgroundRenderEnvironment 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：resolveBackgroundRenderQuality 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 resolveBackgroundRenderQuality 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：backgroundRenderEnvironmentKey 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backgroundRenderEnvironmentKey 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：listenBackgroundRenderEnvironmentChange 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 listenBackgroundRenderEnvironmentChange 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function listenBackgroundRenderEnvironmentChange(listener: () => void) {
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const cleanup = queries.map((query) => {
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', listener)
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return () => query.removeEventListener('change', listener)
    }
    query.addListener(listener)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return () => query.removeListener(listener)
  })
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return () => cleanup.forEach((dispose) => dispose())
}

// 中文注释：是什么：cssColorToRgbUnit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cssColorToRgbUnit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function cssColorToRgbUnit(value: string | null | undefined, fallback: Rgb): Rgb {
  const safeFallback = normalizeRgbUnit(fallback, [1, 1, 1])
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rgbUnit(cssColorToRgb(value, safeFallback.map((channel) => Math.round(channel * 255)) as Rgb))
}

// 中文注释：是什么：cssSupports 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cssSupports 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function cssSupports(property: string, value: string) {
  return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports(property, value)
}

// 中文注释：是什么：cssColorToRgb 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 cssColorToRgb 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function cssColorToRgb(value: string | null | undefined, fallback: Rgb): Rgb {
  const safeFallback = normalizeRgb(fallback, [255, 255, 255])
  const color = safeText(value).trim()
  if (!color) return safeFallback

  const rgbMatch = color.match(/^rgba?\(([^)]+)\)$/i)
  if (rgbMatch) {
    const channels = rgbMatch[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3).map(Number)
    if (channels.length === 3 && channels.every(Number.isFinite)) {
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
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
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      ? hex.split('').map((character) => `${character}${character}`).join('')
      : hex
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return [0, 2, 4].map((offset) => Number.parseInt(normalized.slice(offset, offset + 2), 16)) as Rgb
  }

  return safeFallback
}

// 中文注释：是什么：hslToRgb 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 hslToRgb 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return [red, green, blue].map((channel) => Math.round((channel + match) * 255)) as Rgb
}

// 中文注释：是什么：rgbUnit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rgbUnit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function rgbUnit(color: Rgb): Rgb {
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return normalizeRgb(color, [255, 255, 255]).map((channel) => clamp(channel / 255, 0, 1)) as Rgb
}

// 中文注释：是什么：relativeLuma 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 relativeLuma 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function relativeLuma(color: Rgb) {
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const [red, green, blue] = normalizeRgb(color, [255, 255, 255]).map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

// 中文注释：是什么：rgbChroma 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rgbChroma 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function rgbChroma(color: Rgb) {
  const source = normalizeRgb(color, [255, 255, 255])
  return (Math.max(...source) - Math.min(...source)) / 255
}

// 中文注释：是什么：clamp 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clamp 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

// 中文注释：是什么：normalizeBackgroundRenderEnvironment 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeBackgroundRenderEnvironment 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

// 中文注释：是什么：normalizeRgb 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeRgb 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeRgb(value: unknown, fallback: Rgb): Rgb {
  const source = Array.isArray(value) ? value : fallback
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return [0, 1, 2].map((index) => clamp(Math.round(safeNumber(source[index]) ?? fallback[index]), 0, 255)) as Rgb
}

// 中文注释：是什么：normalizeRgbUnit 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeRgbUnit 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeRgbUnit(value: unknown, fallback: Rgb): Rgb {
  const source = Array.isArray(value) ? value : fallback
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return [0, 1, 2].map((index) => clamp(safeNumber(source[index]) ?? fallback[index], 0, 1)) as Rgb
}

// 中文注释：是什么：safeText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  try {
    return String(value)
  } catch {
    return ''
  }
}

// 中文注释：是什么：safeNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}
