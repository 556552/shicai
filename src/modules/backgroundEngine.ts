import type { BackgroundRenderProfile, BackgroundRenderQuality, BackgroundRenderStyle } from './backgroundColorPipeline'
import type { AppleAmbientPalette, RgbUnit } from './backgroundScene'
import { convertAppleAmbientPalette } from './backgroundScene'
import { APPLE_AMBIENT_FRAGMENT_SHADER, IMAGE_FRAGMENT_SHADER, VERTEX_SHADER } from './backgroundShaders'
import type { ArtworkField } from './backgroundArtworkField'
import { convertArtworkField, DEFAULT_ARTWORK_ENCODING, encodeArtworkField, sampleArtworkLab } from './backgroundArtworkField'
import { rgbToLab } from './backgroundPerceptualColor'
import { AMBIENT_VERTEX_SHADER, BACKGROUND_MESH_COLUMNS, BACKGROUND_MESH_ROWS, backgroundArtworkProfile, backgroundMotionPhases, createBackgroundMesh } from './backgroundMotion'

export type BackgroundEngineState = 'running' | 'paused' | 'lost' | 'static' | 'fallback'
export type BackgroundEngineScene = {
  palette: AppleAmbientPalette
  flow: Uint8Array
  flowSize: number
  artwork?: ArtworkField
  image?: HTMLImageElement
}
type EngineOptions = {
  profile: BackgroundRenderProfile
  quality: BackgroundRenderQuality
  renderStyle: BackgroundRenderStyle
  slow: boolean
  scene: BackgroundEngineScene
  onState: (state: BackgroundEngineState) => void
}

const PALETTE_COLORS = ['leftField', 'rightField', 'centerField', 'highlight', 'shadow', 'average'] as const
const PALETTE_UNIFORMS = ['left_field', 'right_field', 'center_field', 'highlight', 'shadow', 'average'] as const
const UNIFORMS = ['image', 'flow', 'previous_flow', 'resolution', 'image_resolution', 'time', 'transition', 'has_flow',
  'strength', 'scrim', 'exposure', 'saturation', 'contrast', 'gamma', 'tone_map', 'primary', 'secondary', 'accent',
  'left_field', 'right_field', 'center_field', 'highlight', 'shadow', 'average',
  'artwork', 'previous_artwork', 'artwork_mix', 'destination_p3', 'field_gain', 'field_offset', 'motion_phase',
  'artwork_scale', 'artwork_offset', 'previous_artwork_scale', 'previous_artwork_offset'] as const

export const NEUTRAL_BACKGROUND_FLOW = new Uint8Array([128, 128, 0, 128])

/** 单画布、单程序；切换图片只更新小纹理和 uniform，不重新创建上下文。 */
export function createBackgroundEngine(canvas: HTMLCanvasElement, initial: EngineOptions) {
  const gl = canvas.getContext('webgl', {
    alpha: false, antialias: false, depth: false, stencil: false,
    powerPreference: 'low-power', preserveDrawingBuffer: false,
  })
  if (!gl) {
    initial.onState('fallback')
    return null
  }
  // 参数对象不保留 scene，换图后旧的解码图才能随场景引用一同释放。
  let options = {
    profile: initial.profile, quality: initial.quality, renderStyle: initial.renderStyle,
    slow: initial.slow, onState: initial.onState,
  }
  let scene = initial.scene
  const perceptual = initial.renderStyle === 'appleAmbient'
  const paletteFor = (source: BackgroundEngineScene) => {
    if (!perceptual) return source.palette
    const result = { ...source.palette }
    for (const key of PALETTE_COLORS) result[key] = source.artwork?.palette?.[key] ?? rgbToLab(source.palette[key], source.palette.colorSpace ?? 'srgb')
    return result
  }
  let targetPalette = paletteFor(scene)
  let previousGain: readonly number[] = [0.25, 0.5]
  let targetGain: readonly number[] = [0.25, 0.5]
  const blendedGain = new Float32Array([0.25, 0.5])
  let previousOffset: readonly number[] = [0, 0, 0]
  let targetOffset: readonly number[] = [0, 0, 0]
  const blendedOffset = new Float32Array(3)
  let gainAspect = 0
  let vertices = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])
  let meshColumns = 0
  let previous = targetPalette
  let blended = targetPalette
  let program: WebGLProgram | null = null
  let buffer: WebGLBuffer | null = null
  let flow: WebGLTexture | null = null
  let oldFlow: WebGLTexture | null = null
  let artwork: WebGLTexture | null = null
  let oldArtwork: WebGLTexture | null = null
  let previousScene = { flow: scene.flow, flowSize: scene.flowSize, artwork: scene.artwork, artworkWeight: scene.artwork ? 1 : 0 }
  let image: WebGLTexture | null = null
  let position = -1
  let uniforms: Record<string, WebGLUniformLocation | null> = {}
  let disposed = false
  let lost = false
  let degradedToStatic = false
  let frozen = initial.quality === 'static' || initial.profile.reducedMotion || (perceptual && initial.profile.dynamicStrength <= 0)
  let paused = document.visibilityState === 'hidden'
  let frame = 0
  let timer = 0
  let time = 0
  let phase = 0
  let lastFrame = 0
  let nextRender = 0
  let transitionStart = -2
  let tier = 0
  let sampleStart = 0
  let samples = 0
  let slowSamples = 0
  let exhaustedWindows = 0
  let state: BackgroundEngineState | null = null
  const size = { width: 1, height: 1 }
  const motionPhases = new Float32Array(2)
  const uniformColors = PALETTE_COLORS.map(() => new Float32Array(3))

  const notify = (next: BackgroundEngineState) => {
    if (state === next || disposed) return
    state = next
    options.onState(next)
  }
  const cancel = () => {
    if (frame) window.cancelAnimationFrame(frame)
    if (timer) window.clearTimeout(timer)
    frame = 0
    timer = 0
  }
  const suspendEmptySurface = () => {
    if (size.width > 0 && size.height > 0) return false
    cancel()
    lastFrame = nextRender = sampleStart = 0
    samples = slowSamples = 0
    gainAspect = 0
    notify('paused')
    return true
  }
  const frameMs = () => 1000 / (tier < 2 ? 30 : tier === 2 ? 24 : 20)
  const resize = () => {
    const aspect = Math.max(0.2, Math.min(5, size.width / Math.max(1, size.height)))
    // 只在比例变化时更新；距离阈值会让相同比例保留不同 resize 路径的旧校准值。
    if (perceptual && gainAspect !== aspect) {
      const targetProfile = backgroundArtworkProfile(scene.artwork, aspect)
      targetGain = targetProfile.gain; targetOffset = targetProfile.offset
      // 快切快照没有原图统计，保留它当时已经显示的 gain，避免 resize 覆盖为默认值。
      if (previousScene.artwork?.statistics || !previousScene.artwork) {
        const previousProfile = backgroundArtworkProfile(previousScene.artwork, aspect)
        previousGain = previousProfile.gain; previousOffset = previousProfile.offset
      }
      gainAspect = aspect
    }
    const high = options.quality === 'high'
    const maxPixels = (high ? 1280 * 720 : 960 * 540) * [1, 0.7, 0.5, 0.35][tier]
    const scale = Math.min(1, (high ? 1280 : 960) / Math.max(size.width, size.height), Math.sqrt(maxPixels / Math.max(1, size.width * size.height)))
    const width = Math.max(1, Math.floor(size.width * scale))
    const height = Math.max(1, Math.floor(size.height * scale))
    // 按物理横向步长分档；无图片不计算未使用的 UV 形变，只在换档/恢复上下文时上传。
    const columns = perceptual && (scene.artwork || (previousScene.artwork && time - transitionStart < 1.6))
      ? Math.min(BACKGROUND_MESH_COLUMNS, Math.ceil(Math.max(0.2, Math.min(5, width / height)) / 5 * BACKGROUND_MESH_COLUMNS / 16) * 16) : 1
    if (buffer && columns !== meshColumns) {
      vertices = columns > 1 ? createBackgroundMesh(columns, BACKGROUND_MESH_ROWS) : createBackgroundMesh(1, 1)
      meshColumns = columns
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW)
    }
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
      gl.viewport(0, 0, width, height)
    }
  }
  const configureColorSpace = () => {
    const managed = gl as WebGLRenderingContext & { drawingBufferColorSpace?: string }
    if ('drawingBufferColorSpace' in managed) {
      try { managed.drawingBufferColorSpace = scene.palette.colorSpace === 'p3' ? 'display-p3' : 'srgb' } catch { /* 兼容旧 WebKit。 */ }
    }
  }
  const texture = (pixels: Uint8Array, width: number) => {
    const next = gl.createTexture()
    if (!next) throw new Error('background texture unavailable')
    gl.bindTexture(gl.TEXTURE_2D, next)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, width, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    return next
  }
  const uploadImage = () => {
    if (image) gl.deleteTexture(image)
    image = null
    if (options.renderStyle !== 'image' || !scene.image) return
    // 图片风格也只上传有界纹理，避免原始大图长期占用显存。
    const source = scene.image
    const scale = Math.min(1, 1024 / Math.max(source.naturalWidth, source.naturalHeight))
    const small = document.createElement('canvas')
    small.width = Math.max(1, Math.round(source.naturalWidth * scale))
    small.height = Math.max(1, Math.round(source.naturalHeight * scale))
    const context = small.getContext('2d', { colorSpace: scene.palette.colorSpace === 'p3' ? 'display-p3' : 'srgb' })
    if (!context) return
    context.drawImage(source, 0, 0, small.width, small.height)
    image = texture(NEUTRAL_BACKGROUND_FLOW, 1)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, small)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
  }
  const uploadArtworkEncoding = () => {
    // 解码参数仅随小纹理改变；普通动画帧不重复上传，旧图和新图各自使用自己的范围。
    const current = scene.artwork?.encoding ?? DEFAULT_ARTWORK_ENCODING
    const previous = previousScene.artwork?.encoding ?? DEFAULT_ARTWORK_ENCODING
    gl.useProgram(program)
    gl.uniform3fv(uniforms.artwork_scale, current.scale)
    gl.uniform3fv(uniforms.artwork_offset, current.offset)
    gl.uniform3fv(uniforms.previous_artwork_scale, previous.scale)
    gl.uniform3fv(uniforms.previous_artwork_offset, previous.offset)
  }
  const release = () => {
    if (flow) gl.deleteTexture(flow)
    if (oldFlow) gl.deleteTexture(oldFlow)
    if (image) gl.deleteTexture(image)
    if (artwork) gl.deleteTexture(artwork)
    if (oldArtwork) gl.deleteTexture(oldArtwork)
    if (buffer) gl.deleteBuffer(buffer)
    if (program) gl.deleteProgram(program)
    flow = oldFlow = image = artwork = oldArtwork = null
    buffer = null
    program = null
  }
  const initialize = () => {
    try {
      configureColorSpace()
      program = createProgram(gl, options.renderStyle === 'image' ? IMAGE_FRAGMENT_SHADER : APPLE_AMBIENT_FRAGMENT_SHADER, perceptual ? AMBIENT_VERTEX_SHADER : VERTEX_SHADER)
      buffer = gl.createBuffer()
      if (!program || !buffer) throw new Error('background program unavailable')
      position = gl.getAttribLocation(program, 'a_position')
      uniforms = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program!, `u_${name}`)]))
      meshColumns = 0
      resize()
      flow = texture(scene.flow, scene.flowSize)
      oldFlow = texture(previousScene.flow, previousScene.flowSize)
      artwork = texture(scene.artwork?.pixels ?? NEUTRAL_BACKGROUND_FLOW, scene.artwork?.size ?? 1)
      oldArtwork = texture(previousScene.artwork?.pixels ?? NEUTRAL_BACKGROUND_FLOW, previousScene.artwork?.size ?? 1)
      uploadImage()
      uploadArtworkEncoding()
      return true
    } catch {
      release()
      notify('fallback')
      return false
    }
  }
  const schedule = () => {
    if (disposed || lost || paused || frozen || frame || timer || !program) return
    const delay = Math.max(0, nextRender - performance.now() - 2)
    // 先等待到目标帧附近再申请 rAF，120Hz 屏幕也不会每次刷新都唤醒背景。
    timer = window.setTimeout(() => {
      timer = 0
      frame = window.requestAnimationFrame(draw)
    }, delay)
  }
  const draw = (now: number) => {
    frame = 0
    if (disposed || lost || paused || !program || suspendEmptySurface()) return
    const elapsed = lastFrame ? now - lastFrame : 0
    if (!frozen && nextRender && now < nextRender - 0.5) { schedule(); return }
    lastFrame = now
    // 以目标时间线而非上一帧实际到达时间排帧，100Hz 屏幕以 30/30/40ms 分配，避免退化成固定 25 帧。
    const interval = frameMs()
    nextRender = nextRender && now - nextRender < interval * 2 ? nextRender + interval : now + interval
    // 恢复可见时 lastFrame 已清零；暂停时长不会进入动画相位或切图进度。
    if (!frozen) {
      const delta = Math.min(elapsed, 100) / 1000
      time += delta
      phase += delta * (options.slow ? 0.6 : 1) * (perceptual ? Math.max(0, options.profile.dynamicStrength) : 1)
    }
    resize()
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    const bind = (unit: number, tex: WebGLTexture | null, name: string) => {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.uniform1i(uniforms[name], unit)
    }
    bind(0, image, 'image')
    bind(1, flow, 'flow')
    bind(2, oldFlow, 'previous_flow')
    bind(3, artwork, 'artwork')
    bind(4, oldArtwork, 'previous_artwork')
    const progress = Math.min(1, Math.max(0, (time - transitionStart) / 1.6))
    const blend = progress * progress * (3 - 2 * progress)
    blended = blendPalette(previous, targetPalette, blend, perceptual)
    for (let channel = 0; channel < 2; channel += 1) blendedGain[channel] = previousGain[channel] * (1 - blend) + targetGain[channel] * blend
    for (let channel = 0; channel < 3; channel += 1) blendedOffset[channel] = previousOffset[channel] * (1 - blend) + targetOffset[channel] * blend
    const profile = options.profile
    gl.uniform2f(uniforms.resolution, canvas.width, canvas.height)
    gl.uniform2f(uniforms.image_resolution, scene.image?.naturalWidth || 1, scene.image?.naturalHeight || 1)
    gl.uniform1f(uniforms.time, phase)
    if (perceptual) {
      backgroundMotionPhases(phase, motionPhases)
      gl.uniform2f(uniforms.motion_phase, motionPhases[0], motionPhases[1])
    }
    gl.uniform1f(uniforms.destination_p3, (gl as WebGLRenderingContext & {drawingBufferColorSpace?: string}).drawingBufferColorSpace === 'display-p3' ? 1 : 0)
    gl.uniform2f(uniforms.field_gain, blendedGain[0], blendedGain[1])
    gl.uniform3fv(uniforms.field_offset, blendedOffset)
    gl.uniform1f(uniforms.transition, blend)
    gl.uniform2f(uniforms.artwork_mix, previousScene.artworkWeight, scene.artwork ? 1 : 0)
    gl.uniform1f(uniforms.has_flow, scene.flowSize > 1 ? 1 : 0)
    gl.uniform1f(uniforms.strength, profile.dynamicStrength)
    gl.uniform1f(uniforms.scrim, profile.scrimOpacity)
    gl.uniform1f(uniforms.exposure, profile.shaderExposure)
    gl.uniform1f(uniforms.saturation, profile.shaderSaturation)
    gl.uniform1f(uniforms.contrast, profile.shaderContrast)
    gl.uniform1f(uniforms.gamma, profile.shaderGamma)
    gl.uniform1f(uniforms.tone_map, profile.shaderToneMap)
    gl.uniform3fv(uniforms.primary, profile.primary)
    gl.uniform3fv(uniforms.secondary, profile.secondary)
    gl.uniform3fv(uniforms.accent, profile.accent)
    // 感知色板仅在换图时分析；逐帧只插值 18 个通道，不在每个像素重复解码来源颜色。
    PALETTE_COLORS.forEach((key, index) => {
      const uniformColor = uniformColors[index]
      blended[key].forEach((channel, channelIndex) => { uniformColor[channelIndex] = perceptual ? channel : linearChannel(channel) })
      gl.uniform3fv(uniforms[PALETTE_UNIFORMS[index]], uniformColor)
    })
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, vertices.length / 2)
    notify(frozen ? 'static' : 'running')
    // 只统计连续动画帧；静态的按需重绘间隔不能当成动画慢帧。
    if (!frozen) {
      if (!sampleStart) sampleStart = now
      if (elapsed > 0) { samples += 1; if (elapsed > frameMs() * 1.55) slowSamples += 1 }
      if (now - sampleStart > 3000 && samples > 15) {
        const ratio = slowSamples / samples
        if (ratio > 0.25 && tier < 3) tier += 1
        else if (tier === 3 && ratio > 0.6) exhaustedWindows += 1
        else exhaustedWindows = 0
        if (exhaustedWindows >= 2) {
          degradedToStatic = true; frozen = true; transitionStart = time - 2
          notify('static')
          // 当前帧已上传混合进度；仅补一个目标场景末帧，之后完全停止调度。
          if (progress < 1) frame = window.requestAnimationFrame(draw)
        }
        sampleStart = now
        samples = slowSamples = 0
      }
    }
    schedule()
  }
  const measure = () => {
    const rect = canvas.getBoundingClientRect()
    size.width = rect.width
    size.height = rect.height
  }
  const invalidate = () => {
    if (disposed || lost || paused || !program || suspendEmptySurface()) return
    if (frozen) draw(performance.now())
    else schedule()
  }
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => {
    const rect = entries[entries.length - 1]?.contentRect
    if (rect) { size.width = rect.width; size.height = rect.height }
    invalidate()
  })
  const onResize = () => { measure(); invalidate() }
  const onVisibility = () => {
    paused = document.visibilityState === 'hidden'
    cancel()
    lastFrame = 0
    nextRender = 0
    sampleStart = 0
    samples = slowSamples = 0
    if (paused) notify('paused')
    else invalidate()
  }
  const onLost = (event: Event) => {
    event.preventDefault()
    lost = true
    cancel()
    lastFrame = 0
    nextRender = 0
    notify('lost')
  }
  const onRestored = () => {
    if (disposed) return
    lost = false
    // 上下文恢复后旧 GPU 句柄全部失效，按当前 scene 重建，逻辑时间继续。
    release()
    if (initialize()) invalidate()
  }
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('resize', onResize, { passive: true })
  observer?.observe(canvas)
  measure()
  if (initialize()) {
    if (paused) notify('paused')
    else draw(performance.now())
  }
  return {
    updateProfile(profile: BackgroundRenderProfile, quality: BackgroundRenderQuality, slow: boolean) {
      options = { ...options, profile, quality, slow }
      const nextFrozen = degradedToStatic || quality === 'static' || profile.reducedMotion || (perceptual && profile.dynamicStrength <= 0)
      if (nextFrozen !== frozen) {
        frozen = nextFrozen
        // 停止运动时静止在当前选定场景，避免把未完成切图永久停在两图混合态。
        if (frozen) transitionStart = time - 2
        cancel()
        lastFrame = nextRender = sampleStart = 0
        samples = slowSamples = exhaustedWindows = 0
      }
      invalidate()
    },
    updateScene(next: BackgroundEngineScene) {
      if (disposed) return
      const progress = Math.min(1, Math.max(0, (time - transitionStart) / 1.6))
      const blend = progress * progress * (3 - 2 * progress)
      const flowSize = Math.max(previousScene.flowSize, scene.flowSize)
      const artworkBlend = blendArtwork(previousScene.artwork, scene.artwork, previousScene.artworkWeight, blend, next.palette.colorSpace ?? 'srgb')
      const nextPrevious = {
        flow: blendPixels(previousScene.flow, previousScene.flowSize, scene.flow, scene.flowSize, flowSize, blend),
        flowSize,
        artwork: artworkBlend.artwork,
        artworkWeight: artworkBlend.weight,
      }
      previous = perceptual ? blended : convertAppleAmbientPalette(blended, next.palette.colorSpace ?? 'srgb')
      previousGain = [blendedGain[0], blendedGain[1]]
      previousOffset = [blendedOffset[0], blendedOffset[1], blendedOffset[2]]
      const targetProfile = backgroundArtworkProfile(next.artwork, size.width / Math.max(1, size.height))
      targetGain = targetProfile.gain; targetOffset = targetProfile.offset
      previousScene = nextPrevious
      scene = next
      targetPalette = paletteFor(next)
      transitionStart = frozen ? time - 2 : time
      if (lost || !program) return
      try {
        const nextFlow = texture(next.flow, next.flowSize)
        if (oldFlow) gl.deleteTexture(oldFlow)
        if (flow) gl.deleteTexture(flow)
        flow = nextFlow
        oldFlow = texture(previousScene.flow, previousScene.flowSize)
        const nextArtwork = texture(next.artwork?.pixels ?? NEUTRAL_BACKGROUND_FLOW, next.artwork?.size ?? 1)
        if (oldArtwork) gl.deleteTexture(oldArtwork)
        if (artwork) gl.deleteTexture(artwork)
        artwork = nextArtwork
        oldArtwork = texture(previousScene.artwork?.pixels ?? NEUTRAL_BACKGROUND_FLOW, previousScene.artwork?.size ?? 1)
        configureColorSpace()
        uploadImage()
        uploadArtworkEncoding()
        invalidate()
      } catch { cancel(); release(); notify('fallback') }
    },
    dispose() {
      disposed = true
      cancel()
      observer?.disconnect()
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('resize', onResize)
      release()
      // 本组件拥有此上下文，关闭后主动释放，避免反复进入全屏耗尽浏览器上下文配额。
      // StrictMode 会在仍挂载的同一画布上重放 effect，此时仅释放句柄，避免让下一次初始化拿到丢失的上下文。
      if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}

// 只在用户换图时冻结当前小纹理；连续快速切换也从屏幕正在显示的混合场继续。
function blendPixels(left: Uint8Array, leftSize: number, right: Uint8Array, rightSize: number, size: number, amount: number) {
  const result = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const a = (Math.floor(y * leftSize / size) * leftSize + Math.floor(x * leftSize / size)) * 4
      const b = (Math.floor(y * rightSize / size) * rightSize + Math.floor(x * rightSize / size)) * 4
      const offset = (y * size + x) * 4
      for (let channel = 0; channel < 4; channel += 1) {
        const first = left[a + channel] / 255
        const second = right[b + channel] / 255
        const value = first * (1 - amount) + second * amount
        result[offset + channel] = Math.round(value * 255)
      }
    }
  }
  return result
}

function blendArtwork(left: ArtworkField | undefined, right: ArtworkField | undefined, leftWeight: number, amount: number, colorSpace: 'srgb' | 'p3'): { artwork?: ArtworkField; weight: number } {
  const a = left ? leftWeight * (1 - amount) : 0
  const b = right ? amount : 0
  const weight = a + b
  if (!weight) return { weight: 0 }
  if (!a || !b) return { artwork: convertArtworkField((a ? left : right)!, colorSpace), weight }
  const first = convertArtworkField(left!, colorSpace)
  const second = convertArtworkField(right!, colorSpace)
  const values = new Float32Array(16 * 16 * 3)
  const leftColor = new Float64Array(3), rightColor = new Float64Array(3)
  const rightWeight = b / weight
  // 两图的字节范围不同，必须先解码到同一 OKLab 再混合，不能直接混合编码值。
  for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) {
    sampleArtworkLab(first, (x + 0.5) / 16, (y + 0.5) / 16, leftColor)
    sampleArtworkLab(second, (x + 0.5) / 16, (y + 0.5) / 16, rightColor)
    for (let channel = 0; channel < 3; channel += 1) values[(y * 16 + x) * 3 + channel] = leftColor[channel] * (1 - rightWeight) + rightColor[channel] * rightWeight
  }
  return { artwork: encodeArtworkField(values, colorSpace), weight }
}

function blendPalette(left: AppleAmbientPalette, right: AppleAmbientPalette, amount: number, perceptual = false): AppleAmbientPalette {
  if (amount >= 1) return right
  const palette = { ...right }
  for (const key of PALETTE_COLORS) {
    palette[key] = left[key].map((channel, index) => {
      if (perceptual) return channel * (1 - amount) + right[key][index] * amount
      const value = linearChannel(channel) * (1 - amount) + linearChannel(right[key][index]) * amount
      return displayChannel(value)
    }) as RgbUnit
  }
  return palette
}

function linearChannel(value: number) {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function displayChannel(value: number) {
  return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055
}

function createProgram(gl: WebGLRenderingContext, fragmentSource: string, vertexSource = VERTEX_SHADER) {
  const shaders: WebGLShader[] = []
  let program: WebGLProgram | null = null
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]] as const) {
      const shader = gl.createShader(type)
      if (!shader) throw new Error('background shader unavailable')
      shaders.push(shader)
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('background shader failed')
    }
    program = gl.createProgram()
    if (!program) throw new Error('background program unavailable')
    shaders.forEach((shader) => gl.attachShader(program!, shader))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('background link failed')
    return program
  } catch {
    if (program) gl.deleteProgram(program)
    return null
  } finally { shaders.forEach((shader) => gl.deleteShader(shader)) }
}