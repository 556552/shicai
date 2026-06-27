import type { CSSProperties } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { BackgroundAsset } from './backgrounds'
import { backgroundAssetImageSrc, backgroundPaletteStyle } from './backgrounds'
import {
  backgroundRenderProfileClassName,
  backgroundRenderProfileStyle,
  createBackgroundRenderProfile,
  type BackgroundRenderQuality,
  type BackgroundRenderProfile,
} from './backgroundColorPipeline'

const VERTEX_SHADER = `
attribute vec2 a_position;
varying vec2 v_uv;

void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`

const FRAGMENT_SHADER = `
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

export type FullscreenDynamicBackgroundQuality = BackgroundRenderQuality

type DynamicRenderSettings = {
  flowSize: number
  targetFrameMs: number
  maxDpr: number
  maxPixels: number
  strengthScale: number
  animate: boolean
}

export function FullscreenDynamicBackground({
  asset,
  motionEnabled,
  profile,
  quality = 'auto',
}: {
  asset: BackgroundAsset | null
  motionEnabled: boolean
  profile?: BackgroundRenderProfile
  quality?: FullscreenDynamicBackgroundQuality
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [ready, setReady] = useState(false)
  const src = backgroundAssetImageSrc(asset, 'full')
  const thumbnailSrc = backgroundAssetImageSrc(asset, 'thumbnail')
  const renderSettings = useMemo(
    () => resolveDynamicRenderSettings(quality, asset?.motionPreset),
    [asset?.motionPreset, quality],
  )
  const renderProfile = useMemo(
    () => profile ?? createBackgroundRenderProfile(asset?.palette),
    [asset?.palette, profile],
  )
  const style = useMemo(
    () => ({
      ...backgroundPaletteStyle(asset?.palette),
      ...backgroundRenderProfileStyle(renderProfile),
    }) as CSSProperties,
    [asset?.palette, renderProfile],
  )
  const motionClass = motionEnabled && asset?.motionPreset !== 'still'
    ? `motion-${asset?.motionPreset ?? 'soft'} motion-dynamic`
    : 'motion-still'
  const classes = [
    'fullscreen-background',
    'fullscreen-dynamic-background',
    src ? 'has-image' : 'fallback',
    motionClass,
    `quality-${quality}`,
    backgroundRenderProfileClassName(renderProfile),
    ready ? 'webgl-ready' : 'webgl-fallback',
  ].join(' ')

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !src || !motionEnabled || !renderSettings.animate) {
      setReady(false)
      return
    }

    let disposed = false
    let frame = 0
    let lastRender = 0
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
      const image = await loadDynamicImage([src, thumbnailSrc].filter(Boolean)).catch(() => null)
      if (!image || disposed) {
        setReady(false)
        return
      }

      const program = createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER)
      const positionBuffer = gl.createBuffer()
      if (!program || !positionBuffer) {
        if (program) gl.deleteProgram(program)
        if (positionBuffer) gl.deleteBuffer(positionBuffer)
        setReady(false)
        return
      }

      let imageTexture: WebGLTexture
      let flow: { texture: WebGLTexture; hasFlow: boolean }
      try {
        imageTexture = createImageTexture(gl, image)
        flow = createFlowTexture(gl, image, renderSettings.flowSize, renderProfile.colorSpace)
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
      }
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const animate = !reduceMotion && renderSettings.animate
      let didSetReady = false
      let paused = typeof document !== 'undefined' && document.visibilityState === 'hidden'

      gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer)
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)

      const resize = () => {
        const rect = canvas.getBoundingClientRect()
        const scale = canvasScale(rect.width, rect.height, renderSettings)
        const width = Math.max(1, Math.round(rect.width * scale))
        const height = Math.max(1, Math.round(rect.height * scale))
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width
          canvas.height = height
        }
        gl.viewport(0, 0, width, height)
        return { width, height }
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
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, imageTexture)
        gl.activeTexture(gl.TEXTURE1)
        gl.bindTexture(gl.TEXTURE_2D, flow.texture)
        gl.uniform1i(uniforms.image, 0)
        gl.uniform1i(uniforms.flow, 1)
        gl.uniform2f(uniforms.resolution, width, height)
        gl.uniform2f(uniforms.imageResolution, image.naturalWidth || 1, image.naturalHeight || 1)
        gl.uniform1f(uniforms.time, animate ? time / 1000 : 0)
        gl.uniform1f(uniforms.hasFlow, flow.hasFlow ? 1 : 0)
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
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        if (!didSetReady) {
          didSetReady = true
          setReady(true)
        }
        scheduleNextFrame()
      }

      const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => resize())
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
      document.addEventListener('visibilitychange', handleVisibilityChange)
      render(0)

      return () => {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
        observer?.disconnect()
        if (frame) window.cancelAnimationFrame(frame)
        gl.deleteTexture(imageTexture)
        gl.deleteTexture(flow.texture)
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
      .catch(() => setReady(false))

    return () => {
      cleanedUp = true
      disposed = true
      if (frame) window.cancelAnimationFrame(frame)
      cleanup?.()
      canvas.removeEventListener('webglcontextlost', handleContextLost)
    }
  }, [
    asset?.motionPreset,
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
    src,
    thumbnailSrc,
  ])

  return (
    <div className={classes} style={style} aria-hidden="true">
      <canvas ref={canvasRef} />
      {src || thumbnailSrc ? <img className="fallback-blur" src={thumbnailSrc || src} alt="" draggable={false} /> : null}
      <span className="fullscreen-background-color" />
      <span className="fullscreen-background-flow" />
      <span className="fullscreen-background-scrim readability-scrim" />
      <span className="fullscreen-background-vignette vignette" />
    </div>
  )
}

function loadDynamicImage(sources: string[]) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const [source, ...rest] = sources
    if (!source) {
      reject(new Error('missing source'))
      return
    }
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = () => {
      if (rest.length) void loadDynamicImage(rest).then(resolve, reject)
      else reject(new Error('image load failed'))
    }
    image.src = source
  })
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
  image: HTMLImageElement,
  flowSize: number,
  colorSpace: BackgroundRenderProfile['colorSpace'],
) {
  const texture = gl.createTexture()
  if (!texture) throw new Error('texture unavailable')
  const flow = flowPixelsFromImage(image, flowSize, colorSpace)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, flowSize, flowSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, flow.pixels)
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
    for (let index = 0; index < lumas.length; index += 1) {
      const offset = index * 4
      const red = data[offset] / 255
      const green = data[offset + 1] / 255
      const blue = data[offset + 2] / 255
      lumas[index] = 0.2126 * red + 0.7152 * green + 0.0722 * blue
      chromas[index] = Math.max(red, green, blue) - Math.min(red, green, blue)
    }
    const output = new Uint8Array(flowSize * flowSize * 4)
    for (let y = 0; y < flowSize; y += 1) {
      for (let x = 0; x < flowSize; x += 1) {
        const index = y * flowSize + x
        const left = lumas[y * flowSize + Math.max(0, x - 1)]
        const right = lumas[y * flowSize + Math.min(flowSize - 1, x + 1)]
        const top = lumas[Math.max(0, y - 1) * flowSize + x]
        const bottom = lumas[Math.min(flowSize - 1, y + 1) * flowSize + x]
        const dx = right - left
        const dy = bottom - top
        const length = Math.hypot(dx, dy) || 1
        const flowX = -dy / length
        const flowY = dx / length
        const offset = index * 4
        output[offset] = Math.round((flowX * 0.5 + 0.5) * 255)
        output[offset + 1] = Math.round((flowY * 0.5 + 0.5) * 255)
        output[offset + 2] = Math.round(Math.min(1, chromas[index] * 1.7) * 255)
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
  motionPreset: BackgroundAsset['motionPreset'] | undefined,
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
