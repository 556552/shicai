import type { CSSProperties } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { savedAccessToken } from '../backend'
import '../styles/apple-effects.css'
import type { BackgroundAsset, BackgroundMotionPreset } from './backgrounds'
import { backgroundAssetImageSrc, backgroundPaletteStyle } from './backgrounds'
import {
  backgroundRenderProfileClassName,
  backgroundRenderProfileStyle,
  createBackgroundRenderProfile,
  type BackgroundRenderQuality,
  type BackgroundRenderProfile,
  type BackgroundRenderStyle,
} from './backgroundColorPipeline'
import { fetchBoundedDynamicImageBlob } from './dynamicImageFetch'

const VERTEX_SHADER = `
attribute vec2 a_position;
varying vec2 v_uv;

void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`

const IMAGE_FRAGMENT_SHADER = `
precision mediump float;

uniform sampler2D u_image;
uniform sampler2D u_flow;
uniform vec2 u_resolution;
uniform vec2 u_image_resolution;
uniform float u_time;
uniform float u_has_flow;
uniform float u_strength;
uniform float u_scrim;
uniform float u_exposure;
uniform float u_saturation;
uniform float u_contrast;
uniform float u_gamma;
uniform float u_tone_map;
uniform vec3 u_primary;
uniform vec3 u_secondary;
uniform vec3 u_accent;
varying vec2 v_uv;

float hash(vec2 point) {
  return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 point) {
  vec2 cell = floor(point);
  vec2 local = fract(point);
  vec2 curve = local * local * (3.0 - 2.0 * local);
  float a = hash(cell);
  float b = hash(cell + vec2(1.0, 0.0));
  float c = hash(cell + vec2(0.0, 1.0));
  float d = hash(cell + vec2(1.0, 1.0));
  return mix(mix(a, b, curve.x), mix(c, d, curve.x), curve.y);
}

float fbm(vec2 point) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int octave = 0; octave < 4; octave++) {
    value += amplitude * noise(point);
    point = point * 2.03 + vec2(11.7, 5.4);
    amplitude *= 0.52;
  }
  return value;
}

float luma(vec3 color) {
  return dot(color, vec3(0.2126, 0.7152, 0.0722));
}

vec3 srgbToLinear(vec3 color) {
  vec3 low = color / 12.92;
  vec3 high = pow((color + 0.055) / 1.055, vec3(2.4));
  return mix(high, low, step(color, vec3(0.04045)));
}

vec3 linearToSrgb(vec3 color) {
  vec3 low = color * 12.92;
  vec3 high = 1.055 * pow(max(color, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(high, low, step(color, vec3(0.0031308)));
}

vec3 toneMap(vec3 color) {
  vec3 mapped = color / (color + vec3(1.0));
  return mix(color, mapped, clamp(u_tone_map, 0.0, 1.0));
}

vec2 coverUv(vec2 uv) {
  float screenAspect = u_resolution.x / max(u_resolution.y, 1.0);
  float imageAspect = u_image_resolution.x / max(u_image_resolution.y, 1.0);
  vec2 scale = imageAspect > screenAspect
    ? vec2(screenAspect / imageAspect, 1.0)
    : vec2(1.0, imageAspect / screenAspect);
  return (uv - 0.5) * scale + 0.5;
}

vec3 sampleSoft(vec2 uv, vec2 direction) {
  vec2 offset = direction * 0.72;
  vec3 color = texture2D(u_image, uv).rgb * 0.42;
  color += texture2D(u_image, uv + offset).rgb * 0.18;
  color += texture2D(u_image, uv - offset).rgb * 0.18;
  color += texture2D(u_image, uv + offset.yx * vec2(-0.72, 0.72)).rgb * 0.11;
  color += texture2D(u_image, uv - offset.yx * vec2(-0.72, 0.72)).rgb * 0.11;
  return color;
}

void main() {
  vec2 uv = coverUv(v_uv);
  float time = u_time * 0.068;
  vec2 flowSample = texture2D(u_flow, uv).rg * 2.0 - 1.0;
  float localChroma = texture2D(u_flow, uv).b;
  float localLuma = texture2D(u_flow, uv).a;

  vec2 noisePoint = uv * vec2(2.2, 1.6) + vec2(time, -time * 0.72);
  vec2 noiseFlow = vec2(
    fbm(noisePoint + vec2(2.7, 0.2)),
    fbm(noisePoint.yx + vec2(-1.4, 3.6))
  ) - 0.5;
  vec2 pulse = vec2(
    sin(time * 2.1 + localLuma * 4.8),
    cos(time * 1.72 + localChroma * 5.4)
  ) * 0.014;
  vec2 direction = mix(noiseFlow, flowSample, clamp(u_has_flow, 0.0, 1.0) * 0.88);
  direction = (direction * (0.06 + localChroma * 0.05) + pulse) * u_strength;

  vec3 color = srgbToLinear(clamp(sampleSoft(uv + direction, direction), 0.0, 1.0));
  vec3 palette = mix(srgbToLinear(u_primary), srgbToLinear(u_secondary), smoothstep(0.12, 0.92, fbm(uv * 1.4 + time)));
  palette = mix(palette, srgbToLinear(u_accent), smoothstep(0.42, 0.86, localChroma + noiseFlow.x * 0.34));
  color = mix(color, palette, 0.07 + u_strength * 0.04);
  float gray = luma(color);
  color = mix(vec3(gray), color, u_saturation);
  color = (color - 0.18) * u_contrast + 0.18;
  color *= u_exposure;
  color = toneMap(color);
  color = linearToSrgb(max(color, vec3(0.0)));
  color = pow(max(color, vec3(0.0)), vec3(max(u_gamma, 0.01)));
  color *= 0.92 + localLuma * 0.1;

  float vignette = smoothstep(0.9, 0.18, distance(v_uv, vec2(0.5)));
  color *= mix(0.78, 1.02, vignette);
  color = mix(color, vec3(0.02, 0.02, 0.024), u_scrim * 0.16);
  gl_FragColor = vec4(color, 1.0);
}
`

const APPLE_AMBIENT_FRAGMENT_SHADER = `
precision mediump float;

uniform sampler2D u_flow;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_has_flow;
uniform float u_strength;
uniform float u_scrim;
uniform float u_exposure;
uniform float u_saturation;
uniform float u_contrast;
uniform float u_gamma;
uniform float u_tone_map;
uniform vec3 u_left_field;
uniform vec3 u_right_field;
uniform vec3 u_center_field;
uniform vec3 u_highlight;
uniform vec3 u_shadow;
uniform vec3 u_average;
uniform float u_warmth;
uniform float u_ambient_brightness;
varying vec2 v_uv;

float hash(vec2 point) {
  return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 point) {
  vec2 cell = floor(point);
  vec2 local = fract(point);
  vec2 curve = local * local * (3.0 - 2.0 * local);
  float a = hash(cell);
  float b = hash(cell + vec2(1.0, 0.0));
  float c = hash(cell + vec2(0.0, 1.0));
  float d = hash(cell + vec2(1.0, 1.0));
  return mix(mix(a, b, curve.x), mix(c, d, curve.x), curve.y);
}

float fbm(vec2 point) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int octave = 0; octave < 4; octave++) {
    value += amplitude * noise(point);
    point = point * 2.02 + vec2(9.4, 6.7);
    amplitude *= 0.5;
  }
  return value;
}

float luma(vec3 color) {
  return dot(color, vec3(0.2126, 0.7152, 0.0722));
}

vec3 srgbToLinear(vec3 color) {
  vec3 low = color / 12.92;
  vec3 high = pow((color + 0.055) / 1.055, vec3(2.4));
  return mix(high, low, step(color, vec3(0.04045)));
}

vec3 linearToSrgb(vec3 color) {
  vec3 low = color * 12.92;
  vec3 high = 1.055 * pow(max(color, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(high, low, step(color, vec3(0.0031308)));
}

vec3 toneMap(vec3 color) {
  vec3 mapped = color / (color + vec3(1.0));
  return mix(color, mapped, clamp(u_tone_map, 0.0, 1.0));
}

float ellipse(vec2 uv, vec2 center, vec2 radius) {
  vec2 point = (uv - center) / radius;
  return pow(smoothstep(1.0, 0.0, dot(point, point)), 1.45);
}

float flowEnergyAt(vec2 uv) {
  vec4 data = texture2D(u_flow, clamp(uv, vec2(0.0), vec2(1.0)));
  return clamp(data.b * 0.72 + abs(data.a - 0.5) * 0.86, 0.0, 1.0);
}

vec2 flowAt(vec2 uv) {
  vec4 data = texture2D(u_flow, clamp(uv, vec2(0.0), vec2(1.0)));
  vec2 direction = data.rg * 2.0 - 1.0;
  float energy = flowEnergyAt(uv);
  vec2 noisePoint = uv * vec2(1.7, 1.25) + vec2(data.a * 2.3, data.b * 1.9);
  vec2 fallback = vec2(
    fbm(noisePoint + vec2(1.6, 5.2)),
    fbm(noisePoint.yx + vec2(7.4, 2.1))
  ) - 0.5;
  vec2 hueLift = vec2(
    sin((data.a + data.b) * 6.283 + uv.y * 2.4),
    cos((data.a - data.b) * 6.283 + uv.x * 2.1)
  ) * energy * 0.22;
  return mix(fallback, direction * (0.78 + energy * 1.02) + hueLift, clamp(u_has_flow, 0.0, 1.0));
}

vec2 drifted(vec2 uv, float phase, float amount, float orbit, float flowWeight) {
  vec2 flow = flowAt(uv);
  vec2 orbitFlow = vec2(sin(phase), cos(phase * 0.83 + orbit)) * orbit;
  vec2 waveFlow = vec2(
    sin(uv.y * 3.1415 + phase * 0.58),
    cos(uv.x * 2.618 + phase * 0.47)
  ) * 0.18;
  vec2 crossFlow = vec2(-flow.y, flow.x) * sin(phase * 0.74 + orbit) * 0.56;
  return uv + (flow * flowWeight + crossFlow + orbitFlow + waveFlow) * amount * u_strength;
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 fieldUv = vec2((uv.x - 0.5) * aspect + 0.5, uv.y);
  float structureEnergy = flowEnergyAt(fieldUv);
  vec2 structureFlow = flowAt(fieldUv);
  float mainPhase = u_time * 0.196;
  float highlightPhase = u_time * 0.286 + 1.7;
  float shadowPhase = u_time * 0.149 + 3.1;
  float mainBreathe = 0.5 + 0.5 * sin(mainPhase);
  float highlightBreathe = 0.5 + 0.5 * sin(highlightPhase);
  float shadowBreathe = 0.5 + 0.5 * sin(shadowPhase);
  float edgeBreath = 0.5 + 0.5 * sin(mainPhase * 0.67 + structureEnergy * 2.6);

  vec2 mainUv = drifted(fieldUv, mainPhase, 0.118 + structureEnergy * 0.026, 0.052, 1.18);
  vec2 highlightUv = drifted(fieldUv, highlightPhase, 0.078 + structureEnergy * 0.018, 0.034, 0.78);
  vec2 shadowUv = drifted(fieldUv, shadowPhase, 0.142 + structureEnergy * 0.032, 0.058, 1.34);

  vec2 leftCenter = vec2(0.2, 0.48) + vec2(sin(mainPhase * 0.62), cos(mainPhase * 0.5)) * 0.098 * u_strength + structureFlow * 0.034 * u_strength;
  vec2 rightCenter = vec2(0.8, 0.42) + vec2(cos(mainPhase * 0.54), sin(mainPhase * 0.68)) * 0.108 * u_strength - structureFlow * 0.03 * u_strength;
  vec2 centerPoint = vec2(0.5, 0.66) + vec2(sin(mainPhase * 0.42 + 1.7), cos(mainPhase * 0.46)) * 0.076 * u_strength + vec2(structureFlow.y, -structureFlow.x) * 0.028 * u_strength;
  vec2 highlightPoint = vec2(0.27 + 0.15 * sin(highlightPhase * 0.82), 0.18 + 0.1 * cos(highlightPhase * 0.76)) + flowAt(vec2(0.28, 0.2)) * 0.04 * u_strength;
  vec2 shadowPoint = vec2(0.72 + 0.12 * cos(shadowPhase * 0.66), 0.74 + 0.09 * sin(shadowPhase * 0.58)) + flowAt(vec2(0.72, 0.78)) * 0.05 * u_strength;

  vec2 mainRadius = vec2(0.62, 0.78) * (0.9 + mainBreathe * 0.22 + edgeBreath * 0.05);
  vec2 highlightRadius = vec2(0.48, 0.42) * (0.84 + highlightBreathe * 0.3 + structureEnergy * 0.08);
  vec2 shadowRadius = vec2(0.7, 0.62) * (0.92 + shadowBreathe * 0.24 + (1.0 - edgeBreath) * 0.06);
  float leftBlob = max(ellipse(mainUv, leftCenter, mainRadius), 1.0 - smoothstep(0.18, 0.74, mainUv.x));
  float rightBlob = max(ellipse(mainUv, rightCenter, vec2(0.7, 0.8) * (0.9 + mainBreathe * 0.22)), smoothstep(0.3, 0.9, mainUv.x));
  float centerBlob = ellipse(mainUv, centerPoint, vec2(0.54, 0.58) * (0.92 + mainBreathe * 0.18 + structureEnergy * 0.06));
  float highlightBlob = ellipse(highlightUv, highlightPoint, highlightRadius);
  float shadowBlob = ellipse(shadowUv, shadowPoint, shadowRadius);
  float grain = fbm(mainUv * 0.92 + vec2(mainPhase * 0.16, -mainPhase * 0.12));

  vec3 average = srgbToLinear(u_average);
  vec3 color = mix(average, srgbToLinear(u_center_field), 0.22);
  color = mix(color, srgbToLinear(u_left_field), clamp(leftBlob * (0.68 + mainBreathe * 0.18), 0.0, 0.9));
  color = mix(color, srgbToLinear(u_right_field), clamp(rightBlob * (0.72 + (1.0 - mainBreathe) * 0.18), 0.0, 0.93));
  color = mix(color, srgbToLinear(u_center_field), clamp(centerBlob * (0.5 + edgeBreath * 0.1), 0.0, 0.72));
  color = mix(color, srgbToLinear(u_highlight), clamp(highlightBlob * (0.3 + highlightBreathe * 0.24 + structureEnergy * 0.08), 0.0, 0.58));
  color = mix(color, srgbToLinear(u_shadow), clamp(shadowBlob * (0.1 + shadowBreathe * 0.1) + (1.0 - centerBlob) * 0.05 + u_scrim * 0.045, 0.0, 0.24));
  color = mix(color, average, 0.048 + grain * 0.03);

  float gray = luma(color);
  color = mix(vec3(gray), color, clamp(u_saturation * (1.0 + highlightBreathe * 0.1 + structureEnergy * 0.03), 0.0, 1.45));
  color = (color - 0.24) * clamp(u_contrast * (1.0 + mainBreathe * 0.08), 0.96, 1.25) + 0.24;
  color *= u_exposure * mix(1.0, 1.18 + highlightBreathe * 0.06, u_ambient_brightness);
  color = toneMap(color);
  color = linearToSrgb(max(color, vec3(0.0)));
  color = pow(max(color, vec3(0.0)), vec3(max(u_gamma, 0.01)));

  float edge = smoothstep(0.22, 0.94, distance(uv, vec2(0.5)));
  float rightReadability = smoothstep(0.45, 1.0, uv.x);
  color = mix(color, u_shadow, edge * 0.05 + rightReadability * u_scrim * 0.08);
  float finalGray = luma(color);
  color = mix(color, vec3(finalGray), clamp((1.0 - u_warmth) * 0.018, 0.0, 0.04));
  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`

export type FullscreenDynamicBackgroundQuality = BackgroundRenderQuality

type DynamicRenderSettings = {
  flowSize: number
  targetFrameMs: number
  maxDpr: number
  maxPixels: number
  strengthScale: number
  animate: boolean
}

type RgbUnit = [number, number, number]

type AppleAmbientPalette = {
  average: RgbUnit
  leftField: RgbUnit
  rightField: RgbUnit
  centerField: RgbUnit
  highlight: RgbUnit
  shadow: RgbUnit
  warmth: number
  brightness: number
  contrast: number
}

const DEFAULT_APPLE_AMBIENT_PALETTE: AppleAmbientPalette = {
  average: [0.46, 0.42, 0.34],
  leftField: [0.58, 0.56, 0.48],
  rightField: [0.72, 0.46, 0.18],
  centerField: [0.54, 0.48, 0.36],
  highlight: [0.82, 0.78, 0.68],
  shadow: [0.16, 0.14, 0.1],
  warmth: 0.64,
  brightness: 0.58,
  contrast: 0.32,
}

const appleAmbientPaletteCache = new Map<string, AppleAmbientPalette>()
type DynamicImageLoadEntry = {
  consumers: number
  controller: AbortController
  promise: Promise<HTMLImageElement>
  settled: boolean
}
const dynamicImageLoadPromises = new Map<string, DynamicImageLoadEntry>()

export function FullscreenDynamicBackground({
  asset,
  motionEnabled,
  profile,
  quality = 'auto',
  renderStyle,
}: {
  asset: BackgroundAsset | null
  motionEnabled: boolean
  profile?: BackgroundRenderProfile
  quality?: FullscreenDynamicBackgroundQuality
  renderStyle?: BackgroundRenderStyle
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [ready, setReady] = useState(false)
  const [appleAmbientPalette, setAppleAmbientPalette] = useState(DEFAULT_APPLE_AMBIENT_PALETTE)
  // 调色板经 ref 供渲染循环每帧读取：异步分析完成后只更新 uniform，避免触发整个 GL 上下文重建
  const appleAmbientPaletteRef = useRef(DEFAULT_APPLE_AMBIENT_PALETTE)
  // 静态帧场景（如系统减少动态效果）没有后续 rAF，调色板更新时经此入口补画一帧
  const requestPaletteRedrawRef = useRef<(() => void) | null>(null)
  const src = backgroundAssetImageSrc(asset, 'full')
  const thumbnailSrc = backgroundAssetImageSrc(asset, 'thumbnail')
  const resolvedMotionPreset = useMemo(
    () => resolveFullscreenMotionPreset(asset?.motionPreset, motionEnabled),
    [asset?.motionPreset, motionEnabled],
  )
  const renderSettings = useMemo(
    () => resolveDynamicRenderSettings(quality, resolvedMotionPreset),
    [quality, resolvedMotionPreset],
  )
  const renderProfile = useMemo(
    () => profile ?? createBackgroundRenderProfile(asset?.palette),
    [asset?.palette, profile],
  )
  const appleAmbientAssetKey = useMemo(
    () => (src ? appleAmbientCacheKey(asset, src) : ''),
    [asset, src],
  )
  // 无图时直接使用当前氛围配色，不让默认背景依赖图片分析才能流动。
  const effectiveAppleAmbientPalette = useMemo(() => src ? appleAmbientPalette : {
    ...DEFAULT_APPLE_AMBIENT_PALETTE,
    leftField: renderProfile.primary,
    rightField: renderProfile.secondary,
    centerField: renderProfile.accent,
    average: renderProfile.primary.map((value, index) =>
      (value + renderProfile.secondary[index] + renderProfile.accent[index]) / 3,
    ) as RgbUnit,
  }, [appleAmbientPalette, renderProfile.accent, renderProfile.primary, renderProfile.secondary, src])
  const resolvedRenderStyle = renderStyle ?? renderProfile.renderStyle
  const style = useMemo(
    () => ({
      ...backgroundPaletteStyle(asset?.palette),
      ...appleAmbientPaletteStyle(effectiveAppleAmbientPalette),
      ...backgroundRenderProfileStyle(renderProfile),
    }),
    [asset?.palette, effectiveAppleAmbientPalette, renderProfile],
  )
  const fallbackImageStyle = useMemo(
    () => (quality === 'static' || renderProfile.reducedMotion
      ? { opacity: resolvedRenderStyle === 'appleAmbient' ? 0.06 : 0.84 }
      : undefined),
    [quality, renderProfile.reducedMotion, resolvedRenderStyle],
  )
  const motionClass = resolvedMotionPreset === 'still'
    ? 'motion-still'
    : `motion-${resolvedMotionPreset} motion-dynamic`
  const classes = [
    'fullscreen-background',
    'fullscreen-dynamic-background',
    src ? 'has-image' : 'fallback',
    motionClass,
    `quality-${quality}`,
    `render-style-${resolvedRenderStyle}`,
    backgroundRenderProfileClassName(renderProfile),
    ready ? 'webgl-ready' : 'webgl-fallback',
  ].join(' ')

  useEffect(() => {
    if (!src) return undefined
    const controller = new AbortController()
    const cacheKey = appleAmbientAssetKey
    const cached = appleAmbientPaletteCache.get(cacheKey)
    if (cached) {
      const timer = window.setTimeout(() => setAppleAmbientPalette(cached), 0)
      return () => window.clearTimeout(timer)
    }
    let disposed = false
    void loadDynamicImage([src, thumbnailSrc].filter(Boolean), controller.signal)
      .then((image) => analyzeAppleAmbientPalette(image, renderProfile.colorSpace))
      .then((palette) => {
        if (disposed) return
        cacheAppleAmbientPalette(cacheKey, palette)
        setAppleAmbientPalette(palette)
      })
      .catch(() => {
        if (!disposed) setAppleAmbientPalette(DEFAULT_APPLE_AMBIENT_PALETTE)
      })
    return () => {
      disposed = true
      controller.abort()
    }
  }, [appleAmbientAssetKey, renderProfile.colorSpace, src, thumbnailSrc])

  // 调色板变化只写入 ref 并请求重绘：动画循环下一帧自然读到新值，静态帧场景补画一帧生效
  useEffect(() => {
    appleAmbientPaletteRef.current = effectiveAppleAmbientPalette
    requestPaletteRedrawRef.current?.()
  }, [effectiveAppleAmbientPalette])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || (!src && resolvedRenderStyle !== 'appleAmbient') || !motionEnabled || !renderSettings.animate) {
      setReady(false)
      return
    }

    let disposed = false
    let frame = 0
    let lastRender = 0
    const imageController = new AbortController()
    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: false,
      depth: false,
      powerPreference: 'default',
      premultipliedAlpha: true,
    })

    if (!gl) {
      setReady(false)
      return
    }
    configureDrawingBufferColorSpace(gl, renderProfile.colorSpace)

    const handleContextLost = (event: Event) => {
      event.preventDefault()
      disposed = true
      setReady(false)
    }
    canvas.addEventListener('webglcontextlost', handleContextLost)

    const run = async () => {
      const image = src
        ? await loadDynamicImage([src, thumbnailSrc].filter(Boolean), imageController.signal).catch(() => null)
        : null
      if ((src && !image) || disposed) {
        if (!disposed) setReady(false)
        return
      }

      const program = createProgram(
        gl,
        VERTEX_SHADER,
        resolvedRenderStyle === 'appleAmbient' ? APPLE_AMBIENT_FRAGMENT_SHADER : IMAGE_FRAGMENT_SHADER,
      )
      const positionBuffer = gl.createBuffer()
      if (!program || !positionBuffer) {
        if (program) gl.deleteProgram(program)
        if (positionBuffer) gl.deleteBuffer(positionBuffer)
        setReady(false)
        return
      }

      let imageTexture: WebGLTexture | null = null
      let flow: { texture: WebGLTexture; hasFlow: boolean } | null = null
      try {
        if (resolvedRenderStyle === 'image' && image) {
          imageTexture = createImageTexture(gl, image)
        }
        if (resolvedRenderStyle === 'image' || resolvedRenderStyle === 'appleAmbient') {
          flow = createFlowTexture(gl, image, renderSettings.flowSize, renderProfile.colorSpace)
        }
      } catch {
        gl.deleteBuffer(positionBuffer)
        gl.deleteProgram(program)
        setReady(false)
        return
      }
      const positionLocation = gl.getAttribLocation(program, 'a_position')
      const uniforms = {
        image: gl.getUniformLocation(program, 'u_image'),
        flow: gl.getUniformLocation(program, 'u_flow'),
        resolution: gl.getUniformLocation(program, 'u_resolution'),
        imageResolution: gl.getUniformLocation(program, 'u_image_resolution'),
        time: gl.getUniformLocation(program, 'u_time'),
        hasFlow: gl.getUniformLocation(program, 'u_has_flow'),
        strength: gl.getUniformLocation(program, 'u_strength'),
        scrim: gl.getUniformLocation(program, 'u_scrim'),
        exposure: gl.getUniformLocation(program, 'u_exposure'),
        saturation: gl.getUniformLocation(program, 'u_saturation'),
        contrast: gl.getUniformLocation(program, 'u_contrast'),
        gamma: gl.getUniformLocation(program, 'u_gamma'),
        toneMap: gl.getUniformLocation(program, 'u_tone_map'),
        primary: gl.getUniformLocation(program, 'u_primary'),
        secondary: gl.getUniformLocation(program, 'u_secondary'),
        accent: gl.getUniformLocation(program, 'u_accent'),
        leftField: gl.getUniformLocation(program, 'u_left_field'),
        rightField: gl.getUniformLocation(program, 'u_right_field'),
        centerField: gl.getUniformLocation(program, 'u_center_field'),
        highlight: gl.getUniformLocation(program, 'u_highlight'),
        shadow: gl.getUniformLocation(program, 'u_shadow'),
        average: gl.getUniformLocation(program, 'u_average'),
        warmth: gl.getUniformLocation(program, 'u_warmth'),
        ambientBrightness: gl.getUniformLocation(program, 'u_ambient_brightness'),
      }
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const animate = !reduceMotion && renderSettings.animate
      let didSetReady = false
      let paused = typeof document !== 'undefined' && document.visibilityState === 'hidden'

      gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer)
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)

      // 渲染帧内避免 getBoundingClientRect 触发强制同步布局：CSS 尺寸由 ResizeObserver 维护缓存
      const supportsResizeObserver = typeof ResizeObserver !== 'undefined'
      const cssSize = { width: 0, height: 0 }
      const drawingSize = { width: 1, height: 1 }
      let sizeDirty = true
      const measureCssSize = () => {
        const rect = canvas.getBoundingClientRect()
        if (cssSize.width !== rect.width || cssSize.height !== rect.height) sizeDirty = true
        cssSize.width = rect.width
        cssSize.height = rect.height
      }
      // 初始尺寸同步测量一次，避免 ResizeObserver 首次异步回调前画出空帧
      measureCssSize()

      const resize = () => {
        // 不支持 ResizeObserver 的环境退回每帧测量，保持原有行为
        if (!supportsResizeObserver) measureCssSize()
        const scale = canvasScale(cssSize.width, cssSize.height, renderSettings)
        const width = Math.max(1, Math.round(cssSize.width * scale))
        const height = Math.max(1, Math.round(cssSize.height * scale))
        if (!sizeDirty && canvas.width === width && canvas.height === height
          && drawingSize.width === width && drawingSize.height === height) return drawingSize
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width
          canvas.height = height
        }
        gl.viewport(0, 0, width, height)
        drawingSize.width = width
        drawingSize.height = height
        sizeDirty = false
        return drawingSize
      }

      const scheduleNextFrame = () => {
        if (!animate || disposed || paused) return
        frame = window.requestAnimationFrame(render)
      }

      const render = (time: number) => {
        frame = 0
        if (disposed) return
        if (animate && paused) return
        if (animate && time - lastRender < renderSettings.targetFrameMs) {
          scheduleNextFrame()
          return
        }
        lastRender = time
        const { width, height } = resize()
        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.useProgram(program)
        gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer)
        gl.enableVertexAttribArray(positionLocation)
        gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0)
        if (imageTexture && uniforms.image) {
          gl.activeTexture(gl.TEXTURE0)
          gl.bindTexture(gl.TEXTURE_2D, imageTexture)
          gl.uniform1i(uniforms.image, 0)
        }
        if (flow && uniforms.flow) {
          gl.activeTexture(gl.TEXTURE1)
          gl.bindTexture(gl.TEXTURE_2D, flow.texture)
          gl.uniform1i(uniforms.flow, 1)
        }
        gl.uniform2f(uniforms.resolution, width, height)
        gl.uniform2f(uniforms.imageResolution, image?.naturalWidth || 1, image?.naturalHeight || 1)
        gl.uniform1f(uniforms.time, animate ? time / 1000 : 0)
        gl.uniform1f(uniforms.hasFlow, flow?.hasFlow ? 1 : 0)
        gl.uniform1f(uniforms.strength, renderProfile.dynamicStrength * renderSettings.strengthScale)
        gl.uniform1f(uniforms.scrim, renderProfile.scrimOpacity)
        gl.uniform1f(uniforms.exposure, renderProfile.shaderExposure)
        gl.uniform1f(uniforms.saturation, renderProfile.shaderSaturation)
        gl.uniform1f(uniforms.contrast, renderProfile.shaderContrast)
        gl.uniform1f(uniforms.gamma, renderProfile.shaderGamma)
        gl.uniform1f(uniforms.toneMap, renderProfile.shaderToneMap)
        gl.uniform3fv(uniforms.primary, renderProfile.primary)
        gl.uniform3fv(uniforms.secondary, renderProfile.secondary)
        gl.uniform3fv(uniforms.accent, renderProfile.accent)
        // 每帧从 ref 读取最新调色板，调色板异步分析完成后下一帧即生效
        const ambientPalette = appleAmbientPaletteRef.current
        gl.uniform3fv(uniforms.leftField, ambientPalette.leftField)
        gl.uniform3fv(uniforms.rightField, ambientPalette.rightField)
        gl.uniform3fv(uniforms.centerField, ambientPalette.centerField)
        gl.uniform3fv(uniforms.highlight, ambientPalette.highlight)
        gl.uniform3fv(uniforms.shadow, ambientPalette.shadow)
        gl.uniform3fv(uniforms.average, ambientPalette.average)
        gl.uniform1f(uniforms.warmth, ambientPalette.warmth)
        gl.uniform1f(uniforms.ambientBrightness, ambientPalette.brightness)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        if (!didSetReady) {
          didSetReady = true
          setReady(true)
        }
        scheduleNextFrame()
      }

      // 调色板补帧入口：仅在没有排队帧时补画一帧，避免与 rAF 循环重复调度
      requestPaletteRedrawRef.current = () => {
        if (disposed || frame) return
        render(performance.now())
      }

      const observer = supportsResizeObserver
        ? new ResizeObserver((entries) => {
            // 尺寸变化时更新缓存并立即按新尺寸重设缓冲区，渲染帧内只读缓存
            const entry = entries[entries.length - 1]
            if (entry) {
              if (cssSize.width !== entry.contentRect.width || cssSize.height !== entry.contentRect.height) {
                sizeDirty = true
              }
              cssSize.width = entry.contentRect.width
              cssSize.height = entry.contentRect.height
            }
            resize()
          })
        : null
      const handleWindowResize = () => {
        sizeDirty = true
        measureCssSize()
      }
      const handleVisibilityChange = () => {
        paused = document.visibilityState === 'hidden'
        if (paused && frame) {
          window.cancelAnimationFrame(frame)
          frame = 0
          return
        }
        if (!paused && animate && !frame) render(performance.now())
      }
      observer?.observe(canvas)
      window.addEventListener('resize', handleWindowResize, { passive: true })
      document.addEventListener('visibilitychange', handleVisibilityChange)
      render(0)

      return () => {
        requestPaletteRedrawRef.current = null
        document.removeEventListener('visibilitychange', handleVisibilityChange)
        window.removeEventListener('resize', handleWindowResize)
        observer?.disconnect()
        if (frame) window.cancelAnimationFrame(frame)
        if (imageTexture) gl.deleteTexture(imageTexture)
        if (flow) gl.deleteTexture(flow.texture)
        gl.deleteBuffer(positionBuffer)
        gl.deleteProgram(program)
      }
    }

    let cleanup: (() => void) | undefined
    let cleanedUp = false
    void run()
      .then((nextCleanup) => {
        if (cleanedUp) nextCleanup?.()
        else cleanup = nextCleanup
      })
      .catch(() => { if (!disposed) setReady(false) })

    return () => {
      cleanedUp = true
      disposed = true
      imageController.abort()
      if (frame) window.cancelAnimationFrame(frame)
      cleanup?.()
      canvas.removeEventListener('webglcontextlost', handleContextLost)
    }
  }, [
    motionEnabled,
    renderProfile.accent,
    renderProfile.colorSpace,
    renderProfile.dynamicStrength,
    renderProfile.shaderContrast,
    renderProfile.shaderExposure,
    renderProfile.shaderGamma,
    renderProfile.shaderSaturation,
    renderProfile.scrimOpacity,
    renderProfile.secondary,
    renderProfile.primary,
    renderProfile.shaderToneMap,
    renderSettings,
    resolvedMotionPreset,
    resolvedRenderStyle,
    src,
    thumbnailSrc,
  ])

  return (
    <div className={classes} style={style} aria-hidden="true">
      <canvas ref={canvasRef} />
      {src || thumbnailSrc ? (
        <img className="fallback-blur" src={thumbnailSrc || src} alt="" draggable={false} style={fallbackImageStyle} />
      ) : null}
      <span className="fullscreen-background-color" />
      <span className="fullscreen-background-flow" />
      <span className="fullscreen-background-scrim readability-scrim" />
      <span className="fullscreen-background-vignette vignette" />
    </div>
  )
}

function appleAmbientPaletteStyle(palette: AppleAmbientPalette): CSSProperties {
  return {
    '--apple-ambient-average': rgbUnitCss(palette.average),
    '--apple-ambient-left': rgbUnitCss(palette.leftField),
    '--apple-ambient-right': rgbUnitCss(palette.rightField),
    '--apple-ambient-center': rgbUnitCss(palette.centerField),
    '--apple-ambient-highlight': rgbUnitCss(palette.highlight),
    '--apple-ambient-shadow': rgbUnitCss(palette.shadow),
    '--apple-ambient-warmth': palette.warmth.toFixed(3),
    '--apple-ambient-brightness': palette.brightness.toFixed(3),
    '--apple-ambient-contrast': palette.contrast.toFixed(3),
  } as CSSProperties
}

function appleAmbientCacheKey(asset: BackgroundAsset | null, source: string) {
  return `${asset?.id ?? 'source'}:${asset?.contentHash ?? source}`
}

function cacheAppleAmbientPalette(key: string, palette: AppleAmbientPalette) {
  if (appleAmbientPaletteCache.size > 80) {
    const oldest = appleAmbientPaletteCache.keys().next().value
    if (oldest) appleAmbientPaletteCache.delete(oldest)
  }
  appleAmbientPaletteCache.set(key, palette)
}

function analyzeAppleAmbientPalette(
  image: HTMLImageElement,
  colorSpace: BackgroundRenderProfile['colorSpace'],
): AppleAmbientPalette {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = managed2dContext(canvas, colorSpace)
  if (!context) return DEFAULT_APPLE_AMBIENT_PALETTE
  try {
    context.drawImage(image, 0, 0, size, size)
    const data = context.getImageData(0, 0, size, size).data
    const average = createAccumulator()
    const left = createAccumulator()
    const right = createAccumulator()
    const center = createAccumulator()
    const highlight = createAccumulator()
    const shadow = createAccumulator()
    let warmth = 0
    let brightness = 0
    let contrast = 0
    let totalWeight = 0

    for (let index = 0; index < data.length; index += 4) {
      const alpha = data[index + 3] / 255
      if (alpha < 0.45) continue
      const pixelIndex = index / 4
      const x = pixelIndex % size
      const y = Math.floor(pixelIndex / size)
      const nx = x / Math.max(1, size - 1)
      const ny = y / Math.max(1, size - 1)
      const color: RgbUnit = [data[index] / 255, data[index + 1] / 255, data[index + 2] / 255]
      const lumaValue = unitLuma(color)
      const chroma = unitChroma(color)
      const warm = clamp((color[0] - color[2]) * 1.4 + 0.5, 0, 1)
      const lumaPresence = 0.76 + Math.abs(lumaValue - 0.56) * 0.34
      const baseWeight = alpha * (0.76 + chroma * 0.58) * lumaPresence
      const leftWeight = baseWeight * clamp((0.86 - nx) / 0.86, 0, 1) * (0.72 + smoothstep(0.2, 0.86, lumaValue) * 0.28)
      const rightWeight = baseWeight * clamp((nx - 0.14) / 0.86, 0, 1) * (0.78 + chroma * 0.22)
      const centerWeight = baseWeight * clamp(1 - Math.abs(nx - 0.5) * 1.78, 0, 1) * clamp(1 - Math.abs(ny - 0.52) * 1.46, 0, 1)
      const highlightWeight = baseWeight * smoothstep(0.42, 0.92, lumaValue) * (0.74 + warm * 0.26)
      const shadowWeight = baseWeight * (1 - smoothstep(0.12, 0.68, lumaValue)) * (0.62 + chroma * 0.38)

      addColor(average, color, baseWeight)
      addColor(left, color, leftWeight)
      addColor(right, color, rightWeight)
      addColor(center, color, centerWeight)
      addColor(highlight, color, highlightWeight)
      addColor(shadow, color, shadowWeight)
      warmth += warm * baseWeight
      brightness += lumaValue * baseWeight
      contrast += Math.abs(lumaValue - 0.5) * baseWeight
      totalWeight += baseWeight
    }

    const resolvedAverage = resolveAccumulator(average, DEFAULT_APPLE_AMBIENT_PALETTE.average)
    const warmBias = totalWeight ? clamp(warmth / totalWeight, 0, 1) : DEFAULT_APPLE_AMBIENT_PALETTE.warmth
    const blueBias = clamp((resolvedAverage[2] - resolvedAverage[0]) * 1.8 + 0.12, 0, 1)
    const resolvedBrightness = totalWeight ? clamp(brightness / totalWeight, 0, 1) : DEFAULT_APPLE_AMBIENT_PALETTE.brightness
    const resolvedContrast = totalWeight ? clamp(contrast / totalWeight * 2, 0, 1) : DEFAULT_APPLE_AMBIENT_PALETTE.contrast
    const averageField = softenRgb(resolvedAverage, 0.86, resolvedBrightness > 0.72 ? -0.03 : 0.04)
    const leftSample = resolveAccumulator(left, resolvedAverage)
    const rightSample = resolveAccumulator(right, resolvedAverage)
    const centerSample = resolveAccumulator(center, resolvedAverage)
    const highlightSample = resolveAccumulator(highlight, resolvedAverage)
    const shadowSample = resolveAccumulator(shadow, resolvedAverage)
    const leftField = mixRgb(
      separateRgb(softenRgb(leftSample, 1.16, resolvedBrightness > 0.7 ? -0.02 : 0.05), averageField, 0.22),
      warmBias > 0.5 ? [0.64, 0.62, 0.52] : [0.2, 0.36, 0.48],
      warmBias > 0.5 ? 0.08 : blueBias * 0.12,
    )
    const rightBase = separateRgb(
      softenRgb(rightSample, 1.24, resolvedBrightness > 0.7 ? 0 : 0.06),
      averageField,
      0.28,
    )
    const rightField = mixRgb(
      mixRgb(rightBase, [0.86, 0.5, 0.14], warmBias * 0.14),
      [0.1, 0.28, 0.48],
      blueBias * 0.12,
    )
    const centerField = mixRgb(
      separateRgb(softenRgb(centerSample, 1.04, resolvedBrightness > 0.7 ? -0.02 : 0.02), averageField, 0.14),
      averageField,
      0.16,
    )
    const highlightField = mixRgb(
      softenRgb(highlightSample, 0.94, resolvedBrightness > 0.74 ? -0.02 : 0.12),
      [0.96, 0.88, 0.7],
      warmBias * 0.1,
    )
    const shadowField = mixRgb(
      softenRgb(shadowSample, 0.78, -0.18),
      warmBias > 0.5 ? [0.14, 0.11, 0.07] : [0.06, 0.08, 0.1],
      0.24,
    )

    return {
      average: averageField,
      leftField,
      rightField,
      centerField,
      highlight: highlightField,
      shadow: shadowField,
      warmth: warmBias,
      brightness: resolvedBrightness,
      contrast: resolvedContrast,
    }
  } catch {
    return DEFAULT_APPLE_AMBIENT_PALETTE
  }
}

type ColorAccumulator = { r: number; g: number; b: number; weight: number }

function createAccumulator(): ColorAccumulator {
  return { r: 0, g: 0, b: 0, weight: 0 }
}

function addColor(accumulator: ColorAccumulator, color: RgbUnit, weight: number) {
  if (weight <= 0) return
  accumulator.r += color[0] * weight
  accumulator.g += color[1] * weight
  accumulator.b += color[2] * weight
  accumulator.weight += weight
}

function resolveAccumulator(accumulator: ColorAccumulator, fallback: RgbUnit): RgbUnit {
  if (accumulator.weight <= 0.0001) return fallback
  return [
    clamp(accumulator.r / accumulator.weight, 0, 1),
    clamp(accumulator.g / accumulator.weight, 0, 1),
    clamp(accumulator.b / accumulator.weight, 0, 1),
  ]
}

function softenRgb(color: RgbUnit, saturation: number, brightnessShift: number): RgbUnit {
  const gray = unitLuma(color)
  const softened: RgbUnit = [
    gray + (color[0] - gray) * saturation,
    gray + (color[1] - gray) * saturation,
    gray + (color[2] - gray) * saturation,
  ]
  if (!brightnessShift) return softened.map((channel) => clamp(channel, 0, 1)) as RgbUnit
  const target: RgbUnit = brightnessShift > 0 ? [1, 1, 1] : [0, 0, 0]
  return mixRgb(softened, target, Math.abs(brightnessShift))
}

function mixRgb(left: RgbUnit, right: RgbUnit, amount: number): RgbUnit {
  const t = clamp(amount, 0, 1)
  return [
    clamp(left[0] + (right[0] - left[0]) * t, 0, 1),
    clamp(left[1] + (right[1] - left[1]) * t, 0, 1),
    clamp(left[2] + (right[2] - left[2]) * t, 0, 1),
  ]
}

function separateRgb(color: RgbUnit, anchor: RgbUnit, amount: number): RgbUnit {
  const t = clamp(amount, 0, 1)
  return [
    clamp(color[0] + (color[0] - anchor[0]) * t, 0, 1),
    clamp(color[1] + (color[1] - anchor[1]) * t, 0, 1),
    clamp(color[2] + (color[2] - anchor[2]) * t, 0, 1),
  ]
}

function unitLuma(color: RgbUnit) {
  return color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722
}

function unitChroma(color: RgbUnit) {
  return Math.max(...color) - Math.min(...color)
}

function hueUnit(red: number, green: number, blue: number) {
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const delta = max - min
  if (delta <= 0.0001) return 0
  if (max === red) return (((green - blue) / delta + 6) % 6) / 6
  if (max === green) return ((blue - red) / delta + 2) / 6
  return ((red - green) / delta + 4) / 6
}

function hueDelta(right: number, left: number) {
  const delta = right - left
  if (delta > 0.5) return delta - 1
  if (delta < -0.5) return delta + 1
  return delta
}

function smoothstep(edge0: number, edge1: number, value: number) {
  const x = clamp((value - edge0) / Math.max(edge1 - edge0, 0.0001), 0, 1)
  return x * x * (3 - 2 * x)
}

function rgbUnitCss(color: RgbUnit) {
  return `rgb(${Math.round(color[0] * 255)} ${Math.round(color[1] * 255)} ${Math.round(color[2] * 255)})`
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function loadDynamicImage(sources: string[], signal?: AbortSignal) {
  const candidates = [...new Set(sources.filter(Boolean))]
  if (!candidates.length) return Promise.reject(new Error('missing source'))
  if (signal?.aborted) return Promise.reject(abortError(signal))
  const key = candidates.join('\n')
  let entry = dynamicImageLoadPromises.get(key)
  if (!entry) {
    const controller = new AbortController()
    const request = loadDynamicImageCandidates(candidates, controller.signal)
    entry = { consumers: 0, controller, promise: request, settled: false }
    dynamicImageLoadPromises.set(key, entry)
    const current = entry
    const settle = () => {
      current.settled = true
      if (dynamicImageLoadPromises.get(key) === current) dynamicImageLoadPromises.delete(key)
    }
    void request.then(settle, settle)
  }
  entry.consumers += 1
  return waitForDynamicImageEntry(key, entry, signal)
}

function waitForDynamicImageEntry(key: string, entry: DynamicImageLoadEntry, signal?: AbortSignal) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    let finished = false
    const release = () => {
      entry.consumers = Math.max(0, entry.consumers - 1)
      if (!entry.consumers && !entry.settled) {
        if (dynamicImageLoadPromises.get(key) === entry) dynamicImageLoadPromises.delete(key)
        entry.controller.abort()
      }
    }
    const finish = (callback: () => void) => {
      if (finished) return
      finished = true
      signal?.removeEventListener('abort', handleAbort)
      release()
      callback()
    }
    const handleAbort = () => finish(() => reject(abortError(signal)))
    if (signal?.aborted) handleAbort()
    else signal?.addEventListener('abort', handleAbort, { once: true })
    void entry.promise.then(
      (image) => finish(() => resolve(image)),
      (error: unknown) => finish(() => reject(error instanceof Error ? error : new Error('image load failed'))),
    )
  })
}

async function loadDynamicImageCandidates(sources: readonly string[], signal: AbortSignal) {
  for (const source of sources) {
    if (signal.aborted) throw abortError(signal)
    try {
      return await loadDynamicImageSource(source, signal)
    } catch {
      if (signal.aborted) throw abortError(signal)
      // Continue with the thumbnail or next candidate.
    }
  }
  throw new Error('image load failed')
}

async function loadDynamicImageSource(source: string, signal: AbortSignal) {
  if (shouldFetchDynamicImage(source)) {
    const headers: Record<string, string> = {}
    const token = savedAccessToken()
    if (token) headers['x-access-token'] = token
    const blob = await fetchBoundedDynamicImageBlob(source, {
      credentials: 'include',
      headers,
    }, fetch, { signal })
    const objectUrl = URL.createObjectURL(blob)
    try {
      return await decodeDynamicImage(objectUrl, false, objectUrl, signal)
    } catch (error) {
      URL.revokeObjectURL(objectUrl)
      throw error
    }
  }
  return decodeDynamicImage(source, shouldUseAnonymousImage(source), null, signal)
}

function decodeDynamicImage(source: string, anonymous: boolean, objectUrl: string | null, signal: AbortSignal) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    const cleanup = () => signal.removeEventListener('abort', handleAbort)
    const handleAbort = () => {
      cleanup()
      image.onload = null
      image.onerror = null
      image.src = ''
      reject(abortError(signal))
    }
    if (anonymous) image.crossOrigin = 'anonymous'
    image.decoding = 'async'
    image.onload = () => {
      cleanup()
      if (objectUrl) window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0)
      resolve(image)
    }
    image.onerror = () => {
      cleanup()
      reject(new Error('image decode failed'))
    }
    if (signal.aborted) handleAbort()
    else {
      signal.addEventListener('abort', handleAbort, { once: true })
      image.src = source
    }
  })
}

function abortError(signal?: AbortSignal) {
  return signal?.reason instanceof Error ? signal.reason : new DOMException('背景图读取已取消', 'AbortError')
}

function shouldFetchDynamicImage(source: string) {
  if (typeof window === 'undefined' || !/^https?:/i.test(source)) return false
  try {
    return new URL(source, window.location.href).origin !== window.location.origin
  } catch {
    return false
  }
}

function shouldUseAnonymousImage(source: string) {
  if (typeof window === 'undefined' || !/^https?:/i.test(source)) return false
  try {
    return new URL(source, window.location.href).origin !== window.location.origin
  } catch {
    return false
  }
}

function createImageTexture(gl: WebGLRenderingContext, image: HTMLImageElement) {
  const texture = gl.createTexture()
  if (!texture) throw new Error('texture unavailable')
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1)
  // Keep browser image color conversion instead of forcing raw texture channels.
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
  return texture
}

type ManagedCanvasColorSpace = 'srgb' | 'display-p3'

function createFlowTexture(
  gl: WebGLRenderingContext,
  image: HTMLImageElement | null,
  flowSize: number,
  colorSpace: BackgroundRenderProfile['colorSpace'],
) {
  const texture = gl.createTexture()
  if (!texture) throw new Error('texture unavailable')
  // 程序化色场用单像素中性纹理启用着色器内的噪声流场，无需生成或下载占位图片。
  const size = image ? flowSize : 1
  const flow = image
    ? flowPixelsFromImage(image, flowSize, colorSpace)
    : { pixels: new Uint8Array([128, 128, 0, 128]), hasFlow: false }
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, flow.pixels)
  return { texture, hasFlow: flow.hasFlow }
}

function flowPixelsFromImage(
  image: HTMLImageElement,
  flowSize: number,
  colorSpace: BackgroundRenderProfile['colorSpace'],
) {
  const neutral = new Uint8Array(flowSize * flowSize * 4).fill(128)
  for (let index = 3; index < neutral.length; index += 4) neutral[index] = 128
  const canvas = document.createElement('canvas')
  canvas.width = flowSize
  canvas.height = flowSize
  const context = managed2dContext(canvas, colorSpace)
  if (!context) return { pixels: neutral, hasFlow: false }
  try {
    context.drawImage(image, 0, 0, flowSize, flowSize)
    const data = context.getImageData(0, 0, flowSize, flowSize).data
    const lumas = new Float32Array(flowSize * flowSize)
    const chromas = new Float32Array(flowSize * flowSize)
    const hues = new Float32Array(flowSize * flowSize)
    for (let index = 0; index < lumas.length; index += 1) {
      const offset = index * 4
      const red = data[offset] / 255
      const green = data[offset + 1] / 255
      const blue = data[offset + 2] / 255
      lumas[index] = 0.2126 * red + 0.7152 * green + 0.0722 * blue
      chromas[index] = Math.max(red, green, blue) - Math.min(red, green, blue)
      hues[index] = hueUnit(red, green, blue)
    }
    const output = new Uint8Array(flowSize * flowSize * 4)
    for (let y = 0; y < flowSize; y += 1) {
      for (let x = 0; x < flowSize; x += 1) {
        const index = y * flowSize + x
        const leftIndex = y * flowSize + Math.max(0, x - 1)
        const rightIndex = y * flowSize + Math.min(flowSize - 1, x + 1)
        const topIndex = Math.max(0, y - 1) * flowSize + x
        const bottomIndex = Math.min(flowSize - 1, y + 1) * flowSize + x
        const lumaDx = lumas[rightIndex] - lumas[leftIndex]
        const lumaDy = lumas[bottomIndex] - lumas[topIndex]
        const chromaDx = chromas[rightIndex] - chromas[leftIndex]
        const chromaDy = chromas[bottomIndex] - chromas[topIndex]
        const hueDx = hueDelta(hues[rightIndex], hues[leftIndex])
        const hueDy = hueDelta(hues[bottomIndex], hues[topIndex])
        const edgeX = lumaDx * 0.62 + chromaDx * 0.24 + hueDx * chromas[index] * 0.42
        const edgeY = lumaDy * 0.62 + chromaDy * 0.24 + hueDy * chromas[index] * 0.42
        const tangentX = -edgeY
        const tangentY = edgeX
        const radialX = (x / Math.max(1, flowSize - 1) - 0.5) * 0.18
        const radialY = (y / Math.max(1, flowSize - 1) - 0.5) * 0.18
        const length = Math.hypot(tangentX + radialX, tangentY + radialY) || 1
        const flowX = (tangentX + radialX) / length
        const flowY = (tangentY + radialY) / length
        const edgeEnergy = clamp(Math.hypot(edgeX, edgeY) * 3.4 + chromas[index] * 1.2, 0, 1)
        const offset = index * 4
        output[offset] = Math.round((flowX * 0.5 + 0.5) * 255)
        output[offset + 1] = Math.round((flowY * 0.5 + 0.5) * 255)
        output[offset + 2] = Math.round(edgeEnergy * 255)
        output[offset + 3] = Math.round(lumas[index] * 255)
      }
    }
    return { pixels: output, hasFlow: true }
  } catch {
    return { pixels: neutral, hasFlow: false }
  }
}

function managed2dContext(canvas: HTMLCanvasElement, colorSpace: BackgroundRenderProfile['colorSpace']) {
  const settings = {
    willReadFrequently: true,
    colorSpace: managedCanvasColorSpace(colorSpace),
  } as CanvasRenderingContext2DSettings & { colorSpace?: ManagedCanvasColorSpace }
  return canvas.getContext('2d', settings) ?? canvas.getContext('2d', { willReadFrequently: true })
}

function configureDrawingBufferColorSpace(
  gl: WebGLRenderingContext,
  colorSpace: BackgroundRenderProfile['colorSpace'],
) {
  const managedGl = gl as WebGLRenderingContext & { drawingBufferColorSpace?: ManagedCanvasColorSpace }
  if (!('drawingBufferColorSpace' in managedGl)) return
  try {
    managedGl.drawingBufferColorSpace = managedCanvasColorSpace(colorSpace)
  } catch {
    // Older WebKit builds expose the property before accepting assignments.
  }
}

function managedCanvasColorSpace(colorSpace: BackgroundRenderProfile['colorSpace']): ManagedCanvasColorSpace {
  return colorSpace === 'p3' ? 'display-p3' : 'srgb'
}

function canvasScale(width: number, height: number, settings: DynamicRenderSettings) {
  const dpr = Math.min(window.devicePixelRatio || 1, settings.maxDpr)
  const pixels = Math.max(1, width * height * dpr * dpr)
  return pixels > settings.maxPixels ? dpr * Math.sqrt(settings.maxPixels / pixels) : dpr
}

function resolveDynamicRenderSettings(
  quality: FullscreenDynamicBackgroundQuality,
  motionPreset: BackgroundMotionPreset,
): DynamicRenderSettings {
  const coarse = typeof window !== 'undefined' && window.matchMedia('(max-width: 780px), (pointer: coarse)').matches
  const resolvedQuality = quality === 'auto' ? (coarse ? 'balanced' : 'high') : quality
  if (resolvedQuality === 'static' || motionPreset === 'still') {
    return {
      flowSize: 64,
      targetFrameMs: 1000,
      maxDpr: 1,
      maxPixels: 960 * 540,
      strengthScale: 0,
      animate: false,
    }
  }
  const high = resolvedQuality === 'high'
  const slowMotion = motionPreset === 'slow'
  return {
    flowSize: high ? 128 : 96,
    targetFrameMs: slowMotion ? 42 : high ? 25 : 33,
    maxDpr: high ? 1.5 : coarse ? 1 : 1.25,
    maxPixels: high ? 1920 * 1080 : coarse ? 1280 * 720 : 1600 * 900,
    strengthScale: (high ? 1 : 0.86) * (slowMotion ? 0.72 : 1),
    animate: true,
  }
}

function resolveFullscreenMotionPreset(
  motionPreset: BackgroundAsset['motionPreset'] | undefined,
  motionEnabled: boolean,
): BackgroundMotionPreset {
  if (!motionEnabled) return 'still'
  return motionPreset === 'slow' ? 'slow' : 'soft'
}

function createProgram(gl: WebGLRenderingContext, vertexSource: string, fragmentSource: string) {
  const vertexShader = createShader(gl, gl.VERTEX_SHADER, vertexSource)
  const fragmentShader = createShader(gl, gl.FRAGMENT_SHADER, fragmentSource)
  if (!vertexShader || !fragmentShader) {
    if (vertexShader) gl.deleteShader(vertexShader)
    if (fragmentShader) gl.deleteShader(fragmentShader)
    return null
  }
  const program = gl.createProgram()
  if (!program) {
    gl.deleteShader(vertexShader)
    gl.deleteShader(fragmentShader)
    return null
  }
  gl.attachShader(program, vertexShader)
  gl.attachShader(program, fragmentShader)
  gl.linkProgram(program)
  gl.deleteShader(vertexShader)
  gl.deleteShader(fragmentShader)
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program
  gl.deleteProgram(program)
  return null
}

function createShader(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader
  gl.deleteShader(shader)
  return null
}
