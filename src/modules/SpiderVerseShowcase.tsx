import {
  CircleAlert,
  CircleUserRound,
  Heart,
  Moon,
  MoveUpRight,
  Shield,
  Swords,
  Users,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listedShotPacks, resolveShotEntry, resolveShotPack, resolveShowcaseReelIds } from '../../shared/shotArchetypeCatalog.mjs'
import { normalizeShotGrammar, shotIdEquivalents } from '../../shared/shotGrammar.mjs'
import { DialogPortal } from '../ui/native'
import { NativeButton } from '../ui/NativeButton'
import { NativeCloseIcon } from '../ui/NativeAssetIcon'
import spiderKeyframe from '../assets/showcase/spider-keyframe.svg'
import noirKeyframe from '../assets/showcase/noir-keyframe.svg'
import focusRing from '../assets/showcase/spider-focus.svg'
import { CinematicShotStage, type CinematicShotGrammar } from './CinematicShotStage'
import { useDialogA11y } from './dialogA11y'
import { spiderVerseSceneDefinition } from './spiderVerseSceneRegistry'
import { SpiderVerseCinematicLayer } from './SpiderVerseCinematicLayer'
import './SpiderVerseEffect'
import { createSpiderVerseGeometry } from './spiderVerseGeometry'
import { SpiderVerseMediaScene } from './SpiderVerseMediaScene'
import { SpiderVerseQuote } from './SpiderVerseQuote'
import { SpiderVerseShowcasePreferences } from './SpiderVerseShowcasePreferences'
import { DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES, type ActionCounterEffectPreferences } from './actionCounterEffectPreferences'
import { spiderVerseCinematicMedia } from './spiderVerseCinematicMedia'
import {
  resolveSpiderVerseRenderConfig,
  type SpiderVerseGrade,
  spiderVerseSceneQuote,
  type SpiderVerseRenderConfig,
  type SpiderVerseRenderConfigInput,
} from './spiderVerseRenderConfig'

export type SpiderVerseShowcaseProps = {
  onClose: () => void
  /** 可选应用入口；受控主题或背景绑定只预览，不覆盖调用方配置。 */
  onApplyPreferences?: (preferences: ActionCounterEffectPreferences) => boolean
  open: boolean
  /** 与点击特效共用一份渲染配置，展台与实际特效的观感保持一致。 */
  renderConfig?: SpiderVerseRenderConfigInput
}

type ShowcaseSceneSpec = {
  icon: LucideIcon
  id: string
  shot: number
  camera: string
  lens: string
  label: string
  kicker: string
  signal: string
  title: string
  detail: string
  energy: number
  grade: SpiderVerseGrade
  focusX: string
  focusY: string
  grammar: CinematicShotGrammar
  durationMs: number
}

const SHOWCASE_ICONS: Record<string, LucideIcon> = {
  portrait: CircleUserRound,
  sense: CircleUserRound,
  'iris-ecu': CircleUserRound,
  swing: MoveUpRight,
  'low-wide-launch': MoveUpRight,
  clash: Swords,
  'dutch-two-clash': Swords,
  threat: CircleAlert,
  'ots-threat': CircleAlert,
  kiss: Heart,
  'invert-rain-two': Heart,
  boss: Shield,
  'ews-surge': Shield,
  rest: Moon,
  'high-hold': Moon,
  breakthrough: Zap,
  'low-smash': Zap,
  girlfriend: Users,
  'silhouette-coda': Users,
  'noir-slat': Moon,
  'profile-two': Users,
  'els-establish': MoveUpRight,
  'tatami-low': Moon,
  'window-frame': CircleUserRound,
  'corridor-track': MoveUpRight,
  'smash-zoom': Zap,
  'insert-macro': Zap,
  'rain-medium': Heart,
}

function buildShowcaseReel(packId: string, sequence?: readonly string[]): ShowcaseSceneSpec[] {
  return resolveShowcaseReelIds(packId, sequence).map((id, index) => {
    const entry = resolveShotEntry(id, packId)
    const grammar = entry?.grammar ?? normalizeShotGrammar(null)
    return {
      id,
      shot: index + 1,
      icon: SHOWCASE_ICONS[id] ?? Zap,
      camera: entry?.hud.camera ?? '',
      lens: entry?.hud.lens ?? '',
      label: entry?.hud.label ?? id,
      kicker: entry?.hud.kicker ?? '',
      signal: entry?.hud.signal ?? '',
      title: entry?.hud.title ?? id,
      detail: entry?.hud.detail ?? '',
      energy: entry?.hud.energy ?? 0,
      grade: (entry?.grammar.grade ?? 'standard') as SpiderVerseGrade,
      focusX: `${grammar.focus.x}%`,
      focusY: `${grammar.focus.y}%`,
      grammar,
      durationMs: entry?.durationMs ?? 3_200,
    }
  })
}

function sceneHasAlias(scene: string, alias: string) {
  return scene === alias || shotIdEquivalents(scene).includes(alias)
}

function shotNumber(shot: number) {
  return String(shot).padStart(2, '0')
}

function createShowcaseGeometry() {
  return createSpiderVerseGeometry(316, 360, 1200, 720, 404, {
    height: 72,
    left: 262,
    top: 318,
    width: 108,
  })
}

function ShowcaseWebField() {
  const geometry = useMemo(() => createShowcaseGeometry(), [])
  return (
    <svg className="spider-verse-showcase-web-field" viewBox="0 0 1200 720" preserveAspectRatio="none" focusable="false" aria-hidden="true">
      <g className="spider-verse-showcase-web-grid">
        <path d={geometry.primaryPath} pathLength="1" />
        <path d={geometry.echoPath} pathLength="1" />
        <path d={geometry.crossPath} pathLength="1" />
        <path d="M316 360 0 0M316 360 1200 0M316 360 1200 720M316 360 0 720" pathLength="1" />
      </g>
      <g className="spider-verse-showcase-web-knot">
        <circle cx="316" cy="360" r="18" />
        <circle cx="316" cy="360" r="34" />
        <path d="M316 318v84M274 360h84" />
      </g>
    </svg>
  )
}

function ShowcasePortraitSignal() {
  return (
    <svg className="spider-verse-showcase-signal spider-verse-showcase-signal-portrait" viewBox="0 0 1200 720" preserveAspectRatio="none" focusable="false" aria-hidden="true">
      <g>
        <circle cx="600" cy="296" r="178" />
        <circle cx="600" cy="296" r="206" />
        <path d="M600 46v82M600 464v82M350 296h82M768 296h82" />
        <path d="M470 170 514 214M730 170 686 214M470 422l44-44M730 422l-44-44" />
        <path className="spider-verse-showcase-portrait-sweep" d="M376 296h448" pathLength="1" />
      </g>
    </svg>
  )
}

function ShowcaseWebSpray() {
  return (
    <svg className="spider-verse-showcase-signal spider-verse-showcase-signal-spray" viewBox="0 0 1200 720" preserveAspectRatio="none" focusable="false" aria-hidden="true">
      <g className="spider-verse-showcase-spray-lines">
        <path d="M618 342C742 262 856 212 1056 224" pathLength="1" />
        <path d="M618 348C784 344 948 402 1114 514" pathLength="1" />
        <path d="M605 342C480 278 344 235 154 266" pathLength="1" />
        <path d="M610 350C488 397 372 455 226 566" pathLength="1" />
      </g>
      <g className="spider-verse-showcase-spray-beads">
        <circle cx="0" cy="0" r="5"><animateMotion begin="120ms" dur="1.3s" repeatCount="indefinite" path="M618 342C742 262 856 212 1056 224" /></circle>
        <circle cx="0" cy="0" r="4"><animateMotion begin="360ms" dur="1.18s" repeatCount="indefinite" path="M618 348C784 344 948 402 1114 514" /></circle>
        <circle cx="0" cy="0" r="4"><animateMotion begin="220ms" dur="1.24s" repeatCount="indefinite" path="M605 342C480 278 344 235 154 266" /></circle>
      </g>
      <g className="spider-verse-showcase-spray-burst" aria-hidden="true">
        <circle cx="614" cy="346" r="12" />
        <circle cx="614" cy="346" r="27" />
        <path d="M614 319v-17M614 373v17M587 346h-17M641 346h17" />
      </g>
    </svg>
  )
}

function ShowcaseClashSignal() {
  return (
    <svg className="spider-verse-showcase-signal spider-verse-showcase-signal-clash" viewBox="0 0 1200 720" preserveAspectRatio="none" focusable="false" aria-hidden="true">
      <g className="spider-verse-showcase-clash-rings">
        <circle cx="600" cy="360" r="72" />
        <circle cx="600" cy="360" r="126" />
        <circle cx="600" cy="360" r="190" />
      </g>
      <path className="spider-verse-showcase-clash-bolt" d="M594 150 628 316l-54 22 37 220-80-166 54-24Z" />
      <path className="spider-verse-showcase-clash-tendril" d="M728 278c126-80 228-49 338 18M726 434c128 62 224 36 328-45" pathLength="1" />
      <g className="spider-verse-showcase-clash-shards" aria-hidden="true">
        <path d="m556 324-54-26 35 39-49 17 53 4-16 42 36-34" />
        <path d="m644 322 51-29-36 41 47 19-51 1 14 43-34-35" />
      </g>
      <circle className="spider-verse-showcase-clash-core" cx="600" cy="360" r="16" />
    </svg>
  )
}

function ShowcaseThreatSignal() {
  return (
    <svg className="spider-verse-showcase-signal spider-verse-showcase-signal-threat" viewBox="0 0 1200 720" preserveAspectRatio="none" focusable="false" aria-hidden="true">
      <g className="spider-verse-showcase-threat-rings">
        <circle cx="600" cy="300" r="198" />
        <circle cx="600" cy="300" r="238" />
      </g>
      <g className="spider-verse-showcase-threat-tendrils">
        <path d="M70 102c154 1 216 79 314 156" pathLength="1" />
        <path d="M1130 84c-161 19-213 94-308 176" pathLength="1" />
        <path d="M92 598c156-10 222-86 316-164" pathLength="1" />
        <path d="M1110 618c-154-15-216-95-306-181" pathLength="1" />
      </g>
    </svg>
  )
}

function ShowcaseShotRail({ items, itemsRef, shotIndex, onSelect }: { items: ShowcaseSceneSpec[]; itemsRef: RefObject<HTMLDivElement | null>; onSelect: (index: number) => void; shotIndex: number }) {
  return (
    <nav className="spider-verse-showcase-shot-rail" aria-label="分镜选择" role="tablist" style={{ '--showcase-shot-count': items.length } as CSSProperties}
      onKeyDown={(event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (shotIndex + items.length + (event.key === 'ArrowRight' ? 1 : -1)) % items.length
        onSelect(next)
        itemsRef.current?.querySelector<HTMLElement>(`[data-shot-index="${next}"]`)?.focus()
      }}
    >
      <div className="spider-verse-showcase-shot-rail-items" ref={itemsRef}>
        {items.map((item, index) => (
          <NativeButton
            aria-current={index === shotIndex ? 'step' : undefined}
            aria-label={`第 ${item.shot} 拍：${item.title}`}
            className={index === shotIndex ? 'spider-verse-showcase-shot active' : 'spider-verse-showcase-shot'}
            key={`${item.id}-${item.shot}`}
            onClick={() => onSelect(index)}
            role="tab"
            aria-selected={index === shotIndex}
            tabIndex={index === shotIndex ? 0 : -1}
            data-shot-id={item.id}
            data-shot-index={index}
            title={`第 ${item.shot} 拍 · ${item.title}`}
          >
            <span className="spider-verse-showcase-shot-number">{shotNumber(item.shot)}</span>
            <span className="spider-verse-showcase-shot-label">{item.label}</span>
          </NativeButton>
        ))}
      </div>
    </nav>
  )
}

function ShowcaseArt({
  config,
  cycle,
  grammar,
  pack,
  playing,
  reducedMotion,
  scene,
  sequenceStep,
}: {
  config: SpiderVerseRenderConfig
  cycle: number
  grammar: CinematicShotGrammar
  pack: string
  playing: boolean
  reducedMotion: boolean
  scene: string
  sequenceStep: number
}) {
  const definition = spiderVerseSceneDefinition(scene, pack)
  const fallback = definition?.art({ sequenceStep: sceneHasAlias(scene, 'breakthrough') ? 8 : sequenceStep }) ?? <CinematicShotStage grammar={grammar} shotId={scene} />
  const media = spiderVerseCinematicMedia({ ...config, pack }, scene, definition?.variant?.({ sequenceStep }))
  const spiderSignals = pack === 'spider-verse' && !media
  return (
    <div className="spider-verse-showcase-art" data-cycle={cycle} data-scene={scene} key={`${pack}-${scene}-${sequenceStep}-${cycle}`}>
      {spiderSignals && sceneHasAlias(scene, 'portrait') ? <ShowcasePortraitSignal /> : null}
      {spiderSignals && sceneHasAlias(scene, 'swing') ? <ShowcaseWebSpray /> : null}
      {spiderSignals && sceneHasAlias(scene, 'clash') ? <ShowcaseClashSignal /> : null}
      {spiderSignals && sceneHasAlias(scene, 'threat') ? <ShowcaseThreatSignal /> : null}
      {media ? <SpiderVerseMediaScene fallback={fallback} media={media} sceneId={scene} sustained playing={playing} motion={!reducedMotion} /> : fallback}
    </div>
  )
}

export function SpiderVerseShowcase({ onClose, onApplyPreferences, open, renderConfig }: SpiderVerseShowcaseProps) {
  const config = useMemo(() => resolveSpiderVerseRenderConfig(renderConfig), [renderConfig])
  if (!open) return null
  // 镜头包或外部序列变化时重建局部播放状态，避免先提交上一套分镜再由 effect 二次纠正。
  const stateKey = `${config.pack}\u0000${config.sequence.join('\u0000')}\u0000${config.durationMs ?? ''}\u0000${config.quotes === false}`
  return <SpiderVerseShowcaseContent config={config} key={stateKey} onClose={onClose} onApplyPreferences={onApplyPreferences} open={open} />
}

function SpiderVerseShowcaseContent({ config, onClose, onApplyPreferences, open }: { config: SpiderVerseRenderConfig; onClose: () => void; onApplyPreferences?: SpiderVerseShowcaseProps['onApplyPreferences']; open: boolean }) {
  const [pack, setPack] = useState(config.pack)
  const [durationMs, setDurationMs] = useState(config.durationMs ?? DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES.durationMs)
  const [showQuotes, setShowQuotes] = useState(config.quotes !== false)
  const previewConfig = useMemo(() => ({ ...config, pack, quotes: showQuotes ? config.quotes === false ? undefined : config.quotes : false as const }), [config, pack, showQuotes])
  const reel = useMemo(() => {
    const sequence = pack === config.pack && config.sequence.length ? config.sequence : undefined
    return buildShowcaseReel(pack, sequence)
  }, [config.pack, config.sequence, pack])
  const packs = useMemo(() => listedShotPacks(), [])
  const packInfo = resolveShotPack(pack)
  const [shotIndex, setShotIndex] = useState(0)
  const [reducedMotion, setReducedMotion] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [playing, setPlaying] = useState(() => !reducedMotion)
  const [cycle, setCycle] = useState(0)
  const [stageEngaged, setStageEngaged] = useState(false)
  const [documentVisible, setDocumentVisible] = useState(true)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const shotRailItemsRef = useRef<HTMLDivElement | null>(null)
  const swipeStartRef = useRef<number | null>(null)

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    // 系统要求减弱动态时停在当前分镜，显式播放按钮仍可由用户启用。
    const update = () => {
      setReducedMotion(preference.matches)
      if (preference.matches) setPlaying(false)
    }
    preference.addEventListener('change', update)
    return () => preference.removeEventListener('change', update)
  }, [])

  const moveScene = useCallback((direction: 1 | -1) => {
    if (!reel.length) return
    setShotIndex((current) => (current + reel.length + direction) % reel.length)
    setCycle((value) => value + 1)
  }, [reel.length, setCycle, setShotIndex])

  const selectScene = useCallback((index: number) => {
    setShotIndex(index)
    setCycle((value) => value + 1)
  }, [setCycle, setShotIndex])

  const handleStagePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (reducedMotion) return
    const rect = event.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const x = ((event.clientX - rect.left) / rect.width - 0.5) * 18
    const y = ((event.clientY - rect.top) / rect.height - 0.5) * 14
    event.currentTarget.style.setProperty('--showcase-parallax-x', `${x.toFixed(1)}px`)
    event.currentTarget.style.setProperty('--showcase-parallax-y', `${y.toFixed(1)}px`)
  }, [reducedMotion])

  const resetStageParallax = useCallback(() => {
    stageRef.current?.style.setProperty('--showcase-parallax-x', '0px')
    stageRef.current?.style.setProperty('--showcase-parallax-y', '0px')
    setStageEngaged(false)
  }, [setStageEngaged])

  const handleStagePointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    swipeStartRef.current = event.clientX
    setStageEngaged(true)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }, [setStageEngaged])

  const handleStagePointerUp = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current
    swipeStartRef.current = null
    if (start !== null) {
      const delta = event.clientX - start
      if (Math.abs(delta) >= 54) moveScene(delta < 0 ? 1 : -1)
    }
    // 触摸与手写笔抬起时无 pointerleave，必须在此释放暂停锁，防止自动轮播永久定格。
    if (event.pointerType !== 'mouse') setStageEngaged(false)
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }, [moveScene, setStageEngaged])

  useDialogA11y({
    active: open,
    activeKey: 'spider-verse-showcase',
    onEscape: onClose,
  })

  useEffect(() => {
    if (!open || !playing || stageEngaged || !documentVisible || !reel.length) return
    const active = reel[shotIndex] ?? reel[0]
    const timer = window.setInterval(() => {
      setShotIndex((current) => (current + 1) % reel.length)
      setCycle((value) => value + 1)
    }, active?.durationMs ?? 3_200)
    return () => window.clearInterval(timer)
  }, [documentVisible, open, playing, reel, shotIndex, stageEngaged])

  useEffect(() => {
    const activeShot = shotRailItemsRef.current?.querySelector<HTMLElement>(`[data-shot-index="${shotIndex}"]`)
    activeShot?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'nearest', inline: 'center' })
  }, [pack, reducedMotion, shotIndex])

  useEffect(() => {
    if (!open) return
    const syncVisibility = () => setDocumentVisible(document.visibilityState === 'visible')
    syncVisibility()
    document.addEventListener('visibilitychange', syncVisibility)
    return () => document.removeEventListener('visibilitychange', syncVisibility)
  }, [open])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('button, a[href], input, textarea, select, summary, [contenteditable="true"], [role="button"], [role="tab"], [role="menuitem"]')) return
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        moveScene(1)
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        moveScene(-1)
      }
      if (event.key === 'Home') {
        event.preventDefault()
        selectScene(0)
      }
      if (event.key === 'End') {
        event.preventDefault()
        selectScene(Math.max(0, reel.length - 1))
      }
      if (event.key === ' ' || event.key === 'Spacebar') {
        event.preventDefault()
        setPlaying((value) => !value)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [moveScene, onClose, open, reel, selectScene])

  if (!open) return null

  const activeIndex = Math.min(shotIndex, Math.max(0, reel.length - 1))
  const activeScene = reel[activeIndex] ?? reel[0]
  if (!activeScene) return null
  const scene = activeScene.id
  const reelCount = shotNumber(reel.length)
  // 设计提供的首帧矢量原样复用；自定义媒体与其余分镜仍由原渲染器处理。
  const sceneMedia = spiderVerseCinematicMedia(previewConfig, scene)
  const sceneQuote = resolveShotEntry(scene, pack)?.quote
  const quote = spiderVerseSceneQuote(previewConfig, scene, sceneQuote)
  const designKeyframe = !sceneMedia
    ? pack === 'spider-verse' && sceneHasAlias(scene, 'portrait') ? spiderKeyframe : pack === 'noir' && scene === 'noir-slat' ? noirKeyframe : null
    : null

  return (
    <DialogPortal>
      <div className="spider-verse-showcase-overlay" data-dialog-root role="dialog" aria-modal="true" aria-label={`${packInfo.label} 展台`} onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
        <section className="spider-verse-showcase" data-pack={pack} data-playing={playing} data-stage-engaged={stageEngaged} style={{ '--showcase-shot-count': reel.length } as CSSProperties}>
          <header className="spider-verse-showcase-header">
            <h2 className="spider-verse-showcase-dialog-title">Spider-Verse 展台{reducedMotion ? ' · 减弱动态' : !playing ? ' · 暂停' : ''}</h2>
            <NativeButton className="native-icon-action spider-verse-showcase-close" title="关闭展台" aria-label="关闭展台" onClick={onClose}>
              <NativeCloseIcon />
            </NativeButton>
          </header>
          <div className="spider-verse-showcase-content">
            <nav className="spider-verse-showcase-packs" aria-label="镜头包">
              {packs.map((item) => (
                <NativeButton
                  aria-pressed={item.id === pack}
                  className={item.id === pack ? 'spider-verse-showcase-pack active' : 'spider-verse-showcase-pack'}
                  key={item.id}
                  onClick={() => {
                    setPack(item.id)
                    setShotIndex(0)
                    setCycle((value) => value + 1)
                  }}
                >
                  {item.label}
                </NativeButton>
              ))}
            </nav>
          <p className="visually-hidden" aria-live="polite" key={`${scene}-${cycle}`}>
            第 {activeScene.shot} 拍：{activeScene.title}。{playing ? '自动播放中' : '已暂停'}。
          </p>
          <div
            className="spider-verse-showcase-stage"
            data-pack={pack}
            data-scene={scene}
            data-media={Boolean(sceneMedia)} data-quote={Boolean(quote)}
            onPointerDown={handleStagePointerDown}
            onPointerEnter={() => setStageEngaged(true)}
            onPointerLeave={resetStageParallax}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={resetStageParallax}
            ref={stageRef}
            style={{ '--cine-origin-x': activeScene.focusX, '--cine-origin-y': activeScene.focusY, '--spider-origin-x': activeScene.focusX, '--spider-origin-y': activeScene.focusY } as CSSProperties}
          >
            {designKeyframe ? (
              <div className="spider-verse-showcase-keyframe" aria-hidden="true" key={`${pack}-${scene}-${cycle}`}>
                <img className="spider-verse-showcase-focus-ring" src={focusRing} alt="" />
                <img className="spider-verse-showcase-keyframe-subject" src={designKeyframe} alt="" />
              </div>
            ) : (
              <>
                <span className="spider-verse-showcase-stage-glow" />
                <span className="spider-verse-showcase-stage-grid" />
                {pack === 'spider-verse' ? <ShowcaseWebField /> : null}
                <ShowcaseArt config={previewConfig} cycle={cycle} grammar={activeScene.grammar} pack={pack} playing={playing && documentVisible} reducedMotion={reducedMotion} scene={scene} sequenceStep={activeScene.shot} />
                {config.mode === 'vector' ? null : <SpiderVerseCinematicLayer grade={activeScene.grade} grammar={activeScene.grammar} key={`${pack}-${scene}-${cycle}`} seed={cycle} sustained />}
              </>
            )}
            {quote ? <SpiderVerseQuote quote={quote} sustained /> : <div className="spider-verse-showcase-scene-copy">
              <span>{packInfo.label.toUpperCase()} / {reelCount}</span>
              <span className="spider-verse-showcase-signal-label">{activeScene.signal}</span>
              <strong>{activeScene.title}</strong>
              {/* 台词主题的 detail 也是台词，关闭字幕时不能从普通 HUD 再显示一次。 */}
              {sceneQuote ? null : <p>{activeScene.detail}</p>}
              <span>SHOT {shotNumber(activeScene.shot)} · {activeScene.camera} · {activeScene.lens}</span>
              <span className="spider-verse-showcase-signal-label">ENERGY  {activeScene.energy}%</span>
            </div>}
          </div>
          <footer className="spider-verse-showcase-controls">
            <ShowcaseShotRail items={reel} itemsRef={shotRailItemsRef} onSelect={selectScene} shotIndex={activeIndex} />
            <div className="spider-verse-showcase-progress" role="progressbar" aria-label={`${packInfo.label} 自动分镜进度`} aria-valuemin={1} aria-valuemax={reel.length} aria-valuenow={activeIndex + 1}>
              <span>REEL / {reelCount}</span>
              <i key={`${pack}-${scene}-${cycle}`} className={playing ? 'is-playing' : 'is-paused'} style={{ '--showcase-loop-duration': `${activeScene.durationMs}ms` } as CSSProperties} />
              <strong>{playing ? 'LIVE' : 'HOLD'}</strong>
            </div>
            <div className="spider-verse-showcase-control-row">
              <NativeButton className="native-button native-button-secondary spider-verse-showcase-step" title="上一幕" onClick={() => moveScene(-1)}>上一幕</NativeButton>
              <NativeButton className="native-button native-button-secondary spider-verse-showcase-step" title="下一幕" onClick={() => moveScene(1)}>下一幕</NativeButton>
              <NativeButton className="native-button native-button-secondary spider-verse-showcase-play" aria-pressed={playing} onClick={() => setPlaying((value) => !value)}>
                {playing ? '暂停自动播放' : '开始自动播放'}
              </NativeButton>
              <NativeButton className="native-button native-button-secondary spider-verse-showcase-replay" onClick={() => setCycle((value) => value + 1)}>重新播放当前分镜</NativeButton>
            </div>
            <p className="spider-verse-showcase-caption">{quote ? '经典台词 · 中文为常见意译；可暂停或逐幕查看。' : sceneMedia ? '写实分镜 · 镜头运动与鼠标视差；可暂停或逐幕查看。' : '自动播放或逐幕查看，拖动舞台可切换分镜。'}</p>
            {onApplyPreferences ? <SpiderVerseShowcasePreferences durationMs={durationMs} showQuotes={showQuotes} onDurationChange={setDurationMs} onQuotesChange={setShowQuotes} onApply={() => onApplyPreferences({ pack, durationMs, showQuotes })} onReset={() => {
              setPack(DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES.pack)
              setDurationMs(DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES.durationMs)
              setShowQuotes(DEFAULT_ACTION_COUNTER_EFFECT_PREFERENCES.showQuotes)
              setShotIndex(0)
              setCycle((value) => value + 1)
            }} /> : null}
          </footer>
          </div>
        </section>
      </div>
    </DialogPortal>
  )
}