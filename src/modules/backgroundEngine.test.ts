import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBackgroundRenderProfile, type BackgroundRenderProfile, type BackgroundRenderQuality } from './backgroundColorPipeline'
import { createBackgroundEngine, NEUTRAL_BACKGROUND_FLOW, type BackgroundEngineScene } from './backgroundEngine'
import { artworkFieldFromPixels, convertArtworkField, encodeArtworkField, sampleArtworkLab, type ArtworkField } from './backgroundArtworkField'
import { rgbToLab } from './backgroundPerceptualColor'
import { DEFAULT_APPLE_AMBIENT_PALETTE, type RgbUnit } from './backgroundScene'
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
  profile: BackgroundRenderProfile = createBackgroundRenderProfile(null),
  colorSpaceSupport: 'supported' | 'ignored' | 'throwing' | 'unavailable' = 'unavailable',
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
  let drawingBufferColorSpace = 'srgb'
  const setColorSpace = vi.fn((value: string) => {
    if (colorSpaceSupport === 'throwing' && value === 'display-p3') throw new Error('P3 unavailable')
    if (colorSpaceSupport !== 'ignored') drawingBufferColorSpace = value
  })
  if (colorSpaceSupport !== 'unavailable') Object.defineProperty(gl, 'drawingBufferColorSpace', {
    get: () => drawingBufferColorSpace, set: setColorSpace,
  })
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
    profile,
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
  return { engine, canvas, gl, onState, tick, timers, frames, viewports, browserWindow, setColorSpace }
}

function uniformColor(gl: ReturnType<typeof engineHarness>['gl'], name: string) {
  return Array.from(gl.uniform3fv.mock.calls.filter(([key]) => key === name).at(-1)![1])
}

function uniformValue(gl: ReturnType<typeof engineHarness>['gl'], name: string) {
  return gl.uniform1f.mock.calls.filter(([key]) => key === name).at(-1)![1] as number
}

function uploadedArtwork(gl: ReturnType<typeof engineHarness>['gl'], previous: boolean): ArtworkField {
  const pixels = gl.texImage2D.mock.calls.at(previous ? -1 : -2)?.[8] as Uint8Array
  const prefix = previous ? 'u_previous_artwork' : 'u_artwork'
  return { pixels, size: 16, colorSpace: 'srgb', encoding: {
    scale: uniformColor(gl, `${prefix}_scale`) as RgbUnit, offset: uniformColor(gl, `${prefix}_offset`) as RgbUnit,
  } }
}

function previousArtworkContributions(gl: ReturnType<typeof engineHarness>['gl']) {
  const field = uploadedArtwork(gl, true)
  return Array.from({ length: field.pixels.length / 4 }, (_, i) => Array.from(sampleArtworkLab(field,
    (i % 16 + 0.5) / 16, (Math.floor(i / 16) + 0.5) / 16, new Float64Array(3))))
}

function fallbackWeights(u: number, v: number, phase: number, strength: number, aspect: number) {
  const clock = phase * 0.14
  const point = [(u - 0.5) * (1 + (Math.max(0.65, Math.min(2, aspect)) - 1) * 0.25) + 0.5, v]
  const dx = Math.sin(point[1] * 3.4 + clock) * 0.075 * strength
  const dy = Math.cos(point[0] * 3.1 - clock * 0.81) * 0.075 * strength
  const centers = [[0.14 + Math.sin(clock * 0.73) * 0.18 * strength, 0.43 + Math.cos(clock * 0.67) * 0.18 * strength],
    [0.87 + Math.cos(clock * 0.63) * 0.18 * strength, 0.54 + Math.sin(clock * 0.79) * 0.18 * strength],
    [0.51 + Math.sin(clock * 0.51 + 2) * 0.16 * strength, 0.60 + Math.cos(clock * 0.59) * 0.16 * strength]]
  const radii = [[0.65, 0.78], [0.67, 0.72], [0.64, 0.65]]
  const weights = centers.map(([x, y], i) => Math.exp(-1.8 * (((point[0] + dx - x) / radii[i][0]) ** 2
    + ((point[1] + dy - y) / radii[i][1]) ** 2)))
  weights.push(0.18)
  const sum = weights.reduce((a, b) => a + b)
  return weights.map((weight) => weight / sum)
}

function artworkAt(field: ArtworkField | undefined, u: number, v: number, phase: number, aspect: number) {
  if (!field) return [0, 0, 0]
  const uv = backgroundMotion.sampleBackgroundMotion(u, v, phase, aspect)
  const a = sampleArtworkLab(field, backgroundMotion.mirrorBackgroundCoordinate(uv[0]), backgroundMotion.mirrorBackgroundCoordinate(uv[1]), new Float64Array(3))
  const b = sampleArtworkLab(field, backgroundMotion.mirrorBackgroundCoordinate(uv[2]), backgroundMotion.mirrorBackgroundCoordinate(uv[3]), new Float64Array(3))
  return [0, 1, 2].map((c) => a[c] * 0.76 + b[c] * 0.24)
}

function endpointField(scene: BackgroundEngineScene, aspect: number, phase: number, strength: number, u: number, v: number) {
  const color = (key: 'average' | 'centerField' | 'leftField' | 'rightField') => scene.artwork?.palette?.[key]
    ?? rgbToLab(scene.palette[key], scene.palette.colorSpace ?? 'srgb')
  const profile = backgroundMotion.backgroundArtworkProfile(scene.artwork, aspect)
  const weights = fallbackWeights(u, v, phase, strength, aspect)
  const local = scene.artwork ? artworkAt(scene.artwork, u, v, phase, aspect) : [0, 1, 2].map((c) =>
    (['leftField', 'rightField', 'centerField', 'average'] as const).reduce((sum, key, j) => sum + color(key)[c] * weights[j], 0))
  return {
    deviation: local.map((value, c) => (value - color('average')[c] - profile.offset[c]) * profile.gain[c ? 1 : 0]),
    anchor: color('average').map((value, c) => value * 0.25 + color('centerField')[c] * 0.75),
  }
}

function uploadedField(gl: ReturnType<typeof engineHarness>['gl'], aspect: number, u: number, v: number) {
  const phase = uniformValue(gl, 'u_time'), strength = uniformValue(gl, 'u_strength'), blend = uniformValue(gl, 'u_transition')
  const old = artworkAt(uploadedArtwork(gl, true), u, v, phase, aspect), next = artworkAt(uploadedArtwork(gl, false), u, v, phase, aspect)
  const flags = gl.uniform2f.mock.calls.filter(([name]) => name === 'u_artwork_mix').at(-1)!
  const weights = fallbackWeights(u, v, phase, strength, aspect), bias = uniformColor(gl, 'u_field_bias')
  const fallback = ['left_field', 'right_field', 'center_field', 'average'].map((key) => uniformColor(gl, `u_${key}`))
  return {
    deviation: [0, 1, 2].map((c) => bias[c] + (flags[1] ? old[c] * (1 - blend) : 0) + (flags[2] ? next[c] * blend : 0)
      + (uniformValue(gl, 'u_has_fallback') ? weights.reduce((sum, weight, j) => sum + weight * fallback[j][c], 0) : 0)),
    anchor: uniformColor(gl, 'u_field_anchor'),
  }
}

function spatialArtwork(chroma: boolean) {
  const pixels = new Uint8Array(64 * 64 * 4)
  for (let y = 0; y < 64; y += 1) for (let x = 0; x < 64; x += 1) {
    pixels.set(chroma ? [Math.round(x / 63 * 240), Math.round(30 + y / 63 * 175), Math.round((1 - x / 63) * 245), 255]
      : x < 32 ? [28, 28, 28, 255] : [236, 236, 236, 255], (y * 64 + x) * 4)
  }
  return artworkFieldFromPixels(pixels, 64, 64)!
}

afterEach(() => vi.unstubAllGlobals())

describe('background engine destination color space', () => {
  it.each(['srgb', 'p3'] as const)('uses the %s profile destination independently of the artwork source tag', (destination) => {
    const source = destination === 'p3' ? 'srgb' : 'p3'
    const profile = { ...createBackgroundRenderProfile(null), colorSpace: destination }
    const { engine, gl, setColorSpace, tick } = engineHarness('auto', artworkScene(artwork(128, 128, 128, source)), 'appleAmbient', profile, 'supported')
    expect(setColorSpace).toHaveBeenLastCalledWith(destination === 'p3' ? 'display-p3' : 'srgb')
    expect(uniformValue(gl, 'u_destination_p3')).toBe(destination === 'p3' ? 1 : 0)
    const anchor = uniformColor(gl, 'u_field_anchor')
    engine.updateScene(artworkScene(artwork(128, 128, 128, destination)))
    tick(1000 / 30)
    expect(setColorSpace).toHaveBeenCalledOnce()
    anchor.forEach((value, channel) => expect(uniformColor(gl, 'u_field_anchor')[channel]).toBeCloseTo(value, 6))
    engine.dispose()
  })

  it('updates a no-image destination only on profile target changes and restores the latest lost-context choice', () => {
    const profile = createBackgroundRenderProfile(null)
    const { engine, canvas, gl, setColorSpace, tick } = engineHarness('auto', undefined, 'appleAmbient', profile, 'supported')
    engine.updateProfile({ ...profile, colorSpace: 'p3' }, 'auto', false)
    tick(1000 / 30)
    expect(setColorSpace.mock.calls.map(([value]) => value)).toEqual(['srgb', 'display-p3'])
    expect(uniformValue(gl, 'u_destination_p3')).toBe(1)
    engine.updateProfile({ ...profile, colorSpace: 'p3', shaderExposure: 1.1 }, 'auto', false)
    for (let i = 0; i < 30; i += 1) tick(1000 / 30)
    expect(setColorSpace).toHaveBeenCalledTimes(2)
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    engine.updateProfile(profile, 'auto', false)
    expect(setColorSpace).toHaveBeenCalledTimes(2)
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    tick(1000 / 30)
    expect(setColorSpace).toHaveBeenLastCalledWith('srgb')
    expect(uniformValue(gl, 'u_destination_p3')).toBe(0)
    engine.dispose()
  })

  it.each(['ignored', 'throwing', 'unavailable'] as const)('uses the actual sRGB destination when P3 is %s', (support) => {
    const profile = { ...createBackgroundRenderProfile(null), colorSpace: 'p3' as const }
    const { engine, gl, onState, setColorSpace } = engineHarness('static', undefined, 'appleAmbient', profile, support)
    expect(uniformValue(gl, 'u_destination_p3')).toBe(0)
    expect(onState).toHaveBeenLastCalledWith('static')
    if (support === 'throwing') expect(setColorSpace.mock.calls.map(([value]) => value)).toEqual(['display-p3', 'srgb'])
    if (support === 'unavailable') expect(setColorSpace).not.toHaveBeenCalled()
    engine.dispose()
  })

  it('preserves the image renderer source-space destination when only its profile changes', () => {
    const profile = createBackgroundRenderProfile(null, undefined, 'image')
    const scene = artworkScene(artwork(128, 128, 128, 'p3'))
    const { engine, gl, setColorSpace, tick } = engineHarness('static', scene, 'image', profile, 'supported')
    expect(setColorSpace).toHaveBeenLastCalledWith('display-p3')
    engine.updateProfile({ ...profile, colorSpace: 'p3' }, 'static', false)
    tick(1000 / 30)
    expect(setColorSpace).toHaveBeenCalledOnce()
    expect(uniformValue(gl, 'u_destination_p3')).toBe(1)
    engine.dispose()
  })
})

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

  it('starts a fresh load window after context loss instead of freezing on stale slow frames', () => {
    const { engine, canvas, gl, onState, tick, timers, frames } = engineHarness()
    // 已降至最低动态档，第二个慢帧窗口尚未完成时丢失上下文。
    for (let i = 0; i < 148; i += 1) tick(100)
    expect(onState).toHaveBeenLastCalledWith('running')
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    tick(60_000)
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    tick(1000 / 30)
    expect(onState).toHaveBeenLastCalledWith('running')
    const draws = gl.drawArrays.mock.calls.length
    for (let i = 0; i < 120; i += 1) tick(1000 / 30)
    expect(gl.drawArrays.mock.calls.length).toBeGreaterThan(draws)
    expect(onState).toHaveBeenLastCalledWith('running')
    expect(timers.size + frames.size).toBe(1)
    engine.dispose()
  })

  it('requires two new overloaded windows after restoration before freezing again', () => {
    const { engine, canvas, onState, tick, timers, frames } = engineHarness()
    for (let i = 0; i < 148; i += 1) tick(100)
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    tick(60_000)
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    tick(1000 / 30)
    for (let i = 0; i < 31; i += 1) tick(100)
    expect(onState).toHaveBeenLastCalledWith('running')
    for (let i = 0; i < 31; i += 1) tick(100)
    expect(onState).toHaveBeenLastCalledWith('static')
    expect(timers.size + frames.size).toBe(0)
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

  it('renders the same calibrated contributions and anchor when reaching an aspect from either direction', () => {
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
      const actual = ['u_artwork_scale', 'u_artwork_offset', 'u_field_anchor', 'u_field_bias'].map((key) => uniformColor(gl, key))
      engine.dispose()
      return actual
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

  it('keeps a rapid-transition calibrated artwork snapshot when resize changes the viewport aspect', () => {
    const { engine, gl, tick, canvas, browserWindow } = engineHarness('auto', artworkScene(artwork(20)))
    const wide = artworkFieldFromPixels(new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255]), 2, 1)!
    engine.updateScene(artworkScene(wide))
    for (let i = 0; i < 24; i += 1) tick(1000 / 30)
    engine.updateScene(artworkScene(artwork(60, 120, 200)))
    const snapshot = ['u_previous_artwork_scale', 'u_previous_artwork_offset'].map((key) => uniformColor(gl, key))
    const colors = previousArtworkContributions(gl)
    canvas.getBoundingClientRect.mockReturnValue({ width: 1200, height: 1200 })
    browserWindow.dispatchEvent(new Event('resize'))
    tick(1000 / 30)
    expect(['u_previous_artwork_scale', 'u_previous_artwork_offset'].map((key) => uniformColor(gl, key))).toEqual(snapshot)
    expect(previousArtworkContributions(gl)).toEqual(colors)
    engine.dispose()
  })

  it('keeps the displayed calibration bias and anchor snapshot through rapid switching and an aspect change', () => {
    const source = new Uint8Array(64 * 64 * 4)
    for (let y = 0; y < 64; y += 1) for (let x = 0; x < 64; x += 1) {
      source.set(x < 16 && y < 24 ? [240, 30, 10, 255] : [15 + x, 30 + y, 150, 255], (y * 64 + x) * 4)
    }
    const { engine, gl, tick, canvas, browserWindow } = engineHarness('auto', artworkScene(artwork(20)))
    engine.updateScene(artworkScene(artworkFieldFromPixels(source, 64, 64)!))
    for (let i = 0; i < 24; i += 1) tick(1000 / 30)
    const bias = uniformColor(gl, 'u_field_bias'), anchor = uniformColor(gl, 'u_field_anchor')
    const next = artworkScene(artwork(160))
    engine.updateScene(next)
    canvas.getBoundingClientRect.mockReturnValue({ width: 900, height: 1400 })
    browserWindow.dispatchEvent(new Event('resize'))
    tick(1000 / 30)
    const blend = uniformValue(gl, 'u_transition'), profile = backgroundMotion.backgroundArtworkProfile(next.artwork, 900 / 1400)
    for (let c = 0; c < 3; c += 1) {
      const nextBias = -(next.artwork!.palette!.average[c] + profile.offset[c]) * profile.gain[c ? 1 : 0]
      const nextAnchor = next.artwork!.palette!.average[c] * 0.25 + next.artwork!.palette!.centerField[c] * 0.75
      expect((uniformColor(gl, 'u_field_bias')[c] - blend * nextBias) / (1 - blend)).toBeCloseTo(bias[c], 6)
      expect((uniformColor(gl, 'u_field_anchor')[c] - blend * nextAnchor) / (1 - blend)).toBeCloseTo(anchor[c], 6)
    }
    engine.dispose()
  })

  it('uploads calibrated fallback basis, bias and anchor to their actual shader uniforms', () => {
    const { engine, gl } = engineHarness()
    const gain = [0.25, 0.5, 0.5]
    for (const [field, color] of [
      ['left_field', DEFAULT_APPLE_AMBIENT_PALETTE.leftField],
      ['right_field', DEFAULT_APPLE_AMBIENT_PALETTE.rightField],
      ['center_field', DEFAULT_APPLE_AMBIENT_PALETTE.centerField],
      ['average', DEFAULT_APPLE_AMBIENT_PALETTE.average],
    ] as const) rgbToLab(color).forEach((channel, index) => {
      expect(uniformColor(gl, `u_${field}`)[index]).toBeCloseTo(channel * gain[index], 6)
    })
    const average = rgbToLab(DEFAULT_APPLE_AMBIENT_PALETTE.average), center = rgbToLab(DEFAULT_APPLE_AMBIENT_PALETTE.centerField)
    for (let c = 0; c < 3; c += 1) {
      expect(uniformColor(gl, 'u_field_bias')[c]).toBeCloseTo(-average[c] * gain[c], 6)
      expect(uniformColor(gl, 'u_field_anchor')[c]).toBeCloseTo(average[c] * 0.25 + center[c] * 0.75, 6)
    }
    expect(uniformValue(gl, 'u_has_fallback')).toBe(1)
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
    const current = uniformColor(gl, 'u_field_anchor')
    expect(current[0]).toBeCloseTo(0.5, 6)
    engine.updateScene(artworkScene(artwork(210, 60, 20)))
    tick(1000 / 30)
    expect(uniformColor(gl, 'u_field_anchor')[0]).toBeCloseTo(0.5, 2)
    const previousPixels = gl.texImage2D.mock.calls.at(-1)?.[8] as Uint8Array
    expect(previousPixels).toHaveLength(16 * 16 * 4)
    previousArtworkContributions(gl).forEach(color => {
      expect(color[0]).toBeCloseTo(0.125, 3)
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
    previousArtworkContributions(gl).forEach((color, i) => {
      expect(color[0]).toBeCloseTo((i % 16 < 8 ? 0.4 : 0.55) * 0.25, 3)
      expect(color[1]).toBeCloseTo(0, 6); expect(color[2]).toBeCloseTo(0, 6)
    })
    expect(encodingUploads()).toBe(uploads + 4)
    // 恢复上下文需要重传当前两个小场的解码范围，普通帧不需要。
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    tick(1000 / 30)
    expect(encodingUploads()).toBe(uploads + 8)
    canvas.getBoundingClientRect.mockReturnValue({ width: 1200, height: 1200 })
    window.dispatchEvent(new Event('resize'))
    tick(1000 / 30)
    expect(encodingUploads()).toBe(uploads + 12)
    for (let frame = 0; frame < 5; frame += 1) tick(1000 / 30)
    expect(encodingUploads()).toBe(uploads + 12)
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

  it('preserves image contribution and separate fallback coverage when interrupting a scene without an image', () => {
    const { engine, gl, tick } = engineHarness()
    const fullFallback = uniformColor(gl, 'u_left_field')[0]
    engine.updateScene(artworkScene(artwork(255)))
    for (let frame = 0; frame < 24; frame += 1) tick(1000 / 30)
    expect(uniformValue(gl, 'u_transition')).toBeCloseTo(0.5, 6)
    engine.updateScene(artworkScene(artwork(30, 80, 180)))
    const previousPixels = gl.texImage2D.mock.calls.at(-1)?.[8] as Uint8Array
    // 图片贡献已乘 gain 和一半 coverage；另一半完整保留在四个 fallback 基函数中。
    expect(previousPixels).toHaveLength(16 * 16 * 4)
    previousArtworkContributions(gl).forEach(color => {
      expect(color[0]).toBeCloseTo(0.125, 6)
      expect(color[1]).toBeCloseTo(0, 6); expect(color[2]).toBeCloseTo(0, 6)
    })
    const coverage: number[] = []
    for (let frame = 0; frame < 49; frame += 1) {
      tick(1000 / 30)
      expect(gl.uniform2f.mock.calls.filter(([name]) => name === 'u_artwork_mix').at(-1)).toEqual(['u_artwork_mix', 1, 1])
      const transition = uniformValue(gl, 'u_transition')
      expect(uniformValue(gl, 'u_has_fallback')).toBe(transition < 1 ? 1 : 0)
      coverage.push(1 - uniformColor(gl, 'u_left_field')[0] / fullFallback)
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

  it('crossfades independently calibrated endpoints instead of multiplying mixed raw fields by a mixed gain', () => {
    const first = artworkScene(spatialArtwork(false)), second = artworkScene(spatialArtwork(true)), aspect = 16 / 9
    const { engine, gl, tick } = engineHarness('auto', first)
    engine.updateScene(second)
    for (let frame = 0; frame < 24; frame += 1) tick(1000 / 30)
    const blend = uniformValue(gl, 'u_transition'), phase = uniformValue(gl, 'u_time'), strength = uniformValue(gl, 'u_strength')
    const a = backgroundMotion.backgroundArtworkProfile(first.artwork, aspect), b = backgroundMotion.backgroundArtworkProfile(second.artwork, aspect)
    expect(Math.abs(a.gain[1] - b.gain[1])).toBeGreaterThan(0.1)
    let largestOldError = 0
    for (let y = 0; y < 6; y += 1) for (let x = 0; x < 8; x += 1) {
      const u = (x + 0.5) / 8, v = (y + 0.5) / 6, actual = uploadedField(gl, aspect, u, v)
      const left = endpointField(first, aspect, phase, strength, u, v), right = endpointField(second, aspect, phase, strength, u, v)
      const leftRaw = artworkAt(first.artwork, u, v, phase, aspect), rightRaw = artworkAt(second.artwork, u, v, phase, aspect)
      for (let c = 0; c < 3; c += 1) {
        const expected = left.deviation[c] * (1 - blend) + right.deviation[c] * blend
        expect(Math.abs(actual.deviation[c] - expected)).toBeLessThan(1e-6)
        expect(actual.anchor[c]).toBeCloseTo(left.anchor[c] * (1 - blend) + right.anchor[c] * blend, 6)
        const d0 = leftRaw[c] - first.artwork!.palette!.average[c] - a.offset[c]
        const d1 = rightRaw[c] - second.artwork!.palette!.average[c] - b.offset[c]
        const old = (d0 * (1 - blend) + d1 * blend) * (a.gain[c ? 1 : 0] * (1 - blend) + b.gain[c ? 1 : 0] * blend)
        largestOldError = Math.max(largestOldError, Math.abs(old - expected))
      }
    }
    // 确定性旧公式反例远大于 uniform 浮点误差，不能以缺少新 uniform 充当主要负证。
    expect(largestOldError).toBeGreaterThan(0.005)
    engine.dispose()
  })

  it('continues an unequal-gain interruption from the calibrated visible field within its codec half-step', () => {
    const first = artworkScene(spatialArtwork(false)), second = artworkScene(spatialArtwork(true)), third = artworkScene(artwork(40, 110, 200))
    const aspect = 16 / 9, { engine, gl, tick } = engineHarness('auto', first)
    engine.updateScene(second)
    for (let frame = 0; frame < 24; frame += 1) tick(1000 / 30)
    const interrupted = uniformValue(gl, 'u_transition')
    engine.updateScene(third)
    tick(1000 / 30)
    const blend = uniformValue(gl, 'u_transition'), phase = uniformValue(gl, 'u_time'), strength = uniformValue(gl, 'u_strength')
    const halfStep = uniformColor(gl, 'u_previous_artwork_scale').map((value, c) => value / 510 + (c ? 2e-6 : 0))
    for (let y = 0; y < 6; y += 1) for (let x = 0; x < 8; x += 1) {
      const u = (x + 0.5) / 8, v = (y + 0.5) / 6, actual = uploadedField(gl, aspect, u, v)
      const a = endpointField(first, aspect, phase, strength, u, v), b = endpointField(second, aspect, phase, strength, u, v)
      const target = endpointField(third, aspect, phase, strength, u, v)
      for (let c = 0; c < 3; c += 1) {
        const expected = (a.deviation[c] * (1 - interrupted) + b.deviation[c] * interrupted) * (1 - blend) + target.deviation[c] * blend
        expect(Math.abs(actual.deviation[c] - expected)).toBeLessThanOrEqual(halfStep[c] * (1 - blend) + 2e-7)
        expect(actual.anchor[c]).toBeCloseTo((a.anchor[c] * (1 - interrupted) + b.anchor[c] * interrupted) * (1 - blend) + target.anchor[c] * blend, 6)
      }
    }
    engine.dispose()
  })

  it('preserves calibrated fallback palettes and artwork contributions through an image/no-image interruption', () => {
    const first: BackgroundEngineScene = { palette: DEFAULT_APPLE_AMBIENT_PALETTE, flow: NEUTRAL_BACKGROUND_FLOW, flowSize: 1 }
    const second = artworkScene(spatialArtwork(true))
    const third: BackgroundEngineScene = { ...first, palette: { ...first.palette,
      average: [0.18, 0.36, 0.56], leftField: [0.1, 0.28, 0.45], rightField: [0.35, 0.48, 0.65], centerField: [0.2, 0.32, 0.6] } }
    const { engine, gl, tick } = engineHarness('auto', first), aspect = 16 / 9
    engine.updateScene(second)
    for (let frame = 0; frame < 24; frame += 1) tick(1000 / 30)
    const interrupted = uniformValue(gl, 'u_transition')
    engine.updateScene(third)
    tick(1000 / 30)
    const blend = uniformValue(gl, 'u_transition'), phase = uniformValue(gl, 'u_time'), strength = uniformValue(gl, 'u_strength')
    expect(gl.uniform2f.mock.calls.filter(([name]) => name === 'u_artwork_mix').at(-1)).toEqual(['u_artwork_mix', 1, 0])
    expect(uniformValue(gl, 'u_has_fallback')).toBe(1)
    for (let y = 0; y < 6; y += 1) for (let x = 0; x < 8; x += 1) {
      const u = (x + 0.5) / 8, v = (y + 0.5) / 6, actual = uploadedField(gl, aspect, u, v)
      const a = endpointField(first, aspect, phase, strength, u, v), b = endpointField(second, aspect, phase, strength, u, v)
      const target = endpointField(third, aspect, phase, strength, u, v)
      for (let c = 0; c < 3; c += 1) {
        const expected = (a.deviation[c] * (1 - interrupted) + b.deviation[c] * interrupted) * (1 - blend) + target.deviation[c] * blend
        expect(Math.abs(actual.deviation[c] - expected)).toBeLessThan(1e-6)
        expect(actual.anchor[c]).toBeCloseTo((a.anchor[c] * (1 - interrupted) + b.anchor[c] * interrupted) * (1 - blend) + target.anchor[c] * blend, 6)
      }
    }
    engine.dispose()
  })

  it('calibrates a pending resize before capturing a rapid-transition snapshot', () => {
    const first = artworkScene(spatialArtwork(false)), second = artworkScene(spatialArtwork(true))
    const { engine, canvas, gl, tick, browserWindow } = engineHarness('auto', first)
    engine.updateScene(second)
    for (let frame = 0; frame < 24; frame += 1) tick(1000 / 30)
    const blend = uniformValue(gl, 'u_transition'), aspect = 0.65
    canvas.getBoundingClientRect.mockReturnValue({ width: 650, height: 1000 })
    browserWindow.dispatchEvent(new Event('resize'))
    // resize 已更新尺寸但还没有下一帧；updateScene 仍必须使用此刻尺寸的两个端点校准。
    engine.updateScene(artworkScene(artwork(90)))
    const a = backgroundMotion.backgroundArtworkProfile(first.artwork, aspect), b = backgroundMotion.backgroundArtworkProfile(second.artwork, aspect)
    previousArtworkContributions(gl).forEach((actual, i) => {
      const u = (i % 16 + 0.5) / 16, v = (Math.floor(i / 16) + 0.5) / 16
      const left = sampleArtworkLab(first.artwork!, u, v, new Float64Array(3)), right = sampleArtworkLab(second.artwork!, u, v, new Float64Array(3))
      for (let c = 0; c < 3; c += 1) {
        const expected = left[c] * a.gain[c ? 1 : 0] * (1 - blend) + right[c] * b.gain[c ? 1 : 0] * blend
        expect(Math.abs(actual[c] - expected)).toBeLessThanOrEqual(uniformColor(gl, 'u_previous_artwork_scale')[c] / 510 + 2e-6)
      }
    })
    engine.dispose()
  })

  it('retains a partial single-source snapshot calibration despite original artwork statistics on resize', () => {
    const { engine, canvas, gl, tick, browserWindow } = engineHarness()
    const source = spatialArtwork(true)
    engine.updateScene(artworkScene(source))
    for (let frame = 0; frame < 24; frame += 1) tick(1000 / 30)
    engine.updateScene(artworkScene(artwork(90)))
    const before = ['u_previous_artwork_scale', 'u_previous_artwork_offset'].map((key) => uniformColor(gl, key))
    canvas.getBoundingClientRect.mockReturnValue({ width: 650, height: 1000 })
    browserWindow.dispatchEvent(new Event('resize'))
    tick(1000 / 30)
    expect(['u_previous_artwork_scale', 'u_previous_artwork_offset'].map((key) => uniformColor(gl, key))).toEqual(before)
    expect(source.statistics).toBeDefined()
    expect(uniformValue(gl, 'u_has_fallback')).toBe(1)
    engine.dispose()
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