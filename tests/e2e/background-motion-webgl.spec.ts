import { expect, test, type Page } from '@playwright/test'
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'

// 测试端打包实际模块，浏览器无需 /src 路由，开发服和标准 dist E2E 服均可运行。
const browserModules = build({
  stdin: { contents: `
    import * as motion from './src/modules/backgroundMotion'
    import * as shaders from './src/modules/backgroundShaders'
    import * as field from './src/modules/backgroundArtworkField'
    import * as engine from './src/modules/backgroundEngine'
    import * as scene from './src/modules/backgroundScene'
    import * as perceptual from './src/modules/backgroundPerceptualColor'
    export { motion, shaders, field, engine, scene, perceptual }
  `, resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2023',
}).then(result => `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)

type BrowserModules = {
  motion: typeof import('../../src/modules/backgroundMotion')
  shaders: typeof import('../../src/modules/backgroundShaders')
  field: typeof import('../../src/modules/backgroundArtworkField')
  engine: typeof import('../../src/modules/backgroundEngine')
  scene: typeof import('../../src/modules/backgroundScene')
  perceptual: typeof import('../../src/modules/backgroundPerceptualColor')
}

async function openHarness(page: Page) {
  // 与应用使用相同 viewport，避免移动 WebKit 默认 980px 布局视口把画布尺寸缩出浮点误差。
  // 禁止浏览器读取开发源路由；全部被测代码必须来自上面的实际源码 bundle。
  await page.route('**/*', route => route.request().resourceType() === 'document'
    ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body style="margin:0"><canvas id="background" style="width:640px;height:360px"></canvas></body>' })
    : route.abort())
  await page.goto('/')
}

// 测试直接编译产品 vertex shader；诊断 fragment 仅把 UV 编码读回，不把测试分支加入产品。
test('background vertex mesh matches CPU sampling across aspect ratios, mirror seams and long phases', async ({ page }, testInfo) => {
  await openHarness(page)
  const report = await page.evaluate(async moduleUrl => {
    const load = new Function('url', 'return import(url)') as (url: string) => Promise<unknown>
    const { motion, shaders, field: fieldModule, engine, scene } = await load(moduleUrl) as BrowserModules
    const canvas = document.querySelector('canvas')!
    const gl = canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: true })!
    if (!gl) throw Error('Real WebGL context unavailable')
    const compile = (kind: number, source: string) => {
      const shader = gl.createShader(kind)!
      gl.shaderSource(shader, source); gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) ?? 'Shader compilation failed')
      return shader
    }
    const coordinate = shaders.APPLE_AMBIENT_FRAGMENT_SHADER.match(/vec2 artworkCoordinate\(vec2 uv\) \{[\s\S]*?\n\}/)?.[0]
    if (!coordinate) throw Error('Product artwork coordinate function missing')
    const fragment = `precision highp float;
varying vec4 v_artwork_uv;
uniform float u_mode;
uniform float u_secondary;
uniform sampler2D u_artwork;
${coordinate}
vec2 pack(float value) { float integer = floor(clamp((value + 4.0) / 8.0, 0.0, 1.0) * 65535.0 + 0.5); return vec2(floor(integer / 256.0), mod(integer, 256.0)) / 255.0; }
void main() { vec2 uv = mix(v_artwork_uv.xy, v_artwork_uv.zw, u_secondary); gl_FragColor = u_mode < 0.5 ? vec4(pack(uv.x), pack(uv.y)) : texture2D(u_artwork, artworkCoordinate(uv)); }`
    const vertex = compile(gl.VERTEX_SHADER, motion.AMBIENT_VERTEX_SHADER), pixel = compile(gl.FRAGMENT_SHADER, fragment)
    const program = gl.createProgram()!
    gl.attachShader(program, vertex); gl.attachShader(program, pixel); gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) ?? 'Program link failed')
    gl.useProgram(program)
    const buffer = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    const largestMesh = motion.createBackgroundMesh()
    const position = gl.getAttribLocation(program, 'a_position')
    gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    const pixels = new Uint8Array(16 * 16 * 4)
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) pixels.set([x * 15, y * 15, (x + y) * 7, 255], (y * 16 + x) * 4)
    const field = { pixels, size: 16, colorSpace: 'srgb' } as const
    const texture = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 16, 16, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    gl.uniform1i(gl.getUniformLocation(program, 'u_artwork'), 0)
    const wrap = (2 * Math.PI - Math.PI / 4) / 0.019
    const phases = [0, 17, 90, wrap - 0.0001, wrap + 0.0001, 86_400, 30 * 86_400, 30 * 86_400 + 1 / 30]
    // 诊断只比较实际网格与坐标映射，固定完整 profile，避免为默认配色打包整个应用。
    const profile: import('../../src/modules/backgroundColorPipeline').BackgroundRenderProfile = {
      primary: [0.72, 0.62, 0.51], secondary: [0.27, 0.4, 0.24], accent: [0.69, 0.78, 0.75],
      colorSpace: 'srgb', dynamicRange: 'standard', materialMode: 'glass', contrastMode: 'standard',
      lumaMid: 0.34, chroma: 0.16, dynamicStrength: 0.8, scrimOpacity: 0.22,
      materialOpacity: 0.58, surfaceTintOpacity: 0.19, materialOutlineOpacity: 0.14,
      materialShadowOpacity: 0.48, materialSaturation: 1.4, backgroundBrightness: 0.9,
      backgroundContrast: 1.03, backgroundBlurPx: 55, materialBlurPx: 35,
      shaderExposure: 1.02, shaderSaturation: 1.15, shaderContrast: 1.01, shaderGamma: 0.96,
      shaderToneMap: 0.06, vibrancy: 1.34, powerMode: 'standard', reducedMotion: false, renderStyle: 'appleAmbient',
    }
    const result = []
    for (const [width, height] of [[256, 144], [144, 312], [384, 96], [480, 96], [96, 480]]) {
      canvas.style.width = `${width}px`; canvas.style.height = `${height}px`
      // 捕获实际引擎按比例选档后的上传数据，不能只验证工厂默认最大网格。
      let mesh = new Float32Array()
      const upload = gl.bufferData.bind(gl)
      gl.bufferData = ((target: number, data: AllowSharedBufferSource, usage: number) => {
        if (data instanceof Float32Array) mesh = data.slice()
        upload(target, data, usage)
      }) as typeof gl.bufferData
      const instance = engine.createBackgroundEngine(canvas, {
        quality: 'static', slow: false, renderStyle: 'appleAmbient',
        profile,
        scene: { palette: scene.DEFAULT_APPLE_AMBIENT_PALETTE, flow: engine.NEUTRAL_BACKGROUND_FLOW, flowSize: 1, artwork: field },
        onState: () => {},
      })
      if (!instance || !mesh.length) throw Error('Actual engine mesh unavailable')
      instance.dispose()
      gl.bufferData = upload
      gl.useProgram(program)
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW)
      gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.uniform1i(gl.getUniformLocation(program, 'u_artwork'), 0)
      gl.viewport(0, 0, width, height)
      gl.uniform2f(gl.getUniformLocation(program, 'u_resolution'), width, height)
      const bytes = new Uint8Array(width * height * 4)
      for (const phase of phases) {
        const angles = motion.backgroundMotionPhases(phase)
        gl.uniform2f(gl.getUniformLocation(program, 'u_motion_phase'), angles[0], angles[1])
        let uvError = 0, colorError = 0, colorTotal = 0, count = 0, outside = 0, seam = 0
        for (const secondary of [0, 1]) for (const mode of [0, 1]) {
          gl.uniform1f(gl.getUniformLocation(program, 'u_secondary'), secondary)
          gl.uniform1f(gl.getUniformLocation(program, 'u_mode'), mode)
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, mesh.length / 2)
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes)
          const sampled = new Float64Array(3)
          for (let y = 2; y < height; y += 7) for (let x = 2; x < width; x += 7) {
            const uv = motion.sampleBackgroundMotion((x + 0.5) / width, (y + 0.5) / height, phase, width / height)
            const u = uv[secondary * 2], v = uv[secondary * 2 + 1], offset = (y * width + x) * 4
            if (!mode) {
              const actual = [(bytes[offset] * 256 + bytes[offset + 1]) / 65535 * 8 - 4, (bytes[offset + 2] * 256 + bytes[offset + 3]) / 65535 * 8 - 4]
              uvError = Math.max(uvError, Math.abs(actual[0] - u), Math.abs(actual[1] - v))
              if (u < 0 || u > 1 || v < 0 || v > 1) outside++
              if (Math.min(Math.abs(u - Math.round(u)), Math.abs(v - Math.round(v))) < 0.01) seam++
            } else {
              fieldModule.sampleArtworkLab(field, motion.mirrorBackgroundCoordinate(u), motion.mirrorBackgroundCoordinate(v), sampled)
              const expected = [sampled[0] * 255, sampled[1] / 0.8 * 255 + 128, sampled[2] / 0.8 * 255 + 128]
              for (let channel = 0; channel < 3; channel++) { const error = Math.abs(bytes[offset + channel] - expected[channel]); colorError = Math.max(colorError, error); colorTotal += error; count++ }
            }
          }
        }
        result.push({ width, height, vertexCount: mesh.length / 2, phase, uvError, colorError, meanColorError: colorTotal / count, outside, seam })
      }
    }
    const error = gl.getError()
    gl.deleteTexture(texture); gl.deleteBuffer(buffer); gl.deleteProgram(program); gl.deleteShader(vertex); gl.deleteShader(pixel)
    return { cases: result, vertexCount: largestMesh.length / 2, error }
  }, await browserModules)
  await testInfo.attach('mesh-cpu-gpu.json', { body: JSON.stringify(report), contentType: 'application/json' })
  expect(report.error).toBe(0)
  expect(report.vertexCount).toBe(24830)
  expect(report.cases.filter(row => row.width / row.height < 2).every(row => row.vertexCount < 12000)).toBe(true)
  expect(report.cases.filter(row => row.width / row.height >= 5).every(row => row.vertexCount === 24830)).toBe(true)
  expect(report.cases.reduce((sum, row) => sum + row.outside, 0)).toBeGreaterThan(500)
  expect(report.cases.reduce((sum, row) => sum + row.seam, 0)).toBeGreaterThan(10)
  for (const row of report.cases) {
    // 保持原 UV 精度：覆盖更高行波曲率、极端宽高比与 RGBA8 双通道编码误差。
    expect(row.uvError, JSON.stringify(row)).toBeLessThan(0.00045)
    expect(row.colorError, JSON.stringify(row)).toBeLessThan(2)
    expect(row.meanColorError, JSON.stringify(row)).toBeLessThan(0.5)
  }
})

type Frame = { at: number; phase: number; angles: number[]; calibration: number[]; transition: number; width: number; height: number; pixels: number[] }
type EngineProbe = { frames: Frame[]; contexts: number; programs: number; state: string }
type HarnessWindow = Window & { motionHarness: { read(): EngineProbe; strength(value: number, slow?: boolean): void; visibility(hidden: boolean): void; scene(index: number): void; resize(width?: number, height?: number): void; empty(hidden: boolean): void; pixelReference(): void; pixelDifference(): { maximum: number; mae: number; pixels: number }; dispose(): void } }

async function readEngine(page: Page) {
  return page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.read())
}

// 虚拟时钟只控制调度；编译、纹理上传、绘制和 readPixels 都由真实 WebGL 执行。
test('background engine freezes and resumes its real motion phase through hidden time and rapid scene changes', async ({ page }, testInfo) => {
  const clockStart = new Date('2026-10-18T00:00:00Z')
  // 冷导航不能越过暂停点；引擎在暂停后才创建，被测动效时间仍由 runFor 精确推进。
  await page.clock.install({ time: new Date(clockStart.getTime() - testInfo.timeout) })
  await openHarness(page)
  await page.clock.pauseAt(clockStart)
  await page.evaluate(async moduleUrl => {
    const load = new Function('url', 'return import(url)') as (url: string) => Promise<unknown>
    const modules = await load(moduleUrl) as BrowserModules
    const { createBackgroundEngine, NEUTRAL_BACKGROUND_FLOW } = modules.engine
    const { DEFAULT_APPLE_AMBIENT_PALETTE } = modules.scene
    const { artworkFieldFromPixels, DEFAULT_ARTWORK_ENCODING } = modules.field
    const canvas = document.querySelector('canvas')!, gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power', preserveDrawingBuffer: false })!
    if (!gl) throw Error('Real WebGL context unavailable')
    const frames: Frame[] = [], names = new WeakMap<WebGLUniformLocation, string>(), values = new Map<string, number[]>()
    let contexts = 0, programs = 0, state = '', raster = new Uint8Array(), reference = new Uint8Array()
    const getContext = canvas.getContext.bind(canvas)
    canvas.getContext = ((...args: Parameters<typeof canvas.getContext>) => { contexts++; return getContext(...args) }) as typeof canvas.getContext
    const getUniform = gl.getUniformLocation.bind(gl), scalar = gl.uniform1f.bind(gl), pair = gl.uniform2f.bind(gl), triple = gl.uniform3fv.bind(gl), draw = gl.drawArrays.bind(gl), createProgram = gl.createProgram.bind(gl)
    gl.getUniformLocation = (program, name) => { const location = getUniform(program, name); if (location) names.set(location, name); return location }
    gl.uniform1f = (location, value) => { if (location) values.set(names.get(location)!, [value]); scalar(location, value) }
    gl.uniform2f = (location, first, second) => { if (location) values.set(names.get(location)!, [first, second]); pair(location, first, second) }
    gl.uniform3fv = (location, value) => { if (location) values.set(names.get(location)!, Array.from(value)); triple(location, value) }
    gl.createProgram = () => { programs++; return createProgram() }
    gl.drawArrays = (...args) => {
      draw(...args)
      // 小视口整幅读回，验证校准不同但外观等价的来源在整个过渡里保持同色。
      if (canvas.width <= 160 && canvas.height <= 160) {
        raster = new Uint8Array(canvas.width * canvas.height * 4)
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, raster)
      }
      const pixels: number[] = [], sample = new Uint8Array(4)
      for (const [u, v] of [[0.2, 0.25], [0.5, 0.5], [0.8, 0.75]]) { gl.readPixels(Math.floor(u * canvas.width), Math.floor(v * canvas.height), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, sample); pixels.push(...sample.slice(0, 3)) }
      frames.push({ at: performance.now(), phase: values.get('u_time')?.[0] ?? 0, angles: values.get('u_motion_phase') ?? [], calibration: [...values.get('u_artwork_scale') ?? [], ...values.get('u_artwork_offset') ?? [], ...values.get('u_field_bias') ?? [], ...values.get('u_field_anchor') ?? []], transition: values.get('u_transition')?.[0] ?? 0, width: canvas.width, height: canvas.height, pixels })
    }
    const scenes = [0, 1, 2].map(index => {
      const source = new Uint8Array(64 * 64 * 4)
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) source.set(index === 0 ? [30 + x * 2, 30 + y * 2, 190, 255] : index === 1 ? [20 + x * 3, 210 - y * 2, 35, 255] : [220 - x * 2, 35, 20 + y * 3, 255], (y * 64 + x) * 4)
      return { palette: DEFAULT_APPLE_AMBIENT_PALETTE, flow: NEUTRAL_BACKGROUND_FLOW, flowSize: 1, artwork: artworkFieldFromPixels(source, 64, 64)! }
    })
    // 相同 canonical Lab，以两套不同码域表示；验证真实 shader 的旧/新独立解码。
    const legacy = new Uint8Array(16 * 16 * 4), adaptive = new Uint8Array(legacy.length)
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      legacy.set([64 + x * 8, 120 + x, 110 + y * 2, 255], (y * 16 + x) * 4)
      adaptive.set([x * 17, x * 17, y * 17, 255], (y * 16 + x) * 4)
    }
    for (const artwork of [
      { pixels: legacy, size: 16 as const, colorSpace: 'srgb' as const, encoding: DEFAULT_ARTWORK_ENCODING },
      { pixels: adaptive, size: 16 as const, colorSpace: 'p3' as const, encoding: { scale: [120 / 255, 15 * 0.8 / 255, 30 * 0.8 / 255] as [number, number, number], offset: [64 / 255, -8 * 0.8 / 255, -18 * 0.8 / 255] as [number, number, number] } },
    ]) scenes.push({ palette: DEFAULT_APPLE_AMBIENT_PALETTE, flow: NEUTRAL_BACKGROUND_FLOW, flowSize: 1, artwork })
    // 两场偏差幅度相差两倍；独立积分算出的 gain 反比，校准后应逐像素等价。
    const neutral = { average: [0.5, 0, 0], leftField: [0.5, 0, 0], rightField: [0.5, 0, 0], centerField: [0.5, 0, 0], highlight: [0.5, 0, 0], shadow: [0.5, 0, 0] } as const
    for (const amplitude of [0.48, 0.24]) {
      const samples = new Float64Array(16 * 16 * 3)
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) samples[(y * 16 + x) * 3] = 0.5 + amplitude * ((x + y) / 30 - 0.5)
      scenes.push({ palette: DEFAULT_APPLE_AMBIENT_PALETTE, flow: NEUTRAL_BACKGROUND_FLOW, flowSize: 1, artwork: { ...modules.field.encodeArtworkField(samples), palette: neutral, targetLStd: 0.04, targetABStd: 0 } })
    }
    // 此处只测引擎调度，使用完整 profile 固定输入；产品 profile 分析由既有全屏 E2E 覆盖。
    const profile: import('../../src/modules/backgroundColorPipeline').BackgroundRenderProfile = {
      primary: [0.72, 0.62, 0.51], secondary: [0.27, 0.4, 0.24], accent: [0.69, 0.78, 0.75],
      colorSpace: 'srgb', dynamicRange: 'standard', materialMode: 'glass', contrastMode: 'standard',
      lumaMid: 0.34, chroma: 0.16, dynamicStrength: 0.8, scrimOpacity: 0.22,
      materialOpacity: 0.58, surfaceTintOpacity: 0.19, materialOutlineOpacity: 0.14,
      materialShadowOpacity: 0.48, materialSaturation: 1.4, backgroundBrightness: 0.9,
      backgroundContrast: 1.03, backgroundBlurPx: 55, materialBlurPx: 35,
      shaderExposure: 1.02, shaderSaturation: 1.15, shaderContrast: 1.01, shaderGamma: 0.96,
      shaderToneMap: 0.06, vibrancy: 1.34, powerMode: 'standard', reducedMotion: false, renderStyle: 'appleAmbient',
    }
    const engine = createBackgroundEngine(canvas, { profile, quality: 'balanced', slow: false, renderStyle: 'appleAmbient', scene: scenes[0], onState: value => { state = value } })
    if (!engine) throw Error('Real engine initialization failed')
    ;(window as unknown as HarnessWindow).motionHarness = {
      read: () => ({ frames: frames.slice(), contexts, programs, state }),
      strength: (value, slow = false) => engine.updateProfile({ ...profile, dynamicStrength: value }, 'balanced', slow),
      visibility: hidden => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => hidden ? 'hidden' : 'visible' }); document.dispatchEvent(new Event('visibilitychange')) },
      scene: index => engine.updateScene(scenes[index]),
      resize: (width = 360, height = 640) => { canvas.style.width = `${width}px`; canvas.style.height = `${height}px`; window.dispatchEvent(new Event('resize')) },
      empty: hidden => { canvas.style.width = hidden ? '0px' : '360px'; canvas.style.height = hidden ? '0px' : '640px'; window.dispatchEvent(new Event('resize')) },
      pixelReference: () => { reference = raster.slice() },
      pixelDifference: () => {
        if (!reference.length || reference.length !== raster.length) throw Error('Full raster dimensions differ')
        let maximum = 0, total = 0
        for (let index = 0; index < raster.length; index++) if (index % 4 !== 3) { const error = Math.abs(raster[index] - reference[index]); maximum = Math.max(maximum, error); total += error }
        return { maximum, mae: total / (raster.length / 4 * 3), pixels: raster.length / 4 }
      },
      dispose: () => engine.dispose(),
    }
  }, await browserModules)
  await page.clock.runFor(650)
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.strength(0))
  const frozen = await readEngine(page)
  await page.clock.runFor(5000)
  const still = await readEngine(page)
  expect(still.frames.length, `Frozen phase ${frozen.frames.at(-1)?.phase}; observed phase ${still.frames.at(-1)?.phase}`).toBe(frozen.frames.length)
  expect(still.state).toBe('static')
  expect(still.frames).toEqual(frozen.frames)
  // 固定相位与最终几何，仅改变到达方向；真实 GL 输出不能留下 resize 历史的色差。
  const resizePath = async (start: number) => {
    await page.evaluate(start => {
      const harness = (window as unknown as HarnessWindow).motionHarness
      for (const aspect of [1, start, 1.72]) harness.resize(aspect * 400, 400)
    }, start)
    return (await readEngine(page)).frames.at(-1)!
  }
  const fromNarrow = await resizePath(1.68), fromWide = await resizePath(1.76)
  expect(fromNarrow.calibration).toHaveLength(12)
  expect(fromNarrow.calibration).toEqual(fromWide.calibration)
  expect(fromNarrow.pixels).toEqual(fromWide.pixels)
  expect(fromWide.phase).toBe(frozen.frames.at(-1)!.phase)
  expect(fromWide.angles).toEqual(frozen.frames.at(-1)!.angles)
  // 后续生命周期断言从当前最后一帧继续。
  frozen.frames = (await readEngine(page)).frames
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.strength(0.25, true))
  await page.clock.runFor(80)
  const resumed = await readEngine(page), previous = frozen.frames.at(-1)!, first = resumed.frames[frozen.frames.length], second = resumed.frames[frozen.frames.length + 1]
  expect(first.phase).toBe(previous.phase)
  expect(second.phase - first.phase).toBeCloseTo((second.at - first.at) / 1000 * 0.25 * 0.6, 6)
  expect(first.angles).toEqual(previous.angles)
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.visibility(true))
  const hidden = await readEngine(page)
  await page.clock.runFor(5000)
  expect((await readEngine(page)).frames).toEqual(hidden.frames)
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.visibility(false))
  await page.clock.runFor(50)
  const visible = await readEngine(page)
  expect(visible.frames[hidden.frames.length].phase).toBe(hidden.frames.at(-1)!.phase)
  await page.evaluate(() => { (window as unknown as HarnessWindow).motionHarness.strength(0.8); (window as unknown as HarnessWindow).motionHarness.scene(1) })
  await page.clock.runFor(650)
  const interrupted = (await readEngine(page)).frames.at(-1)!
  expect(interrupted.transition).toBeGreaterThan(0.1)
  expect(interrupted.transition).toBeLessThan(0.6)
  const beforeRapid = (await readEngine(page)).frames.length
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.scene(2))
  await page.clock.runFor(40)
  const rapid = await readEngine(page), snapshot = rapid.frames[beforeRapid]
  expect(snapshot.transition).toBeLessThan(0.01)
  snapshot.pixels.forEach((value, channel) => expect(Math.abs(value - interrupted.pixels[channel])).toBeLessThanOrEqual(4))
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.resize())
  await page.clock.runFor(40)
  const resized = await readEngine(page), last = resized.frames.at(-1)!
  expect(last.height).toBeGreaterThan(last.width)
  expect(last.calibration).toHaveLength(12)
  expect(last.calibration.every(Number.isFinite)).toBe(true)
  expect(resized.contexts).toBe(1)
  expect(resized.programs).toBe(1)
  expect(resized.state).toBe('running')
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.empty(true))
  const empty = await readEngine(page)
  await page.clock.runFor(5000)
  expect((await readEngine(page)).frames).toEqual(empty.frames)
  expect((await readEngine(page)).state).toBe('paused')
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.empty(false))
  await page.clock.runFor(50)
  const nonempty = await readEngine(page)
  expect(nonempty.frames[empty.frames.length].phase).toBe(empty.frames.at(-1)!.phase)
  expect(nonempty.contexts).toBe(1)
  expect(nonempty.programs).toBe(1)
  expect(nonempty.state).toBe('running')
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.scene(0))
  await page.clock.runFor(650)
  const halfway = (await readEngine(page)).frames.at(-1)!
  expect(halfway.transition).toBeGreaterThan(0.1)
  expect(halfway.transition).toBeLessThan(0.6)
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.strength(0))
  const settled = await readEngine(page), selected = settled.frames.at(-1)!
  expect(selected.phase).toBe(halfway.phase)
  expect(selected.angles).toEqual(halfway.angles)
  expect(selected.transition).toBe(1)
  expect(settled.state).toBe('static')
  await page.clock.runFor(1000)
  expect((await readEngine(page)).frames).toEqual(settled.frames)
  // 静止后重申同一目标应是幂等的；这也验证冻结结果来自选定图，而非过渡混合帧。
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.scene(0))
  const repeated = await readEngine(page), repeatedFrame = repeated.frames.at(-1)!
  repeatedFrame.pixels.forEach((value, channel) => expect(Math.abs(value - selected.pixels[channel])).toBeLessThanOrEqual(1))
  expect(repeated.contexts).toBe(1)
  expect(repeated.programs).toBe(1)
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.scene(3))
  const canonical = (await readEngine(page)).frames.at(-1)!
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.scene(4))
  const adaptive = (await readEngine(page)).frames.at(-1)!
  adaptive.pixels.forEach((value, channel) => expect(Math.abs(value - canonical.pixels[channel])).toBeLessThanOrEqual(1))
  // 用极小正强度推进切图时钟，相位变化低于像素精度；验证两套码域半程及快切仍同色。
  await page.evaluate(() => { (window as unknown as HarnessWindow).motionHarness.strength(1e-9); (window as unknown as HarnessWindow).motionHarness.scene(3) })
  await page.clock.runFor(800)
  const codecHalfway = (await readEngine(page)).frames.at(-1)!
  expect(codecHalfway.transition).toBeGreaterThan(0.35)
  expect(codecHalfway.transition).toBeLessThan(0.65)
  codecHalfway.pixels.forEach((value, channel) => expect(Math.abs(value - canonical.pixels[channel])).toBeLessThanOrEqual(1))
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.scene(4))
  await page.clock.runFor(40)
  const codecSnapshot = (await readEngine(page)).frames.at(-1)!
  codecSnapshot.pixels.forEach((value, channel) => expect(Math.abs(value - canonical.pixels[channel])).toBeLessThanOrEqual(1))
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.strength(0))
  await page.evaluate(() => { const harness = (window as unknown as HarnessWindow).motionHarness; harness.resize(160, 96); harness.scene(5); harness.pixelReference(); harness.strength(1e-9); harness.scene(6) })
  const calibratedPixels = []
  for (const elapsed of [400, 400, 400, 500]) {
    await page.clock.runFor(elapsed)
    const difference = await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.pixelDifference())
    expect(difference.pixels).toBe(160 * 96)
    expect(difference.maximum).toBeLessThanOrEqual(1)
    calibratedPixels.push(difference)
    if (calibratedPixels.length === 2) await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.scene(5))
  }
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.strength(0))
  const codecStable = await readEngine(page)
  await page.evaluate(() => (window as unknown as HarnessWindow).motionHarness.dispose())
  await page.clock.runFor(200)
  expect((await readEngine(page)).frames).toEqual(codecStable.frames)
  await testInfo.attach('engine-motion-lifecycle.json', { body: JSON.stringify({ frozen, resumed, hidden, visible, interrupted, rapid, resized, empty, nonempty, halfway, settled, repeated, canonical, adaptive, codecHalfway, codecSnapshot, calibratedPixels }), contentType: 'application/json' })
})

test('image background keeps its compositing opacity when callers stop motion and lower quality together', async ({ page }, testInfo) => {
  const bundled = await build({
    stdin: { contents: `
      import React from 'react'
      import { createRoot } from 'react-dom/client'
      import { flushSync } from 'react-dom'
      import { FullscreenDynamicBackground } from './src/modules/FullscreenDynamicBackground'
      import { createBackgroundRenderProfile } from './src/modules/backgroundColorPipeline'
      const root = createRoot(document.querySelector('#mount'))
      const colors = { primary: '#246830', secondary: '#81724b', accent: '#c6b58f' }
      const profile = createBackgroundRenderProfile(colors, undefined, 'image')
      const source = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><defs><linearGradient id="g"><stop stop-color="#154327"/><stop offset="1" stop-color="#dec891"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/></svg>')
      const asset = { id: 901, contentHash: 'image-static-compositing-e2e', palette: colors, url: source, thumbnailUrl: source, motionPreset: 'soft' }
      window.renderImageBackground = (motionEnabled, quality) => {
        const before = window.imageProbe.read()
        flushSync(() => root.render(React.createElement(FullscreenDynamicBackground, { asset, profile, motionEnabled, quality, renderStyle: 'image' })))
        return before
      }
      window.disposeImageBackground = () => root.unmount()
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2023', jsx: 'automatic',
    loader: { '.css': 'empty', '.tsv': 'text', '.svg': 'dataurl' }, define: { 'import.meta.env': '{}' },
  })
  await openHarness(page)
  await page.setContent('<!doctype html><body style="margin:0"><div id="mount" style="position:fixed;inset:0"></div></body>')
  // 此诊断只比较稳态合成值；完整页面用例另外验证真实的透明度交接。
  await page.addStyleTag({ content: (await readFile('src/styles/apple-effects.css', 'utf8')) + '\n:root { --apple-motion-ambient: 0s; --apple-ease: linear; }' })
  await installBackgroundRenderProbeForImage(page)
  await page.addScriptTag({ type: 'module', content: bundled.outputFiles[0].text })
  const background = page.locator('.fullscreen-dynamic-background')
  const read = () => page.evaluate(() => (window as unknown as ImageProbeWindow).imageProbe.read())
  const render = (motion: boolean, quality: 'balanced' | 'static') => page.evaluate(({ motion, quality }) => (window as unknown as ImageProbeWindow).renderImageBackground(motion, quality), { motion, quality })
  const styles = () => background.evaluate(node => {
    const opacity = (selector: string) => Number(getComputedStyle(node.querySelector(selector)!).opacity)
    return { canvas: opacity('canvas'), image: opacity('img'), flow: opacity('.fullscreen-background-flow'), color: opacity('.fullscreen-background-color'), scrim: opacity('.fullscreen-background-scrim'), vignette: opacity('.fullscreen-background-vignette') }
  })
  await render(true, 'balanced')
  await expect(background).toHaveClass(/webgl-ready/, { timeout: 8000 })
  await expect.poll(async () => (await read()).frames.length).toBeGreaterThan(3)
  const canvas = await background.locator('canvas').elementHandle(), initial = await styles(), results = []
  expect(initial.canvas).toBe(0.86)
  expect(initial.image).toBe(0)
  expect(initial.flow).toBe(0)
  for (const quality of ['balanced', 'static'] as const) {
    const before = await render(false, quality)
    await expect(background).toHaveAttribute('data-background-state', 'static')
    await expect(background).toHaveClass(/webgl-ready/)
    const stopped = await read(), stopStyles = await styles()
    expect(stopStyles).toEqual(initial)
    expect(await background.locator('canvas').evaluate((node, previous) => node === previous, canvas)).toBe(true)
    expect(stopped.contexts).toBe(before.contexts)
    expect(stopped.frames.at(-1)!.phase).toBe(before.frames.at(-1)!.phase)
    stopped.frames.at(-1)!.pixels.forEach((value, channel) => expect(Math.abs(value - before.frames.at(-1)!.pixels[channel])).toBeLessThanOrEqual(2))
    await page.waitForTimeout(250)
    expect((await read()).frames.length).toBe(stopped.frames.length)
    results.push({ quality, before, stopped, styles: stopStyles })
    await render(true, 'balanced')
    await expect(background).toHaveAttribute('data-background-state', 'running')
  }
  await page.evaluate(() => (window as unknown as ImageProbeWindow).disposeImageBackground())
  const closed = await read()
  await page.waitForTimeout(100)
  expect((await read()).frames.length).toBe(closed.frames.length)
  await testInfo.attach('image-static-compositing.json', { body: JSON.stringify(results), contentType: 'application/json' })
})

// 同一 canonical 场的来源标签不改变目标；中性色换输出色域后仍保持相同明度。
test('ambient destination follows the display profile and preserves canonical color across source tags', async ({ page }, testInfo) => {
  await openHarness(page)
  const report = await page.evaluate(async moduleUrl => {
    const load = new Function('url', 'return import(url)') as (url: string) => Promise<unknown>
    const { engine, field, scene, perceptual } = await load(moduleUrl) as BrowserModules
    const canvas = document.querySelector('canvas')!
    canvas.style.width = '160px'; canvas.style.height = '96px'
    const gl = canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: true })!
    if (!gl) throw Error('Real WebGL context unavailable')
    const managed = gl as WebGLRenderingContext & { drawingBufferColorSpace?: string }
    // 独立探测能力，支持 P3 的浏览器不能把引擎静默回退当成通过。
    let p3Supported = false
    if ('drawingBufferColorSpace' in gl) {
      try {
        managed.drawingBufferColorSpace = 'display-p3'
        p3Supported = managed.drawingBufferColorSpace === 'display-p3'
      } catch { p3Supported = false }
      finally { managed.drawingBufferColorSpace = 'srgb' }
    }
    const profile: import('../../src/modules/backgroundColorPipeline').BackgroundRenderProfile = {
      primary: [0.5, 0.5, 0.5], secondary: [0.5, 0.5, 0.5], accent: [0.5, 0.5, 0.5],
      colorSpace: 'srgb', dynamicRange: 'standard', materialMode: 'glass', contrastMode: 'standard',
      lumaMid: 0.25, chroma: 0, dynamicStrength: 0, scrimOpacity: 0.22,
      materialOpacity: 0.58, surfaceTintOpacity: 0.18, materialOutlineOpacity: 0.14,
      materialShadowOpacity: 0.48, materialSaturation: 1.36, backgroundBrightness: 0.9,
      backgroundContrast: 1.02, backgroundBlurPx: 52, materialBlurPx: 33,
      shaderExposure: 1.02, shaderSaturation: 1.12, shaderContrast: 1, shaderGamma: 0.96,
      shaderToneMap: 0.06, vibrancy: 1.28, powerMode: 'standard', reducedMotion: false, renderStyle: 'appleAmbient',
    }
    const source = (tag: 'srgb' | 'p3', neutral: boolean) => {
      const samples = new Float64Array(16 * 16 * 3)
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) samples.set([0.5 + (x + y) / 120, neutral ? 0 : 0.04, neutral ? 0 : 0.02], (y * 16 + x) * 3)
      const color: [number, number, number] = [0.625, neutral ? 0 : 0.04, neutral ? 0 : 0.02]
      const palette = { average: color, leftField: color, rightField: color, centerField: color, highlight: color, shadow: color }
      return { palette: { ...scene.DEFAULT_APPLE_AMBIENT_PALETTE, colorSpace: tag }, flow: engine.NEUTRAL_BACKGROUND_FLOW, flowSize: 1,
        artwork: { ...field.encodeArtworkField(samples, tag), palette } }
    }
    const instance = engine.createBackgroundEngine(canvas, { profile, quality: 'static', slow: false, renderStyle: 'appleAmbient', scene: source('srgb', false), onState: () => {} })
    if (!instance) throw Error('Engine initialization failed')
    const capture = () => {
      const pixels = new Uint8Array(canvas.width * canvas.height * 4)
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      return { pixels, space: managed.drawingBufferColorSpace ?? 'srgb' }
    }
    const first = capture()
    instance.updateScene(source('p3', false))
    const retagged = capture()
    let sourceTagMaximum = 0
    for (let i = 0; i < first.pixels.length; i++) sourceTagMaximum = Math.max(sourceTagMaximum, Math.abs(first.pixels[i] - retagged.pixels[i]))
    instance.updateScene(source('p3', true))
    const neutralSrgb = capture()
    instance.updateProfile({ ...profile, colorSpace: 'p3' }, 'static', false)
    const neutralP3 = capture()
    let neutralMaximum = 0, perceptualMaximum = 0
    for (let i = 0; i < neutralSrgb.pixels.length; i += 4) {
      const rgb = (pixels: Uint8Array) => [pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255] as [number, number, number]
      const a = perceptual.rgbToLab(rgb(neutralSrgb.pixels), neutralSrgb.space === 'display-p3' ? 'p3' : 'srgb')
      const b = perceptual.rgbToLab(rgb(neutralP3.pixels), neutralP3.space === 'display-p3' ? 'p3' : 'srgb')
      perceptualMaximum = Math.max(perceptualMaximum, Math.hypot(...a.map((value, channel) => value - b[channel])))
      for (let channel = 0; channel < 3; channel++) neutralMaximum = Math.max(neutralMaximum, Math.abs(neutralSrgb.pixels[i + channel] - neutralP3.pixels[i + channel]))
    }
    instance.updateProfile(profile, 'static', false)
    const restored = capture(), error = gl.getError()
    instance.dispose()
    return { p3Supported, firstSpace: first.space, retaggedSpace: retagged.space, neutralSrgbSpace: neutralSrgb.space, neutralP3Space: neutralP3.space,
      restoredSpace: restored.space, sourceTagMaximum, neutralMaximum, perceptualMaximum, pixels: first.pixels.length / 4, error }
  }, await browserModules)
  await testInfo.attach('ambient-destination-color.json', { body: JSON.stringify(report), contentType: 'application/json' })
  expect(report.error).toBe(0)
  expect(report.pixels).toBe(160 * 96)
  expect(report.firstSpace).toBe('srgb')
  expect(report.retaggedSpace).toBe('srgb')
  expect(report.neutralSrgbSpace).toBe('srgb')
  expect(report.restoredSpace).toBe('srgb')
  if (!report.p3Supported) testInfo.annotations.push({ type: 'p3-unsupported', description: '当前浏览器仅验证 sRGB 回退，未覆盖真实 P3 输出' })
  expect(report.neutralP3Space).toBe(report.p3Supported ? 'display-p3' : 'srgb')
  expect(report.sourceTagMaximum).toBeLessThanOrEqual(1)
  expect(report.neutralMaximum).toBeLessThanOrEqual(1)
  expect(report.perceptualMaximum).toBeLessThan(0.004)
})

type ImageProbeWindow = Window & {
  renderImageBackground(motion: boolean, quality: 'balanced' | 'static'): { contexts: number; frames: Array<{ phase: number; pixels: number[] }> }
  disposeImageBackground(): void
  imageProbe: { read(): { contexts: number; frames: Array<{ phase: number; pixels: number[] }> } }
}

async function installBackgroundRenderProbeForImage(page: Page) {
  await page.evaluate(() => {
    const names = new WeakMap<WebGLUniformLocation, string>(), phases = new WeakMap<WebGLRenderingContext, number>(), contexts = new Set<WebGLRenderingContext>()
    const frames: Array<{ phase: number; pixels: number[] }> = []
    const prototype = WebGLRenderingContext.prototype, locate = prototype.getUniformLocation, scalar = prototype.uniform1f, draw = prototype.drawArrays
    prototype.getUniformLocation = function (program, name) { const location = locate.call(this, program, name); if (location) names.set(location, name); return location }
    prototype.uniform1f = function (location, value) { if (location && names.get(location) === 'u_time') phases.set(this, value); scalar.call(this, location, value) }
    prototype.drawArrays = function (...args) {
      draw.apply(this, args)
      if (!(this.canvas instanceof HTMLCanvasElement) || !this.canvas.closest('.fullscreen-dynamic-background')) return
      contexts.add(this)
      const pixels: number[] = [], pixel = new Uint8Array(4)
      for (const [u, v] of [[0.2, 0.25], [0.5, 0.5], [0.8, 0.75]]) {
        this.readPixels(Math.floor(u * this.drawingBufferWidth), Math.floor(v * this.drawingBufferHeight), 1, 1, this.RGBA, this.UNSIGNED_BYTE, pixel)
        pixels.push(...pixel.slice(0, 3))
      }
      frames.push({ phase: phases.get(this) ?? 0, pixels })
    }
    ;(window as unknown as ImageProbeWindow).imageProbe = { read: () => ({ contexts: contexts.size, frames: frames.slice() }) }
  })
}