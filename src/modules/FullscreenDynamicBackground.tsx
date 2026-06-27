import type { CSSProperties } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { BackgroundAsset } from './backgrounds'
import { backgroundAssetImageSrc, backgroundPaletteStyle } from './backgrounds'
import {
  backgroundRenderProfileStyle,
  createBackgroundRenderProfile,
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
  float time = u_time * 0.028;
  vec2 flowSample = texture2D(u_flow, uv).rg * 2.0 - 1.0;
  float localChroma = texture2D(u_flow, uv).b;
  float localLuma = texture2D(u_flow, uv).a;

  vec2 noisePoint = uv * vec2(2.2, 1.6) + vec2(time, -time * 0.72);
  vec2 noiseFlow = vec2(
    fbm(noisePoint + vec2(2.7, 0.2)),
    fbm(noisePoint.yx + vec2(-1.4, 3.6))
  ) - 0.5;
  vec2 pulse = vec2(
    sin(time * 1.8 + localLuma * 4.6),
    cos(time * 1.42 + localChroma * 5.2)
  ) * 0.006;
  vec2 direction = mix(noiseFlow, flowSample, clamp(u_has_flow, 0.0, 1.0) * 0.76);
  direction = (direction * (0.026 + localChroma * 0.026) + pulse) * u_strength;

  vec3 color = sampleSoft(uv + direction, direction);
  vec3 palette = mix(u_primary, u_secondary, smoothstep(0.12, 0.92, fbm(uv * 1.4 + time)));
  palette = mix(palette, u_accent, smoothstep(0.42, 0.86, localChroma + noiseFlow.x * 0.34));
  color = mix(color, palette, 0.18 + u_strength * 0.08);
  color = mix(color, vec3(luma(color)), 0.12);
  color = pow(max(color, vec3(0.0)), vec3(0.92));
  color *= 0.74 + localLuma * 0.24;

  float vignette = smoothstep(0.9, 0.18, distance(v_uv, vec2(0.5)));
  color *= mix(0.52, 1.0, vignette);
  color = mix(color, vec3(0.02, 0.02, 0.024), u_scrim * 0.42);
  gl_FragColor = vec4(color, 1.0);
}
`

const FLOW_SIZE = 96

export function FullscreenDynamicBackground({
  asset,
  motionEnabled,
  profile,
}: {
  asset: BackgroundAsset | null
  motionEnabled: boolean
  profile?: BackgroundRenderProfile
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [ready, setReady] = useState(false)
  const src = backgroundAssetImageSrc(asset, 'full')
  const thumbnailSrc = backgroundAssetImageSrc(asset, 'thumbnail')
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
    ready ? 'webgl-ready' : 'webgl-fallback',
  ].join(' ')

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !src || !motionEnabled || asset?.motionPreset === 'still') {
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
        flow = createFlowTexture(gl, image)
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
        primary: gl.getUniformLocation(program, 'u_primary'),
        secondary: gl.getUniformLocation(program, 'u_secondary'),
        accent: gl.getUniformLocation(program, 'u_accent'),
      }
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const animate = !reduceMotion
      let didSetReady = false

      gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer)
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)

      const resize = () => {
        const rect = canvas.getBoundingClientRect()
        const scale = canvasScale(rect.width, rect.height)
        const width = Math.max(1, Math.round(rect.width * scale))
        const height = Math.max(1, Math.round(rect.height * scale))
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width
          canvas.height = height
        }
        gl.viewport(0, 0, width, height)
        return { width, height }
      }

      const render = (time: number) => {
        if (disposed) return
        if (animate && time - lastRender < 33) {
          frame = window.requestAnimationFrame(render)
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
        gl.uniform1f(uniforms.strength, renderProfile.dynamicStrength)
        gl.uniform1f(uniforms.scrim, renderProfile.scrimOpacity)
        gl.uniform3fv(uniforms.primary, renderProfile.primary)
        gl.uniform3fv(uniforms.secondary, renderProfile.secondary)
        gl.uniform3fv(uniforms.accent, renderProfile.accent)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        if (!didSetReady) {
          didSetReady = true
          setReady(true)
        }
        if (animate) frame = window.requestAnimationFrame(render)
      }

      const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => resize())
      observer?.observe(canvas)
      render(0)

      return () => {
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
    renderProfile.dynamicStrength,
    renderProfile.primary,
    renderProfile.scrimOpacity,
    renderProfile.secondary,
    src,
    thumbnailSrc,
  ])

  return (
    <div className={classes} style={style} aria-hidden="true">
      <canvas ref={canvasRef} />
      {src || thumbnailSrc ? <img src={thumbnailSrc || src} alt="" draggable={false} /> : null}
      <span className="fullscreen-background-color" />
      <span className="fullscreen-background-scrim" />
      <span className="fullscreen-background-vignette" />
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
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
  return texture
}

function createFlowTexture(gl: WebGLRenderingContext, image: HTMLImageElement) {
  const texture = gl.createTexture()
  if (!texture) throw new Error('texture unavailable')
  const flow = flowPixelsFromImage(image)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FLOW_SIZE, FLOW_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, flow.pixels)
  return { texture, hasFlow: flow.hasFlow }
}

function flowPixelsFromImage(image: HTMLImageElement) {
  const neutral = new Uint8Array(FLOW_SIZE * FLOW_SIZE * 4).fill(128)
  for (let index = 3; index < neutral.length; index += 4) neutral[index] = 128
  const canvas = document.createElement('canvas')
  canvas.width = FLOW_SIZE
  canvas.height = FLOW_SIZE
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return { pixels: neutral, hasFlow: false }
  try {
    context.drawImage(image, 0, 0, FLOW_SIZE, FLOW_SIZE)
    const data = context.getImageData(0, 0, FLOW_SIZE, FLOW_SIZE).data
    const lumas = new Float32Array(FLOW_SIZE * FLOW_SIZE)
    const chromas = new Float32Array(FLOW_SIZE * FLOW_SIZE)
    for (let index = 0; index < lumas.length; index += 1) {
      const offset = index * 4
      const red = data[offset] / 255
      const green = data[offset + 1] / 255
      const blue = data[offset + 2] / 255
      lumas[index] = 0.2126 * red + 0.7152 * green + 0.0722 * blue
      chromas[index] = Math.max(red, green, blue) - Math.min(red, green, blue)
    }
    const output = new Uint8Array(FLOW_SIZE * FLOW_SIZE * 4)
    for (let y = 0; y < FLOW_SIZE; y += 1) {
      for (let x = 0; x < FLOW_SIZE; x += 1) {
        const index = y * FLOW_SIZE + x
        const left = lumas[y * FLOW_SIZE + Math.max(0, x - 1)]
        const right = lumas[y * FLOW_SIZE + Math.min(FLOW_SIZE - 1, x + 1)]
        const top = lumas[Math.max(0, y - 1) * FLOW_SIZE + x]
        const bottom = lumas[Math.min(FLOW_SIZE - 1, y + 1) * FLOW_SIZE + x]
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

function canvasScale(width: number, height: number) {
  const coarse = window.matchMedia('(max-width: 780px), (pointer: coarse)').matches
  const maxDpr = coarse ? 1 : 1.5
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr)
  const maxPixels = coarse ? 1280 * 720 : 1920 * 1080
  const pixels = Math.max(1, width * height * dpr * dpr)
  return pixels > maxPixels ? dpr * Math.sqrt(maxPixels / pixels) : dpr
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
