import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBackgroundRenderProfile, type BackgroundRenderQuality } from './backgroundColorPipeline'
import { createBackgroundEngine, NEUTRAL_BACKGROUND_FLOW, type BackgroundEngineScene } from './backgroundEngine'
import { artworkFieldFromPixels, convertArtworkField, encodeArtworkField, type ArtworkField } from './backgroundArtworkField'
import { rgbToLab } from './backgroundPerceptualColor'
import { DEFAULT_APPLE_AMBIENT_PALETTE } from './backgroundScene'
import * as backgroundMotion from './backgroundMotion'

function artwork(red: number, green = red, blue = red, colorSpace: 'srgb' | 'p3' = 'srgb'): ArtworkField {
  return artworkFieldFromPixels(new Uint8Array([red, green, blue, 255]), 1, 1, colorSpace)!
}

function artworkScene(field: ArtworkField): BackgroundEngineScene {
  return {
    palette: { ...DEFAULT_APPLE_AMBIENT_PALETTE, colorSpace: field.colorSpace },
    flow: NEUTRAL_BACKGROUND_FLOW, flowSize: 1, artwork: field,
  }
}

function engineHarness(
  quality: BackgroundRenderQuality = 'auto',
  scene: BackgroundEngineScene = { palette: DEFAULT_APPLE_AMBIENT_PALETTE, flow: NEUTRAL_BACKGROUND_FLOW, flowSize: 1 },
  renderStyle: 'appleAmbient' | 'image' = 'appleAmbient',
) {
  let now = 100
  let sequence = 0
  const timers = new Map<number, () => void>()
  const frames = new Map<number, FrameRequestCallback>()
  const viewports: number[][] = []
  const gl = {
    createShader: vi.fn(() => ({})), createProgram: vi.fn(() => ({})),
    createBuffer: vi.fn(() => ({})), createTexture: vi.fn(() => ({ id: ++sequence })),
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
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    createElement: vi.fn(() => ({ width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }) })),
  }))
  vi.stubGlobal('performance', { now: () => now })
  vi.stubGlobal('ResizeObserver', undefined)
  const onState = vi.fn()
  const engine = createBackgroundEngine(canvas as unknown as HTMLCanvasElement, {
    quality,
    profile: createBackgroundRenderProfile(null),
    slow: false,
    renderStyle,
    scene,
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

function previousArtworkColors(gl: ReturnType<typeof engineHarness>['gl']) {
  const pixels = gl.texImage2D.mock.calls.at(-1)?.[8] as Uint8Array
  const scale = gl.uniform3fv.mock.calls.filter(([name]) => name === 'u_previous_artwork_scale').at(-1)![1]
  const offset = gl.uniform3fv.mock.calls.filter(([name]) => name === 'u_previous_artwork_offset').at(-1)![1]
  return Array.from({ length: pixels.length / 4 }, (_, i) => [0, 1, 2].map(channel => pixels[i * 4 + channel] / 255 * scale[channel] + offset[channel]))
}

afterEach(() => vi.unstubAllGlobals())

describe('background engine performance governor', () => {
  it('uploads only the bounded mesh needed by the source and physical aspect bucket', () => {
    const { engine, canvas, gl, tick, browserWindow } = engineHarness()
    expect(gl.drawArrays.mock.calls.at(-1)![2]).toBe(4)
    expect(gl.bufferData).toHaveBeenCalledOnce()
    engine.updateScene(artworkScene(artwork(80)))
    tick(1000 / 30)
    const ordinaryVertices = gl.drawArrays.mock.calls.at(-1)![2] as number
    expect(ordinaryVertices).toBeGreaterThan(4)
    expect(ordinaryVertices).toBeLessThan(12_000)
    const uploads = gl.bufferData.mock.calls.length
    for (let frame = 0; frame < 30; frame += 1) tick(1000 / 30)
    browserWindow.dispatchEvent(new Event('resize'))
    tick(1000 / 30)
    expect(gl.bufferData).toHaveBeenCalledTimes(uploads)
    canvas.getBoundingClientRect.mockReturnValue({ width: 5000, height: 1000 })
    browserWindow.dispatchEvent(new Event('resize'))
    tick(1000 / 30)
    expect(gl.drawArrays.mock.calls.at(-1)![2]).toBe(24830)
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    tick(1000 / 30)
    expect(gl.bufferData).toHaveBeenCalledTimes(uploads + 2)
    engine.updateScene({ palette: DEFAULT_APPLE_AMBIENT_PALETTE, flow: NEUTRAL_BACKGROUND_FLOW, flowSize: 1 })
    for (let frame = 0; frame < 60; frame += 1) tick(1000 / 30)
    // 切图完成后上一张图片不再参与显示，无图分支退回四顶点。
    expect(gl.drawArrays.mock.calls.at(-1)![2]).toBe(4)
    engine.dispose()
  })

  it('renders a static scene once and leaves no pending animation work', () => {
    const { engine, gl, onState, timers, frames, tick } = engineHarness('static')
    expect(gl.drawArrays).toHaveBeenCalledOnce()
    expect(onState).toHaveBeenLastCalledWith('static')
    expect(timers.size + frames.size).toBe(0)
    tick(1000)
    expect(gl.drawArrays).toHaveBeenCalledOnce()
    engine.dispose()
  })

  it('ignores sparse static redraws when deciding whether animation is too slow', () => {
    const { engine, canvas, onState, tick, timers, frames, browserWindow } = engineHarness('static')
    for (let i = 0; i < 200; i += 1) {
      tick(100)
      browserWindow.dispatchEvent(new Event('resize'))
    }
    expect(canvas.width * canvas.height).toBe(960 * 540)
    engine.updateProfile(createBackgroundRenderProfile(null), 'auto', false)
    tick(1000 / 30)
    expect(onState).toHaveBeenLastCalledWith('running')
    expect(timers.size + frames.size).toBeGreaterThan(0)
    engine.dispose()
  })

  it('starts a fresh load window after a deliberate static interval', () => {
    const { engine, canvas, tick, viewports } = engineHarness()
    for (let i = 0; i < 25; i += 1) tick(100)
    expect(viewports).toHaveLength(1)
    engine.updateProfile(createBackgroundRenderProfile(null), 'static', false)
    tick(10_000)
    engine.updateProfile(createBackgroundRenderProfile(null), 'auto', false)
    for (let i = 0; i < 3; i += 1) tick(1000 / 30)
    expect(canvas.width * canvas.height).toBe(960 * 540)
    expect(viewports).toHaveLength(1)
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
    expect(gl.deleteTexture).toHaveBeenCalledTimes(4)
    expect(gl.deleteBuffer).toHaveBeenCalledOnce()
    expect(gl.deleteProgram).toHaveBeenCalledOnce()
    tick(1000)
    expect(gl.drawArrays).toHaveBeenCalledTimes(draws)
  })

  it('freezes zero-strength transport and resumes from its current phase without a jump', () => {
    const { engine, gl, tick, timers, frames } = engineHarness()
    for (let i = 0; i < 8; i += 1) tick(1000 / 30)
    const time = () => gl.uniform1f.mock.calls.filter(([name]) => name === 'u_time').at(-1)![1] as number
    const previous = time()
    engine.updateProfile({ ...createBackgroundRenderProfile(null), dynamicStrength: 0 }, 'auto', false)
    const draws = gl.drawArrays.mock.calls.length
    for (let i = 0; i < 10; i += 1) tick(100)
    expect(time()).toBe(previous)
    expect(gl.drawArrays.mock.calls.length).toBe(draws)
    expect(timers.size + frames.size).toBe(0)
    engine.updateProfile({ ...createBackgroundRenderProfile(null), dynamicStrength: 0.1 }, 'auto', false)
    tick(1000 / 30)
    expect(time()).toBeCloseTo(previous, 6)
    tick(1000 / 30)
    expect(time() - previous).toBeCloseTo(0.1 / 30, 6)
    engine.dispose()
  })

  it('settles the selected artwork when motion stops halfway through a transition', () => {
    const { engine, gl, tick, timers, frames } = engineHarness('auto', artworkScene(artwork(0)))
    engine.updateScene(artworkScene(artwork(255)))
    for (let i = 0; i < 24; i += 1) tick(1000 / 30)
    const uniform = (name: string) => gl.uniform1f.mock.calls.filter(([key]) => key === name).at(-1)![1] as number
    expect(uniform('u_transition')).toBeGreaterThan(0.3)
    expect(uniform('u_transition')).toBeLessThan(0.7)
    const phase = uniform('u_time')
    engine.updateProfile({ ...createBackgroundRenderProfile(null), dynamicStrength: 0 }, 'auto', false)
    expect(uniform('u_transition')).toBe(1)
    expect(uniform('u_time')).toBe(phase)
    const draws = gl.drawArrays.mock.calls.length
    tick(10_000)
    expect(gl.drawArrays).toHaveBeenCalledTimes(draws)
    expect(timers.size + frames.size).toBe(0)
    engine.dispose()
  })

  it('draws the selected target once when sustained load freezes an unfinished transition', () => {
    const { engine, gl, onState, tick, timers, frames } = engineHarness('auto', artworkScene(artwork(0)))
    for (let i = 0; i < 150; i += 1) tick(100)
    engine.updateScene(artworkScene(artwork(255)))
    for (let i = 0; i < 50; i += 1) tick(100)
    expect(onState).toHaveBeenLastCalledWith('static')
    expect(gl.uniform1f.mock.calls.filter(([name]) => name === 'u_transition').at(-1)![1]).toBe(1)
    const phases = gl.uniform1f.mock.calls.filter(([name]) => name === 'u_time')
    expect(phases.at(-1)![1]).toBe(phases.at(-2)![1])
    expect(timers.size + frames.size).toBe(0)
    const draws = gl.drawArrays.mock.calls.length
    tick(10_000)
    expect(gl.drawArrays).toHaveBeenCalledTimes(draws)
    engine.dispose()
  })

  it('stops work for a collapsed surface and resumes from its current phase', () => {
    const { engine, canvas, gl, onState, tick, timers, frames, browserWindow } = engineHarness()
    for (let i = 0; i < 8; i += 1) tick(1000 / 30)
    const phase = () => gl.uniform1f.mock.calls.filter(([name]) => name === 'u_time').at(-1)![1] as number
    const stoppedPhase = phase()
    canvas.getBoundingClientRect.mockReturnValue({ width: 0, height: 0 })
    browserWindow.dispatchEvent(new Event('resize'))
    const stoppedDraws = gl.drawArrays.mock.calls.length
    tick(5000)
    expect(gl.drawArrays).toHaveBeenCalledTimes(stoppedDraws)
    expect(timers.size + frames.size).toBe(0)
    expect(onState).toHaveBeenLastCalledWith('paused')
    canvas.getBoundingClientRect.mockReturnValue({ width: 5120, height: 2880 })
    browserWindow.dispatchEvent(new Event('resize'))
    tick(1000 / 30)
    expect(phase()).toBe(stoppedPhase)
    expect(onState).toHaveBeenLastCalledWith('running')
    engine.dispose()
  })

  it('renders the same spatial gain and color center when reaching an aspect from either direction', () => {
    const source = new Uint8Array(64 * 64 * 4)
    for (let y = 0; y < 64; y += 1) for (let x = 0; x < 64; x += 1) {
      source.set(x < 16 && y < 24 ? [240, 30, 10, 255] : [15 + x, 30 + y, 150, 255], (y * 64 + x) * 4)
    }
    const field = artworkFieldFromPixels(source, 64, 64)!
    const arriveFrom = (start: number) => {
      const { engine, canvas, gl, browserWindow } = engineHarness('static', artworkScene(field))
      for (const aspect of [1, start, 1.72]) {
        canvas.getBoundingClientRect.mockReturnValue({ width: aspect * 1000, height: 1000 })
        browserWindow.dispatchEvent(new Event('resize'))
      }
      const gain = gl.uniform2f.mock.calls.filter(([name]) => name === 'u_field_gain').at(-1)!.slice(1)
      const offset = Array.from(gl.uniform3fv.mock.calls.filter(([name]) => name === 'u_field_offset').at(-1)![1])
      engine.dispose()
      return { gain, offset }
    }
    // 同一窗口比例不应保留来自上一次 resize 方向的色场校准值。
    expect(arriveFrom(1.68)).toEqual(arriveFrom(1.76))
  })

  it('only updates the spatial profile when the normalized viewport aspect changes', () => {
    const profile = vi.spyOn(backgroundMotion, 'backgroundArtworkProfile')
    const { engine, canvas, tick, browserWindow } = engineHarness('auto', artworkScene(artwork(80)))
    try {
      const initialCalls = profile.mock.calls.length
      for (let frame = 0; frame < 30; frame += 1) tick(1000 / 30)
      browserWindow.dispatchEvent(new Event('resize'))
      tick(1000 / 30)
      expect(profile).toHaveBeenCalledTimes(initialCalls)
      canvas.getBoundingClientRect.mockReturnValue({ width: 1720, height: 1000 })
      browserWindow.dispatchEvent(new Event('resize'))
      tick(1000 / 30)
      const resizedCalls = profile.mock.calls.length
      expect(resizedCalls).toBeGreaterThan(initialCalls)
      for (let frame = 0; frame < 30; frame += 1) tick(1000 / 30)
      browserWindow.dispatchEvent(new Event('resize'))
      tick(1000 / 30)
      expect(profile).toHaveBeenCalledTimes(resizedCalls)
    } finally { engine.dispose(); profile.mockRestore() }
  })

  it('keeps a rapid-transition gain snapshot when resize changes the viewport aspect', () => {
    const { engine, gl, tick, canvas, browserWindow } = engineHarness('auto', artworkScene(artwork(20)))
    const wide = artworkFieldFromPixels(new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255]), 2, 1)!
    engine.updateScene(artworkScene(wide))
    for (let i = 0; i < 24; i += 1) tick(1000 / 30)
    const gain = () => gl.uniform2f.mock.calls.filter(([name]) => name === 'u_field_gain').at(-1)!.slice(1) as number[]
    const snapshot = gain()
    engine.updateScene(artworkScene(artwork(60, 120, 200)))
    canvas.getBoundingClientRect.mockReturnValue({ width: 1200, height: 1200 })
    browserWindow.dispatchEvent(new Event('resize'))
    tick(1000 / 30)
    gain().forEach((value, channel) => expect(value).toBeCloseTo(snapshot[channel], 2))
    engine.dispose()
  })

  it('keeps the displayed color-center snapshot through rapid switching and an aspect change', () => {
    const source = new Uint8Array(64 * 64 * 4)
    for (let y = 0; y < 64; y += 1) for (let x = 0; x < 64; x += 1) {
      source.set(x < 16 && y < 24 ? [240, 30, 10, 255] : [15 + x, 30 + y, 150, 255], (y * 64 + x) * 4)
    }
    const { engine, gl, tick, canvas, browserWindow } = engineHarness('auto', artworkScene(artwork(20)))
    engine.updateScene(artworkScene(artworkFieldFromPixels(source, 64, 64)!))
    for (let i = 0; i < 24; i += 1) tick(1000 / 30)
    const offset = () => Array.from(gl.uniform3fv.mock.calls.filter(([name]) => name === 'u_field_offset').at(-1)![1])
    const snapshot = offset()
    expect(Math.hypot(...snapshot)).toBeGreaterThan(0.001)
    engine.updateScene(artworkScene(artwork(160)))
    canvas.getBoundingClientRect.mockReturnValue({ width: 900, height: 1400 })
    browserWindow.dispatchEvent(new Event('resize'))
    tick(1000 / 30)
    offset().forEach((value, channel) => expect(Math.abs(value - snapshot[channel])).toBeLessThan(0.0001))
    engine.dispose()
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
      rgbToLab(color).forEach((channel, index) => {
        expect((call![1] as Float32Array)[index]).toBeCloseTo(channel, 6)
      })
    }
    engine.dispose()
  })

  it('continues rapid image changes from the currently displayed perceptual artwork and palette blend', () => {
    const black = artwork(0)
    const white = artwork(255)
    const { engine, gl, tick } = engineHarness('auto', artworkScene(black))
    engine.updateScene(artworkScene(white))
    for (let frame = 0; frame < 24; frame += 1) tick(1000 / 30)
    const transitions = gl.uniform1f.mock.calls.filter((call) => call[0] === 'u_transition')
    expect(transitions.at(-1)?.[1]).toBeCloseTo(0.5, 6)
    const current = gl.uniform3fv.mock.calls.filter(([name]) => name === 'u_average').at(-1)![1]
    expect(current[0]).toBeCloseTo(0.5, 6)
    engine.updateScene(artworkScene(artwork(210, 60, 20)))
    tick(1000 / 30)
    expect(gl.uniform3fv.mock.calls.filter(([name]) => name === 'u_average').at(-1)![1][0]).toBeCloseTo(0.5, 2)
    const previousPixels = gl.texImage2D.mock.calls.at(-1)?.[8] as Uint8Array
    expect(previousPixels).toHaveLength(16 * 16 * 4)
    previousArtworkColors(gl).forEach(color => {
      expect(color[0]).toBeCloseTo(0.5, 3)
      expect(color[1]).toBeCloseTo(0, 6); expect(color[2]).toBeCloseTo(0, 6)
    })
    // 场景小纹理只在切图时上传；常规动画帧不重新上传或读回像素。
    const uploads = gl.texImage2D.mock.calls.length
    for (let frame = 0; frame < 10; frame += 1) tick(1000 / 30)
    expect(gl.texImage2D).toHaveBeenCalledTimes(uploads)
    engine.dispose()
    const created = gl.createTexture.mock.results.map(({ value }) => value as object)
    const released = gl.deleteTexture.mock.calls.map(([value]) => value as object)
    expect(created).toHaveLength(12)
    expect(released).toHaveLength(created.length)
    expect(new Set(released)).toEqual(new Set(created))
  })

  it('decodes each source before snapshotting fields with different encoding ranges', () => {
    const field = (low: number, high: number) => encodeArtworkField(new Float32Array(Array.from({ length: 256 }, (_, i) => [i % 16 < 8 ? low : high, 0, 0]).flat()))
    const first = field(0.1, 0.2), second = field(0.7, 0.9)
    const { engine, canvas, gl, tick } = engineHarness('auto', artworkScene(first))
    const encodingUploads = () => gl.uniform3fv.mock.calls.filter(([name]) => /artwork_(scale|offset)$/.test(name)).length
    engine.updateScene(artworkScene(second))
    const uploads = encodingUploads()
    for (let frame = 0; frame < 24; frame += 1) tick(1000 / 30)
    expect(encodingUploads()).toBe(uploads)
    engine.updateScene(artworkScene(artwork(90)))
    previousArtworkColors(gl).forEach((color, i) => {
      expect(color[0]).toBeCloseTo(i % 16 < 8 ? 0.4 : 0.55, 3)
      expect(color[1]).toBeCloseTo(0, 6); expect(color[2]).toBeCloseTo(0, 6)
    })
    expect(encodingUploads()).toBe(uploads + 4)
    // 恢复上下文需要重传当前两个小场的解码范围，普通帧不需要。
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    tick(1000 / 30)
    expect(encodingUploads()).toBe(uploads + 8)
    engine.dispose()
  })

  it('retains canonical perceptual coordinates during a cross-gamut transition', () => {
    const red = artwork(255, 0, 0)
    const { engine, gl, tick } = engineHarness('auto', artworkScene(red))
    engine.updateScene(artworkScene(artwork(30, 80, 180, 'p3')))
    const previousPixels = gl.texImage2D.mock.calls.at(-1)?.[8] as Uint8Array
    expect(previousPixels).toEqual(red.pixels)
    expect(previousPixels).toEqual(convertArtworkField(red, 'p3').pixels)
    red.palette!.average.forEach((channel, index) => expect(channel).toBeCloseTo(rgbToLab([1, 0, 0])[index], 10))
    tick(1000 / 30)
    expect(gl.uniform2f).toHaveBeenCalledWith('u_artwork_mix', 1, 1)
    engine.dispose()
  })

  it('preserves partial artwork coverage when interrupting a transition from a scene without an image', () => {
    const { engine, gl, tick } = engineHarness()
    engine.updateScene(artworkScene(artwork(255)))
    for (let frame = 0; frame < 24; frame += 1) tick(1000 / 30)
    expect(gl.uniform1f.mock.calls.filter(([name]) => name === 'u_transition').at(-1)?.[1]).toBeCloseTo(0.5, 6)
    engine.updateScene(artworkScene(artwork(30, 80, 180)))
    const previousPixels = gl.texImage2D.mock.calls.at(-1)?.[8] as Uint8Array
    // 无图部分仍由动态色场提供；旧小纹理保持白色，单独保存其 50% 覆盖率。
    expect(previousPixels).toHaveLength(16 * 16 * 4)
    previousArtworkColors(gl).forEach(color => {
      expect(color[0]).toBeCloseTo(1, 6)
      expect(color[1]).toBeCloseTo(0, 6); expect(color[2]).toBeCloseTo(0, 6)
    })
    const coverage: number[] = []
    for (let frame = 0; frame < 49; frame += 1) {
      tick(1000 / 30)
      const mix = gl.uniform2f.mock.calls.filter(([name]) => name === 'u_artwork_mix').at(-1)!
      const transition = gl.uniform1f.mock.calls.filter(([name]) => name === 'u_transition').at(-1)![1] as number
      expect(mix[1]).toBeCloseTo(0.5, 6)
      expect(mix[2]).toBe(1)
      coverage.push((mix[1] as number) * (1 - transition) + (mix[2] as number) * transition)
    }
    expect(coverage[0]).toBeGreaterThan(0.5)
    expect(coverage[0]).toBeLessThan(0.51)
    expect(coverage[23]).toBeCloseTo(0.75, 6)
    expect(coverage.at(-1)).toBe(1)
    expect(coverage.every((value, index) => index === 0 || value >= coverage[index - 1])).toBe(true)
    engine.dispose()
    const created = gl.createTexture.mock.results.map(({ value }) => value as object)
    const released = gl.deleteTexture.mock.calls.map(([value]) => value as object)
    expect(created).toHaveLength(12)
    expect(released).toHaveLength(created.length)
    expect(new Set(released)).toEqual(new Set(created))
  })

  it('releases the decoded image texture when switching to a scene without an image', () => {
    const readWidth = vi.fn(() => 2048)
    const source = Object.defineProperties({}, {
      naturalWidth: { get: readWidth }, naturalHeight: { value: 1024 },
    }) as HTMLImageElement
    const { engine, gl, tick } = engineHarness('auto', { ...artworkScene(artwork(90)), image: source }, 'image')
    const imageTexture = gl.createTexture.mock.results.at(-1)?.value as object
    expect(readWidth).toHaveBeenCalled()
    readWidth.mockClear()
    engine.updateScene({ palette: DEFAULT_APPLE_AMBIENT_PALETTE, flow: NEUTRAL_BACKGROUND_FLOW, flowSize: 1 })
    expect(gl.deleteTexture).toHaveBeenCalledWith(imageTexture)
    for (let frame = 0; frame < 5; frame += 1) tick(1000 / 30)
    expect(readWidth).not.toHaveBeenCalled()
    expect(gl.uniform2f.mock.calls.filter(([name]) => name === 'u_image_resolution').at(-1)).toEqual(['u_image_resolution', 1, 1])
    engine.dispose()
    const created = gl.createTexture.mock.results.map(({ value }) => value as object)
    const released = gl.deleteTexture.mock.calls.map(([value]) => value as object)
    expect(released).toHaveLength(created.length)
    expect(new Set(released)).toEqual(new Set(created))
  })
})