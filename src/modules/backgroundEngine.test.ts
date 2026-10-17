import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBackgroundRenderProfile, type BackgroundRenderQuality } from './backgroundColorPipeline'
import { createBackgroundEngine, NEUTRAL_BACKGROUND_FLOW } from './backgroundEngine'
import { DEFAULT_APPLE_AMBIENT_PALETTE } from './backgroundScene'

function engineHarness(quality: BackgroundRenderQuality = 'auto') {
  let now = 100
  let sequence = 0
  const timers = new Map<number, () => void>()
  const frames = new Map<number, FrameRequestCallback>()
  const viewports: number[][] = []
  const gl = {
    createShader: vi.fn(() => ({})), createProgram: vi.fn(() => ({})),
    createBuffer: vi.fn(() => ({})), createTexture: vi.fn(() => ({})),
    getShaderParameter: vi.fn(() => true), getProgramParameter: vi.fn(() => true),
    getAttribLocation: vi.fn(() => 0), getUniformLocation: vi.fn((_, name: string) => name),
    viewport: vi.fn((...dimensions: number[]) => viewports.push(dimensions)),
    drawArrays: vi.fn(), getExtension: vi.fn(() => null),
    shaderSource: vi.fn(), compileShader: vi.fn(), attachShader: vi.fn(), linkProgram: vi.fn(),
    deleteShader: vi.fn(), deleteProgram: vi.fn(), deleteBuffer: vi.fn(), deleteTexture: vi.fn(),
    bindTexture: vi.fn(), pixelStorei: vi.fn(), texParameteri: vi.fn(), texImage2D: vi.fn(),
    bindBuffer: vi.fn(), bufferData: vi.fn(), useProgram: vi.fn(), enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(), activeTexture: vi.fn(), uniform1i: vi.fn(),
    uniform1f: vi.fn(), uniform2f: vi.fn(), uniform3fv: vi.fn<(name: string, value: Float32List) => void>(),
  }
  const canvas = Object.assign(new EventTarget(), {
    width: 300, height: 150, isConnected: true,
    getContext: vi.fn(() => gl),
    getBoundingClientRect: vi.fn(() => ({ width: 5120, height: 2880 })),
  })
  const browserWindow = Object.assign(new EventTarget(), {
    setTimeout: vi.fn((callback: () => void) => { const id = ++sequence; timers.set(id, callback); return id }),
    clearTimeout: vi.fn((id: number) => timers.delete(id)),
    requestAnimationFrame: vi.fn((callback: FrameRequestCallback) => { const id = ++sequence; frames.set(id, callback); return id }),
    cancelAnimationFrame: vi.fn((id: number) => frames.delete(id)),
  })
  vi.stubGlobal('window', browserWindow)
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
  vi.stubGlobal('performance', { now: () => now })
  vi.stubGlobal('ResizeObserver', undefined)
  const onState = vi.fn()
  const engine = createBackgroundEngine(canvas as unknown as HTMLCanvasElement, {
    quality,
    profile: createBackgroundRenderProfile(null),
    slow: false,
    renderStyle: 'appleAmbient',
    scene: { palette: DEFAULT_APPLE_AMBIENT_PALETTE, flow: NEUTRAL_BACKGROUND_FLOW, flowSize: 1 },
    onState,
  })
  if (!engine) throw new Error('mock renderer did not initialize')
  const tick = (elapsed: number) => {
    now += elapsed
    const pendingTimers = [...timers]
    timers.clear()
    pendingTimers.forEach(([, callback]) => callback())
    const pendingFrames = [...frames]
    frames.clear()
    pendingFrames.forEach(([, callback]) => callback(now))
  }
  return { engine, canvas, gl, onState, tick, timers, frames, viewports, browserWindow }
}

afterEach(() => vi.unstubAllGlobals())

describe('background engine performance governor', () => {
  it('renders a static scene once and leaves no pending animation work', () => {
    const { engine, gl, onState, timers, frames, tick } = engineHarness('static')
    expect(gl.drawArrays).toHaveBeenCalledOnce()
    expect(onState).toHaveBeenLastCalledWith('static')
    expect(timers.size + frames.size).toBe(0)
    tick(1000)
    expect(gl.drawArrays).toHaveBeenCalledOnce()
    engine.dispose()
  })

  it('keeps the 30 fps target on a 100 Hz display instead of slipping to 25 fps', () => {
    const { engine, gl, tick } = engineHarness()
    const initialDraws = gl.drawArrays.mock.calls.length
    for (let refresh = 0; refresh < 100; refresh += 1) tick(10)
    const frames = gl.drawArrays.mock.calls.length - initialDraws
    expect(frames).toBeGreaterThanOrEqual(29)
    expect(frames).toBeLessThanOrEqual(30)
    engine.dispose()
  })

  it('reduces the internal buffer in stages and freezes after persistent slow frames', () => {
    const { engine, canvas, gl, onState, tick, timers, frames, viewports } = engineHarness()
    expect(canvas.width * canvas.height).toBe(960 * 540)
    for (let frame = 0; frame < 200; frame += 1) tick(100)
    const pixelCounts = viewports.map(([, , width, height]) => width * height)
    expect(pixelCounts).toHaveLength(4)
    expect(pixelCounts.every((pixels, index) => index === 0 || pixels < pixelCounts[index - 1])).toBe(true)
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(960 * 540 * 0.35)
    expect(onState).toHaveBeenLastCalledWith('static')
    expect(timers.size + frames.size).toBe(0)
    const draws = gl.drawArrays.mock.calls.length
    tick(10_000)
    expect(gl.drawArrays).toHaveBeenCalledTimes(draws)
    engine.dispose()
  })

  it.each(['auto', 'balanced', 'high'] as const)('keeps normal frames at the %s pixel ceiling without resolution creep', (quality) => {
    const { engine, canvas, onState, tick, timers, frames, viewports } = engineHarness(quality)
    const ceiling = quality === 'high' ? 1280 * 720 : 960 * 540
    for (let frame = 0; frame < 360; frame += 1) tick(1000 / 30)
    expect(canvas.width * canvas.height).toBe(ceiling)
    expect(viewports).toHaveLength(1)
    expect(onState).toHaveBeenLastCalledWith('running')
    expect(timers.size + frames.size).toBe(1)
    engine.dispose()
  })

  it('cancels pending timers and releases owned GPU resources on disposal', () => {
    const { engine, gl, tick, timers, frames, browserWindow } = engineHarness()
    expect(timers.size).toBe(1)
    const draws = gl.drawArrays.mock.calls.length
    engine.dispose()
    expect(browserWindow.clearTimeout).toHaveBeenCalledOnce()
    expect(timers.size + frames.size).toBe(0)
    expect(gl.deleteTexture).toHaveBeenCalledTimes(2)
    expect(gl.deleteBuffer).toHaveBeenCalledOnce()
    expect(gl.deleteProgram).toHaveBeenCalledOnce()
    tick(1000)
    expect(gl.drawArrays).toHaveBeenCalledTimes(draws)
  })

  it('uploads every spatial color to its named uniform', () => {
    const { engine, gl } = engineHarness()
    for (const [field, color] of [
      ['left_field', DEFAULT_APPLE_AMBIENT_PALETTE.leftField],
      ['right_field', DEFAULT_APPLE_AMBIENT_PALETTE.rightField],
      ['center_field', DEFAULT_APPLE_AMBIENT_PALETTE.centerField],
      ['highlight', DEFAULT_APPLE_AMBIENT_PALETTE.highlight],
      ['shadow', DEFAULT_APPLE_AMBIENT_PALETTE.shadow],
      ['average', DEFAULT_APPLE_AMBIENT_PALETTE.average],
    ] as const) {
      const call = gl.uniform3fv.mock.calls.find((entry) => entry[0] === `u_${field}`)
      expect(call).toBeDefined()
      color.forEach((channel, index) => {
        expect((call![1] as Float32Array)[index]).toBeCloseTo(channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4, 6)
      })
    }
    engine.dispose()
  })
})