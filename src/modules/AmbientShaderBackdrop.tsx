import { useEffect, useRef, useState } from 'react'
import type { AmbientVisual } from './visualIdentity'

export type AmbientShaderBackdropProps = {
  visual: AmbientVisual
  className?: string
}

const VERTEX_SHADER_SOURCE = `
attribute vec2 a_position;
varying vec2 v_uv;

void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`

const FRAGMENT_SHADER_SOURCE = `
precision highp float;

uniform vec2 u_resolution;
uniform float u_time;
uniform float u_seed;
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
  for (int octave = 0; octave < 5; octave++) {
    value += amplitude * noise(point);
    point = point * 2.02 + vec2(19.7, 3.1);
    amplitude *= 0.52;
  }
  return value;
}

void main() {
  vec2 uv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
  vec2 point = uv * 2.0 - 1.0;
  point.x *= u_resolution.x / max(u_resolution.y, 1.0);

  float time = u_time * 0.055;
  vec2 drift = vec2(time + u_seed * 0.013, -time * 0.72 + u_seed * 0.021);
  float field = fbm(point * 1.28 + drift);
  float detail = fbm(point * 2.8 - drift.yx * 0.65);
  float ribbon = smoothstep(0.56, 0.08, abs(sin((point.x * 1.35 + point.y * 0.86 + field * 1.7) * 2.6 + time * 3.2)));

  vec3 color = mix(u_primary, u_secondary, smoothstep(0.18, 0.92, field));
  color = mix(color, u_accent, ribbon * 0.42 + detail * 0.16);
  color += pow(max(0.0, 1.0 - length(point * vec2(0.92, 1.14))), 2.4) * 0.26;
  color *= 0.72 + detail * 0.42;

  float alpha = 0.52 + ribbon * 0.22;
  gl_FragColor = vec4(color, alpha);
}
`

export function AmbientShaderBackdrop({ visual, className }: AmbientShaderBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    let frame = 0
    let disposed = false
    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: false,
      depth: false,
      powerPreference: 'high-performance',
      premultipliedAlpha: true,
    })

    if (!gl) {
      setReady(false)
      return
    }

    const program = createProgram(gl, VERTEX_SHADER_SOURCE, FRAGMENT_SHADER_SOURCE)
    if (!program) {
      setReady(false)
      return
    }

    const positionBuffer = gl.createBuffer()
    if (!positionBuffer) {
      gl.deleteProgram(program)
      setReady(false)
      return
    }

    const positionLocation = gl.getAttribLocation(program, 'a_position')
    if (positionLocation < 0) {
      gl.deleteBuffer(positionBuffer)
      gl.deleteProgram(program)
      setReady(false)
      return
    }
    const uniforms = {
      resolution: gl.getUniformLocation(program, 'u_resolution'),
      time: gl.getUniformLocation(program, 'u_time'),
      seed: gl.getUniformLocation(program, 'u_seed'),
      primary: gl.getUniformLocation(program, 'u_primary'),
      secondary: gl.getUniformLocation(program, 'u_secondary'),
      accent: gl.getUniformLocation(program, 'u_accent'),
    }
    const colors = [
      cssColorToRgb(visual.palette.primary, [1, 0.216, 0.373]),
      cssColorToRgb(visual.palette.secondary, [0.04, 0.518, 1]),
      cssColorToRgb(visual.palette.accent, [1, 0.839, 0.04]),
    ]
    const seed = (hashString(visual.key) % 10000) / 100
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let didSetReady = false

    // WebGL is an enhancement here; if setup fails, the CSS gradient fallback remains visible.
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    )

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const scale = Math.min(window.devicePixelRatio || 1, 1.6)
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
      const { width, height } = resize()
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.useProgram(program)
      gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer)
      gl.enableVertexAttribArray(positionLocation)
      gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0)
      gl.uniform2f(uniforms.resolution, width, height)
      gl.uniform1f(uniforms.time, reduceMotion ? 0 : time / 1000)
      gl.uniform1f(uniforms.seed, seed)
      gl.uniform3fv(uniforms.primary, colors[0])
      gl.uniform3fv(uniforms.secondary, colors[1])
      gl.uniform3fv(uniforms.accent, colors[2])
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      if (!didSetReady) {
        didSetReady = true
        setReady(true)
      }
      if (!reduceMotion) frame = window.requestAnimationFrame(render)
    }

    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => resize())
    observer?.observe(canvas)
    render(0)

    return () => {
      disposed = true
      if (frame) window.cancelAnimationFrame(frame)
      observer?.disconnect()
      gl.deleteBuffer(positionBuffer)
      gl.deleteProgram(program)
    }
  }, [
    visual.key,
    visual.palette.accent,
    visual.palette.primary,
    visual.palette.secondary,
  ])

  const classes = ['ambient-shader-backdrop', ready ? 'ready' : 'fallback', className].filter(Boolean).join(' ')

  return (
    <span className={classes} aria-hidden="true">
      <canvas ref={canvasRef} />
    </span>
  )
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

function cssColorToRgb(value: string, fallback: [number, number, number]) {
  if (typeof window === 'undefined') return fallback
  const probe = document.createElement('span')
  probe.style.color = value
  probe.style.position = 'fixed'
  probe.style.pointerEvents = 'none'
  probe.style.visibility = 'hidden'
  document.body.appendChild(probe)
  const computed = window.getComputedStyle(probe).color
  probe.remove()
  const channels = computed.match(/[\d.]+/g)?.slice(0, 3).map(Number)
  if (!channels || channels.length < 3) return fallback
  return [
    clamp01(channels[0] / 255),
    clamp01(channels[1] / 255),
    clamp01(channels[2] / 255),
  ] as [number, number, number]
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value))
}

function hashString(value: string) {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}
