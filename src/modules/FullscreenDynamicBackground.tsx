import type { CSSProperties } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import '../styles/apple-effects.css'
import type { BackgroundAsset } from './backgrounds'
import { backgroundAssetImageSrc, backgroundPaletteStyle } from './backgrounds'
import {
  backgroundRenderProfileClassName,
  backgroundRenderProfileStyle,
  createBackgroundRenderProfile,
  type BackgroundRenderQuality,
  type BackgroundRenderProfile,
  type BackgroundRenderStyle,
} from './backgroundColorPipeline'
import {
  createBackgroundEngine,
  NEUTRAL_BACKGROUND_FLOW,
  type BackgroundEngineScene,
  type BackgroundEngineState,
} from './backgroundEngine'
import { flowPixelsFromImage } from './backgroundFlow'
import { createArtworkField } from './backgroundArtworkField'
import { loadDynamicImage } from './backgroundImage'
import { DEFAULT_FULLSCREEN_FALLBACK_GRADIENT } from './fullscreenBackgroundDefaults'
import {
  analyzeAppleAmbientPalette,
  appleAmbientPaletteStyle,
  cacheAppleAmbientPalette,
  DEFAULT_APPLE_AMBIENT_PALETTE,
  getCachedAppleAmbientPalette,
  type RgbUnit,
} from './backgroundScene'

export type FullscreenDynamicBackgroundQuality = BackgroundRenderQuality
// 缓存只留小色场数据，不保留解码后的原图、Canvas 或 WebGL 对象。
const sceneCache = new Map<string, BackgroundEngineScene>()

export function FullscreenDynamicBackground({
  asset,
  fallbackGradient,
  motionEnabled,
  profile,
  quality = 'auto',
  renderStyle,
  onStateChange,
}: {
  asset: BackgroundAsset | null
  fallbackGradient?: string
  motionEnabled: boolean
  profile?: BackgroundRenderProfile
  quality?: FullscreenDynamicBackgroundQuality
  renderStyle?: BackgroundRenderStyle
  onStateChange?: (state: BackgroundEngineState | 'loading') => void
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const engineRef = useRef<ReturnType<typeof createBackgroundEngine>>(null)
  const [ready, setReady] = useState(false)
  const [state, setState] = useState<BackgroundEngineState | 'loading'>('loading')
  // 调用方可能在关动态时同时传 static；保留原合成画质，避免图片风格透明度跳变。
  const [compositingQuality, setCompositingQuality] = useState<BackgroundRenderQuality>(quality === 'static' ? 'auto' : quality)
  if (quality !== 'static' && quality !== compositingQuality) setCompositingQuality(quality)
  const [imageScene, setImageScene] = useState<BackgroundEngineScene | null>(null)
  const src = backgroundAssetImageSrc(asset, 'full')
  const thumbnailSrc = backgroundAssetImageSrc(asset, 'thumbnail')
  const hasImage = Boolean(src)
  // 自动 preset 跟随实际风格；显式 profile 的自定义调色数值保持调用方定义。
  const renderProfile = useMemo(() => profile ?? createBackgroundRenderProfile(asset?.palette, undefined, renderStyle), [asset?.palette, profile, renderStyle])
  const resolvedRenderStyle = renderStyle ?? renderProfile.renderStyle
  const animate = motionEnabled && quality !== 'static' && !renderProfile.reducedMotion && asset?.motionPreset !== 'still'
    && (hasImage || renderProfile.dynamicStrength > 0)
  // 静态与动态共用同一色场；静态仅停排帧，不换成另一套 CSS 配色。
  const engineQuality: BackgroundRenderQuality = animate ? quality : 'static'
  // 将实际渲染状态交给预览层展示提示，无图渐变不视为 GPU 失败。
  useEffect(() => { onStateChange?.(hasImage ? state : animate ? 'running' : 'static') }, [animate, hasImage, onStateChange, state])
  const slow = asset?.motionPreset === 'slow'
  const fallbackScene = useMemo<BackgroundEngineScene>(() => ({
    palette: src ? DEFAULT_APPLE_AMBIENT_PALETTE : {
      ...DEFAULT_APPLE_AMBIENT_PALETTE,
      leftField: renderProfile.primary,
      rightField: renderProfile.secondary,
      centerField: renderProfile.accent,
      average: renderProfile.primary.map((value, index) =>
        (value + renderProfile.secondary[index] + renderProfile.accent[index]) / 3,
      ) as RgbUnit,
      // 结果配色来自 sRGB CSS；不能因屏幕支持 P3 就改变其解释。
      colorSpace: 'srgb',
    },
    flow: NEUTRAL_BACKGROUND_FLOW,
    flowSize: 1,
  }), [src, renderProfile.primary, renderProfile.secondary, renderProfile.accent])
  const scene = src && imageScene ? imageScene : fallbackScene
  const sceneRef = useRef(scene)
  const optionsRef = useRef({ renderProfile, quality: engineQuality, slow })
  useEffect(() => { optionsRef.current = { renderProfile, quality: engineQuality, slow } }, [renderProfile, engineQuality, slow])

  useEffect(() => {
    const controller = new AbortController()
    if (!src) {
      // 图片风格会持有解码图；切回无图时同时释放 React 场景引用。
      const timer = window.setTimeout(() => setImageScene(null), 0)
      return () => { window.clearTimeout(timer); controller.abort() }
    }
    const key = `${asset?.id ?? 'source'}:${asset?.contentHash || src}:${renderProfile.colorSpace}:${resolvedRenderStyle}`
    const cached = sceneCache.get(key)
    if (cached && resolvedRenderStyle !== 'image') {
      sceneCache.delete(key)
      sceneCache.set(key, cached)
      const timer = window.setTimeout(() => setImageScene(cached), 0)
      return () => window.clearTimeout(timer)
    }
    // 氛围背景只需要缩略图；原图仅在缩略图不可用或选择图片风格时读取。
    const sources = resolvedRenderStyle === 'image' ? [src, thumbnailSrc] : [thumbnailSrc, src]
    void loadDynamicImage(sources.filter(Boolean), controller.signal).then((image) => {
      if (controller.signal.aborted) return
      const palette = getCachedAppleAmbientPalette(key) ?? analyzeAppleAmbientPalette(image, renderProfile.colorSpace)
      cacheAppleAmbientPalette(key, palette)
      // 感知场直接驱动剪切形变；只有图片风格仍需要原图的局部流向纹理。
      const flow = resolvedRenderStyle === 'image' ? flowPixelsFromImage(image, 64, palette.colorSpace ?? 'srgb') : null
      const artwork = resolvedRenderStyle === 'appleAmbient' ? createArtworkField(image, palette.colorSpace ?? 'srgb') : null
      const next = {
        palette,
        ...(artwork ? { artwork } : {}),
        flow: flow?.hasFlow ? flow.pixels : NEUTRAL_BACKGROUND_FLOW,
        flowSize: flow?.hasFlow ? 64 : 1,
        ...(resolvedRenderStyle === 'image' ? { image } : {}),
      }
      if (resolvedRenderStyle !== 'image') {
        sceneCache.set(key, next)
        if (sceneCache.size > 24) sceneCache.delete(sceneCache.keys().next().value!)
      }
      setImageScene(next)
    }).catch(() => {
      if (!controller.signal.aborted) setImageScene(fallbackScene)
    })
    return () => controller.abort()
  }, [asset?.contentHash, asset?.id, fallbackScene, renderProfile.colorSpace, resolvedRenderStyle, src, thumbnailSrc])

  useEffect(() => {
    sceneRef.current = scene
    engineRef.current?.updateScene(scene)
  }, [scene])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!hasImage || !canvas) {
      setReady(false)
      setState('static')
      return
    }
    setState('loading')
    const current = optionsRef.current
    const engine = createBackgroundEngine(canvas, {
      scene: sceneRef.current,
      profile: current.renderProfile,
      quality: current.quality,
      slow: current.slow,
      renderStyle: resolvedRenderStyle,
      onState: (next) => {
        setState(next)
        if (next === 'running' || next === 'static') setReady(true)
        else if (next !== 'paused') setReady(false)
      },
    })
    engineRef.current = engine
    return () => { engineRef.current = null; engine?.dispose() }
  }, [hasImage, resolvedRenderStyle])

  useEffect(() => {
    engineRef.current?.updateProfile(renderProfile, engineQuality, slow)
  }, [renderProfile, engineQuality, slow])

  const style = useMemo(() => ({
    ...backgroundPaletteStyle(asset?.palette),
    ...appleAmbientPaletteStyle(scene.palette),
    ...backgroundRenderProfileStyle(renderProfile),
  }), [asset?.palette, scene.palette, renderProfile])
  const fallbackImageStyle: CSSProperties | undefined = !animate && !ready
    ? { opacity: resolvedRenderStyle === 'appleAmbient' ? 0.06 : 0.84 }
    : undefined
  const classes = [
    'fullscreen-background fullscreen-dynamic-background',
    hasImage ? 'has-image' : 'fallback fullscreen-gradient-background',
    animate ? `motion-${slow ? 'slow' : 'soft'} motion-dynamic` : 'motion-still',
    `quality-${animate ? quality : 'static'}`,
    // 保留用户画质的合成样式，关闭动态不应改变图片风格的画布不透明度。
    !animate ? `quality-${compositingQuality}` : '',
    `render-style-${resolvedRenderStyle}`,
    backgroundRenderProfileClassName({ ...renderProfile, renderStyle: resolvedRenderStyle }),
    hasImage ? ready ? 'webgl-ready' : 'webgl-fallback' : '',
  ].join(' ')
  // 无图是有意选择的 CSS 渐变来源，不创建隐藏 Canvas，也不伪装成 GPU 失败。
  if (!hasImage) {
    const gradient = fallbackGradient?.trim() || DEFAULT_FULLSCREEN_FALLBACK_GRADIENT
    return <div className={classes} style={{ ...style, backgroundImage: gradient }} aria-hidden="true"
      data-background-renderer="css-gradient" data-background-state={animate ? 'running' : 'static'}>
      <span className="fullscreen-gradient-field" style={{ backgroundImage: gradient }} />
    </div>
  }
  return (
    <div className={classes} style={style} aria-hidden="true" data-background-renderer="webgl" data-background-state={state}>
      <canvas key={resolvedRenderStyle} ref={canvasRef} />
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